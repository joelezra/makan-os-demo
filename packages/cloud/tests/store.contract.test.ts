import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { FIRST_SERIES, GroupId, PersonName, Phone, RecordId, Sequence, StaffId, StationId, defineProjection, stationStream, erase, eraseByIdentity, identityHolder, recordByIdentity, recordsMatching, record as recordEntry, row, write, type AnyProjection, type Instant, type NewEvent, type StateEntry, OutletId } from '@makan/contracts';
import { identityKey } from '../src/store/identity-key.ts';
import { pgStore, pgliteSql, postgresSql, projectionFingerprint, type Sql, type SqlValue } from '../src/store/pg-store.ts';
import type { NewCommandOutcome } from '../src/runtime/outcome-log.ts';
import { GROUP_CURSOR_START, LockLost, ProjectionSuperseded, type GroupStreamTx, type Store } from '../src/store/store.ts';
import { Tag, VisitRequested, groupId, guestRecord, guests, otherGroupId, outletId, outletSet, registry, requested, scanned, scans, stationId, stream, uuid7, visitRecord, visits, Waved } from './fixture-feature.ts';
import { withCloakroom } from './fixture-cloakroom.ts';

/**
 * Tests here boot a fresh PGlite (WebAssembly Postgres plus migrations: 0.6 s
 * alone, several times that on a busy machine), so tests and hooks in this
 * file get 15 s, not 5 s and 10 s; a hang still goes red (vitest.config.ts).
 */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * The event store seam's contract (ADR 0012 consequences: "both carry the
 * same ingest contract tests"). `pnpm test` runs it on PGlite; `pnpm test:pg`
 * (TEST_PG=1) runs the same file on the Postgres at TEST_PG_URL, a throwaway
 * Postgres 17 it starts itself unless one is named (CI runs it on every
 * commit). The station's SQLite adapter (week 2) runs this same file.
 */
const onPostgres = process.env['TEST_PG'] === '1';
const drivers: readonly (readonly [string, () => Promise<Sql>])[] = onPostgres
  ? [
      [
        'postgres',
        async () => {
          const url = process.env['TEST_PG_URL'];
          if (url === undefined || url === '') throw new Error('TEST_PG=1 needs TEST_PG_URL, a Postgres the test may wipe (it drops and recreates the public schema); `pnpm test:pg` starts one');
          const sql = postgresSql(url);
          await sql.exec('drop schema if exists public cascade; create schema public;');
          return sql;
        },
      ],
    ]
  : [['pglite', () => pgliteSql()]];

const SECRET = new TextEncoder().encode('store-contract-secret-not-for-production');
const phone = Phone.parse('+60123456789');
const visitId = RecordId.parse(uuid7(9, 1));
const guestId = RecordId.parse(uuid7(9, 2));
const T0 = '2026-10-19T01:00:00.000Z';

const visitData = (overrides: object = {}) => ({ phone, tag: Tag.parse('poster-a'), requests: 1, ...overrides });

