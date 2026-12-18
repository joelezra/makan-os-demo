import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecordId, type Actor, type Instant } from '@makan/contracts';
import { idMinter } from '../src/ids.ts';
import { groupRuntime } from '../src/runtime/group-runtime.ts';
import { pgStore, postgresSql, type Sql, type TimeLimits } from '../src/store/pg-store.ts';
import type { Store } from '../src/store/store.ts';
import { groupId, registry, requested, uuid7, visits } from './fixture-feature.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * The time limits the work pool's connections carry (`TimeLimits`), on a real
 * Postgres only: PGlite is one process with one connection, with nobody to
 * wait behind. `pnpm test:pg` runs this file after the store contract, one at
 * a time, on the same throwaway database (each wipes it). The limits here are
 * a fraction of a second so a test waits past one in about a second.
 */
const onPostgres = process.env['TEST_PG'] === '1';
const SECRET = new TextEncoder().encode('store-time-limits-secret-not-for-production');
const T0 = '2026-11-12T01:00:00.000Z';
const visitId = RecordId.parse(uuid7(9, 1));
const OFF: TimeLimits = { statementMs: 0, lockMs: 0, idleInTransactionMs: 0 };
/** Longer than every limit a test sets. */
const PAST_THE_LIMIT_MS = 1200;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** A promise and the call that resolves it. */
const signal = (): { readonly fired: Promise<void>; fire(): void } => {
  let fire = (): void => undefined;
  const fired = new Promise<void>((resolve) => {
    fire = resolve;
  });
  return { fired, fire };
};
const codeOf = (error: unknown): string => String((error as { code?: unknown }).code);