describe.each(drivers)('store on %s', (_name, connect) => {
  let sql: Sql;
  let store: Store;
  let now: string;

  beforeEach(async () => {
    sql = await connect();
    now = T0;
    store = pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry });
    await store.migrate();
  });
  afterEach(async () => {
    await sql.end();
  });

  const count = async (table: string, where = 'true'): Promise<number> => {
    const [found] = await sql.query<{ n: number }>(`select count(*)::int as n from ${table} where ${where}`);
    return Number(found?.n);
  };
  /** The rows in a projection's stores of one state: 'building' is a rebuild's, 'built' a definition's live one. */
  const inStores = (projection: string, state: 'building' | 'built', where = 'true') =>
    count('projection_rows', `projection in (select stored from projection_stores where projection = '${projection}' and state = '${state}') and ${where}`);

  it('the per-IP counters count every hit of a burst once: of 50 at the same moment, exactly the limit are let through', async () => {
    const limit = { max: 30, windowMs: 600_000 };
    const verdicts = await Promise.all(Array.from({ length: 50 }, () => store.rateLimits.hit('route', '198.51.100.7', limit, T0 as Instant)));
    expect(verdicts.filter((v) => v.ok)).toHaveLength(30);
    expect(verdicts.find((v) => !v.ok)).toEqual({ ok: false, retryAfterSeconds: 600 });
    expect(await count('rate_limit_windows')).toBe(1);
  });

  it('clearing a key closes its window on that route only: its next hit counts from one', async () => {
    const limit = { max: 1, windowMs: 600_000 };
    await store.rateLimits.hit('route', 'a@ngj.example', limit, T0 as Instant);
    await store.rateLimits.hit('other', 'a@ngj.example', limit, T0 as Instant);
    expect(await store.rateLimits.hit('route', 'a@ngj.example', limit, T0 as Instant)).toMatchObject({ ok: false });
    await store.rateLimits.clear('route', 'a@ngj.example');
    expect(await store.rateLimits.hit('route', 'a@ngj.example', limit, T0 as Instant)).toEqual({ ok: true });
    expect(await store.rateLimits.hit('other', 'a@ngj.example', limit, T0 as Instant)).toMatchObject({ ok: false });
  });

  it('hits reads the count of an open window on that route without counting, and none once it ends', async () => {
    const limit = { max: 5, windowMs: 600_000 };
    expect(await store.rateLimits.hits('route', 'a@ngj.example', T0 as Instant)).toBe(0);
    await store.rateLimits.hit('route', 'a@ngj.example', limit, T0 as Instant);
    await store.rateLimits.hit('route', 'a@ngj.example', limit, T0 as Instant);
    expect(await store.rateLimits.hits('route', 'a@ngj.example', T0 as Instant)).toBe(2);
    expect(await store.rateLimits.hits('route', 'a@ngj.example', T0 as Instant)).toBe(2);
    expect(await store.rateLimits.hits('other', 'a@ngj.example', T0 as Instant)).toBe(0);
    expect(await store.rateLimits.hits('route', 'a@ngj.example', new Date(Date.parse(T0) + 600_000).toISOString() as Instant)).toBe(0);
  });

  it('giving back a hit uncounts one in its window on that route only, never below none', async () => {
    const limit = { max: 1, windowMs: 600_000 };
    await store.rateLimits.giveBack('route', 'a@ngj.example');
    await store.rateLimits.hit('route', 'a@ngj.example', limit, T0 as Instant);
    await store.rateLimits.hit('other', 'a@ngj.example', limit, T0 as Instant);
    await store.rateLimits.giveBack('route', 'a@ngj.example');
    await store.rateLimits.giveBack('route', 'a@ngj.example');
    expect(await store.rateLimits.hit('route', 'a@ngj.example', limit, T0 as Instant)).toEqual({ ok: true });
    expect(await store.rateLimits.hit('route', 'a@ngj.example', limit, T0 as Instant)).toMatchObject({ ok: false });
    expect(await store.rateLimits.hit('other', 'a@ngj.example', limit, T0 as Instant)).toMatchObject({ ok: false });
  });

  it.runIf(onPostgres)('one process opens at most its pool and lock caps of connections, however many queries and locks it is asked for at once', async () => {
    const url = new URL(process.env['TEST_PG_URL'] ?? '');
    url.searchParams.set('application_name', 'connection-caps');
    const capped = postgresSql(url.href, { pool: 2, locks: 1 });
    let most = 0;
    const watching = { on: true };
    const watch = (async () => {
      while (watching.on) {
        most = Math.max(most, await count('pg_stat_activity', "application_name = 'connection-caps'"));
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    })();
    try {
      const sleep = (q: Sql) => q.query('select pg_sleep(0.1)', []);
      await Promise.all([...Array.from({ length: 6 }, () => sleep(capped)), ...Array.from({ length: 3 }, (_, i) => capped.exclusive(`cap-${String(i)}`, () => sleep(capped)))]);
    } finally {
      watching.on = false;
      await watch;
      await capped.end();
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(3);
  });

  it.runIf(onPostgres)('exclusively holds a key across connections, as two cloud instances: holders of one key never overlap, other keys run beside them', async () => {
    const other = postgresSql(process.env['TEST_PG_URL'] ?? '');
    const second = pgStore(other, { clock: () => now as Instant, identityKeySecret: SECRET, registry });
    try {
      let inside = 0;
      let most = 0;
      const hold = (s: Store, key: string) =>
        s.exclusively(key, async () => {
          inside += 1;
          most = Math.max(most, inside);
          await new Promise((resolve) => setTimeout(resolve, 50));
          inside -= 1;
        });
      await Promise.all([hold(store, 'dispatch:a'), hold(second, 'dispatch:a'), hold(store, 'dispatch:a'), hold(second, 'dispatch:a')]);
      expect(most).toBe(1);
      await Promise.all([hold(store, 'dispatch:a'), hold(second, 'dispatch:b')]);
      expect(most).toBe(2);
    } finally {
      await other.end();
    }
  });

  it.runIf(onPostgres)('a lock whose connection drops is lost: the holder stops before its next effect, the process lives on, and another instance takes the key', async () => {
    const other = postgresSql(process.env['TEST_PG_URL'] ?? '');
    const second = pgStore(other, { clock: () => now as Instant, identityKeySecret: SECRET, registry });
    const effects: string[] = [];
    const crashes: unknown[] = [];
    const crashed = (error: unknown) => crashes.push(error);
    process.on('uncaughtException', crashed);
    try {
      const first = store.exclusively('dispatch:x', async (held) => {
        await held.check();
        effects.push('effect 1');
        await sql.query("select pg_terminate_backend(pid) from pg_locks where locktype = 'advisory' and granted and pid <> pg_backend_pid()");
        await new Promise((resolve) => setTimeout(resolve, 50));
        await held.check();
        effects.push('effect 2');
      });
      await expect(first).rejects.toBeInstanceOf(LockLost);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(effects).toEqual(['effect 1']);
      expect(crashes).toEqual([]);
      await second.exclusively('dispatch:x', async (held) => {
        await held.check();
        effects.push('second holder');
      });
      expect(effects).toEqual(['effect 1', 'second holder']);
    } finally {
      process.off('uncaughtException', crashed);
      await other.end();
    }
  });

  it.runIf(onPostgres)('a transaction whose connection drops is rolled back whole: its later statements are refused, the process lives on, and the pool serves the next query', async () => {
    const crashes: unknown[] = [];
    const crashed = (error: unknown) => crashes.push(error);
    process.on('uncaughtException', crashed);
    try {
      await sql.exec('create table probe (id int primary key)');
      const work = sql.begin(async (tx) => {
        await tx.query('insert into probe values (1)');
        const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        await sql.query('select pg_terminate_backend($1)', [Number(own?.pid)]);
        await new Promise((resolve) => setTimeout(resolve, 100));
        await tx.query('insert into probe values (2)');
      });
      await expect(work).rejects.toMatchObject({ code: 'CONNECTION_CLOSED' });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(crashes).toEqual([]);
      expect(await count('probe')).toBe(0);
    } finally {
      process.off('uncaughtException', crashed);
    }
  });

  it.runIf(onPostgres)("a transaction whose connection drops sends nothing on that connection's next session, even when a waiting query reopens it at once", async () => {
    const { default: postgres } = await import('postgres');
    const url = process.env['TEST_PG_URL'] ?? '';
    const one = postgres(url, { max: 1, onnotice: () => undefined });
    try {
      await sql.exec('create table probe (id int primary key)');
      const work = one.begin(async (tx) => {
        const [own] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
        const waiting = one`select 1`;
        await sql.query('select pg_terminate_backend($1)', [Number(own?.pid)]);
        await waiting;
        await tx`insert into probe values (1)`;
      });
      await expect(work).rejects.toMatchObject({ code: 'CONNECTION_CLOSED' });
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(await count('probe')).toBe(0);
    } finally {
      await one.end({ timeout: 0 });
    }
  });

  it('a session opens only at the credential generation its password was checked at; a reset\'s new hash moves it on, so a session from before is live nowhere', async () => {
    const staffId = StaffId.parse(uuid7(9, 40));
    const until = '2026-10-19T13:00:00.000Z' as Instant;
    await store.staff.insert({ staffId, email: 'gen@ngj.example', passwordHash: 'old hash', groupId, role: 'owner', createdAt: T0 as Instant });
    expect(await store.staff.byEmail('gen@ngj.example')).toMatchObject({ passwordHash: 'old hash', generation: 0 });
    expect(await store.staff.openSession({ tokenHash: 'before', staffId, generation: 0, expiresAt: until, now: T0 as Instant })).toBe(true);
    expect(await store.staff.sessionOf('before', T0 as Instant)).toMatchObject({ staffId });

    const reset = (hash: string, endedAt: Instant | null = null) => store.withGroupStream(groupId, (tx) => tx.keepStaffAccounts(groupId, [{ staffId, role: 'owner', endedAt, endSessions: true, passwordHash: hash }]));
    await reset('new hash');
    expect(await store.staff.byEmail('gen@ngj.example')).toMatchObject({ passwordHash: 'new hash', generation: 1 });
    expect(await store.staff.sessionOf('before', T0 as Instant)).toBeNull();
    expect(await store.staff.openSession({ tokenHash: 'checked the old hash', staffId, generation: 0, expiresAt: until, now: T0 as Instant })).toBe(false);
    // A session the reset's delete could not see: written by a sign-in that committed while the reset ran, or by the revision before the generation.
    await sql.query('insert into staff_sessions (token_hash, staff_id, expires_at, created_at) values ($1, $2::uuid, $3::timestamptz, $4::timestamptz)', ['raced', staffId, until, T0]);
    expect(await store.staff.sessionOf('raced', T0 as Instant)).toBeNull();

    expect(await store.staff.openSession({ tokenHash: 'after', staffId, generation: 1, expiresAt: until, now: T0 as Instant })).toBe(true);
    expect(await store.staff.sessionOf('after', T0 as Instant)).toMatchObject({ staffId });

    // A hash for an account that is not live is refused, and its transaction with it.
    await store.withGroupStream(groupId, (tx) => tx.keepStaffAccounts(groupId, [{ staffId, role: 'owner', endedAt: T0 as Instant, endSessions: true }]));
    await expect(reset('later hash', T0 as Instant)).rejects.toThrow(/not live/);
  });

  describe('rehash: the same password at a higher cost, written only over the hash and generation sign-in checked', () => {
    const staffId = StaffId.parse(uuid7(9, 41));
    const email = 'rehash@ngj.example';
    const until = '2026-10-19T13:00:00.000Z' as Instant;
    const rehash = (overrides: Partial<Parameters<Store['staff']['rehash']>[0]> = {}) => store.staff.rehash({ staffId, generation: 0, from: 'old hash', to: 'higher hash', ...overrides });
    const keep = (account: { readonly endedAt?: Instant | null; readonly passwordHash?: string }) =>
      store.withGroupStream(groupId, (tx) => tx.keepStaffAccounts(groupId, [{ staffId, role: 'owner', endedAt: account.endedAt ?? null, endSessions: true, ...(account.passwordHash !== undefined && { passwordHash: account.passwordHash }) }]));
    beforeEach(async () => {
      await store.staff.insert({ staffId, email, passwordHash: 'old hash', groupId, role: 'owner', createdAt: T0 as Instant });
    });

    it('writes over the hash and generation sign-in read, and sessions stay open after a re-hash: the generation stays', async () => {
      expect(await store.staff.openSession({ tokenHash: 'before', staffId, generation: 0, expiresAt: until, now: T0 as Instant })).toBe(true);

      expect(await rehash()).toBe(true);

      expect(await store.staff.byEmail(email)).toMatchObject({ passwordHash: 'higher hash', generation: 0 });
      expect(await store.staff.sessionOf('before', T0 as Instant)).toMatchObject({ staffId });
    });

    it('writes once: a second re-hash from the same hash writes nothing', async () => {
      expect(await rehash()).toBe(true);

      expect(await rehash({ to: 'another higher hash' })).toBe(false);
      expect(await store.staff.byEmail(email)).toMatchObject({ passwordHash: 'higher hash', generation: 0 });
    });

    it('a reset in between wins: the re-hash writes nothing and the reset\'s hash stays', async () => {
      await keep({ passwordHash: 'reset hash' });

      expect(await rehash()).toBe(false);
      expect(await store.staff.byEmail(email)).toMatchObject({ passwordHash: 'reset hash', generation: 1 });
    });

    it('writes nothing once the generation moved on, though the same string is stored', async () => {
      await keep({ passwordHash: 'old hash' });

      expect(await rehash()).toBe(false);
      expect(await store.staff.byEmail(email)).toMatchObject({ passwordHash: 'old hash', generation: 1 });
    });

    it('writes nothing to an ended account', async () => {
      await keep({ endedAt: T0 as Instant });

      expect(await rehash()).toBe(false);
      const [row] = await sql.query<{ password_hash: string }>('select password_hash from staff_accounts where staff_id = $1::uuid', [staffId]);
      expect(row?.password_hash).toBe('old hash');
    });

    it('writes nothing for an unknown account', async () => {
      expect(await rehash({ staffId: StaffId.parse(uuid7(9, 42)) })).toBe(false);
      expect(await store.staff.byEmail(email)).toMatchObject({ passwordHash: 'old hash', generation: 0 });
    });
  });

  it('migrate is idempotent', async () => {
    await store.migrate();
    expect(await count('events')).toBe(0);
  });

  it('append allocates head+1.. and rejects nothing twice: unique (stream, sequence) and unique event id hold', async () => {
    const stored = await store.withGroupStream(groupId, (tx) => tx.append([requested(1, visitId, T0), requested(2, visitId, T0)]));
    expect(stored.map((e) => e.sequence)).toEqual([1, 2]);
    expect(stored[0]).toMatchObject({ kind: 'visit requested', streamId: groupId, groupId, recordedTime: T0, eventTime: T0 });
    // jsonb keeps keys in its own order; a payload reads back in its schema's order, parsed by its kind.
    expect(Object.keys(stored[0]?.payload ?? {})).toEqual(['visitId', 'tag']);
    expect(await store.withGroupStream(groupId, (tx) => tx.head())).toBe(2);

    await expect(store.withGroupStream(groupId, (tx) => tx.append([requested(1, visitId, T0)]))).rejects.toThrow();
    await expect(
      sql`insert into events (event_id, stream_id, sequence, kind, kind_version, command_id, group_id, actor, event_time, recorded_time, payload)
          values (${uuid7(1, 99)}::uuid, ${groupId}, 2, 'x', 1, ${uuid7(2, 99)}::uuid, ${groupId}::uuid, '{}'::jsonb, now(), now(), '{}'::jsonb)`,
    ).rejects.toThrow();
    expect((await store.readStream(groupId, 0, 10)).map((e) => e.sequence)).toEqual([1, 2]);
  });

  it('the events table is append-only: an update or a delete is refused by the database', async () => {
    await store.withGroupStream(groupId, (tx) => tx.append([requested(1, visitId, T0)]));
    await expect(sql`update events set kind = 'tampered'`).rejects.toThrow(/append-only/);
    await expect(sql`delete from events`).rejects.toThrow(/append-only/);
    expect(await count('events', "kind = 'visit requested'")).toBe(1);
  });

  it('purge leaves a projection across groups as it is, and refuses to delete an event one folds', async () => {
    const tagCounts = defineProjection({
      name: 'tag-counts',
      intent: 'Visits per tag, across every group.',
      acrossGroups: true,
      consumes: [VisitRequested],
      row: z.object({ tag: Tag, visits: z.number().int() }),
      keyOf: (event) => event.payload.tag,
      apply: (current, event) => ({ tag: event.payload.tag, visits: (current?.visits ?? 0) + 1 }),
    });
    const wide = pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry: { ...registry, projections: () => [...registry.projections(), tagCounts] } });
    await wide.withGroupStream(groupId, async (tx) => tx.project(registry.projections().concat(tagCounts), await tx.append([requested(1, visitId, T0)])));
    await wide.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [write(visitRecord, guestId, visitData())]));

    await wide.purge(groupId, () => ({ eventIds: [], ids: [guestId] }));
    expect(await wide.projections.get(tagCounts, groupId, 'poster-a')).toEqual({ tag: 'poster-a', visits: 1 });
    expect(await wide.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 1 });

    await expect(wide.purge(groupId, (events) => ({ eventIds: events.map((event) => event.eventId), ids: [] }))).rejects.toThrow(/across groups/);
    expect(await count('events')).toBe(1);
  });

  it('purge deletes the chosen events and the records, identity keys, inbox and outcome rows naming its ids and the receipts of its commands, rebuilds the group, leaves the trigger on, and a throw in choose changes nothing', async () => {
    const otherVisit = RecordId.parse(uuid7(9, 3));
    await store.withGroupStream(groupId, async (tx) => {
      const stored = await tx.append([requested(1, visitId, T0), requested(2, otherVisit, T0), requested(3, visitId, T0)]);
      await tx.project(registry.projections(), stored);
      await tx.writeRecords(groupId, [write(visitRecord, visitId, visitData()), write(visitRecord, otherVisit, visitData({ phone: Phone.parse('+60198765432') }))]);
    });
    const elsewhere = { ...requested(4, visitId, T0), streamId: otherGroupId, groupId: otherGroupId };
    await store.withGroupStream(otherGroupId, async (tx) => tx.project(registry.projections(), await tx.append([elsewhere])));
    const outcome = { commandId: null, kind: 'request visit', feature: 'guestbook', actor: null, stationId: null, outletId: null, issuedAt: T0 as Instant, decidedAt: T0 as Instant, latencyMs: 0, outcome: 'accepted', refusal: null, detail: null, refs: { visitId }, fields: [], invalid: [], eventIds: [], replayed: false } satisfies NewCommandOutcome;
    await store.outcomes.append(groupId, outcome);
    await store.outcomes.append(groupId, { ...outcome, refs: { visitId: otherVisit } });
    for (const n of [1, 2, 3]) await store.withGroupStream(groupId, (tx) => tx.keepReceipt(uuid7(2, n), 'customer', 'request visit', { n }));
    const choose = (events: readonly { eventId: string; payload: unknown }[]) => ({ eventIds: events.filter((e) => JSON.stringify(e.payload).includes(visitId)).map((e) => e.eventId), ids: [visitId] });

    await expect(store.purge(groupId, () => { throw new Error('not approved'); })).rejects.toThrow('not approved');
    expect(await count('events')).toBe(4);

    const purged = await store.purge(groupId, choose);
    expect(purged.eventIds).toHaveLength(2);
    expect((await store.readGroup(groupId, GROUP_CURSOR_START, 10)).events.map((e) => e.payload)).toEqual([{ visitId: otherVisit, tag: 'poster-a' }]);
    expect(await count('events', `group_id = '${otherGroupId}'`)).toBe(1);
    expect(await store.projections.get(visits, groupId, visitId)).toBeUndefined();
    expect(await store.projections.get(visits, groupId, otherVisit)).toEqual({ visitId: otherVisit, tag: 'poster-a', requests: 1 });
    expect(await store.projections.get(visits, otherGroupId, visitId)).toMatchObject({ requests: 1 });
    expect(await store.records.get(visitRecord, groupId, visitId)).toBeNull();
    expect(await count('records', `group_id = '${groupId}'`)).toBe(1);
    expect(await count('record_identities', `group_id = '${groupId}'`)).toBe(1);
    expect(await count('command_outcomes')).toBe(1);
    // A purged command's receipt goes with its events, so a retry is decided again rather than answered with nothing.
    expect((await sql.query<{ command_id: string }>('select command_id::text as command_id from command_receipts')).map((row) => row.command_id)).toEqual([uuid7(2, 2)]);
    await expect(sql`delete from events`).rejects.toThrow(/append-only/);

    // Run again, nothing is left to choose: nothing changes.
    expect((await store.purge(groupId, choose)).eventIds).toEqual([]);
    expect(await count('events')).toBe(2);
  });

  it('the command outcome log is append-only but for the sweep: an update is refused; rows decided before a cutoff are deleted', async () => {
    const row = { commandId: null, kind: 'admit guest', feature: 'guestbook', actor: null, stationId: null, outletId: null, issuedAt: T0 as Instant, decidedAt: T0 as Instant, latencyMs: 0, outcome: 'unauthenticated', refusal: 'unknown member pass', detail: null, refs: {}, fields: [], invalid: [], eventIds: [], replayed: false } satisfies NewCommandOutcome;
    await store.outcomes.append(groupId, row);
    await store.outcomes.append(groupId, { ...row, decidedAt: '2026-12-01T00:00:00.000Z' as Instant });
    await expect(sql`update command_outcomes set row = '{}'::jsonb`).rejects.toThrow(/append-only/);
    expect(await store.outcomes.sweep('2026-11-01T00:00:00.000Z' as Instant)).toBe(1);
    expect(await store.outcomes.list(groupId, { limit: 10 })).toMatchObject([{ ...row, decidedAt: '2026-12-01T00:00:00.000Z' }]);
  });

  it('a group exists once opened, and opening it again changes nothing; the migration opens every group that already held an event', async () => {
    expect(await store.groups.exists(otherGroupId)).toBe(false);
    await store.groups.open(otherGroupId, T0 as Instant);
    await store.groups.open(otherGroupId, T0 as Instant);
    expect(await store.groups.exists(otherGroupId)).toBe(true);
    await store.withGroupStream(groupId, (tx) => tx.append([requested(1, visitId, T0)]));
    expect(await store.groups.exists(groupId)).toBe(false);
    await sql`drop table groups`;
    await sql`delete from schema_migrations where version = 7`;
    await store.migrate();
    expect([await store.groups.exists(groupId), await store.groups.exists(otherGroupId)]).toEqual([true, false]);
  });

  it("two concurrent withGroupStream calls serialise: the second sees the first's head", async () => {
    const work = (n: number) =>
      store.withGroupStream(groupId, async (tx) => {
        const head = await tx.head();
        await new Promise((resolve) => setTimeout(resolve, 30));
        const [stored] = await tx.append([requested(n, visitId, T0)]);
        return { head, sequence: stored?.sequence };
      });
    const results = await Promise.all([work(1), work(2), work(3)]);
    expect(results.map((r) => r.head).sort()).toEqual([0, 1, 2]);
    expect(results.map((r) => r.sequence).sort()).toEqual([1, 2, 3]);
  });

  it("two groups taking one across-groups row at once: the second waits for the first's commit and sees its row", async () => {
    const holders = defineProjection({
      name: 'tag-holders',
      intent: 'Which group holds each tag, across every group.',
      acrossGroups: true,
      consumes: [VisitRequested],
      row: z.object({ tag: Tag, groupId: GroupId }),
      keyOf: (event) => event.payload.tag,
      apply: (current, event) => {
        if (current !== undefined && current.groupId !== event.groupId) throw new Error(`tag '${event.payload.tag}' is held by another group`);
        return { tag: event.payload.tag, groupId: event.groupId };
      },
    });
    const take = (group: GroupId, n: number) =>
      store.withGroupStream(group, async (tx) => {
        const { holder } = await tx.load(group, { holder: row(holders, 'poster-a') });
        if (holder !== undefined) return 'taken';
        await new Promise((resolve) => setTimeout(resolve, 30));
        await tx.project([holders], await tx.append([{ ...requested(n, visitId, T0), streamId: group, groupId: group }]));
        return 'took';
      });
    const outcomes = await Promise.all([take(groupId, 1), take(otherGroupId, 2)]);
    expect([...outcomes].sort()).toEqual(['taken', 'took']);
    expect((await store.projections.get(holders, groupId, 'poster-a'))?.groupId).toBe(outcomes[0] === 'took' ? groupId : otherGroupId);
  });

  it('a throw inside withGroupStream rolls back the append, the head, the records and the projection rows', async () => {
    await expect(
      store.withGroupStream(groupId, async (tx) => {
        const stored = await tx.append([requested(1, visitId, T0)]);
        await tx.writeRecords(groupId, [write(visitRecord, visitId, visitData())]);
        await tx.project(registry.projections(), stored);
        throw new Error('decider blew up');
      }),
    ).rejects.toThrow('decider blew up');
    expect(await count('events')).toBe(0);
    expect(await store.withGroupStream(groupId, (tx) => tx.head())).toBe(0);
    expect(await store.records.get(visitRecord, groupId, visitId)).toBeNull();
    expect(await store.projections.get(visits, groupId, visitId)).toBeUndefined();
  });

  it('project inside the transaction: several events of one commit fold in order into one row', async () => {
    await store.withGroupStream(groupId, async (tx) => {
      const stored = await tx.append([requested(1, visitId, T0), requested(2, visitId, T0)]);
      await tx.project(registry.projections(), stored);
    });
    expect(await store.projections.get(visits, groupId, visitId)).toEqual({ visitId, tag: 'poster-a', requests: 2 });
    expect(await store.projections.count(visits, groupId)).toBe(1);
    expect(await store.projections.list(visits, otherGroupId, { limit: 10 })).toEqual([]);
    expect(await store.projections.list(visits, groupId, { limit: 10, filter: { tag: 'poster-a' } })).toHaveLength(1);
    expect(await store.projections.list(visits, groupId, { limit: 10, filter: { tag: 'poster-b' } })).toEqual([]);
  });

  it('list pages rows in the order the projection declares: by key ascending, or newest first (descending) where `after` pages to older rows', async () => {
    const first = RecordId.parse(uuid7(9, 11));
    const second = RecordId.parse(uuid7(9, 12));
    const third = RecordId.parse(uuid7(9, 13));
    // Another definition, so rows of its own.
    // A built projection's staffReads are erased (AnyStaffReads); visits names none, so it is left behind.
    const { staffReads, ...visitsSpec } = visits;
    expect(staffReads).toBeUndefined();
    const newestFirst = defineProjection({ ...visitsSpec, order: 'descending' });
    await store.withGroupStream(groupId, async (tx) => {
      const stored = await tx.append([requested(1, first, T0), requested(2, second, T0), requested(3, third, T0)]);
      await tx.project([...registry.projections(), newestFirst], stored);
    });
    const ids = (rows: readonly { visitId: string }[]) => rows.map((r) => r.visitId);
    expect(ids(await store.projections.list(visits, groupId, { limit: 2 }))).toEqual([first, second]);
    expect(ids(await store.projections.list(visits, groupId, { limit: 2, after: second }))).toEqual([third]);

    expect(ids(await store.projections.list(newestFirst, groupId, { limit: 2 }))).toEqual([third, second]);
    expect(ids(await store.projections.list(newestFirst, groupId, { limit: 2, after: second }))).toEqual([first]);
    expect(ids(await store.projections.list(newestFirst, groupId, { limit: 2, after: first }))).toEqual([]);
  });

  it('eventsOfCommand answers the events an accepted command appended, for the idempotent replay', async () => {
    const commandId = uuid7(2, 7);
    await store.withGroupStream(groupId, (tx) => tx.append([requested(1, visitId, T0, commandId), requested(2, visitId, T0, commandId)]));
    const replay = await store.withGroupStream(groupId, (tx) => tx.eventsOfCommand(commandId));
    expect(replay.map((e) => e.sequence)).toEqual([1, 2]);
    expect(await store.withGroupStream(groupId, (tx) => tx.eventsOfCommand(uuid7(2, 8)))).toEqual([]);
  });

  it("a command's receipt answers same only for the issuer, kind and body it was kept with, keeps no body in the clear, and is swept by when it was kept", async () => {
    const commandId = uuid7(2, 9);
    const body = { phone: '+60123456789', tag: 'poster-a' };
    const receipt = (issuer: string, kind: string, sent: unknown) => store.withGroupStream(groupId, (tx) => tx.receiptOf(commandId, issuer, kind, sent));
    expect(await receipt('customer', 'request visit', body)).toBe('none');
    await store.withGroupStream(groupId, (tx) => tx.keepReceipt(commandId, 'customer', 'request visit', body));
    expect(await receipt('customer', 'request visit', { ...body })).toBe('same');
    expect(await receipt('customer', 'request visit', { tag: body.tag, phone: body.phone })).toBe('same');
    expect(await receipt('customer', 'request visit', { ...body, phone: '+60123450000' })).toBe('other');
    expect(await receipt('customer', 'admit guest', body)).toBe('other');
    expect(await receipt('staff 0192a1b2-0000-7000-8000-00000000f001', 'request visit', body)).toBe('none');
    expect(JSON.stringify(await sql.query('select * from command_receipts'))).not.toContain('123456789');
    expect(await store.receipts.sweep(T0 as Instant)).toBe(0);
    expect(await store.receipts.sweep('2026-10-20T01:00:00.000Z' as Instant)).toBe(1);
    expect(await receipt('customer', 'request visit', body)).toBe('none');
  });

  it('an event whose traits forbid a column (group-scoped with outlet id) is rejected at toRow', async () => {
    // The type already forbids it; the store must too, for an event that came through a cast or the wire.
    const stray = { ...requested(1, visitId, T0), outletId } as unknown as NewEvent;
    await expect(store.withGroupStream(groupId, (tx) => tx.append([stray]))).rejects.toThrow(/'visit requested' is group-scoped: it carries no outlet id/);
    const missing: Record<string, unknown> = { ...scanned(1) };
    delete missing['stationId'];
    await expect(store.ingest({ groupId, streamId: stream, senderClock: T0 as Instant, events: [missing as unknown as ReturnType<typeof scanned>] })).rejects.toThrow(
      /'item scanned' is station-raised: it carries a station id/,
    );
    const unknown = { ...requested(1, visitId, T0), kind: 'guest promoted' };
    await expect(store.withGroupStream(groupId, (tx) => tx.append([unknown]))).rejects.toThrow(/no feature defines the event kind 'guest promoted' v1/);
    const badPayload = { ...requested(1, visitId, T0), payload: { visitId } };
    await expect(store.withGroupStream(groupId, (tx) => tx.append([badPayload]))).rejects.toThrow(/payload of 'visit requested'/);
    expect(await count('events')).toBe(0);
  });

  it('migrate rebuilds from the log a projection that is new or whose definition changed, and leaves one that did not', async () => {
    await store.withGroupStream(groupId, (tx) => tx.append(Array.from({ length: 11 }, (_, i) => requested(i + 1, visitId, T0))));
    expect(await store.projections.get(visits, groupId, visitId)).toBeUndefined();
    await sql.query("update projection_builds set fingerprint = 'an older definition' where projection = $1", [visits.name]);
    await store.migrate();
    expect(await store.projections.get(visits, groupId, visitId)).toEqual({ visitId, tag: 'poster-a', requests: 11 });
    await sql.query("update projection_rows set row = jsonb_set(row, '{requests}', '99') where projection in (select stored from projection_stores where projection = $1 and state = 'built')", [visits.name]);
    await store.migrate();
    expect(await store.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 99 });
  });

  it.runIf(onPostgres)('a rebuild runs beside the live rows: a writer in flight is not blocked by it, and the event it commits late, at a lower position, is folded in at the swap', async () => {
    const other = postgresSql(process.env['TEST_PG_URL'] ?? '');
    const second = pgStore(other, { clock: () => now as Instant, identityKeySecret: SECRET, registry });
    let commit = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      commit = resolve;
    });
    try {
      const otherVisit = RecordId.parse(uuid7(9, 3));
      const inOther = (n: number): NewEvent => ({ ...requested(n, otherVisit, T0), streamId: otherGroupId, groupId: otherGroupId });
      await store.withGroupStream(groupId, (tx) => tx.append([requested(1, visitId, T0), requested(2, visitId, T0)]));
      // A writer opening the other group's stream appends and holds its transaction open: its event takes a position no page can see yet.
      let appended = (): void => undefined;
      const inFlight = new Promise<void>((resolve) => {
        appended = resolve;
      });
      const writer = second.withGroupStream(otherGroupId, async (tx) => {
        await tx.append([inOther(10)]);
        appended();
        await held;
      });
      await inFlight;
      await store.withGroupStream(groupId, (tx) => tx.append([requested(3, visitId, T0)]));
      await sql.query("update projection_builds set fingerprint = 'an older definition' where projection = $1", [visits.name]);
      const rebuilt = store.migrate();
      // The rebuild has folded what it can see beside the live rows, and waits at its swap for the writer.
      await vi.waitFor(async () => {
        expect(await inStores(visits.name, 'building')).toBeGreaterThan(0);
      });
      expect(await inStores(visits.name, 'building', `group_id = '${otherGroupId}'`)).toBe(0);
      commit();
      await writer;
      await rebuilt;
      expect(await store.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 3 });
      expect(await store.projections.get(visits, otherGroupId, otherVisit)).toMatchObject({ requests: 1 });
      expect(await count('projection_stores', `projection = '${visits.name}' and state = 'building'`)).toBe(0);
    } finally {
      commit();
      await other.end();
    }
  });

  it.runIf(onPostgres)('a swap waits for a decision in flight that read the builds as it took the group lock, so the write it commits after its loads is folded into the store the swap makes live', { timeout: 60_000 }, async () => {
    const other = postgresSql(process.env['TEST_PG_URL'] ?? '');
    const second = pgStore(other, { clock: () => now as Instant, identityKeySecret: SECRET, registry });
    let decide = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      decide = resolve;
    });
    try {
      await store.withGroupStream(groupId, async (tx) => tx.project([visits], await tx.append([requested(1, visitId, T0)])));
      let loaded = (): void => undefined;
      const inFlight = new Promise<void>((resolve) => {
        loaded = resolve;
      });
      // A decision has loaded under the group lock and has not written yet: no events lock holds the swap back.
      const writer = second.withGroupStream(groupId, async (tx) => {
        await tx.load(groupId, { visit: row(visits, visitId) });
        loaded();
        await held;
        await tx.project([visits], await tx.append([requested(2, visitId, T0)]));
      });
      await inFlight;
      const [live] = await sql.query<{ stored: string }>("select stored from projection_stores where projection = $1 and state = 'built'", [visits.name]);
      await sql.query("update projection_builds set fingerprint = 'an older definition' where projection = $1", [visits.name]);
      const rebuilt = store.migrate();
      // The rebuild has folded the log into a store of its own, and its swap waits for the decision.
      await vi.waitFor(async () => {
        expect(await count('projection_rows', `projection in (select stored from projection_stores where projection = '${visits.name}' and stored <> '${live?.stored ?? ''}')`)).toBe(1);
      }, { timeout: 30_000 });
      expect(await inStores(visits.name, 'building')).toBe(1);
      decide();
      await writer;
      await rebuilt;
      expect(await store.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 2 });
    } finally {
      decide();
      await other.end();
    }
  });

  it('a writer whose projection definition is not the recorded build leaves its events to the owner: queued, then folded in log order at the owner\'s next write of the group or its poll', async () => {
    const asRevision = (fingerprint: string) => sql.query('update projection_builds set fingerprint = $2 where projection = $1', [visits.name, fingerprint]);
    const [own] = await sql.query<{ fingerprint: string }>('select fingerprint from projection_builds where projection = $1', [visits.name]);
    const write = (n: number) => store.withGroupStream(groupId, async (tx) => tx.project([visits], await tx.append([requested(n, visitId, T0)])));
    await write(1);
    // A newer revision swapped its rebuild in: this one is now the old revision.
    await asRevision('a newer definition');
    await write(2);
    await write(3);
    expect(await store.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 1 });
    expect(await count('projection_backlog')).toBe(2);
    // This one owns the build again: its next write folds the backlog first, then its own event.
    await asRevision(own?.fingerprint ?? '');
    await write(4);
    expect(await store.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 4 });
    expect(await count('projection_backlog')).toBe(0);
    // A group with no write since is folded by the poll.
    await asRevision('a newer definition');
    await write(5);
    await asRevision(own?.fingerprint ?? '');
    await store.foldBacklog();
    expect(await store.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 5 });
    expect(await count('projection_backlog')).toBe(0);
  });

  it('the owner folds the backlog as it takes the group\'s lock, so a decider\'s load under the lock sees what the old revision wrote', async () => {
    const asRevision = (fingerprint: string) => sql.query('update projection_builds set fingerprint = $2 where projection = $1', [visits.name, fingerprint]);
    const [own] = await sql.query<{ fingerprint: string }>('select fingerprint from projection_builds where projection = $1', [visits.name]);
    const write = (n: number) => store.withGroupStream(groupId, async (tx) => tx.project([visits], await tx.append([requested(n, visitId, T0)])));
    await write(1);
    await asRevision('a newer definition');
    await write(2);
    await asRevision(own?.fingerprint ?? '');
    const loaded = await store.withGroupStream(groupId, (tx) => tx.load(groupId, { visit: row(visits, visitId) }));
    expect(loaded.visit).toMatchObject({ requests: 2 });
    expect(await count('projection_backlog')).toBe(0);
  });

  it('a command on a revision a newer one rebuilt a projection for, that loads that projection, is refused as retryable with nothing written; one loading none runs', async () => {
    await store.withGroupStream(groupId, async (tx) => tx.project([visits], await tx.append([requested(1, visitId, T0)])));
    await sql.query("update projection_builds set fingerprint = 'a newer definition' where projection = $1", [visits.name]);
    const decide = (load: (tx: GroupStreamTx) => Promise<unknown>) =>
      store.withGroupStream(groupId, async (tx) => {
        await load(tx);
        return tx.append([requested(2, visitId, T0)]);
      });
    await expect(decide((tx) => tx.load(groupId, { visit: row(visits, visitId) }))).rejects.toBeInstanceOf(ProjectionSuperseded);
    await expect(decide((tx) => tx.projections.list(visits, groupId, { limit: 10 }))).rejects.toBeInstanceOf(ProjectionSuperseded);
    // A refusal, which writes nothing, and a deferred command's load, outside the lock.
    await expect(store.withGroupStream(groupId, (tx) => tx.load(groupId, { visit: row(visits, visitId) }))).rejects.toBeInstanceOf(ProjectionSuperseded);
    await expect(store.read(groupId, { visit: row(visits, visitId) })).rejects.toBeInstanceOf(ProjectionSuperseded);
    expect(await count('events')).toBe(1);
    await decide((tx) => tx.load(groupId, { visit: recordEntry(visitRecord, visitId) }));
    expect(await count('events')).toBe(2);
    // A query outside a command still reads this revision's store.
    expect(await store.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 1 });
  });

  it('migrate builds the indexes a rebuild and the sweep need, outside its transaction, and builds again one a failed concurrent build left invalid', async () => {
    const indexes = () =>
      sql.query<{ name: string; valid: boolean }>(
        "select c.relname as name, i.indisvalid as valid from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname in ('events_position', 'projection_rows_projection') order by c.relname",
      );
    expect(await indexes()).toEqual([
      { name: 'events_position', valid: true },
      { name: 'projection_rows_projection', valid: true },
    ]);
    await sql.query("update pg_index set indisvalid = false where indexrelid in ('events_position'::regclass, 'projection_rows_projection'::regclass)");
    await pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry }).migrate();
    expect(await indexes()).toEqual([
      { name: 'events_position', valid: true },
      { name: 'projection_rows_projection', valid: true },
    ]);
  });

  it('an old revision writing during the rollout queues every event of the write for a projection the newer one changed or added: the owner folds it at its next write of the group and at its poll, an old instance starting later rebuilds nothing, and a migrate drops the builds of what it no longer declares but keeps their rows', async () => {
    const seen = z.object({ tag: Tag, seen: z.number().int() });
    const talliesBefore = defineProjection({ name: 'tallies', intent: 'Visits asked per tag.', consumes: [VisitRequested], row: seen, keyOf: (event) => event.payload.tag, apply: (current, event) => ({ tag: event.payload.tag, seen: (current?.seen ?? 0) + 1 }) });
    const talliesAfter = defineProjection({ name: 'tallies', intent: 'Visits asked and waves per tag.', consumes: [VisitRequested, Waved], row: seen, keyOf: (event) => event.payload.tag, apply: (current, event) => ({ tag: event.payload.tag, seen: (current?.seen ?? 0) + 1 }) });
    const waves = defineProjection({ name: 'waves', intent: 'Waves per tag.', consumes: [Waved], row: seen, keyOf: (event) => event.payload.tag, apply: (current, event) => ({ tag: event.payload.tag, seen: (current?.seen ?? 0) + 1 }) });
    const revision = (projections: readonly AnyProjection[], id?: string) =>
      pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry: { ...registry, projections: () => [...registry.projections(), ...projections] }, ...(id !== undefined && { revision: id }) });
    const old = revision([talliesBefore], 'old');
    const newer = revision([talliesAfter, waves], 'newer');
    const waved = (n: number): NewEvent => ({ ...requested(100 + n, visitId, T0), kind: 'waved', payload: { tag: 'poster-a' } });
    const writeAs = (writer: Store) => (n: number) => writer.withGroupStream(groupId, async (tx) => tx.project([...registry.projections(), talliesBefore], await tx.append([requested(n, visitId, T0), waved(n)])));
    const write = writeAs(old);
    const tally = async (projection: AnyProjection) => ((await newer.projections.get(projection, groupId, 'poster-a')) as { seen: number } | undefined)?.seen;
    await old.migrate();
    await write(1);
    expect(await old.projections.get(talliesBefore, groupId, 'poster-a')).toEqual({ tag: 'poster-a', seen: 1 });

    await newer.migrate();
    expect([await tally(talliesAfter), await tally(waves)]).toEqual([2, 1]);
    await write(2);
    expect([await tally(talliesAfter), await tally(waves)]).toEqual([2, 1]);
    // The owner's next write of the group folds the backlog first.
    await newer.withGroupStream(groupId, async (tx) => tx.project([...registry.projections(), talliesAfter, waves], await tx.append([waved(50)])));
    expect([await tally(talliesAfter), await tally(waves)]).toEqual([5, 3]);
    // A group with no write since is folded by the poll.
    await write(3);
    await newer.foldBacklog();
    expect([await tally(talliesAfter), await tally(waves)]).toEqual([7, 4]);
    expect(await newer.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 3 });

    // An instance of the old revision starting after the swap neither rebuilds its definition back nor drops the newer one's build.
    const oldAgain = revision([talliesBefore], 'old');
    await oldAgain.migrate();
    expect(await sql.query('select projection, fingerprint from projection_builds where projection in ($1, $2) order by projection', ['tallies', 'waves'])).toEqual([
      { projection: 'tallies', fingerprint: projectionFingerprint(talliesAfter) },
      { projection: 'waves', fingerprint: projectionFingerprint(waves) },
    ]);
    expect([await tally(talliesAfter), await tally(waves)]).toEqual([7, 4]);
    await writeAs(oldAgain)(4);
    await newer.foldBacklog();
    expect([await tally(talliesAfter), await tally(waves)]).toEqual([9, 5]);

    // A newer revision that declares neither drops their builds and backlog, not their rows: the old one sees no build, and folds its own onto them.
    await write(5);
    await revision([]).migrate();
    expect(await count('projection_builds', "projection in ('tallies', 'waves')")).toBe(0);
    expect(await count('projection_backlog')).toBe(0);
    expect(await count('projection_rows', "projection in (select stored from projection_stores where projection in ('tallies', 'waves'))")).toBe(3);
    // The old revision folds onto its own definition's store, as the swap left it.
    await write(6);
    expect(await old.projections.get(talliesBefore, groupId, 'poster-a')).toEqual({ tag: 'poster-a', seen: 2 });
  });

  it('purge deletes the kept-aside rows that copy a purged event or name a purged id, keeps the others, and leaves the table insert-only', async () => {
    const otherVisit = RecordId.parse(uuid7(9, 3));
    await store.withGroupStream(groupId, async (tx) => tx.project(registry.projections(), await tx.append([requested(1, visitId, T0), requested(2, otherVisit, T0)])));
    const keepAside = (group: string, sequence: number, eventId: string, body: unknown) =>
      sql.query(
        `insert into kept_aside_events (group_id, stream_id, sequence, event_id, why, body, sender_clock, received_at, login_hash)
          values ($1::uuid, 'u1@1', $2::bigint, $3::uuid, 'does not fit', $4::jsonb, $5::timestamptz, $5::timestamptz, repeat('a', 64))`,
        [group, sequence, eventId, JSON.stringify(body), T0],
      );
    await keepAside(groupId, 6, uuid7(8, 1), { kind: 'visit requested', payload: { memberId: visitId } });
    await keepAside(groupId, 7, uuid7(8, 2), { kind: 'visit requested', payload: { memberId: otherVisit } });
    await keepAside(otherGroupId, 6, uuid7(8, 3), { kind: 'visit requested', payload: { memberId: visitId } });

    await store.purge(groupId, (events) => ({ eventIds: events.filter((e) => JSON.stringify(e.payload).includes(visitId)).map((e) => e.eventId), ids: [visitId] }));
    expect((await sql.query<{ event_id: string }>(`select event_id::text as event_id from kept_aside_events order by event_id`)).map((row) => row.event_id)).toEqual([uuid7(8, 2), uuid7(8, 3)]);
    await expect(sql`delete from kept_aside_events`).rejects.toThrow(/insert-only/);
  });

  it('purge clears the backlog it refolds, and leaves a projection another revision owns to that one: no event is folded twice', async () => {
    const asRevision = (fingerprint: string) => sql.query('update projection_builds set fingerprint = $2 where projection = $1', [visits.name, fingerprint]);
    const [own] = await sql.query<{ fingerprint: string }>('select fingerprint from projection_builds where projection = $1', [visits.name]);
    const write = (n: number) => store.withGroupStream(groupId, async (tx) => tx.project([visits], await tx.append([requested(n, visitId, T0)])));
    const purgeGuest = () => store.purge(groupId, () => ({ eventIds: [], ids: [guestId] }));
    await write(1);
    await asRevision('a newer definition');
    await write(2);
    await asRevision(own?.fingerprint ?? '');
    await purgeGuest();
    await write(3);
    expect(await store.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 3 });

    // Purged by the old revision: the owner's rows are not rebuilt with the old definition, the kept events are queued for the owner.
    await asRevision('a newer definition');
    await purgeGuest();
    expect(await store.projections.get(visits, groupId, visitId)).toBeUndefined();
    await asRevision(own?.fingerprint ?? '');
    await store.foldBacklog();
    expect(await store.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 3 });
  });

  it.runIf(onPostgres)('purge waits for a rebuild in flight, so the rebuild\'s rows hold no purged event and lose no kept one', { timeout: 60_000 }, async () => {
    // Each kept event its own row, so the rebuild's pages are slow enough for the purge to start among them.
    await store.withGroupStream(groupId, (tx) => tx.append(Array.from({ length: 6000 }, (_, i) => requested(i + 1, i % 2 === 0 ? visitId : uuid7(10, i), T0))));
    await sql.query("update projection_builds set fingerprint = 'an older definition' where projection = $1", [visits.name]);
    const rebuilt = store.migrate();
    await vi.waitFor(async () => {
      expect(await inStores(visits.name, 'building')).toBeGreaterThan(0);
    }, { timeout: 30_000 });
    const purged = store.purge(groupId, (events) => ({ eventIds: events.filter((event) => JSON.stringify(event.payload).includes(visitId)).map((event) => event.eventId), ids: [] }));
    await rebuilt;
    expect((await purged).eventIds).toHaveLength(3000);
    expect(await store.projections.get(visits, groupId, visitId)).toBeUndefined();
    expect(await inStores(visits.name, 'built', `group_id = '${groupId}'`)).toBe(3000);
  });

  it.runIf(onPostgres)('a purge by a revision that does not declare a projection waits for the newer revision\'s rebuild of it, then queues the kept events for its owner', { timeout: 60_000 }, async () => {
    const perVisit = defineProjection({ name: 'per-visit', intent: 'Visits asked, per visit.', consumes: [VisitRequested], row: z.object({ visitId: RecordId, n: z.number().int() }), keyOf: (event) => event.payload.visitId, apply: (current, event) => ({ visitId: event.payload.visitId, n: (current?.n ?? 0) + 1 }) });
    const newer = pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry: { ...registry, projections: () => [...registry.projections(), perVisit] } });
    // Each kept event its own row, so the rebuild's pages are slow enough for the purge to start among them.
    await store.withGroupStream(groupId, (tx) => tx.append(Array.from({ length: 6000 }, (_, i) => requested(i + 1, i % 2 === 0 ? visitId : uuid7(10, i), T0))));
    const rebuilt = newer.migrate();
    await vi.waitFor(async () => {
      expect(await inStores(perVisit.name, 'building')).toBeGreaterThan(0);
    }, { timeout: 30_000 });
    const purged = store.purge(groupId, (events) => ({ eventIds: events.filter((event) => JSON.stringify(event.payload).includes(visitId)).map((event) => event.eventId), ids: [] }));
    await rebuilt;
    expect((await purged).eventIds).toHaveLength(3000);
    await newer.foldBacklog();
    expect(await newer.projections.get(perVisit, groupId, visitId)).toBeUndefined();
    expect(await inStores(perVisit.name, 'built', `group_id = '${groupId}'`)).toBe(3000);
  });

  it('data migration: rows from before projection_stores, under the projection\'s own name, become the built store of the build in force, and are read and written in place with no rebuild', async () => {
    await store.withGroupStream(groupId, async (tx) => tx.project([visits], await tx.append([requested(1, visitId, T0), requested(2, visitId, T0)])));
    // The database as the revision before this one left it: the rows under the plain name, no store recorded.
    await sql.query("update projection_rows set projection = s.projection from projection_stores s where s.stored = projection_rows.projection and s.state = 'built'");
    await sql.query('delete from projection_stores');
    await sql.query("update projection_rows set row = jsonb_set(row, '{requests}', '99') where projection = $1", [visits.name]);
    const upgraded = pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry });
    await upgraded.migrate();
    expect(await sql.query("select stored from projection_stores where projection = $1 and state = 'built'", [visits.name])).toEqual([{ stored: visits.name }]);
    expect(await upgraded.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 99 });
    await upgraded.withGroupStream(groupId, async (tx) => tx.project([visits], await tx.append([requested(3, visitId, T0)])));
    expect(await upgraded.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 100 });
    expect(await count('projection_rows', `projection = '${visits.name}'`)).toBe(1);
  });

  it("the deploy that first adds projection_stores refuses to start, before any migration, when it changes a definition: the revision before it still writes under the plain name, where a rebuild would not see", async () => {
    await store.withGroupStream(groupId, async (tx) => tx.project([visits], await tx.append([requested(1, visitId, T0)])));
    // The database as the revision before projection_stores left it.
    await sql.query("update projection_rows set projection = s.projection from projection_stores s where s.stored = projection_rows.projection and s.state = 'built'");
    await sql.exec('drop table projection_stores; drop sequence projection_store_ids; drop table projection_backlog; drop table cloud_revisions;');
    await sql.query('delete from schema_migrations where version = 10');
    const fingerprint = projectionFingerprint(visits);
    await sql.query("update projection_builds set fingerprint = 'an older definition' where projection = $1", [visits.name]);
    const upgraded = pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry });
    await expect(upgraded.migrate()).rejects.toThrow(/adds projection_stores \(migration 10\) and changes visits/);
    expect(await count('schema_migrations', 'version = 10')).toBe(0);
    expect(await sql.query("select to_regclass('projection_stores') as t")).toEqual([{ t: null }]);
    // Deployed with no projection change, it migrates and reads the rows in place.
    await sql.query('update projection_builds set fingerprint = $2 where projection = $1', [visits.name, fingerprint]);
    await upgraded.migrate();
    expect(await upgraded.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 1 });
    expect(await sql.query("select stored from projection_stores where projection = $1 and state = 'built'", [visits.name])).toEqual([{ stored: visits.name }]);
  });

  it('the swap moves no row: the rebuild\'s store becomes the built one and the one it replaces is retired, left whole until the sweep deletes it', async () => {
    await store.withGroupStream(groupId, async (tx) => tx.project([visits], await tx.append([requested(1, visitId, T0)])));
    const [before] = await sql.query<{ stored: string }>("select stored from projection_stores where projection = $1 and state = 'built'", [visits.name]);
    await sql.query("update projection_builds set fingerprint = 'an older definition' where projection = $1", [visits.name]);
    await store.migrate();
    const [after] = await sql.query<{ stored: string }>("select stored from projection_stores where projection = $1 and state = 'built'", [visits.name]);
    expect(after?.stored).not.toBe(before?.stored);
    expect(await sql.query('select state from projection_stores where stored = $1', [before?.stored ?? ''])).toEqual([{ state: 'retired' }]);
    expect(await count('projection_rows', `projection = '${before?.stored ?? ''}'`)).toBe(1);
    expect(await store.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 1 });
    await store.sweepStores();
    expect(await count('projection_stores', `stored = '${before?.stored ?? ''}'`)).toBe(0);
    expect(await count('projection_rows', `projection = '${before?.stored ?? ''}'`)).toBe(0);
    expect(await store.projections.get(visits, groupId, visitId)).toMatchObject({ requests: 1 });
  });

  it('the sweep keeps a replaced definition\'s store while a revision seen in the last 10 minutes reads it, and deletes it, in batches, once none is', { timeout: 60_000 }, async () => {
    const tagged = z.object({ tag: Tag, seen: z.number().int() });
    const keyOf = (event: { payload: { tag: string; visitId: string } }) => `${event.payload.tag}-${event.payload.visitId}`;
    const before = defineProjection({ name: 'by-tag', intent: 'Visits per tag and visit.', consumes: [VisitRequested], row: tagged, keyOf, apply: (current, event) => ({ tag: event.payload.tag, seen: (current?.seen ?? 0) + 1 }) });
    const after = defineProjection({ name: 'by-tag', intent: 'Visits per tag and visit, counted twice.', consumes: [VisitRequested], row: tagged, keyOf, apply: (current, event) => ({ tag: event.payload.tag, seen: (current?.seen ?? 0) + 2 }) });
    const revision = (projection: AnyProjection, id: string) =>
      pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry: { ...registry, projections: () => [...registry.projections(), projection] }, revision: id });
    const old = revision(before, 'old');
    await old.migrate();
    // More rows than one sweep batch.
    await old.withGroupStream(groupId, async (tx) => tx.project([before], await tx.append(Array.from({ length: 6_000 }, (_, i) => requested(i + 1, uuid7(11, i), T0)))));
    const newer = revision(after, 'newer');
    await newer.migrate();
    const oldStore = `projection = (select stored from projection_stores where projection = 'by-tag' and fingerprint = '${projectionFingerprint(before)}')`;
    expect(await count('projection_rows', oldStore)).toBe(6_000);
    // The old revision is still serving: its definition's store stays.
    await newer.sweepStores();
    expect(await count('projection_rows', oldStore)).toBe(6_000);
    expect(await old.projections.get(before, groupId, `poster-a-${uuid7(11, 0)}`)).toMatchObject({ seen: 1 });
    expect(await newer.projections.get(after, groupId, `poster-a-${uuid7(11, 0)}`)).toMatchObject({ seen: 2 });
    // Unseen for longer than the window: the sweep deletes it a batch at a time, the store record last; the build in force is never touched.
    await sql.query("update cloud_revisions set last_seen = now() - interval '11 minutes' where revision = 'old'");
    await newer.sweepStores();
    expect(await count('projection_rows', oldStore)).toBe(0);
    expect(await count('projection_stores', `projection = 'by-tag' and fingerprint = '${projectionFingerprint(before)}'`)).toBe(0);
    expect(await inStores('by-tag', 'built')).toBe(6_000);
    expect(await newer.projections.get(after, groupId, `poster-a-${uuid7(11, 0)}`)).toMatchObject({ seen: 2 });
  });

  it('a projection the newer revision no longer declares stays with the old revision while it serves: it writes and reads its own store, and the sweep deletes that store only once the old revision is unseen past the window', async () => {
    const tagged = z.object({ tag: Tag, seen: z.number().int() });
    const dropped = defineProjection({ name: 'dropped', intent: 'Visits per tag, which the newer revision drops.', consumes: [VisitRequested], row: tagged, keyOf: (event) => event.payload.tag, apply: (current, event) => ({ tag: event.payload.tag, seen: (current?.seen ?? 0) + 1 }) });
    const old = pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry: { ...registry, projections: () => [...registry.projections(), dropped] }, revision: 'old' });
    await old.migrate();
    const write = (n: number) => old.withGroupStream(groupId, async (tx) => tx.project([...registry.projections(), dropped], await tx.append([requested(n, visitId, T0)])));
    await write(1);
    const newer = pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry, revision: 'newer' });
    await newer.migrate();
    expect(await count('projection_builds', "projection = 'dropped'")).toBe(0);
    // No refusal and no backlog: the old revision owns what no build claims, and folds its own writes.
    await write(2);
    expect(await count('projection_backlog')).toBe(0);
    expect(await old.projections.get(dropped, groupId, 'poster-a')).toEqual({ tag: 'poster-a', seen: 2 });
    await newer.sweepStores();
    expect(await inStores('dropped', 'built')).toBe(1);
    await sql.query("update cloud_revisions set last_seen = now() - interval '11 minutes' where revision = 'old'");
    await newer.sweepStores();
    expect(await count('projection_stores', "projection = 'dropped'")).toBe(0);
    expect(await inStores('dropped', 'built')).toBe(0);
  });

  it('a revision keeps its first place when it restarts: an older one started again is still superseded, and rebuilds nothing', async () => {
    const as = (id: string) => pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry, revision: id });
    await as('r1').migrate();
    await as('r2').migrate();
    await sql.query("update projection_builds set fingerprint = 'the newer definition' where projection = $1", [visits.name]);
    const restarted = as('r1');
    await restarted.migrate();
    expect(await restarted.revisions()).toEqual({ mine: 'r1', newest: 'r2' });
    expect(await sql.query('select fingerprint from projection_builds where projection = $1', [visits.name])).toEqual([{ fingerprint: 'the newer definition' }]);
  });

  it.runIf(onPostgres)('a rebuild whose lock connection drops stops before its next page commits and swaps nothing in; the next migrate rebuilds it whole', { timeout: 60_000 }, async () => {
    await store.withGroupStream(groupId, (tx) => tx.append(Array.from({ length: 6000 }, (_, i) => requested(i + 1, uuid7(10, i), T0))));
    await sql.query("update projection_builds set fingerprint = 'an older definition' where projection = $1", [visits.name]);
    const rebuilt = store.migrate();
    await vi.waitFor(async () => {
      expect(await inStores(visits.name, 'building')).toBeGreaterThan(0);
    }, { timeout: 30_000 });
    await sql.query("select pg_terminate_backend(pid) from pg_locks where locktype = 'advisory' and granted and pid <> pg_backend_pid()");
    await expect(rebuilt).rejects.toBeInstanceOf(LockLost);
    expect(await inStores(visits.name, 'built')).toBe(0);
    expect(await sql.query('select fingerprint from projection_builds where projection = $1', [visits.name])).toEqual([{ fingerprint: 'an older definition' }]);
    await store.migrate();
    expect(await inStores(visits.name, 'built')).toBe(6000);
    expect(await count('projection_stores', `projection = '${visits.name}' and state = 'building'`)).toBe(0);
  });

  it('readGroup and readStream read past the ninth event in number order, not as text: 10 comes after 9, and a page cursor skips nothing', async () => {
    await store.withGroupStream(groupId, (tx) => tx.append(Array.from({ length: 12 }, (_, i) => requested(i + 1, visitId, T0))));
    const pages: number[] = [];
    for (let cursor = GROUP_CURSOR_START; ; ) {
      const page = await store.readGroup(groupId, cursor, 5);
      if (page.events.length === 0) break;
      pages.push(...page.events.map((e) => e.sequence));
      cursor = page.next;
    }
    expect(pages).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect((await store.readStream(groupId, 0, 12)).map((e) => e.sequence)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it('readGroup pages the group in commit order across streams; a process cursor round-trips', async () => {
    await store.withGroupStream(groupId, (tx) => tx.append([requested(1, visitId, T0)]));
    await store.ingest({ groupId, streamId: stream, senderClock: T0 as Instant, events: [scanned(1), scanned(2)] });
    await store.withGroupStream(groupId, (tx) => tx.append([requested(2, visitId, T0)]));
    await store.withGroupStream(otherGroupId, (tx) => tx.append([{ ...requested(3, visitId, T0), streamId: otherGroupId, groupId: otherGroupId }]));

    const first = await store.readGroup(groupId, GROUP_CURSOR_START, 2);
    expect(first.events.map((e) => [e.streamId, e.sequence])).toEqual([
      [groupId, 1],
      [stream, 1],
    ]);
    const second = await store.readGroup(groupId, first.next, 10);
    expect(second.events.map((e) => [e.streamId, e.sequence])).toEqual([
      [stream, 2],
      [groupId, 2],
    ]);
    const end = await store.readGroup(groupId, second.next, 10);
    expect(end).toEqual({ events: [], next: second.next });

    expect(await store.processCursors.get(groupId, 'answer-bell')).toBe(GROUP_CURSOR_START);
    await store.processCursors.set(groupId, 'answer-bell', first.next);
    expect(await store.processCursors.get(groupId, 'answer-bell')).toBe(first.next);
    expect([...(await store.groupsWithEvents())].sort()).toEqual([groupId, otherGroupId].sort());
  });

  describe('ingest (ADR 0012 D4)', () => {
    const batch = (events: ReturnType<typeof scanned>[], senderClock = T0) => ({ groupId, streamId: stream, senderClock: senderClock as Instant, events });

    it('ingest inserts new ids, ignores known ids, returns the highest contiguous cursor', async () => {
      expect(await store.ingest(batch([scanned(1), scanned(2)]))).toEqual({ outcome: 'accepted', cursor: 2, serverClock: T0 });
      expect(await store.ingest(batch([scanned(2), scanned(3)]))).toEqual({ outcome: 'accepted', cursor: 3, serverClock: T0 });
      expect((await store.readStream(stream, 0, 10)).map((e) => e.sequence)).toEqual([1, 2, 3]);
      expect(await store.ingest(batch([]))).toEqual({ outcome: 'accepted', cursor: 3, serverClock: T0 });
    });

    it('ingest of a batch starting after cursor+1 inserts nothing and answers gap with the cursor', async () => {
      await store.ingest(batch([scanned(1)]));
      expect(await store.ingest(batch([scanned(3), scanned(4)]))).toEqual({ outcome: 'gap', cursor: 1, serverClock: T0 });
      expect(await count('events')).toBe(1);
    });

    it('a gap inside a batch: the contiguous part is inserted, the rest is held, and the answer is gap with the new cursor', async () => {
      expect(await store.ingest(batch([scanned(1), scanned(2), scanned(4)]))).toEqual({ outcome: 'gap', cursor: 2, serverClock: T0 });
      expect((await store.readStream(stream, 0, 10)).map((e) => e.sequence)).toEqual([1, 2]);
    });

    it('ingest of a duplicated and reordered batch sequence yields the same stream as the in-order upload (offline rule 6)', async () => {
      const uploads = [[scanned(2, 200), scanned(1, 100)], [scanned(4, 400)], [scanned(1, 100), scanned(3, 300)], [scanned(3, 300), scanned(2, 200)], [scanned(4, 400), scanned(5, 500)]];
      for (const upload of uploads) await store.ingest(batch(upload));
      const reordered = await store.readStream(stream, 0, 10);
      expect(reordered.map((e) => [e.sequence, e.payload])).toEqual([1, 2, 3, 4, 5].map((n) => [n, { grams: n * 100 }]));
      expect(await store.projections.get(scans, groupId, stationId)).toEqual({ items: 5, grams: 1500 });
    });

    it('the same event id at another sequence, or an event of another stream, is refused whole', async () => {
      await store.ingest(batch([scanned(1)]));
      await expect(store.ingest(batch([{ ...scanned(2), eventId: scanned(1).eventId }]))).rejects.toThrow();
      await expect(store.ingest(batch([{ ...scanned(2), streamId: stationStream(StationId.parse('u2'), FIRST_SERIES) }]))).rejects.toThrow(/belongs to stream u2@1/);
      expect(await count('events')).toBe(1);
    });

    it('another id at a held sequence is a clash: answered with where, booking nothing of its batch, the events before it repeats', async () => {
      await store.ingest(batch([scanned(1), scanned(2)]));
      expect(await store.ingest(batch([scanned(1), { ...scanned(2), eventId: scanned(9).eventId }, scanned(3)]))).toEqual({ outcome: 'conflict', at: 2, cursor: 2, serverClock: T0 });
      expect(await count('events')).toBe(2);
      expect((await store.stationStream(groupId, stream, [scanned(1), scanned(2), { ...scanned(2), eventId: scanned(9).eventId }])).booked).toEqual(new Set([scanned(1).eventId, scanned(2).eventId]));
    });

    it('keeps bodies aside once each, moves the cursor past them only from within the run, and lands the next events after them; a resend of a kept event is a repeat, another at its place a clash', async () => {
      await store.ingest(batch([scanned(1)]));
      const kept = { groupId, streamId: stream, why: 'does not fit' as const, events: [scanned(2), scanned(3)], senderClock: T0 as Instant, loginHash: 'a'.repeat(64) };
      expect(await store.keepAside({ ...kept, cursorTo: Sequence.parse(3) })).toBe(3);
      expect(await store.keepAside({ ...kept, cursorTo: Sequence.parse(3) })).toBe(3);
      expect(await count('kept_aside_events')).toBe(2);
      expect(await count('events')).toBe(1);
      // A run that starts past the cursor leaves it; one with no cursor to move to leaves it too.
      expect(await store.keepAside({ ...kept, events: [scanned(6)], cursorTo: Sequence.parse(6) })).toBe(3);
      expect(await store.keepAside({ ...kept, why: 'sequence conflict', events: [scanned(7)] })).toBe(3);
      expect(await store.ingest(batch([scanned(2), scanned(3), scanned(4)]))).toEqual({ outcome: 'accepted', cursor: 4, serverClock: T0 });
      expect((await store.readStream(stream, 0, 10)).map((e) => e.sequence)).toEqual([1, 4]);
      expect(await store.ingest(batch([{ ...scanned(3), eventId: scanned(8).eventId }]))).toEqual({ outcome: 'conflict', at: 3, cursor: 4, serverClock: T0 });
      const [row] = await sql<{ why: string; body: { sequence: number } }>`select why, body from kept_aside_events where group_id = ${groupId}::uuid and stream_id = ${stream} and sequence = 2`;
      expect(row).toMatchObject({ why: 'does not fit', body: { sequence: 2 } });
    });

    it('a clash kept aside at a sequence a misfit passed stays a clash when it is sent again', async () => {
      await store.ingest(batch([scanned(1), scanned(2)]));
      const kept = { groupId, streamId: stream, senderClock: T0 as Instant, loginHash: 'a'.repeat(64) };
      expect(await store.keepAside({ ...kept, why: 'does not fit', events: [scanned(3)], cursorTo: Sequence.parse(3) })).toBe(3);
      const copied = [{ ...scanned(3), eventId: scanned(8).eventId }, { ...scanned(4), eventId: scanned(9).eventId }];
      expect(await store.ingest(batch(copied))).toEqual({ outcome: 'conflict', at: 3, cursor: 3, serverClock: T0 });
      expect(await store.keepAside({ ...kept, why: 'sequence conflict', events: copied })).toBe(3);
      expect(await store.ingest(batch(copied))).toEqual({ outcome: 'conflict', at: 3, cursor: 3, serverClock: T0 });
      expect((await store.readStream(stream, 0, 10)).map((e) => e.sequence)).toEqual([1, 2]);
    });

    it("keeps a station event's trading stamp with it, booked or kept aside", async () => {
      const stamped = { ...scanned(1), trading: { mode: 'test', epoch: 1 } } as ReturnType<typeof scanned>;
      await store.ingest(batch([stamped]));
      expect((await store.readStream(stream, 0, 1))[0]).toMatchObject({ trading: { mode: 'test', epoch: 1 } });
      await store.keepAside({ groupId, streamId: stream, why: 'does not fit', events: [{ ...scanned(2), trading: { mode: 'live' } } as ReturnType<typeof scanned>], senderClock: T0 as Instant, loginHash: 'b'.repeat(64) });
      const [row] = await sql<{ trading: unknown }>`select trading from kept_aside_events where group_id = ${groupId}::uuid and sequence = 2`;
      expect(row?.trading).toEqual({ mode: 'live' });
    });

    it("a test outlet's sale is booked but never folded into a projection that reads live trading (RATIONALE 3.4)", async () => {
      await store.ingest(batch([{ ...scanned(1, 100), trading: { mode: 'live' } } as ReturnType<typeof scanned>, { ...scanned(2, 200), trading: { mode: 'test', epoch: 1 } } as ReturnType<typeof scanned>, scanned(3, 300)]));
      expect(await count('events')).toBe(3);
      // `scans` reads live trading: the live sale and the unstamped one count, the test sale does not.
      expect(await store.projections.get(scans, groupId, stationId)).toEqual({ items: 2, grams: 400 });
    });

    it("an outlet event stored with no stamp, as the cloud stored its own before it stamped them, takes its outlet's mode: a live projection skips a test outlet's, as it is folded and on rebuild", async () => {
      await store.withGroupStream(groupId, async (tx) => tx.project(registry.projections(), await tx.append([outletSet('test')])));
      const elsewhere = OutletId.parse(uuid7(6, 9));
      await store.ingest(batch([scanned(1, 100), { ...scanned(2, 200), outletId: elsewhere } as ReturnType<typeof scanned>]));
      expect(await store.projections.get(scans, groupId, stationId)).toEqual({ items: 1, grams: 200 });
      await sql.query("update projection_builds set fingerprint = 'an older definition' where projection = $1", [scans.name]);
      await store.migrate();
      expect(await store.projections.get(scans, groupId, stationId)).toEqual({ items: 1, grams: 200 });
    });

    it("a projection that folds outlet events is rebuilt once the outlet trading rule changes, so rows folded before it drop a test outlet's unstamped events; one that folds none keeps its fingerprint", async () => {
      const beforeTheRule = (projection: AnyProjection) =>
        createHash('sha256')
          .update(JSON.stringify([projection.name, projection.order, projection.consumes.map((kind) => `${kind.kind}@${String(kind.kindVersion)}`), projection.keyOf.toString(), projection.apply.toString()]))
          .digest('hex');
      expect(projectionFingerprint(visits)).toBe(beforeTheRule(visits));
      await store.ingest(batch([scanned(1, 100), scanned(2, 200)]));
      await store.withGroupStream(groupId, async (tx) => tx.project(registry.projections(), await tx.append([outletSet('test')])));
      expect(await store.projections.get(scans, groupId, stationId)).toEqual({ items: 2, grams: 300 });
      await sql.query('update projection_builds set fingerprint = $2 where projection = $1', [scans.name, beforeTheRule(scans)]);
      await store.migrate();
      expect(await store.projections.get(scans, groupId, stationId)).toBeUndefined();
    });

    it("a purge refolds a test outlet's unstamped events as the test outlet's, though the outlet is set in the same page: a live projection keeps them out", async () => {
      await store.withGroupStream(groupId, async (tx) => tx.project(registry.projections(), await tx.append([outletSet('test')])));
      const elsewhere = OutletId.parse(uuid7(6, 9));
      await store.ingest(batch([scanned(1, 100), { ...scanned(2, 200), outletId: elsewhere } as ReturnType<typeof scanned>]));
      await store.withGroupStream(groupId, async (tx) => tx.project(registry.projections(), await tx.append([requested(1, visitId, T0)])));
      expect(await store.projections.get(scans, groupId, stationId)).toEqual({ items: 1, grams: 200 });
      await store.purge(groupId, (events) => ({ eventIds: events.filter((event) => JSON.stringify(event.payload).includes(visitId)).map((event) => event.eventId), ids: [visitId] }));
      expect(await store.projections.get(scans, groupId, stationId)).toEqual({ items: 1, grams: 200 });
    });

    it('a batch of one group holding an event that names another group is refused whole: no event and no cursor is written', async () => {
      await expect(store.ingest(batch([scanned(1), { ...scanned(2), groupId: otherGroupId }]))).rejects.toThrow(new RegExp(`names group ${otherGroupId}, not the uploading station's ${groupId}`));
      expect(await count('events')).toBe(0);
      expect(await count('ingest_cursors')).toBe(0);
    });

    it('ingest sets recorded_time from the server clock and records the clock offset on the cursor row', async () => {
      now = '2026-10-19T01:00:05.000Z';
      await store.ingest(batch([scanned(1, 100, '2026-10-19T08:59:59+08:00')], '2026-10-19T01:00:02.500Z'));
      const [stored] = await store.readStream(stream, 0, 1);
      expect(stored).toMatchObject({ eventTime: '2026-10-19T00:59:59.000Z', recordedTime: now, sequence: Sequence.parse(1) });
      const [cursorRow] = await sql<{ cursor: string; offset: string; last: string }>`
        select cursor::text as cursor, clock_offset_ms::text as offset, to_char(last_upload_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as last
        from ingest_cursors where group_id = ${groupId}::uuid and stream_id = ${stream}`;
      expect(cursorRow).toEqual({ cursor: '1', offset: '2500', last: now });
    });
  });

  it('under the group lock a decision loads its state in one statement, appends its events in one insert, and folds them in one read and one write, however many entries, events and rows', async () => {
    const sent: string[] = [];
    const counted = (q: Sql): Sql =>
      new Proxy(q, {
        apply: (target, self, args: unknown[]) => {
          sent.push('tagged');
          return Reflect.apply(target, self, args) as unknown;
        },
        get: (target, property, receiver) => {
          if (property === 'query') return async (text: string, values?: readonly SqlValue[]) => (sent.push(text), target.query(text, values));
          if (property === 'begin') return async (work: (tx: Sql) => Promise<unknown>) => target.begin(async (tx) => work(counted(tx)));
          const value: unknown = Reflect.get(target, property, receiver);
          return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
        },
      });
    const watched = pgStore(counted(sql), { clock: () => now as Instant, identityKeySecret: SECRET, registry });
    const statements = async <T>(work: () => Promise<T>): Promise<{ result: T; statements: number }> => {
      const before = sent.length;
      const result = await work();
      return { result, statements: sent.length - before };
    };
    const others = [uuid7(9, 3), uuid7(9, 4)].map((id) => RecordId.parse(id));
    // The first write of a definition in a process makes its built store: once, so outside the counts.
    await watched.withGroupStream(groupId, async (tx) => {
      await tx.writeRecords(groupId, [write(visitRecord, visitId, visitData())]);
      await tx.project([visits], await tx.append([requested(1, visitId, T0)]));
    });
    await watched.withGroupStream(groupId, async (tx) => {
      const loaded = await statements(async () =>
        tx.load(groupId, { byPhone: recordByIdentity(visitRecord, { phone }), byId: recordEntry(visitRecord, visitId), holder: identityHolder(visitRecord, { phone }), visit: row(visits, visitId), guest: row(guests, guestId) }),
      );
      expect(loaded).toEqual({ result: { byPhone: { id: visitId, data: visitData() }, byId: visitData(), holder: { id: visitId, erased: false }, visit: { visitId, tag: 'poster-a', requests: 1 }, guest: undefined }, statements: 1 });
      const appended = await statements(async () => tx.append([requested(2, visitId, T0), requested(3, others[0] ?? visitId, T0), requested(4, others[1] ?? visitId, T0), requested(5, visitId, T0)]));
      expect(appended.result.map((event) => event.sequence)).toEqual([2, 3, 4, 5]);
      expect(appended.statements).toBe(2);
      expect(await statements(async () => tx.project([visits], appended.result))).toEqual({ result: undefined, statements: 2 });
    });
    expect((await store.projections.list(visits, groupId, { limit: 10 })).map((visit) => [visit.visitId, visit.requests]).sort()).toEqual(
      [[visitId, 3], [others[0], 1], [others[1], 1]].sort(),
    );
  });

  it('a load of more entries than one select list holds (1,664) reads every kind as one of a few would: held, missing, and nothing of another group', async () => {
    const held = Array.from({ length: 450 }, (_, n) => ({ id: RecordId.parse(uuid7(11, n)), phone: Phone.parse(`+6012345${String(n).padStart(4, '0')}`) }));
    const theirsOnly = { id: RecordId.parse(uuid7(12, 1)), phone: Phone.parse('+60123459999') };
    await store.withGroupStream(groupId, async (tx) => {
      await tx.writeRecords(groupId, held.map(({ id, phone: heldPhone }) => write(visitRecord, id, visitData({ phone: heldPhone }))));
      await tx.project([visits], await tx.append(held.map(({ id }, n) => requested(100 + n, id, T0))));
    });
    await store.withGroupStream(otherGroupId, async (tx) => {
      await tx.writeRecords(otherGroupId, [write(visitRecord, theirsOnly.id, visitData({ phone: theirsOnly.phone }))]);
      await tx.project([visits], await tx.append([{ ...requested(99, theirsOnly.id, T0), streamId: otherGroupId, groupId: otherGroupId }]));
    });
    const spec = Object.fromEntries<StateEntry>([
      ...[...held, theirsOnly].flatMap(({ id, phone: heldPhone }): [string, StateEntry][] => [
        [`row ${id}`, row(visits, id)],
        [`record ${id}`, recordEntry(visitRecord, id)],
        [`by phone ${id}`, recordByIdentity(visitRecord, { phone: heldPhone })],
        [`holder ${id}`, identityHolder(visitRecord, { phone: heldPhone })],
      ]),
      ['newest two', recordsMatching(visitRecord, [{ path: ['tag'], is: 'poster-a' }], { limit: 2 })],
      ['none', recordsMatching(visitRecord, [{ path: ['tag'], is: 'poster-b' }], { limit: 2 })],
    ]);
    expect(Object.keys(spec)).toHaveLength(1_806);
    const loaded = await store.withGroupStream(groupId, async (tx) => tx.load(groupId, spec));
    const newest = held.map(({ id }) => id).sort().reverse();
    expect(loaded).toEqual({
      ...Object.fromEntries(
        held.flatMap(({ id, phone: heldPhone }) => [
          [`row ${id}`, { visitId: id, tag: 'poster-a', requests: 1 }],
          [`record ${id}`, visitData({ phone: heldPhone })],
          [`by phone ${id}`, { id, data: visitData({ phone: heldPhone }) }],
          [`holder ${id}`, { id, erased: false }],
        ]),
      ),
      ...Object.fromEntries(['row', 'record', 'by phone', 'holder'].map((kind) => [`${kind} ${theirsOnly.id}`, undefined])),
      'newest two': { ids: newest.slice(0, 2), count: held.length },
      none: { ids: [], count: 0 },
    });
    expect(Object.keys(loaded)).toEqual(Object.keys(spec));
  });

  it('a projection key with a lone surrogate, which no stored row can hold, loads undefined beside the keys that are held, across groups too', async () => {
    const tagCounts = defineProjection({
      name: 'tag-counts',
      intent: 'Visits per tag, across every group.',
      acrossGroups: true,
      consumes: [VisitRequested],
      row: z.object({ tag: Tag, visits: z.number().int() }),
      keyOf: (event) => event.payload.tag,
      apply: (current, event) => ({ tag: event.payload.tag, visits: (current?.visits ?? 0) + 1 }),
    });
    const wide = pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry: { ...registry, projections: () => [...registry.projections(), tagCounts] } });
    await wide.withGroupStream(groupId, async (tx) => tx.project(registry.projections().concat(tagCounts), await tx.append([requested(1, visitId, T0)])));
    const loaded = await wide.withGroupStream(groupId, async (tx) =>
      tx.load(groupId, { lone: row(visits, '\ud800'), loneAcross: row(tagCounts, 'poster-a\udfff'), held: row(visits, visitId), heldAcross: row(tagCounts, 'poster-a') }),
    );
    expect(loaded).toEqual({ lone: undefined, loneAcross: undefined, held: { visitId, tag: 'poster-a', requests: 1 }, heldAcross: { tag: 'poster-a', visits: 1 } });
  });

  it('bearer codes: a minted code is indexed by the append of its event and found again, on this driver too', async () => {
    const coded = pgStore(sql, { clock: () => now as Instant, identityKeySecret: SECRET, registry: withCloakroom, codeKeys: { mintWith: 1, keys: new Map([[1, new TextEncoder().encode('store contract bearer code key, test data')]]) } });
    const { keyId, codes } = await coded.codes.mint(groupId, 1200);
    const batchId = uuid7(7, 1);
    const event = { ...requested(1, batchId, now), kind: 'tickets printed', payload: { batchId, count: codes.length, keyId, tickets: codes.map((minted, at) => ({ serial: at + 1, codeKey: minted.codeKey })) } };
    await coded.withGroupStream(groupId, async (tx) => {
      await tx.append([event]);
    });
    expect(await coded.codes.resolve(groupId, codes[0]?.code ?? '')).toEqual({ batchId, serial: 1 });
    expect(await coded.codes.resolve(groupId, codes[1199]?.code ?? '')).toEqual({ batchId, serial: 1200 });
    expect(await coded.codes.resolve(otherGroupId, codes[0]?.code ?? '')).toBeNull();
    expect(await coded.codes.resolve(groupId, '0000000000')).toBeNull();
    await sql.query('delete from code_index');
    expect(await coded.codes.reindex()).toBe(1200);
    expect(await coded.codes.resolve(groupId, codes[600]?.code ?? '')).toEqual({ batchId, serial: 601 });
  });

  describe('records', () => {
    it('load resolves record-by-identity through the HMAC identity key; record_identities holds no plaintext phone', async () => {
      await store.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [write(visitRecord, visitId, visitData())]));
      const state = await store.withGroupStream(groupId, (tx) =>
        tx.load(groupId, {
          byPhone: recordByIdentity(visitRecord, { phone }),
          byId: recordEntry(visitRecord, visitId),
          stranger: recordByIdentity(visitRecord, { phone: Phone.parse('+60198765432') }),
          guest: row(guests, guestId),
        }),
      );
      expect(state.byPhone).toEqual({ id: visitId, data: visitData() });
      expect(state.byId).toEqual(visitData());
      expect(state.stranger).toBeUndefined();
      expect(state.guest).toBeUndefined();
      expect(await store.withGroupStream(otherGroupId, (tx) => tx.load(otherGroupId, { c: recordByIdentity(visitRecord, { phone }) }))).toEqual({ c: undefined });

      const identities = await sql<{ key: string; dump: string }>`select encode(identity_key, 'hex') as key, row_to_json(record_identities)::text as dump from record_identities`;
      expect(identities).toHaveLength(1);
      expect(identities[0]?.key).toBe(toHex(identityKey(SECRET, groupId, visitRecord, { phone })));
      expect(identities[0]?.dump).not.toContain('123456789');
    });

    it('the identity key is HMAC-SHA256 over group, record and identity: another secret, group or record gives another key', () => {
      const key = toHex(identityKey(SECRET, groupId, visitRecord, { phone }));
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      expect(toHex(identityKey(SECRET, groupId, visitRecord, { phone }))).toBe(key);
      expect(toHex(identityKey(new TextEncoder().encode('another'), groupId, visitRecord, { phone }))).not.toBe(key);
      expect(toHex(identityKey(SECRET, otherGroupId, visitRecord, { phone }))).not.toBe(key);
      expect(toHex(identityKey(SECRET, groupId, guestRecord, { phone }))).not.toBe(key);
    });

    it('writeRecords merges into what exists and parses the merged record against its schema', async () => {
      await store.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [write(visitRecord, visitId, visitData())]));
      now = '2026-10-19T01:05:00.000Z';
      await store.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [write(visitRecord, visitId, { requests: 2 })]));
      expect(await store.records.get(visitRecord, groupId, visitId)).toEqual(visitData({ requests: 2 }));
      await expect(store.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [write(visitRecord, visitId, { requests: 0 })]))).rejects.toThrow(
        /the write leaves visit/,
      );
      await expect(store.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [write(guestRecord, guestId, {})]))).rejects.toThrow(/the write leaves guest/);
    });

    it('a second id for an identity already held (same record kind) rolls the transaction back', async () => {
      await store.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [write(guestRecord, guestId, { phone })]));
      const second = RecordId.parse(uuid7(9, 3));
      await expect(
        store.withGroupStream(groupId, async (tx) => {
          await tx.append([requested(1, visitId, T0)]);
          await tx.writeRecords(groupId, [write(guestRecord, second, { phone })]);
        }),
      ).rejects.toThrow(/guest: another record already holds this identity/);
      expect(await store.records.get(guestRecord, groupId, second)).toBeNull();
      expect(await count('events')).toBe(0);
      // Another record kind, or another group, may hold the same phone.
      await store.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [write(visitRecord, visitId, visitData())]));
      await store.withGroupStream(otherGroupId, (tx) => tx.writeRecords(otherGroupId, [write(guestRecord, second, { phone })]));
    });

    it('erase deletes the data and keeps the identity key when retention says so; the events referencing the id are untouched', async () => {
      await store.withGroupStream(groupId, async (tx) => {
        await tx.append([requested(1, visitId, T0)]);
        await tx.writeRecords(groupId, [write(guestRecord, guestId, { phone, name: PersonName.parse('Aina') }), write(visitRecord, visitId, visitData())]);
      });
      await store.records.erase(guestRecord, groupId, guestId, '2026-10-20T00:00:00.000Z' as Instant);
      await store.records.erase(visitRecord, groupId, visitId, '2026-10-20T00:00:00.000Z' as Instant);
      expect(await store.records.get(guestRecord, groupId, guestId)).toBeNull();
      const kept = await sql<{ record: string }>`select record from record_identities where group_id = ${groupId}::uuid order by record`;
      expect(kept.map((r) => r.record)).toEqual(['guest']); // the guest keeps its key (keepIdentityKeyOnErasure); the visit does not
      const [erased] = await sql<{ data: string | null; dump: string }>`select data::text as data, row_to_json(records)::text as dump from records where id = ${guestId}::uuid`;
      expect(erased?.data).toBeNull();
      expect(erased?.dump).not.toContain('Aina');
      expect(await store.readStream(groupId, 0, 10)).toHaveLength(1);
      expect(await store.withGroupStream(groupId, (tx) => tx.load(groupId, { m: recordByIdentity(guestRecord, { phone }) }))).toEqual({ m: undefined });
    });

    it('an erasure in a decision (by id, by identity) commits with its events: no plaintext phone or name is left in any table, the kept key still names the holder, and the record is never written again', async () => {
      await store.withGroupStream(groupId, async (tx) => {
        await tx.append([requested(1, visitId, T0)]);
        await tx.writeRecords(groupId, [write(guestRecord, guestId, { phone, name: PersonName.parse('Aina') }), write(visitRecord, visitId, visitData())]);
      });
      now = '2026-10-20T00:00:00.000Z';
      await store.withGroupStream(groupId, async (tx) => {
        await tx.append([requested(2, visitId, T0)]);
        await tx.writeRecords(groupId, [erase(guestRecord, guestId), eraseByIdentity(visitRecord, { phone })]);
      });

      const dump = async (table: string) => (await sql.query<{ t: string | null }>(`select string_agg(x::text, ' ') as t from ${table} x`))[0]?.t ?? '';
      for (const table of ['records', 'record_identities', 'projection_rows', 'events']) {
        const text = await dump(table);
        expect(text, table).not.toContain('123456789');
        expect(text, table).not.toContain('Aina');
      }
      expect(await count('records', 'data is not null')).toBe(0);
      expect(await count('records', `erased_at = '2026-10-20T00:00:00.000Z'::timestamptz`)).toBe(2);
      // The guest keeps its keyed hash (keepIdentityKeyOnErasure): the phone still finds its holder, erased; the visit (expires) keeps none.
      const held = await store.withGroupStream(groupId, (tx) =>
        tx.load(groupId, { guest: identityHolder(guestRecord, { phone }), visit: identityHolder(visitRecord, { phone }), data: recordByIdentity(guestRecord, { phone }) }),
      );
      expect(held).toEqual({ guest: { id: guestId, erased: true }, visit: undefined, data: undefined });
      const [key] = await sql.query<{ k: string }>(`select encode(identity_key, 'hex') as k from record_identities where id = '${guestId}'::uuid`);
      expect(key?.k).toBe(toHex(identityKey(SECRET, groupId, guestRecord, { phone })));
      await expect(store.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [write(guestRecord, guestId, { phone })]))).rejects.toThrow(/guest .* is erased/);
      // Erasing again, or erasing what is not there, converges.
      await store.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [erase(guestRecord, guestId), eraseByIdentity(visitRecord, { phone })]));
      expect(await count('records', `erased_at = '2026-10-20T00:00:00.000Z'::timestamptz`)).toBe(2);
    });

    it('sweepExpired deletes visits 24 hours after their last write, identity rows included', async () => {
      const younger = RecordId.parse(uuid7(9, 4));
      await store.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [write(visitRecord, visitId, visitData())]));
      now = '2026-10-19T12:00:00.000Z';
      await store.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [write(visitRecord, younger, visitData({ phone: Phone.parse('+60198765432') }))]));
      await store.withGroupStream(groupId, (tx) => tx.writeRecords(groupId, [write(guestRecord, guestId, { phone })]));

      expect(await store.records.sweepExpired(visitRecord, '2026-10-20T00:59:59.000Z' as Instant)).toBe(0);
      expect(await store.records.sweepExpired(visitRecord, '2026-10-20T01:00:01.000Z' as Instant)).toBe(1);
      expect(await store.records.get(visitRecord, groupId, visitId)).toBeNull();
      expect(await store.records.get(visitRecord, groupId, younger)).not.toBeNull();
      expect(await count('record_identities', "record = 'visit'")).toBe(1);
      expect(await store.records.sweepExpired(guestRecord, '2030-01-01T00:00:00.000Z' as Instant)).toBe(0); // guests are kept until erased
    });
  });
});

function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex');
}