describe.runIf(onPostgres)('time limits on the work pool (postgres)', () => {
  const url = process.env['TEST_PG_URL'] ?? '';
  /** No limits: the test's own hand on the database, and the blocker in each test. */
  let sql: Sql;
  let store: Store;
  const opened: Sql[] = [];

  const storeOn = (q: Sql): Store => pgStore(q, { clock: () => T0 as Instant, identityKeySecret: SECRET, registry });
  /** A pool as the cloud opens it, with these limits. */
  const limitedBy = (limits: Partial<TimeLimits>, pool = 2): Sql => {
    const limited = postgresSql(url, { pool, locks: 2 }, { ...OFF, ...limits });
    opened.push(limited);
    return limited;
  };
  const setting = async (q: Sql, name: string): Promise<string> => {
    const [row] = await q.query<{ value: string }>('select current_setting($1) as value', [name]);
    return String(row?.value);
  };
  const count = async (table: string, where = 'true'): Promise<number> => {
    const [found] = await sql.query<{ n: number }>(`select count(*)::int as n from ${table} where ${where}`);
    return Number(found?.n);
  };
  /** Hold `lock` (a `lock table` statement) on a connection without limits for `ms`; resolves once it is held. */
  const block = async (lock: string, ms = PAST_THE_LIMIT_MS): Promise<{ readonly released: Promise<void> }> => {
    const held = signal();
    const released = sql.begin(async (tx) => {
      await tx.query(lock);
      held.fire();
      await sleep(ms);
    });
    await held.fired;
    return { released };
  };

  beforeEach(async () => {
    if (url === '') throw new Error('TEST_PG=1 needs TEST_PG_URL, a Postgres the test may wipe; `pnpm test:pg` starts one');
    sql = postgresSql(url);
    await sql.exec('drop schema if exists public cascade; create schema public;');
    store = storeOn(sql);
    await store.migrate();
  });
  afterEach(async () => {
    await Promise.all(opened.splice(0).map((q) => q.end()));
    await sql.end();
  });

  it('1. a statement past the statement limit is cancelled, and the next query on the pool works', async () => {
    const limited = limitedBy({ statementMs: 200 }, 1);
    const slow = await limited.query('select pg_sleep(2)').then(
      () => 'ran to the end',
      (error: unknown) => codeOf(error),
    );
    expect(slow).toBe('57014');
    expect(await limited.query<{ one: number }>('select 1 as one')).toEqual([{ one: 1 }]);
  });

  it("2. a save waiting behind a held head-row lock fails at the lock limit; the holder completes and the pool takes the next save", async () => {
    const limited = storeOn(limitedBy({ lockMs: 200 }));
    const locked = signal();
    const release = signal();
    const holder = store.withGroupStream(groupId, async (tx) => {
      locked.fire();
      await release.fired;
      await tx.append([requested(1, visitId, T0)]);
    });
    try {
      await locked.fired;
      const waiter = await Promise.race([
        limited.withGroupStream(groupId, (tx) => tx.append([requested(2, visitId, T0)])).then(
          () => 'saved',
          (error: unknown) => codeOf(error),
        ),
        sleep(PAST_THE_LIMIT_MS).then(() => 'still waiting'),
      ]);
      expect(waiter).toBe('55P03');
    } finally {
      release.fire();
      await holder;
    }
    expect(await count('events')).toBe(1);
    await limited.withGroupStream(groupId, (tx) => tx.append([requested(2, visitId, T0)]));
    expect(await count('events')).toBe(2);
  });

  it('3. a transaction left idle past the limit is ended by the database and rolled back whole; the process lives on and the pool opens a connection for the next query', async () => {
    const limited = limitedBy({ idleInTransactionMs: 200 }, 1);
    const crashes: unknown[] = [];
    const crashed = (error: unknown) => crashes.push(error);
    process.on('uncaughtException', crashed);
    try {
      await sql.exec('create table probe (id int primary key)');
      const [before] = await limited.query<{ pid: number }>('select pg_backend_pid() as pid');
      const left = await limited
        .begin(async (tx) => {
          await tx.query('insert into probe values (1)');
          await sleep(PAST_THE_LIMIT_MS);
          await tx.query('insert into probe values (2)');
        })
        .then(
          () => 'committed',
          (error: unknown) => codeOf(error),
        );
      // 25P03 when the driver reads the database's last word first, CONNECTION_CLOSED when it sees the socket close first.
      expect(['25P03', 'CONNECTION_CLOSED']).toContain(left);
      expect(await count('probe')).toBe(0);
      const [after] = await limited.query<{ pid: number }>('select pg_backend_pid() as pid');
      expect(after?.pid).not.toBe(before?.pid);
      await sleep(100);
      expect(crashes).toEqual([]);
    } finally {
      process.off('uncaughtException', crashed);
    }
  });

  it('4. a migrate, an index build and a rebuild (its pages and its swap) that each wait past every limit still complete with the limits on', async () => {
    const pool = limitedBy({ statementMs: 300, lockMs: 200, idleInTransactionMs: 300 });
    const limited = storeOn(pool);
    expect([await setting(pool, 'statement_timeout'), await setting(pool, 'lock_timeout'), await setting(pool, 'idle_in_transaction_session_timeout')]).toEqual(['300ms', '200ms', '300ms']);
    await store.withGroupStream(groupId, (tx) => tx.append([requested(1, visitId, T0), requested(2, visitId, T0)]));
    const stale = () => sql.query("update projection_builds set fingerprint = 'an older definition' where projection = $1", [visits.name]);
    const migrateBehind = async (lock: string): Promise<void> => {
      const blocker = await block(lock);
      const started = Date.now();
      await limited.migrate();
      // It did wait: the blocker let go only after every limit had passed.
      expect(Date.now() - started).toBeGreaterThan(600);
      await blocker.released;
    };

    // migrate's own transaction, behind another holder of the migrations table.
    await migrateBehind('lock table schema_migrations in access exclusive mode');

    // An index build, outside a transaction, behind a lock on its table.
    await sql.exec('drop index events_position');
    await migrateBehind('lock table events in exclusive mode');
    expect(await count('pg_index', "indexrelid = to_regclass('events_position') and indisvalid")).toBe(1);

    // A rebuild's page, behind a lock on the rows it writes.
    await stale();
    await migrateBehind('lock table projection_rows in access exclusive mode');
    expect(await limited.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 2 });

    // A rebuild's swap, behind a reader of the builds it locks.
    await store.withGroupStream(groupId, (tx) => tx.append([requested(3, visitId, T0)]));
    await stale();
    await migrateBehind('lock table projection_builds in share mode');
    expect(await limited.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 3 });
    expect(await count('projection_stores', `projection = '${visits.name}' and state = 'building'`)).toBe(0);

    // The limits are back on the pool's connections afterwards.
    expect([await setting(pool, 'statement_timeout'), await setting(pool, 'lock_timeout'), await setting(pool, 'idle_in_transaction_session_timeout')]).toEqual(['300ms', '200ms', '300ms']);
    expect(await pool.query('select pg_sleep(2)').then(() => 'ran to the end', codeOf)).toBe('57014');
  });

  it('5. a wait for an advisory lock longer than every limit still waits, and the holder idle past them keeps the lock', async () => {
    const limited = limitedBy({ statementMs: 200, lockMs: 200, idleInTransactionMs: 200 });
    expect([await setting(limited, 'statement_timeout'), await setting(limited, 'lock_timeout')]).toEqual(['200ms', '200ms']);
    const order: string[] = [];
    const inside = signal();
    const first = limited.exclusive('time-limits', async (held) => {
      inside.fire();
      await sleep(PAST_THE_LIMIT_MS);
      await held.check();
      order.push('first');
    });
    await inside.fired;
    await limited.exclusive('time-limits', async (held) => {
      await held.check();
      order.push('second');
    });
    await first;
    expect(order).toEqual(['first', 'second']);
  });

  it('6. a save cancelled at a limit and retried with the same command id lands exactly once, and a later retry is answered from it', async () => {
    const limited = storeOn(limitedBy({ lockMs: 200 }));
    await store.groups.open(groupId, T0 as Instant);
    const ids = idMinter();
    const runtime = groupRuntime({ store: limited, registry, ids, clock: () => T0 as Instant });
    const customer: Actor = { kind: 'customer' };
    const request = { kind: 'request visit', body: { phone: '+60123456789', tag: 'poster-a' }, commandId: ids.commandId() };
    const send = () => runtime.execute(groupId, customer, request);

    const locked = signal();
    const release = signal();
    const holder = store.withGroupStream(groupId, async () => {
      locked.fire();
      await release.fired;
    });
    try {
      await locked.fired;
      const cancelled = await Promise.race([send().then(() => 'saved', codeOf), sleep(PAST_THE_LIMIT_MS).then(() => 'still waiting')]);
      expect(cancelled).toBe('55P03');
    } finally {
      release.fire();
      await holder;
    }
    expect(await count('events')).toBe(0);

    const retried = await send();
    const again = await send();
    if (retried.outcome !== 'accepted' || again.outcome !== 'accepted') throw new Error(`expected accepted twice, got ${retried.outcome} and ${again.outcome}`);
    expect(retried.events).toHaveLength(1);
    expect(again.events.map((event) => event.eventId)).toEqual(retried.events.map((event) => event.eventId));
    expect(await count('events')).toBe(1);
    expect(await count('records')).toBe(1);
    expect(await limited.projections.list(visits, groupId, { limit: 10 })).toMatchObject([{ requests: 1 }]);
  });
});
