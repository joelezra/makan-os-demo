import { createHash, createHmac, randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import postgres from 'postgres';
import { z } from 'zod';
import { reveal } from '@makan/contracts/reveal';
import {
  GroupId,
  RecordId,
  StaffId,
  StoredEventWire,
  rowGroupOf,
  rowKeyOf,
  BEARER_CODE_ALPHABET,
  BEARER_CODE_LENGTH,
  type AnyProjection,
  type AnyRecordKind,
  type BearerRef,
  Instant,
  type LoadedState,
  type NewEvent,
  personal,
  type RecordMatch,
  type RecordSet,
  type RecordWrite,
  type Registry,
  type Sequence,
  type StateEntry,
  type StateSpec,
  type StationId,
  type StoredEvent,
} from '@makan/contracts';
import { bearerCodeKey, type BearerCodeKeys } from './bearer-code-key.ts';
import { identityKey } from './identity-key.ts';
import { limiter } from '../limiter.ts';
import { TRADING_FILTER_VERSION, cloudSees, outletTradingModes } from '../trading.ts';
import { CommandOutcomeRow } from '../runtime/outcome-log.ts';
import { EnvelopeRefused, GROUP_CURSOR_START, LockLost, ProjectionSuperseded, type LockHeld, type RejectionReason, type GroupCursor, type GroupStreamTx, type IngestAck, type KeptStaffAccount, type ListedStaffAccount, type ListPage, type ProjectionRows, type StaffAccountRows, type RowOfP, type StationPull, type Store } from './store.ts';

/**
 * The one Store implementation. `Sql` is the minimal query interface both
 * drivers satisfy: PGlite (`@electric-sql/pglite`) in tests and the CLI's
 * --emulator target; `postgres` (porsager) against managed Postgres.
 *
 * Invariants kept here and nowhere else:
 *  - append: `select head from stream_heads where stream_id = $1 for update`
 *    (insert if missing), sequences head+1.., update head; the unique
 *    (stream, sequence) constraint is the backstop, never the mechanism.
 *  - ingest: in one transaction, lock the group's head row (so projection rows
 *    and `position` see one writer per group) and the stream's ingest cursor
 *    row; if min(batch.sequence) > cursor + 1 -> 'gap'; insert the contiguous
 *    run after the cursor, accept known ids at their known place, refuse
 *    anything else whole; advance the cursor to the highest contiguous
 *    sequence held; set recorded_time from the server clock; record the clock
 *    offset; return the cursor. The same transaction folds the inserted
 *    events into the registry's projections.
 *  - envelope columns <-> StoredEvent mapping lives in one pair of functions,
 *    `toRow` and `fromRow`, with kind traits deciding which optional columns
 *    must be present (a group-scoped kind with an outlet id is rejected).
 *  - record identity: `identityKey(secret, group, record, identity)` (HMAC,
 *    identity-key.ts) is the only thing indexed; `load` resolves a
 *    `record by identity` or `identity holder` entry through it,
 *    `writeRecords` maintains it.
 *  - erasure: `data` goes null and `erased_at` is stamped; the identity row
 *    stays only if the record's retention keeps the key. An erased record is
 *    never written again, so its data cannot come back.
 *
 * Every value crosses as text, a number or null, and every JSON column is
 * written as `$n::text::jsonb` and read as `::text`, so both drivers see the
 * same bytes (porsager's driver would otherwise encode a string bound to a
 * jsonb parameter a second time).
 */
export type SqlValue = string | number | boolean | null;

export interface Sql {
  <T>(strings: TemplateStringsArray, ...values: readonly SqlValue[]): Promise<T[]>;
  query<T>(text: string, values?: readonly SqlValue[]): Promise<T[]>;
  /** One transaction: commit when `work` resolves, roll back when it throws. Not nestable. */
  begin<T>(work: (tx: Sql) => Promise<T>): Promise<T>;
  /** Several statements, no parameters: migrations. */
  exec(statements: string): Promise<void>;
  /**
   * Run `work` while holding the advisory lock named `key`, waiting for it:
   * one holder at a time across every process on the database. The lock is
   * the session's, on a connection the holder opens for it alone (so holders
   * and waiters never starve the work they guard of connections), and a
   * process that dies lets go with its connection. A connection that drops
   * loses the lock: `held.check()` then throws LockLost, and nothing is sent
   * on that connection again. On PGlite, one process with one connection,
   * `work` just runs and `check` always passes.
   */
  exclusive<T>(key: string, work: (held: LockHeld) => Promise<T>): Promise<T>;
  /**
   * Run `work` on one connection of the pool, kept for it alone, with the
   * time limits off (`TimeLimits`): work outside a transaction that is long or
   * waits on purpose, an index build. The limits are back on the connection
   * before the pool has it again. Inside a transaction, `withoutTimeLimits`
   * does the same until its end. On PGlite, which has no limits, `work` runs
   * on the handle itself.
   */
  unlimited<T>(work: (q: Sql) => Promise<T>): Promise<T>;
  end(): Promise<void>;
  /** Whether `create index concurrently` runs here: on a server, outside a transaction; PGlite refuses it, and has no other writer to wait for. */
  readonly concurrently: boolean;
}

interface Driver {
  query<T>(text: string, values: readonly SqlValue[]): Promise<T[]>;
  begin<T>(work: (tx: Sql) => Promise<T>): Promise<T>;
  exec(statements: string): Promise<void>;
  exclusive<T>(key: string, work: (held: LockHeld) => Promise<T>): Promise<T>;
  unlimited<T>(work: (q: Sql) => Promise<T>): Promise<T>;
  end(): Promise<void>;
}

function sqlOf(driver: Driver, concurrently = false): Sql {
  const tagged = <T>(strings: TemplateStringsArray, ...values: readonly SqlValue[]): Promise<T[]> =>
    driver.query<T>(
      strings.reduce((text, part, i) => `${text}$${String(i)}${part}`),
      values,
    );
  return Object.assign(tagged, {
    query: <T>(text: string, values: readonly SqlValue[] = []) => driver.query<T>(text, values),
    begin: <T>(work: (tx: Sql) => Promise<T>) => driver.begin(work),
    exec: (statements: string) => driver.exec(statements),
    exclusive: <T>(key: string, work: (held: LockHeld) => Promise<T>) => driver.exclusive(key, work),
    unlimited: <T>(work: (q: Sql) => Promise<T>) => driver.unlimited(work),
    end: () => driver.end(),
    concurrently,
  });
}

const nested = (): never => {
  throw new Error('a transaction is already open on this handle');
};
const kept = (): never => {
  throw new Error('this handle is one connection kept for work without time limits: it runs statements only');
};

/** A blank cluster, dumped once per instance of this module (vitest loads it again for each test file): initdb is two thirds of a new PGlite's start (about 150 of 225 ms), and a test file starts many. */
let blankCluster: Promise<Blob> | undefined;
const blank = (): Promise<Blob> =>
  (blankCluster ??= PGlite.create().then(async (seed) => {
    try {
      return await seed.dumpDataDir('none');
    } finally {
      await seed.close();
    }
  }));

/** PGlite in-process, for tests and `pos --emulator`. `dataDir` undefined means in-memory, a copy of this module's blank cluster. */
export async function pgliteSql(dataDir?: string): Promise<Sql> {
  const pg = dataDir === undefined ? await PGlite.create({ loadDataDir: await blank() }) : await PGlite.create(dataDir);
  const sql: Sql = sqlOf({
    query: async <T>(text: string, values: readonly SqlValue[]) => (await pg.query<T>(text, [...values])).rows,
    begin: (work) =>
      pg.transaction((tx) =>
        work(
          sqlOf({
            query: async <T>(text: string, values: readonly SqlValue[]) => (await tx.query<T>(text, [...values])).rows,
            begin: nested,
            exec: async (statements) => {
              await tx.exec(statements);
            },
            exclusive: nested,
            unlimited: nested,
            end: nested,
          }),
        ),
      ),
    exec: async (statements) => {
      await pg.exec(statements);
    },
    exclusive: (_key, work) => work({ check: () => Promise.resolve() }),
    unlimited: (work) => work(sql),
    end: () => pg.close(),
  });
  return sql;
}

/**
 * A server, for staging and production. A Unix socket goes in `?host=`, libpq's
 * form and what Cloud SQL on Cloud Run hands out (`?host=/cloudsql/<instance>`);
 * postgres.js takes a socket only as its `path` option, and would send an
 * unknown query parameter to the server as a setting.
 */
export function postgresSql(databaseUrl: string, limits: ConnectionLimits = CONNECTION_LIMITS, timeLimits: TimeLimits = NO_TIME_LIMITS): Sql {
  const url = new URL(databaseUrl);
  const socket = url.searchParams.get('host');
  url.searchParams.delete('host');
  const options = { onnotice: () => undefined, max: limits.pool, ...(socket !== null && { path: `${socket}/.s.PGSQL.${url.port || '5432'}` }) };
  // The limits are each work connection's own defaults, sent as it opens (the startup `options`, as libpq's -c; the driver drops a setting given as the number 0, and 0 must reach the database to turn a limit off). A lock connection (`holdLock`) opens without them: it waits and idles on purpose.
  const sessionDefaults = [timeLimits.statementMs, timeLimits.lockMs, timeLimits.idleInTransactionMs].map((ms, i) => `-c ${String(TIME_LIMIT_SETTINGS[i])}=${String(ms)}`).join(' ');
  const client = postgres(url.href, { ...options, connection: { options: sessionDefaults } });
  const holders = new Set<postgres.Sql>();
  const holding = limiter(limits.locks);
  /** `whole`: the pool, or a connection kept from it; a transaction's handle refuses what only they do. */
  const over = (handle: postgres.Sql | postgres.TransactionSql | postgres.ReservedSql, whole: Pick<Driver, 'begin' | 'exclusive' | 'unlimited' | 'end'>, concurrently: boolean): Sql =>
    sqlOf(
      {
        query: async <T>(text: string, values: readonly SqlValue[]) => (await handle.unsafe(text, [...values])) as unknown as T[],
        exec: async (statements) => {
          await handle.unsafe(statements).simple();
        },
        ...whole,
      },
      concurrently,
    );
  const inTransaction = { begin: nested, exclusive: nested, unlimited: nested, end: nested };
  const unlimited = async <T>(work: (q: Sql) => Promise<T>): Promise<T> => {
    const reserved = await client.reserve();
    try {
      await reserved.unsafe(TIME_LIMITS_OFF).simple();
      return await work(over(reserved, { begin: kept, exclusive: kept, unlimited: kept, end: kept }, true));
    } finally {
      // Back to the defaults it opened with. A connection that cannot take this has dropped, and the pool opens another in its place.
      await reserved
        .unsafe(TIME_LIMITS_RESET)
        .simple()
        .catch(() => undefined);
      reserved.release();
    }
  };
  const exclusive = <T>(key: string, work: (held: LockHeld) => Promise<T>): Promise<T> => holding(() => holdLock(key, work));
  const holdLock = async <T>(key: string, work: (held: LockHeld) => Promise<T>): Promise<T> => {
    let lost = false;
    const holder = postgres(url.href, {
      ...options,
      max: 1,
      max_lifetime: 0,
      fetch_types: false,
      onclose: () => {
        lost = true;
      },
    });
    holders.add(holder);
    try {
      await holder.unsafe('select pg_advisory_lock(hashtextextended($1, 0))', [key]);
      return await work({
        async check() {
          if (!lost) await holder.unsafe('select 1').catch(() => undefined);
          if (lost) throw new LockLost(key);
        },
      });
    } finally {
      holders.delete(holder);
      await holder.end({ timeout: 0 });
    }
  };
  return over(
    client,
    {
      begin: async <T>(work: (tx: Sql) => Promise<T>) => (await client.begin((tx) => work(over(tx, inTransaction, false)))) as T,
      exclusive,
      unlimited,
      end: async () => {
        await Promise.all([client.end(), ...[...holders].map((holder) => holder.end({ timeout: 0 }))]);
      },
    },
    true,
  );
}

/**
 * How long Postgres lets the work pool's connections spend, in milliseconds;
 * 0 turns a limit off. Every save takes its group's head-row lock, so without
 * them one stuck save holds every later one of the group for as long as it
 * is stuck:
 *
 *   statementMs          one statement (statement_timeout): a runaway query is
 *                        cancelled, SQLSTATE 57014
 *   lockMs               one wait for a lock (lock_timeout): a save behind a
 *                        stuck one fails, 55P03, instead of queueing forever
 *   idleInTransactionMs  a transaction left open with nothing running
 *                        (idle_in_transaction_session_timeout): the database
 *                        ends the connection, 25P03, and the pool opens another
 *
 * Each rolls its transaction back whole, and the caller gets the error; a
 * command retried under its id then lands once (`eventsOfCommand`). Work that
 * is long or waits on purpose runs without them: `migrate` and a rebuild's
 * transactions (`withoutTimeLimits`), index builds (`Sql.unlimited`), and
 * every advisory lock's own connection (`Sql.exclusive`). main.ts reads
 * DB_STATEMENT_TIMEOUT_MS, DB_LOCK_TIMEOUT_MS and
 * DB_IDLE_IN_TRANSACTION_TIMEOUT_MS.
 */
export interface TimeLimits {
  readonly statementMs: number;
  readonly lockMs: number;
  readonly idleInTransactionMs: number;
}
/** What the cloud starts with; tune from what the database's query insights show. */
export const TIME_LIMITS: TimeLimits = { statementMs: 15_000, lockMs: 10_000, idleInTransactionMs: 30_000 };
/** A JSON.stringify replacer that writes every object's keys in sorted order, so one value always gives one text. */
function sortedKeys(_key: string, value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** `postgresSql`'s default: a tool run by hand (a purge, which waits out a rebuild) and a test take limits only when they name them. */
export const NO_TIME_LIMITS: TimeLimits = { statementMs: 0, lockMs: 0, idleInTransactionMs: 0 };

const TIME_LIMIT_SETTINGS = ['statement_timeout', 'lock_timeout', 'idle_in_transaction_session_timeout'] as const;
const TIME_LIMITS_OFF = TIME_LIMIT_SETTINGS.map((setting) => `set ${setting} = 0`).join('; ');
const TIME_LIMITS_RESET = TIME_LIMIT_SETTINGS.map((setting) => `reset ${setting}`).join('; ');
/** Turn the time limits off until this transaction ends: its first statement, before anything that waits. */
const withoutTimeLimits = (tx: Sql): Promise<void> => tx.exec(TIME_LIMIT_SETTINGS.map((setting) => `set local ${setting} = 0`).join('; '));

/**
 * The Postgres connections one process opens at most: `pool` for its work,
 * and `locks` lock connections beside them, one per advisory lock it holds
 * (a group's dispatcher run, a projection rebuild). A run past the lock cap
 * waits in memory, not on Postgres. Every instance of every running revision
 * opens up to pool + locks, and a Cloud Run rollout runs the old revision's
 * instances beside the new one's, so the sum stays under the database's
 * max_connections with room for an admin (main.ts reads DB_POOL_MAX and
 * DB_LOCK_CONNECTIONS; docs/deploy.md has the budget).
 */
export interface ConnectionLimits {
  readonly pool: number;
  readonly locks: number;
}
/**
 * locks: 2 fits one group (its dispatcher run plus a rebuild). A lock waiting
 * on a group another instance holds keeps its slot, so a second group needs
 * DB_LOCK_CONNECTIONS raised, or a try-lock that frees the slot while it waits.
 */
export const CONNECTION_LIMITS: ConnectionLimits = { pool: 7, locks: 2 };

/**
 * Sign-in's accounts in step with the staff list (Store.keepStaffAccounts):
 * the role and end each now holds, its sessions ended where asked, and its
 * carry-over mark cleared, as the staff list holds it now. An account sign-in
 * does not hold is no row here, and is left alone.
 */
async function keepStaffAccounts(q: Sql, groupId: GroupId, accounts: readonly KeptStaffAccount[]): Promise<void> {
  for (const account of accounts) {
    await q.query('update staff_accounts set role = $3, ended_at = $4::timestamptz, carry_over = false where staff_id = $1::uuid and group_id = $2::uuid', [account.staffId, groupId, account.role, account.endedAt]);
    if (account.passwordHash !== undefined) {
      const changed = await q.query<{ one: number }>(
        'update staff_accounts set password_hash = $3, credential_generation = credential_generation + 1 where staff_id = $1::uuid and group_id = $2::uuid and ended_at is null returning 1 as one',
        [account.staffId, groupId, account.passwordHash],
      );
      if (changed.length === 0) throw new Error(`staff account ${account.staffId} is not live in group ${groupId}: its new password hash is not written`);
    }
    if (account.endSessions || account.endedAt !== null) await q.query('delete from staff_sessions where staff_id = $1::uuid', [account.staffId]);
  }
}

const StaffAccountRow = z.object({ staff_id: StaffId, group_id: GroupId, password_hash: z.string(), credential_generation: z.number().int() });
const StaffRoleRow = z.object({ staff_id: StaffId, group_id: GroupId, role: z.string() });
const StaffSessionRow = z.object({ staff_id: StaffId, email: z.string(), group_id: GroupId });
const ListedStaffRow = z.object({ staff_id: StaffId, email: personal(z.string()), ended_at: Instant.nullable() });

/** The one writer of staff_accounts and staff_sessions outside a group's transaction (Store.staff). */
function staffAccountRows(sql: Sql): StaffAccountRows {
  const listedStaffOf = async (groupId: GroupId): Promise<readonly ListedStaffAccount[]> => {
    const rows = await sql.query(`select staff_id::text as staff_id, email, ${utc('ended_at')} as ended_at from staff_accounts where group_id = $1::uuid order by created_at, staff_id`, [groupId]);
    return rows.map((row) => {
      const account = ListedStaffRow.parse(row);
      return { staffId: account.staff_id, email: account.email, endedAt: account.ended_at };
    });
  };
  return {
    async insert(account) {
      const rows = await sql.query<{ staff_id: string }>(
        `insert into staff_accounts (staff_id, email, password_hash, group_id, role, created_at) values ($1::uuid, $2, $3, $4::uuid, $5, $6::timestamptz)
           on conflict (email) do nothing returning staff_id`,
        [account.staffId, account.email, account.passwordHash, account.groupId, account.role, account.createdAt],
      );
      return rows.length === 0 ? 'email taken' : 'inserted';
    },
    async remove(staffId) {
      await sql.query('delete from staff_accounts where staff_id = $1::uuid', [staffId]);
    },
    async byEmail(email) {
      const [row] = await sql.query('select staff_id::text as staff_id, group_id::text as group_id, password_hash, credential_generation from staff_accounts where email = $1 and ended_at is null', [email]);
      if (row === undefined) return null;
      const account = StaffAccountRow.parse(row);
      return { staffId: account.staff_id, groupId: account.group_id, passwordHash: account.password_hash, generation: account.credential_generation };
    },
    async openSession(session) {
      await sql.query('delete from staff_sessions where expires_at <= $1::timestamptz', [session.now]);
      const rows = await sql.query<{ one: number }>(
        `insert into staff_sessions (token_hash, staff_id, expires_at, created_at, credential_generation)
           select $1, staff_id, $3::timestamptz, $4::timestamptz, credential_generation from staff_accounts
            where staff_id = $2::uuid and credential_generation = $5 and ended_at is null
         returning 1 as one`,
        [session.tokenHash, session.staffId, session.expiresAt, session.now, session.generation],
      );
      return rows.length > 0;
    },
    async rehash(change) {
      const rows = await sql.query<{ one: number }>(
        'update staff_accounts set password_hash = $4 where staff_id = $1::uuid and credential_generation = $2 and password_hash = $3 and ended_at is null returning 1 as one',
        [change.staffId, change.generation, change.from, change.to],
      );
      return rows.length > 0;
    },
    async endSession(tokenHash) {
      await sql.query('delete from staff_sessions where token_hash = $1', [tokenHash]);
    },
    async sessionOf(tokenHash, now) {
      const [row] = await sql.query(
        `select a.staff_id::text as staff_id, a.email, a.group_id::text as group_id
           from staff_sessions s join staff_accounts a using (staff_id)
          where s.token_hash = $1 and s.expires_at > $2::timestamptz and a.ended_at is null and s.credential_generation = a.credential_generation`,
        [tokenHash, now],
      );
      if (row === undefined) return null;
      const session = StaffSessionRow.parse(row);
      return { staffId: session.staff_id, email: session.email, groupId: session.group_id };
    },
    ofGroup: listedStaffOf,
    async staffAccountsAnswer(groupId) {
      const accounts = await listedStaffOf(groupId);
      return accounts.map(({ staffId, email, endedAt }) => ({ staffId, email: reveal(email), endedAt }));
    },
    async toCarryOver() {
      const rows = await sql.query('select staff_id::text as staff_id, group_id::text as group_id, role from staff_accounts where carry_over order by created_at, staff_id');
      return rows.map((row) => {
        const account = StaffRoleRow.parse(row);
        return { staffId: account.staff_id, groupId: account.group_id, role: account.role };
      });
    },
  };
}

/** The schema and its migrations, each applied once by its version (`migrate`): a new one takes the next free number, in its file name too. */
export const MIGRATIONS: readonly { readonly version: number; readonly file: string }[] = [
  { version: 1, file: 'schema.sql' },
  { version: 2, file: '0002-staff-accounts.sql' },
  { version: 3, file: '0003-projection-builds.sql' },
  { version: 4, file: '0004-staff-roles.sql' },
  { version: 5, file: '0005-command-outcomes.sql' },
  { version: 6, file: '0006-event-inbox.sql' },
  { version: 7, file: '0007-groups.sql' },
  { version: 8, file: '0008-rate-limit-windows.sql' },
  { version: 9, file: '0009-inbox-commands.sql' },
  { version: 10, file: '0010-rebuild-beside-live-rows.sql' },
  { version: 11, file: '0011-wipe-race.sql' },
  { version: 12, file: '0012-code-index.sql' },
  { version: 13, file: '0013-station-sync-seen.sql' },
  // 14 is taken by a migration on its way to main (audit W3, the race answers wipe).
  // 15 is taken by a migration on its way to main (audit W3, dropping events_kind).
  { version: 16, file: '0016-owners-and-outlet-managers.sql' },
  { version: 17, file: '0017-command-receipts.sql' },
  { version: 18, file: '0018-credential-generation.sql' },
  { version: 19, file: '0019-station-stream-key.sql' },
  { version: 20, file: '0020-station-ingest.sql' },
  { version: 22, file: '0022-operations-manager.sql' },
  { version: 23, file: '0023-warehouse-manager.sql' },
  { version: 24, file: '0024-store-restore-number.sql' },
];
/** projection_builds: what a revision built. */
const BUILDS_MIGRATION = 3;
/** projection_stores and the backlog: from here on every revision writing knows a rebuild beside its rows. */
const STORES_MIGRATION = 10;
const REBUILD_PAGE = 1_000;
/** Events per insert statement: 17 parameters each, well under Postgres's 65,535. */
const APPEND_PAGE = 1_000;
/** A bearer code key: an HMAC-SHA256 as hex. */
const CODE_KEY = /^[0-9a-f]{64}$/;
/** Held by a rebuild, and by a purge, whose delete would leave a rebuild's shadow rows folded from events it removed. */
const REBUILD_LOCK = 'rebuild';
/** The built store of a definition (projection_stores), resolved inside the statement from its name and fingerprint parameters, so no instance caches where rows live. */
const builtStore = (name: string, fingerprint: string) => `(select stored from projection_stores where projection = ${name} and fingerprint = ${fingerprint} and state = 'built')`;
/** A revision unseen this long serves nothing, so the stores only it read may go. */
const SERVING_WINDOW = "interval '10 minutes'";
/** Rows a store sweep deletes per statement, and statements per poll: never a long delete. */
const SWEEP_BATCH = 5_000;
const SWEEP_BATCHES = 10;

export function projectionFingerprint(projection: AnyProjection): string {
  const consumed = projection.consumes.map((kind) => `${kind.kind}@${String(kind.kindVersion)}`);
  const trading = projection.consumes.some((kind) => kind.traits.scope === 'outlet') ? [projection.trading ?? 'live', TRADING_FILTER_VERSION] : [];
  return createHash('sha256')
    .update(JSON.stringify([projection.name, projection.order, consumed, projection.keyOf.toString(), projection.apply.toString(), ...trading]))
    .digest('hex');
}
/** Any constant: one migrator at a time across every process sharing the database. */
const MIGRATION_LOCK = 72_390_001;
/**
 * Indexes on tables live writers fill, built by `migrate` after the migration
 * transaction: concurrently on a server, which no transaction can hold, so no
 * writer waits for the build. events_position is the log in insertion order
 * across groups, what a rebuild pages through; projection_rows_projection is
 * a store's rows, what the sweep deletes.
 */
const INDEXES: readonly { readonly name: string; readonly on: string }[] = [
  { name: 'events_position', on: 'events (position)' },
  { name: 'projection_rows_projection', on: 'projection_rows (projection)' },
];
const INDEX_LOCK = 'indexes';

const utc = (column: string) => `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const EVENT_COLUMNS = [
  'event_id::text as event_id',
  'position::text as position',
  'stream_id',
  'sequence::text as sequence',
  'kind',
  'kind_version::int as kind_version',
  'command_id::text as command_id',
  'group_id::text as group_id',
  'outlet_id::text as outlet_id',
  'station_id',
  'business_day::text as business_day',
  'actor::text as actor',
  `${utc('event_time')} as event_time`,
  `${utc('recorded_time')} as recorded_time`,
  'snapshot::text as snapshot',
  'money_rules_version::int as money_rules_version',
  'trading::text as trading',
  'payload::text as payload',
].join(', ');

interface EventRow {
  readonly event_id: string;
  readonly position: string;
  readonly stream_id: string;
  readonly sequence: string;
  readonly kind: string;
  readonly kind_version: number;
  readonly command_id: string;
  readonly group_id: string;
  readonly outlet_id: string | null;
  readonly station_id: string | null;
  readonly business_day: string | null;
  readonly actor: string;
  readonly event_time: string;
  readonly recorded_time: string;
  readonly snapshot: string | null;
  readonly money_rules_version: number | null;
  readonly trading: string | null;
  readonly payload: string;
}

const INSERT_EVENTS = `insert into events (event_id, stream_id, sequence, kind, kind_version, command_id, group_id, outlet_id, station_id,
    business_day, actor, event_time, recorded_time, snapshot, money_rules_version, trading, payload) values`;
/** The values of the `nth` event (from 0) of an insert: 17 parameters each, in toRow's order. */
const eventValues = (nth: number): string => {
  const $ = (column: number) => `$${String(nth * 17 + column)}`;
  return `(${$(1)}::uuid, ${$(2)}, ${$(3)}::bigint, ${$(4)}, ${$(5)}::int, ${$(6)}::uuid, ${$(7)}::uuid, ${$(8)}::uuid, ${$(9)},
    ${$(10)}::text::jsonb, ${$(11)}::text::jsonb, ${$(12)}::timestamptz, ${$(13)}::timestamptz, ${$(14)}::text::jsonb, ${$(15)}::int, ${$(16)}::text::jsonb, ${$(17)}::text::jsonb)`;
};

/** The envelope fields the kind's traits decide, read off any event whatever its static type. */
interface TraitFields {
  readonly outletId?: unknown;
  readonly businessDay?: unknown;
  readonly stationId?: unknown;
  readonly snapshot?: unknown;
  readonly moneyRulesVersion?: unknown;
  /** A station's own event: its trading stamp, kept as sent (station-stream-epoch.md 10.2). */
  readonly trading?: unknown;
}

/** `revision`: the deployed revision this store runs (Cloud Run's K_REVISION); without one, a fresh id, so it is the newest. */
/** `codeKeys`: the bearer code secrets (bearer-code-key.ts); without them the store mints and resolves no bearer code. */
export function pgStore(sql: Sql, deps: { clock: () => Instant; identityKeySecret: Uint8Array; registry: Registry; revision?: string; codeKeys?: BearerCodeKeys }): Store {
  const { clock, identityKeySecret, registry, codeKeys } = deps;
  const revision = deps.revision ?? randomUUID();

  /** The one check of an envelope against its kind (known kind, trait-decided columns, payload schema), then the column values. */
  const toRow = (event: NewEvent, sequence: number, recordedTime: Instant): SqlValue[] => {
    const found = registry.eventKind(event.kind, event.kindVersion);
    if (!found) throw new EnvelopeRefused(`no feature defines the event kind '${event.kind}' v${String(event.kindVersion)}`);
    const { traits, payload } = found.event;
    const fields: TraitFields = event;
    const has = (value: unknown) => value !== undefined && value !== null;
    const exactly = (present: boolean, needed: boolean, what: string, trait: string) => {
      if (present === needed) return;
      throw new EnvelopeRefused(needed ? `'${event.kind}' is ${trait}: it carries ${what}` : `'${event.kind}' is not ${trait}: it carries no ${what}`);
    };
    if (traits.scope === 'group' && (has(fields.outletId) || has(fields.businessDay))) {
      throw new EnvelopeRefused(`'${event.kind}' is group-scoped: it carries no outlet id or business day`);
    }
    if (traits.scope === 'outlet' && !(has(fields.outletId) && has(fields.businessDay))) {
      throw new EnvelopeRefused(`'${event.kind}' is outlet-scoped: it carries an outlet id and a business day`);
    }
    exactly(has(fields.stationId), traits.stationRaised, 'a station id', 'station-raised');
    exactly(has(fields.snapshot), traits.salePath, 'a tax identity snapshot', 'on the sale path');
    exactly(has(fields.moneyRulesVersion), traits.money, 'a money-rules version', 'a money kind');
    const parsed = payload.safeParse(event.payload);
    if (!parsed.success) throw new EnvelopeRefused(`the payload of '${event.kind}' does not parse: ${parsed.error.message}`);
    const json = (value: unknown) => (has(value) ? JSON.stringify(value) : null);
    const text = (value: unknown) => (typeof value === 'string' ? value : null);
    return [
      event.eventId,
      event.streamId,
      sequence,
      event.kind,
      event.kindVersion,
      event.commandId,
      event.groupId,
      text(fields.outletId),
      text(fields.stationId),
      json(fields.businessDay),
      JSON.stringify(event.actor),
      event.eventTime,
      recordedTime,
      json(fields.snapshot),
      typeof fields.moneyRulesVersion === 'number' ? fields.moneyRulesVersion : null,
      json(fields.trading),
      JSON.stringify(event.payload),
    ];
  };

  const fromRow = (row: EventRow): StoredEvent => {
    // The payload is parsed by its kind, so it reads back in the schema's key order (jsonb keeps its own).
    const raw: unknown = JSON.parse(row.payload);
    const read = registry.eventAsRead(row.kind, row.kind_version, raw);
    // The wire schema brands every id and instant. The static type of a stored event
    // depends on its kind's traits, which were checked on the way in, hence the cast.
    return StoredEventWire.parse({
      eventId: row.event_id,
      streamId: row.stream_id,
      sequence: Number(row.sequence),
      kind: row.kind,
      kindVersion: read?.event.kindVersion ?? row.kind_version,
      commandId: row.command_id,
      groupId: row.group_id,
      actor: JSON.parse(row.actor) as unknown,
      eventTime: row.event_time,
      recordedTime: row.recorded_time,
      payload: read?.payload ?? raw,
      ...(row.outlet_id !== null && { outletId: row.outlet_id }),
      ...(row.station_id !== null && { stationId: row.station_id }),
      ...(row.business_day !== null && { businessDay: JSON.parse(row.business_day) as unknown }),
      ...(row.snapshot !== null && { snapshot: JSON.parse(row.snapshot) as unknown }),
      ...(row.money_rules_version !== null && { moneyRulesVersion: row.money_rules_version }),
      ...(row.trading !== null && { trading: JSON.parse(row.trading) as unknown }),
    }) as unknown as StoredEvent;
  };

  const insertEvent = async (q: Sql, event: NewEvent, sequence: number, recordedTime: Instant, onConflict = ''): Promise<StoredEvent | undefined> => {
    const [row] = await q.query<EventRow>(`${INSERT_EVENTS} ${eventValues(0)} ${onConflict} returning ${EVENT_COLUMNS}`, toRow(event, sequence, recordedTime));
    return row && fromRow(row);
  };

  /** Lock a stream's head row, made if new, and read the head: one statement, the first under a group's lock. */
  const lockStream = async (q: Sql, streamId: string): Promise<number> => {
    const [row] = await q.query<{ head: string }>(
      'insert into stream_heads (stream_id) values ($1) on conflict (stream_id) do update set head = stream_heads.head returning head::text as head',
      [streamId],
    );
    return Number(row?.head ?? 0);
  };

  /**
   * An across-groups row is shared by every group's stream, and `for update` locks no row not there yet: this lock holds each key, there or not, until commit.
   * One statement for them all, taken in one order, so two writers never wait on each other's keys.
   */
  const lockAcrossGroups = async (q: Sql, keys: readonly { readonly projection: AnyProjection; readonly key: string }[]): Promise<void> => {
    const across = keys.filter(({ projection }) => projection.acrossGroups === true).map(({ projection, key }) => ({ name: projection.name, key }));
    if (across.length === 0) return;
    await q.query(
      'select pg_advisory_xact_lock(hashtext(t.name), hashtext(t.key)) from (select name, key from jsonb_to_recordset($1::text::jsonb) as t(name text, key text) order by name, key) t',
      [JSON.stringify(across)],
    );
  };

  const projectionRows = (q: Sql): ProjectionRows => ({
    async get<P extends AnyProjection>(projection: P, groupId: GroupId, key: string) {
      const [row] = await q.query<{ row: string }>(`select row::text as row from projection_rows where group_id = $1::uuid and projection = ${builtStore('$2', '$4')} and key = $3`, [
        rowGroupOf(projection, groupId),
        projection.name,
        key,
        fingerprintOf(projection),
      ]);
      return row && (projection.row.parse(JSON.parse(row.row)) as RowOfP<P>);
    },
    async list<P extends AnyProjection>(projection: P, groupId: GroupId, page: ListPage) {
      // Two literal statements, not an interpolated direction: the order is the projection's, never the caller's.
      const statement =
        projection.order === 'descending'
          ? `select row::text as row from projection_rows
              where group_id = $1::uuid and projection = ${builtStore('$2', '$6')} and ($3::text is null or key < $3::text) and row @> $4::text::jsonb
                and ($7::text is null or exists (select 1 from jsonb_array_elements_text($7::text::jsonb) as at(field) where row ->> at.field in (select jsonb_array_elements_text($8::text::jsonb))))
              order by key desc limit $5::int`
          : `select row::text as row from projection_rows
              where group_id = $1::uuid and projection = ${builtStore('$2', '$6')} and ($3::text is null or key > $3::text) and row @> $4::text::jsonb
                and ($7::text is null or exists (select 1 from jsonb_array_elements_text($7::text::jsonb) as at(field) where row ->> at.field in (select jsonb_array_elements_text($8::text::jsonb))))
              order by key limit $5::int`;
      const rows = await q.query<{ row: string }>(
        statement,
        [rowGroupOf(projection, groupId), projection.name, page.after ?? null, JSON.stringify(page.filter ?? {}), page.limit, fingerprintOf(projection), page.within === undefined ? null : JSON.stringify(page.within.fields), JSON.stringify(page.within?.values ?? [])],
      );
      return rows.map((row) => projection.row.parse(JSON.parse(row.row)) as RowOfP<P>);
    },
    async count(projection, groupId) {
      const [row] = await q.query<{ n: number }>(`select count(*)::int as n from projection_rows where group_id = $1::uuid and projection = ${builtStore('$2', '$3')}`, [
        rowGroupOf(projection, groupId),
        projection.name,
        fingerprintOf(projection),
      ]);
      return row?.n ?? 0;
    },
  });

  /** Definitions this process has seen a built store for: one is made on the first write of a definition `migrate` never built (a projection no registry declares, as a test's). */
  const stored = new Set<AnyProjection>();
  const ensureStore = async (q: Sql, projection: AnyProjection): Promise<void> => {
    if (stored.has(projection)) return;
    const fingerprint = fingerprintOf(projection);
    await q.query(
      `insert into projection_stores (projection, fingerprint, state) select $1, $2, 'built'
        where not exists (select 1 from projection_stores where projection = $1 and fingerprint = $2 and state = 'built') on conflict do nothing`,
      [projection.name, fingerprint],
    );
    stored.add(projection);
  };

  /**
   * Fold `events` into `projections`' built stores, or into the store `into` (a rebuild's): every touched row read
   * (locked) in one statement, folded in order, parsed, and written in one statement, however many rows the events touch.
   */
  const project = async (q: Sql, projections: readonly AnyProjection[], events: readonly StoredEvent[], into: string | null = null): Promise<void> => {
    if (into === null && events.length > 0) for (const projection of projections) await ensureStore(q, projection);
    const touched = new Map<string, { projection: AnyProjection; groupId: GroupId; key: string; row: object | undefined }>();
    const folds: { readonly id: string; readonly projection: AnyProjection; readonly event: StoredEvent }[] = [];
    const modeOf = await outletTradingModes(registry, projectionRows(q), events);
    for (const event of events) {
      for (const projection of projections) {
        // A projection that reads live trading never folds a test outlet's sale.
        if (!cloudSees(projection.trading, event, modeOf)) continue;
        const key = rowKeyOf(projection, event);
        if (key === null) continue;
        const groupId = rowGroupOf(projection, event.groupId);
        const id = JSON.stringify([groupId, projection.name, fingerprintOf(projection), key]);
        if (!touched.has(id)) touched.set(id, { projection, groupId, key, row: undefined });
        folds.push({ id, projection, event });
      }
    }
    if (touched.size === 0) return;
    const entries = [...touched.values()];
    await lockAcrossGroups(q, entries);
    const wanted = entries.map(({ projection, groupId, key }, at) => ({ at, group_id: groupId, name: projection.name, fingerprint: fingerprintOf(projection), key }));
    const held = await q.query<{ at: number; row: string }>(
      `with t as (select t.at, t.group_id, t.key, coalesce($2::text, ${builtStore('t.name', 't.fingerprint')}) as store
                    from jsonb_to_recordset($1::text::jsonb) as t(at int, group_id uuid, name text, fingerprint text, key text))
       select t.at, r.row::text as row from t join projection_rows r on r.group_id = t.group_id and r.projection = t.store and r.key = t.key for update of r`,
      [JSON.stringify(wanted), into],
    );
    for (const { at, row } of held) {
      const entry = entries[at];
      if (entry) entry.row = entry.projection.row.parse(JSON.parse(row));
    }
    for (const { id, projection, event } of folds) {
      const entry = touched.get(id);
      if (entry) entry.row = projection.apply(entry.row, event);
    }
    const written = entries.map(({ projection, groupId, key, row }) => {
      const parsed = projection.row.safeParse(row);
      if (!parsed.success) throw new Error(`projection '${projection.name}' left row '${key}' invalid: ${parsed.error.message}`);
      return { group_id: groupId, name: projection.name, fingerprint: fingerprintOf(projection), key, row };
    });
    // No built store makes `projection` null, and the insert fails: a row is never written where no revision reads it.
    await q.query(
      `insert into projection_rows (group_id, projection, key, row)
         select t.group_id, coalesce($2::text, ${builtStore('t.name', 't.fingerprint')}), t.key, t.row
           from jsonb_to_recordset($1::text::jsonb) as t(group_id uuid, name text, fingerprint text, key text, row jsonb)
         on conflict (group_id, projection, key) do update set row = excluded.row`,
      [JSON.stringify(written), into],
    );
  };

  const fingerprints = new WeakMap<AnyProjection, string>();
  const fingerprintOf = (projection: AnyProjection): string => {
    let fingerprint = fingerprints.get(projection);
    if (fingerprint === undefined) {
      fingerprint = projectionFingerprint(projection);
      fingerprints.set(projection, fingerprint);
    }
    return fingerprint;
  };

  const outletsFirst = (projections: readonly AnyProjection[]): readonly (readonly AnyProjection[])[] => {
    const outlets = registry.stationUpload()?.outlets.name;
    return [projections.filter((projection) => projection.name === outlets), projections.filter((projection) => projection.name !== outlets)];
  };

  const registered = new Map(registry.projections().map((projection) => [projection.name, projection]));
  /** A recorded build another revision owns: a projection this one does not declare, or another definition of one it does. */
  const notMine = (build: { projection: string; fingerprint: string }): boolean => {
    const projection = registered.get(build.projection);
    return projection === undefined || build.fingerprint !== fingerprintOf(projection);
  };
  /** The projections whose recorded build another revision owns. */
  const theirsIn = (builds: readonly { projection: string; fingerprint: string }[]): ReadonlySet<string> => new Set(builds.filter(notMine).map((build) => build.projection));
  /** A decision reads only projections this revision owns: one a newer revision rebuilt is refused, retryable, never decided on from a store this one no longer writes. */
  const ownedRows = (q: Sql, theirs: ReadonlySet<string>): ProjectionRows => {
    const rows = projectionRows(q);
    const mustOwn = (projection: AnyProjection) => {
      if (theirs.has(projection.name)) throw new ProjectionSuperseded(projection.name);
    };
    return {
      async get<P extends AnyProjection>(projection: P, groupId: GroupId, key: string) {
        mustOwn(projection);
        return rows.get(projection, groupId, key);
      },
      async list<P extends AnyProjection>(projection: P, groupId: GroupId, page: ListPage) {
        mustOwn(projection);
        return rows.list(projection, groupId, page);
      },
      async count(projection, groupId) {
        mustOwn(projection);
        return rows.count(projection, groupId);
      },
    };
  };
  const toBacklog = (q: Sql, groupId: GroupId, projection: string, events: readonly StoredEvent[]) =>
    q.query('insert into projection_backlog (projection, event_id, group_id) select $1, unnest($2::uuid[]), $3::uuid on conflict do nothing', [
      projection,
      `{${events.map((event) => event.eventId).join(',')}}`,
      groupId,
    ]);

  /**
   * The first step under a group's lock, before the transaction writes an
   * event: read the recorded builds, the one read of projection_builds in the
   * transaction, and fold the backlog an old revision left for the
   * projections this revision owns, in log order, so a decision sees it.
   * Returns the projections another revision owns. The read holds until
   * commit: a swap first takes projection_builds in access exclusive mode
   * (`rebuildIfStale`), so it waits for every transaction that read it, and
   * no new backlog for the group is written while its lock is held.
   */
  const takeBuilds = async (q: Sql, groupId: GroupId): Promise<ReadonlySet<string>> => {
    const builds = await q.query<{ projection: string; fingerprint: string; behind: boolean }>(
      'select projection, fingerprint, exists (select 1 from projection_backlog b where b.group_id = $1::uuid and b.projection = builds.projection) as behind from projection_builds builds',
      [groupId],
    );
    const theirs = theirsIn(builds);
    const behind = new Set(builds.filter((build) => build.behind).map((build) => build.projection));
    for (const projection of registry.projections()) {
      if (theirs.has(projection.name) || !behind.has(projection.name)) continue;
      const late = await q.query<EventRow>(
        `select ${EVENT_COLUMNS} from events where events.event_id in (select event_id from projection_backlog where group_id = $1::uuid and projection = $2) order by events.position`,
        [groupId, projection.name],
      );
      await project(q, [projection], late.map(fromRow));
      await q.query('delete from projection_backlog where group_id = $1::uuid and projection = $2', [groupId, projection.name]);
    }
    return theirs;
  };

  /**
   * Fold a write's events into the live rows of the projections this
   * revision owns, under the group's lock. A projection another revision
   * owns (`theirs`, from `takeBuilds`: this is the old revision, still writing
   * after the new one swapped its rebuild in) gets every event of the write in
   * projection_backlog, since only the owner's definition knows which it
   * folds. The owner folds a group's backlog before that group's next events.
   */
  const projectLive = async (q: Sql, groupId: GroupId, theirs: ReadonlySet<string>, projections: readonly AnyProjection[], events: readonly StoredEvent[]): Promise<void> => {
    if (events.length > 0) for (const projection of theirs) await toBacklog(q, groupId, projection, events);
    await project(q, projections.filter((projection) => !theirs.has(projection.name)), events);
  };

  const builtFingerprint = async (projection: AnyProjection): Promise<string | undefined> => {
    const [row] = await sql.query<{ fingerprint: string }>('select fingerprint from projection_builds where projection = $1', [projection.name]);
    return row?.fingerprint;
  };

  /**
   * A projection that is new or whose definition changed is rebuilt from the
   * log into a store of its own, beside the rows the revision still serving
   * reads and writes, so a deploy never stalls it:
   *
   *   1. under the rebuild lock (`exclusive`, so two starting instances
   *      rebuild it once, and a purge waits for it), the log is folded into a
   *      new 'building' store, a page of REBUILD_PAGE events per short
   *      transaction. Positions come from one identity sequence, so a
   *      position a page skips is a gap: a writer still in flight, or one
   *      that rolled back;
   *   2. the swap is one short transaction: projection_builds locked in access
   *      exclusive mode and the events table in share mode, which wait for every
   *      transaction under a group's lock in flight (a writer opening a new
   *      stream holds no row another transaction can lock) and hold new ones
   *      back; the gaps that have since committed and the events past the last
   *      page are folded in, the new store becomes the definition's built one
   *      (the one it replaces is retired), the projection's backlog is deleted
   *      (the log covers it) and the fingerprint is recorded. No row moves, so
   *      the swap takes as long at a million rows as at ten.
   *
   * Writers wait only for the swap. A gap folded at the swap never lands
   * after a later event of its own group: one writer per group holds the
   * group's lock to commit, so a later position of that group cannot commit
   * before it. A crash leaves a 'building' store, which the next rebuild
   * retires. The old revision keeps reading its own definition's store; the
   * new one takes requests only after the swap (`migrate` returns, then the
   * cloud listens). The poll deletes stores nobody reads (`sweepStores`).
   *
   * Revisions are ordered by when their first instance migrated
   * (cloud_revisions). Only the newest rebuilds: an instance of an older one
   * starting after the swap rebuilds nothing, and its writers queue every
   * event for the builds that are not theirs, as the rest of its instances do.
   * A rollback deploys a new revision (tools/deploy/rollback.sh), so it is
   * the newest and rebuilds. A traffic shift back to an older revision is
   * detected, not handled: that revision rebuilds nothing, and `revisions()`
   * reports it superseded (/api/health answers degraded).
   */
  const rebuildIfStale = async (projection: AnyProjection): Promise<void> => {
    const fingerprint = projectionFingerprint(projection);
    if ((await builtFingerprint(projection)) === fingerprint) return;
    await sql.exclusive(REBUILD_LOCK, async (held) => {
      if ((await builtFingerprint(projection)) === fingerprint) return;
      // The lock is held, so another 'building' store of it is a crashed rebuild's.
      await sql.query("update projection_stores set state = 'retired' where projection = $1 and state = 'building'", [projection.name]);
      const [made] = await sql.query<{ stored: string }>("insert into projection_stores (projection, fingerprint, state) values ($1, $2, 'building') returning stored", [projection.name, fingerprint]);
      if (made === undefined) throw new Error(`no store was made for the rebuild of '${projection.name}'`);
      const into = made.stored;
      const gaps: number[] = [];
      let after = 0;
      /** Fold the events past `after`, page by page, each page in its own transaction (or all in `tx`), noting the positions skipped; a lost lock stops it before a page commits. */
      const foldFrom = async (q: Sql, inOne: boolean) => {
        for (;;) {
          const rows = await q.query<EventRow>(`select ${EVENT_COLUMNS} from events where events.position > $1::bigint order by events.position limit $2::int`, [after, REBUILD_PAGE]);
          if (rows.length === 0) return;
          for (const row of rows) {
            for (let missing = after + 1; missing < Number(row.position); missing += 1) gaps.push(missing);
            after = Number(row.position);
          }
          if (inOne) await project(q, [projection], rows.map(fromRow), into);
          else
            await q.begin(async (tx) => {
              await withoutTimeLimits(tx);
              await project(tx, [projection], rows.map(fromRow), into);
              await held.check();
            });
        }
      };
      await foldFrom(sql, false);
      await sql.begin(async (tx) => {
        await withoutTimeLimits(tx);
        // First projection_builds, which every transaction under a group's lock reads before it writes an event (`takeBuilds`): the swap waits for each to commit, so the builds one read stay true until it does. Then events, for a writer that reads no build (a revision from before projection_builds).
        await tx.query('lock table projection_builds in access exclusive mode');
        await tx.query('lock table events in share mode');
        // No writer is in flight now: a gap that holds an event committed after its page read past it.
        if (gaps.length > 0) {
          const late = await tx.query<EventRow>(`select ${EVENT_COLUMNS} from events where events.position = any($1::bigint[]) order by events.position`, [`{${gaps.join(',')}}`]);
          await project(tx, [projection], late.map(fromRow), into);
        }
        await foldFrom(tx, true);
        await held.check();
        await tx.query("update projection_stores set state = 'retired' where projection = $1 and fingerprint = $2 and state = 'built'", [projection.name, fingerprint]);
        await tx.query("update projection_stores set state = 'built' where stored = $1", [into]);
        await tx.query('delete from projection_backlog where projection = $1', [projection.name]);
        await tx.query(
          'insert into projection_builds (projection, fingerprint) values ($1, $2) on conflict (projection) do update set fingerprint = excluded.fingerprint, built_at = now()',
          [projection.name, fingerprint],
        );
      });
    });
  };

  /**
   * The deploy that first adds projection_stores (`STORES_MIGRATION`) rebuilds nothing. The revision it replaces
   * predates the stores and the backlog: while traffic moves, it keeps writing rows under the projection's own
   * name, which a rebuild swapped in would never see, with no error. So that deploy refuses to start, before any
   * migration, when a definition it declares differs from the recorded build; the revision serving keeps serving.
   * Deploy the stores migration on its own first; once it is applied, every revision writing knows the backlog.
   */
  const refuseFirstStoresDeployWithRebuild = async (tx: Sql, applied: ReadonlySet<number>): Promise<void> => {
    if (applied.has(STORES_MIGRATION) || !applied.has(BUILDS_MIGRATION)) return;
    const builds = await tx.query<{ projection: string; fingerprint: string }>('select projection, fingerprint from projection_builds');
    const changed = builds.filter((build) => registered.has(build.projection) && notMine(build)).map((build) => build.projection);
    if (changed.length === 0) return;
    throw new Error(
      `this deploy adds projection_stores (migration ${String(STORES_MIGRATION)}) and changes ${changed.join(', ')}: a revision from before the stores may still be writing them under their own names, where the rebuild cannot see. Deploy migration ${String(STORES_MIGRATION)} with no projection change first, then this change.`,
    );
  };

  /** The events whose payload carries bearer code keys, by kind: what `append` indexes (kit/bearer-code.ts). */
  const codeIndexes = new Map(registry.features.flatMap((feature) => (feature.bearerCodes?.index ?? []).map((index) => [index.event.kind, index] as const)));
  const codeKeyHex = (secret: Uint8Array, groupId: GroupId, code: string) => Buffer.from(bearerCodeKey(secret, groupId, code)).toString('hex');
  const codeSecrets = (): BearerCodeKeys => {
    if (codeKeys === undefined || !codeKeys.keys.has(codeKeys.mintWith)) throw new Error('no bearer code key is set (CARD_CODE_KEY_SECRET): this cloud mints and resolves no bearer code');
    return codeKeys;
  };
  /**
   * Index the bearer code keys these events carry, in the caller's transaction. A key the group's index
   * already holds throws, which rolls the append back with it; `skipHeld` (a rebuild) passes over it. Answers the rows written.
   */
  const indexCodes = async (q: Sql, events: readonly StoredEvent[], skipHeld = false): Promise<number> => {
    let written = 0;
    for (const event of events) {
      const entries = codeIndexes.get(event.kind)?.entriesOf(event.payload) ?? [];
      for (let at = 0; at < entries.length; at += APPEND_PAGE) {
        const page = entries.slice(at, at + APPEND_PAGE).map((entry) => {
          if (!CODE_KEY.test(entry.codeKey)) throw new Error(`'${event.kind}' ${event.eventId} carries a bearer code key that is not one`);
          return { key_id: entry.keyId, code_key: entry.codeKey, ref: entry.ref };
        });
        const rows = await q.query<{ one: number }>(
          `insert into code_index (group_id, key_id, code_key, ref)
             select $1::uuid, e.key_id, decode(e.code_key, 'hex'), e.ref from jsonb_to_recordset($2::text::jsonb) as e (key_id smallint, code_key text, ref jsonb)
             ${skipHeld ? 'on conflict do nothing' : ''} returning 1 as one`,
          [event.groupId, JSON.stringify(page)],
        );
        written += rows.length;
      }
    }
    return written;
  };

  /**
   * A command body as its receipt keeps it: an HMAC under the identity-key secret, so a body holding a phone stays unreadable.
   * Keys are sorted first, so a retry that sends the same fields in another order is the same body.
   */
  const receiptKey = (groupId: GroupId, body: unknown) => createHmac('sha256', identityKeySecret).update(`command receipt\n${groupId}\n${JSON.stringify(body, sortedKeys)}`).digest('hex');
  /** A rate limit's key as its window is stored: only its HMAC (a plain hash of an IPv4 address is reversed by trying them all). */
  const keyedSecret = (groupId: GroupId, purpose: string, secret: string) => createHmac('sha256', identityKeySecret).update(`keyed secret\n${groupId}\n${purpose}\n${secret}`).digest('hex');
  const rateLimitKey = (address: string) => createHmac('sha256', identityKeySecret).update(`rate limit\n${address}`).digest('hex');
  const keyHex = (groupId: GroupId, record: AnyRecordKind, identity: object) => Buffer.from(identityKey(identityKeySecret, groupId, record, identity)).toString('hex');

  /**
   * A decision's state in one statement however many entries `spec` holds, so every entry is read at one snapshot:
   * the keyed kinds each a recordset of their keys (`at`, the entry's place in `spec`, and its key), each key looked up
   * on its own by primary key (lateral: a join lets the planner, which guesses 100 keys, scan every record of the group),
   * every `records matching` one row of a VALUES list. Each entry answers at most one row, `at` and its value as JSON
   * text; an entry no row answers loads undefined, as does a projection key no row can hold (one with a lone surrogate:
   * Postgres text holds none, and jsonb refuses one). A record's row is locked `for update`, after the across-groups keys
   * are locked. A projection another revision owns is refused before any read.
   */
  const loadState = async (q: Sql, groupId: GroupId, spec: StateSpec, theirs: ReadonlySet<string>): Promise<Record<string, unknown>> => {
    const names = Object.keys(spec);
    const entries = Object.values(spec);
    if (entries.length === 0) return {};
    const values: SqlValue[] = [];
    const $ = (value: SqlValue) => {
      values.push(value);
      return `$${String(values.length)}`;
    };
    let group: string | undefined;
    const inGroup = () => (group ??= `${$(groupId)}::uuid`);
    const rowsOf = [];
    for (const entry of entries) if (entry.from === 'projection row') rowsOf.push({ projection: entry.projection, key: entry.key });
    for (const { projection } of rowsOf) if (theirs.has(projection.name)) throw new ProjectionSuperseded(projection.name);
    await lockAcrossGroups(q, rowsOf.filter(({ key }) => key.isWellFormed()));
    const rows: { at: number; group_id: string; name: string; fingerprint: string; key: string }[] = [];
    const byId: { at: number; record: string; id: string }[] = [];
    const byIdentity: { at: number; record: string; identity_key: string }[] = [];
    const holders: { at: number; record: string; identity_key: string }[] = [];
    const matching: string[] = [];
    entries.forEach((entry, at) => {
      switch (entry.from) {
        case 'projection row':
          if (entry.key.isWellFormed()) rows.push({ at, group_id: rowGroupOf(entry.projection, groupId), name: entry.projection.name, fingerprint: fingerprintOf(entry.projection), key: entry.key });
          return;
        case 'record':
          byId.push({ at, record: entry.record.name, id: entry.id });
          return;
        case 'record by identity':
          byIdentity.push({ at, record: entry.record.name, identity_key: keyHex(groupId, entry.record, entry.identity) });
          return;
        case 'identity holder':
          holders.push({ at, record: entry.record.name, identity_key: keyHex(groupId, entry.record, entry.identity) });
          return;
        case 'records matching': {
          const among = entry.ids === undefined ? '' : ` and id = any(${$(`{${entry.ids.join(',')}}`)}::uuid[])`;
          const where = `group_id = ${inGroup()} and record = ${$(entry.record.name)} and data is not null${among}${entry.where.map((match) => ` and ${conditionOf(match, $)}`).join('')}`;
          const after = entry.after === undefined ? '' : ` and id < ${$(entry.after)}::uuid`;
          matching.push(`(${$(at)}::int, json_build_object(
                    'ids', coalesce((select json_agg(p.id::text order by p.id desc) from (select id from records where ${where}${after} order by id desc limit ${$(entry.limit)}) p), '[]'::json),
                    'count', (select count(*) from records where ${where})
                  )::text)`);
          return;
        }
      }
    });
    const eachOf = (held: readonly object[], columns: string, lookup: string) =>
      [`select t.at, found.v from jsonb_to_recordset(${$(JSON.stringify(held))}::text::jsonb) as t(${columns}) cross join lateral (${lookup}) as found`];
    const identity = () => `from record_identities i join records r on r.group_id = i.group_id and r.record = i.record and r.id = i.id
                   where i.group_id = ${inGroup()} and i.record = t.record and i.identity_key = decode(t.identity_key, 'hex')`;
    const reads = [
      ...(rows.length === 0
        ? []
        : eachOf(rows, 'at int, group_id uuid, name text, fingerprint text, key text', `select row::text as v from projection_rows
                   where group_id = t.group_id and projection = ${builtStore('t.name', 't.fingerprint')} and key = t.key`)),
      ...(byId.length === 0
        ? []
        : eachOf(byId, 'at int, record text, id uuid', `select data::text as v from records
                   where group_id = ${inGroup()} and record = t.record and id = t.id and data is not null limit 1 for update`)),
      ...(byIdentity.length === 0
        ? []
        : eachOf(byIdentity, 'at int, record text, identity_key text', `select json_build_object('id', r.id::text, 'data', r.data)::text as v ${identity()} and r.data is not null limit 1 for update of r`)),
      ...(holders.length === 0
        ? []
        : eachOf(holders, 'at int, record text, identity_key text', `select json_build_object('id', r.id::text, 'erased', r.erased_at is not null)::text as v ${identity()} limit 1 for update of r`)),
      ...(matching.length === 0 ? [] : [`select at, v from (values ${matching.join(', ')}) as m(at, v)`]),
    ];
    const loaded: Record<string, unknown> = Object.fromEntries(names.map((name) => [name, undefined]));
    if (reads.length === 0) return loaded;
    const found = await q.query<{ at: number; v: string }>(`with ${reads.map((read, at) => `e${String(at)} as (${read})`).join(',\n')} ${reads.map((_, at) => `select at, v from e${String(at)}`).join(' union all ')}`, values);
    for (const { at, v } of found) {
      const name = names[at];
      const entry = entries[at];
      if (name !== undefined && entry !== undefined) loaded[name] = loadedOf(entry, JSON.parse(v) as unknown);
    }
    return loaded;
  };

  const loadedOf = (entry: StateEntry, value: unknown): unknown => {
    switch (entry.from) {
      case 'projection row':
        return entry.projection.row.parse(value);
      case 'record':
        return entry.record.schema.parse(value);
      case 'record by identity': {
        const { id, data } = value as { id: string; data: unknown };
        return { id, data: entry.record.schema.parse(data) };
      }
      case 'identity holder':
        return value;
      case 'records matching': {
        const { ids, count } = value as { ids: readonly string[]; count: unknown };
        return { ids: ids.map((id) => RecordId.parse(id)), count: Number(count) };
      }
    }
  };

  /** One `records matching` condition as SQL on `data`: a field missing (absent or JSON null) meets only `missing`, one of another type meets none. */
  const conditionOf = (match: RecordMatch, $: (value: SqlValue) => string): string => {
    const path = `data #> ${$(`{${match.path.join(',')}}`)}::text[]`;
    if ('missing' in match) return `coalesce(jsonb_typeof(${path}), 'null') = 'null'`;
    if ('is' in match) return typeof match.is === 'number' ? `(jsonb_typeof(${path}) = 'number' and (${path})::text::numeric = ${$(match.is)})` : `(${path}) = to_jsonb(${$(match.is)}::text)`;
    const number = `(case when jsonb_typeof(${path}) = 'number' then (${path})::text::numeric end)`;
    return [`${number} is not null`, ...(match.from === undefined ? [] : [`${number} >= ${$(match.from)}`]), ...(match.until === undefined ? [] : [`${number} <= ${$(match.until)}`])].join(' and ');
  };

  /** PDPA erasure: null the data, stamp `erased_at`, drop the identity row unless the retention keeps the key. Converges: erasing nothing, or twice, is no error. */
  const eraseRecord = async (q: Sql, groupId: GroupId, record: AnyRecordKind, id: string, at: Instant): Promise<void> => {
    const keepKey = record.retention.kind === 'until erased' && record.retention.keepIdentityKeyOnErasure;
    await q.query('update records set data = null, erased_at = coalesce(erased_at, $4::timestamptz) where group_id = $1::uuid and record = $2 and id = $3::uuid', [
      groupId,
      record.name,
      id,
      at,
    ]);
    if (!keepKey) await q.query('delete from record_identities where group_id = $1::uuid and record = $2 and id = $3::uuid', [groupId, record.name, id]);
  };

  const applyWrite = async (q: Sql, groupId: GroupId, write: RecordWrite): Promise<void> => {
    switch (write.op) {
      case 'set':
        return writeRecord(q, groupId, write);
      case 'erase': {
        const { record, target } = write;
        if ('id' in target) return eraseRecord(q, groupId, record, target.id, clock());
        const [holder] = await q.query<{ id: string }>("select id::text as id from record_identities where group_id = $1::uuid and record = $2 and identity_key = decode($3, 'hex')", [
          groupId,
          record.name,
          keyHex(groupId, record, target.identity),
        ]);
        if (holder) await eraseRecord(q, groupId, record, holder.id, clock());
        return;
      }
    }
  };

  const writeRecord = async (q: Sql, groupId: GroupId, write: RecordSet): Promise<void> => {
    const { record, id } = write;
    const [held] = await q.query<{ data: string | null; erased: boolean }>(
      'select data::text as data, erased_at is not null as erased from records where group_id = $1::uuid and record = $2 and id = $3::uuid for update',
      [groupId, record.name, id],
    );
    if (held?.erased === true) throw new Error(`${record.name} ${id} is erased: an erased record is never written again`);
    const before = held?.data ? (JSON.parse(held.data) as object) : {};
    const parsed = record.schema.safeParse({ ...before, ...write.set });
    // zod issues name paths and rules, never the input values, so no personal data reaches the message.
    if (!parsed.success) throw new Error(`the write leaves ${record.name} ${id} invalid: ${parsed.error.message}`);
    await q.query(
      `insert into records (group_id, record, id, data, last_written_at) values ($1::uuid, $2, $3::uuid, $4::text::jsonb, $5::timestamptz)
        on conflict (group_id, record, id) do update set data = excluded.data, last_written_at = excluded.last_written_at`,
      [groupId, record.name, id, JSON.stringify(parsed.data), clock()],
    );
    if (record.identity.length === 0) return;
    const key = keyHex(groupId, record, parsed.data);
    await q.query("delete from record_identities where group_id = $1::uuid and record = $2 and id = $3::uuid and identity_key <> decode($4, 'hex')", [
      groupId,
      record.name,
      id,
      key,
    ]);
    const inserted = await q.query(
      "insert into record_identities (group_id, record, identity_key, id) values ($1::uuid, $2, decode($3, 'hex'), $4::uuid) on conflict do nothing returning id",
      [groupId, record.name, key, id],
    );
    if (inserted.length > 0) return;
    const [holder] = await q.query<{ id: string }>("select id::text as id from record_identities where group_id = $1::uuid and record = $2 and identity_key = decode($3, 'hex')", [
      groupId,
      record.name,
      key,
    ]);
    if (holder?.id !== id) throw new Error(`${record.name}: another record already holds this identity`);
  };

  /** `locked`: the head `lockStream` read; `theirs`: the projections another revision owns, from `takeBuilds`. */
  const groupStreamTx = (q: Sql, groupId: GroupId, locked: number, theirs: ReadonlySet<string>): GroupStreamTx => {
    let head = locked;
    return {
      head: async () => Promise.resolve(head as Sequence | 0),
      async append(events) {
        for (const event of events) {
          if (event.streamId !== groupId || event.groupId !== groupId) {
            throw new Error(`event ${event.eventId} is for stream ${event.streamId} of group ${event.groupId}, not the group stream ${groupId}`);
          }
        }
        if (events.length === 0) return [];
        const recordedTime = clock();
        const stored: StoredEvent[] = [];
        for (let at = 0; at < events.length; at += APPEND_PAGE) {
          const page = events.slice(at, at + APPEND_PAGE);
          const rows = await q.query<EventRow>(
            `${INSERT_EVENTS} ${page.map((_, nth) => eventValues(nth)).join(', ')} returning ${EVENT_COLUMNS}`,
            page.flatMap((event, nth) => toRow(event, head + at + nth + 1, recordedTime)),
          );
          stored.push(...rows.map(fromRow).sort((a, b) => a.sequence - b.sequence));
        }
        head += events.length;
        await q.query('update stream_heads set head = $2::bigint where stream_id = $1', [groupId, head]);
        await indexCodes(q, stored);
        return stored;
      },
      async takeInbox() {
        const rows = await q.query<{ seq: string; event: string }>('select seq::text as seq, event::text as event from event_inbox where group_id = $1::uuid and taken_at is null order by seq for update', [groupId]);
        if (rows.length > 0) await q.query('update event_inbox set taken_at = now() where group_id = $1::uuid and seq = any($2::bigint[])', [groupId, `{${rows.map((row) => row.seq).join(',')}}`]);
        return rows.map((row) => JSON.parse(row.event) as NewEvent);
      },
      async eventsOfCommand(commandId) {
        const rows = await q.query<EventRow>(`select ${EVENT_COLUMNS} from events where group_id = $1::uuid and stream_id = $2 and command_id = $3::uuid order by events.sequence`, [
          groupId,
          groupId,
          commandId,
        ]);
        return rows.map(fromRow);
      },
      async receiptOf(commandId, issuer, kind, body) {
        const [held] = await q.query<{ kind: string; body_key: string }>('select kind, body_key from command_receipts where group_id = $1::uuid and command_id = $2::uuid and issuer = $3', [groupId, commandId, issuer]);
        if (held === undefined) return 'none';
        return held.kind === kind && held.body_key === receiptKey(groupId, body) ? 'same' : 'other';
      },
      async keepReceipt(commandId, issuer, kind, body) {
        await q.query('insert into command_receipts (group_id, command_id, issuer, kind, body_key, kept_at) values ($1::uuid, $2::uuid, $3, $4, $5, $6::timestamptz) on conflict do nothing', [
          groupId,
          commandId,
          issuer,
          kind,
          receiptKey(groupId, body),
          clock(),
        ]);
      },
      project: (projections, events) => projectLive(q, groupId, theirs, projections, events),
      async writeRecords(writesGroup, writes) {
        for (const write of writes) await applyWrite(q, writesGroup, write);
      },
      async load<S extends StateSpec>(loadGroup: GroupId, spec: S) {
        return (await loadState(q, loadGroup, spec, theirs)) as LoadedState<S>;
      },
      projections: ownedRows(q, theirs),
      keepStaffAccounts: (keepGroup, accounts) => keepStaffAccounts(q, keepGroup, accounts),
    };
  };

  return {
    withGroupStream: (groupId, work) =>
      sql.begin(async (tx) => {
        const head = await lockStream(tx, groupId);
        return work(groupStreamTx(tx, groupId, head, await takeBuilds(tx, groupId)));
      }),

    async ingest(batch): Promise<IngestAck> {
      const serverClock = clock();
      const events = [...batch.events].sort((a, b) => a.sequence - b.sequence);
      for (const event of events) {
        if (event.streamId !== batch.streamId) throw new EnvelopeRefused(`event ${event.eventId} belongs to stream ${event.streamId}, not ${batch.streamId}`);
      }
      const { groupId } = batch;
      const stranger = events.find((event) => event.groupId !== groupId);
      if (stranger !== undefined) throw new EnvelopeRefused(`event ${stranger.eventId} names group ${stranger.groupId}, not the uploading station's ${groupId}`);
      if (events.length === 0) {
        const [row] = await sql.query<{ cursor: string }>('select cursor::text as cursor from ingest_cursors where group_id = $1::uuid and stream_id = $2', [groupId, batch.streamId]);
        return { outcome: 'accepted', cursor: Number(row?.cursor ?? 0) as Sequence | 0, serverClock };
      }
      const offsetMs = Date.parse(serverClock) - Date.parse(batch.senderClock);
      return sql.begin(async (tx) => {
        await lockStream(tx, groupId);
        const theirs = await takeBuilds(tx, groupId);
        await tx.query('insert into ingest_cursors (group_id, stream_id) values ($1::uuid, $2) on conflict do nothing', [groupId, batch.streamId]);
        const [held] = await tx.query<{ cursor: string }>('select cursor::text as cursor from ingest_cursors where group_id = $1::uuid and stream_id = $2 for update', [groupId, batch.streamId]);
        let cursor = Number(held?.cursor ?? 0);
        const inserted: StoredEvent[] = [];
        let gap = false;
        for (const event of events) {
          if (event.sequence > cursor + 1) {
            gap = true;
            break;
          }
          if (event.sequence <= cursor) {
            // Dealt with already: a repeat only if this very id is booked here, or kept aside here (the cursor stands past an append kept aside, which no other event may land on).
            const [there] = await tx.query<{ event_id: string }>('select event_id::text as event_id from events where group_id = $1::uuid and stream_id = $2 and sequence = $3::bigint', [groupId, event.streamId, event.sequence]);
            if (there?.event_id === event.eventId) continue;
            if (there !== undefined) return { outcome: 'conflict', at: event.sequence, cursor: cursor as Sequence | 0, serverClock };
            const [kept] = await tx.query("select 1 from kept_aside_events where group_id = $1::uuid and stream_id = $2 and sequence = $3::bigint and event_id = $4::uuid and why = 'does not fit'", [groupId, event.streamId, event.sequence, event.eventId]);
            if (kept === undefined) return { outcome: 'conflict', at: event.sequence, cursor: cursor as Sequence | 0, serverClock };
            continue;
          }
          const stored = await insertEvent(tx, event, event.sequence, serverClock, 'on conflict (event_id) do nothing');
          // Not inserted: its id is held at another place, since nothing holds this sequence yet.
          if (!stored) throw new EnvelopeRefused(`event ${event.eventId} is already held at another place than ${event.streamId} #${String(event.sequence)}`);
          inserted.push(stored);
          cursor += 1;
        }
        await tx.query('update ingest_cursors set cursor = $2::bigint, last_upload_at = $3::timestamptz, clock_offset_ms = $4::bigint where group_id = $5::uuid and stream_id = $1', [
          batch.streamId,
          cursor,
          serverClock,
          offsetMs,
          groupId,
        ]);
        await projectLive(tx, groupId, theirs, registry.projections(), inserted);
        return { outcome: gap ? 'gap' : 'accepted', cursor: cursor as Sequence | 0, serverClock };
      });
    },

    async stationStream(groupId, streamId, sent) {
      const [row] = await sql.query<{ cursor: string }>('select cursor::text as cursor from ingest_cursors where group_id = $1::uuid and stream_id = $2', [groupId, streamId]);
      const cursor = Number(row?.cursor ?? 0) as Sequence | 0;
      if (sent.length === 0) return { cursor, booked: new Set() };
      const held = await sql.query<{ event_id: string; sequence: string }>('select event_id::text as event_id, sequence::text as sequence from events where group_id = $1::uuid and stream_id = $2 and event_id = any($3::uuid[])', [
        groupId,
        streamId,
        `{${sent.map((event) => event.eventId).join(',')}}`,
      ]);
      const at = new Map(held.map((one) => [one.event_id, Number(one.sequence)]));
      return { cursor, booked: new Set(sent.filter((event) => at.get(event.eventId) === event.sequence).map((event) => event.eventId)) };
    },

    async storeRestoreNumber() {
      const [row] = await sql.query<{ restore_number: string }>('select restore_number::text as restore_number from store_restore_number');
      return Number(row?.restore_number ?? 0);
    },

    async raiseStoreRestoreNumber(at) {
      const [row] = await sql.query<{ restore_number: string }>('update store_restore_number set restore_number = greatest(restore_number + 1, $1::bigint) returning restore_number::text as restore_number', [Date.parse(at)]);
      if (row === undefined) throw new Error('store_restore_number holds no row: migration 24 did not run');
      return Number(row.restore_number);
    },

    async keepAside(kept) {
      const receivedAt = clock();
      const offsetMs = Date.parse(receivedAt) - Date.parse(kept.senderClock);
      return sql.begin(async (tx) => {
        for (const event of kept.events) {
          const trading = (event as { readonly trading?: unknown }).trading;
          await tx.query(
            `insert into kept_aside_events (group_id, stream_id, sequence, event_id, why, body, trading, sender_clock, received_at, login_hash)
              values ($1::uuid, $2, $3::bigint, $4::uuid, $5, $6::text::jsonb, $7::text::jsonb, $8::timestamptz, $9::timestamptz, $10) on conflict do nothing`,
            [kept.groupId, kept.streamId, event.sequence, event.eventId, kept.why, JSON.stringify(event), trading === undefined ? null : JSON.stringify(trading), kept.senderClock, receivedAt, kept.loginHash],
          );
        }
        if (kept.cursorTo === undefined) {
          const [held] = await tx.query<{ cursor: string }>('select cursor::text as cursor from ingest_cursors where group_id = $1::uuid and stream_id = $2', [kept.groupId, kept.streamId]);
          return Number(held?.cursor ?? 0) as Sequence | 0;
        }
        await tx.query('insert into ingest_cursors (group_id, stream_id) values ($1::uuid, $2) on conflict do nothing', [kept.groupId, kept.streamId]);
        const [held] = await tx.query<{ cursor: string }>('select cursor::text as cursor from ingest_cursors where group_id = $1::uuid and stream_id = $2 for update', [kept.groupId, kept.streamId]);
        const cursor = Number(held?.cursor ?? 0);
        const from = Math.min(...kept.events.map((event) => event.sequence));
        // The cursor moves past the run only from within it: a run that starts past the cursor would skip a gap.
        const after = cursor >= from - 1 && cursor < kept.cursorTo ? kept.cursorTo : cursor;
        await tx.query('update ingest_cursors set cursor = $3::bigint, last_upload_at = $4::timestamptz, clock_offset_ms = $5::bigint where group_id = $1::uuid and stream_id = $2', [kept.groupId, kept.streamId, after, receivedAt, offsetMs]);
        return after as Sequence | 0;
      });
    },

    async readStream(streamId, after, limit) {
      const rows = await sql.query<EventRow>(`select ${EVENT_COLUMNS} from events where stream_id = $1 and sequence > $2::bigint order by events.sequence limit $3::int`, [
        streamId,
        after,
        limit,
      ]);
      return rows.map(fromRow);
    },

    async readGroup(groupId, after, limit) {
      const rows = await sql.query<EventRow>(`select ${EVENT_COLUMNS} from events where group_id = $1::uuid and position > $2::bigint order by events.position limit $3::int`, [
        groupId,
        Number(after),
        limit,
      ]);
      const last = rows.at(-1);
      return { events: rows.map(fromRow), next: last ? (last.position as GroupCursor) : after };
    },

    async groupsWithEvents() {
      const rows = await sql.query<{ group_id: string }>('select distinct group_id::text as group_id from events');
      return rows.map((row) => row.group_id as GroupId);
    },

    projections: projectionRows(sql),

    records: {
      async get(record, groupId, id) {
        const [row] = await sql.query<{ data: string }>('select data::text as data from records where group_id = $1::uuid and record = $2 and id = $3::uuid and data is not null', [
          groupId,
          record.name,
          id,
        ]);
        return row ? (record.schema.parse(JSON.parse(row.data)) as never) : null;
      },
      async erase(record, groupId, id, at) {
        await sql.begin((tx) => eraseRecord(tx, groupId, record, id, at));
      },
      async holderOf(record, groupId, identity) {
        const [row] = await sql.query<{ id: string }>(
          `select r.id::text as id
             from record_identities i join records r on r.group_id = i.group_id and r.record = i.record and r.id = i.id
            where i.group_id = $1::uuid and i.record = $2 and i.identity_key = decode($3, 'hex') and r.data is not null`,
          [groupId, record.name, keyHex(groupId, record, identity)],
        );
        return row ? RecordId.parse(row.id) : null;
      },
      async sweepExpired(record, now) {
        if (record.retention.kind !== 'expires') return 0;
        const cutoff = new Date(Date.parse(now) - record.retention.hoursAfterLastWrite * 3_600_000).toISOString();
        const [row] = await sql.query<{ n: number }>(
          `with gone as (delete from records where record = $1 and last_written_at < $2::timestamptz returning group_id, id),
                keys as (delete from record_identities i using gone where i.group_id = gone.group_id and i.record = $1 and i.id = gone.id returning 1)
           select count(*)::int as n from gone`,
          [record.name, cutoff],
        );
        return row?.n ?? 0;
      },
    },

    async read<S extends StateSpec>(groupId: GroupId, spec: S) {
      // No lock: a swap committed during the loads is not seen, as for any read outside a transaction.
      const theirs = theirsIn(await sql.query<{ projection: string; fingerprint: string }>('select projection, fingerprint from projection_builds'));
      return (await loadState(sql, groupId, spec, theirs)) as LoadedState<S>;
    },

    inbox: {
      put: (groupId, commandId, events) =>
        sql.begin(async (tx) => {
          const first = await tx.query<{ one: number }>('insert into inbox_commands (group_id, command_id) values ($1::uuid, $2::uuid) on conflict do nothing returning 1 as one', [groupId, commandId]);
          if (first.length === 0) return [];
          const kept: NewEvent[] = [];
          for (const event of events) {
            const minute = new Date(event.eventTime).toISOString().slice(0, 16);
            const rows = await tx.query<{ seq: string }>(
              'insert into event_inbox (group_id, dedupe, event) values ($1::uuid, $2, $3::text::jsonb) on conflict (group_id, dedupe) do nothing returning seq::text as seq',
              [groupId, `${event.kind}\n${JSON.stringify(event.payload)}\n${minute}`, JSON.stringify(event)],
            );
            if (rows.length > 0) kept.push(event);
          }
          return kept;
        }),
      async waiting(groupId) {
        const rows = await sql.query<{ one: number }>('select 1 as one from event_inbox where group_id = $1::uuid and taken_at is null limit 1', [groupId]);
        return rows.length > 0;
      },
    },

    keyedSecret,
    codes: {
      // eslint-disable-next-line @typescript-eslint/require-await -- async so a missing key rejects like every other store call
      async mint(groupId, count) {
        const { mintWith, keys } = codeSecrets();
        const secret = keys.get(mintWith);
        if (secret === undefined) throw new Error('no bearer code key is set');
        const drawn = new Set<string>();
        // randomInt draws from the operating system's source and rejects the remainder, so each character is uniform.
        while (drawn.size < count) drawn.add(Array.from({ length: BEARER_CODE_LENGTH }, () => BEARER_CODE_ALPHABET[randomInt(BEARER_CODE_ALPHABET.length)]).join(''));
        return { keyId: mintWith, codes: [...drawn].map((code) => ({ code, codeKey: codeKeyHex(secret, groupId, code) })) };
      },
      async resolve(groupId, code) {
        const { keys } = codeSecrets();
        const hashes = [...keys.values()].map((secret) => codeKeyHex(secret, groupId, code));
        const [found] = await sql.query<{ ref: string }>(
          "select ref::text as ref from code_index where group_id = $1::uuid and code_key in (select decode(k, 'hex') from unnest($2::text[]) as k) limit 1",
          [groupId, `{${hashes.join(',')}}`],
        );
        return found === undefined ? null : (JSON.parse(found.ref) as BearerRef);
      },
      reindex: () =>
        sql.begin(async (tx) => {
          const kinds = `{${[...codeIndexes.keys()].map((kind) => `"${kind}"`).join(',')}}`;
          const pageAfter = (after: number) => tx.query<EventRow>(`select ${EVENT_COLUMNS} from events where kind = any($1::text[]) and position > $2::bigint order by events.position limit $3::int`, [kinds, after, REBUILD_PAGE]);
          let written = 0;
          for (let rows = await pageAfter(0); rows.length > 0; rows = await pageAfter(Number(rows.at(-1)?.position))) written += await indexCodes(tx, rows.map(fromRow), true);
          return written;
        }),
    },

    receipts: {
      async sweep(before) {
        const rows = await sql.query<{ one: number }>('delete from command_receipts where kept_at < $1::timestamptz returning 1 as one', [before]);
        return rows.length;
      },
    },

    rateLimits: {
      async hit(route, address, limit, at) {
        const now = Date.parse(at);
        const [row] = await sql.query<{ hits: number; window_end: string }>(
          `insert into rate_limit_windows (route, address_hash, window_end, hits) values ($1, $2, $4::timestamptz, 1)
            on conflict (route, address_hash) do update set
              hits = case when rate_limit_windows.window_end <= $3::timestamptz then 1 else rate_limit_windows.hits + 1 end,
              window_end = case when rate_limit_windows.window_end <= $3::timestamptz then excluded.window_end else rate_limit_windows.window_end end
            returning hits, ${utc('window_end')} as window_end`,
          [route, rateLimitKey(address), at, new Date(now + limit.windowMs).toISOString()],
        );
        if (row === undefined || row.hits <= limit.max) return { ok: true };
        return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((Date.parse(row.window_end) - now) / 1000)) };
      },
      async clear(route, address) {
        await sql.query('delete from rate_limit_windows where route = $1 and address_hash = $2', [route, rateLimitKey(address)]);
      },
      async hits(route, address, at) {
        const [row] = await sql.query<{ hits: number }>('select hits from rate_limit_windows where route = $1 and address_hash = $2 and window_end > $3::timestamptz', [route, rateLimitKey(address), at]);
        return row?.hits ?? 0;
      },
      async giveBack(route, address) {
        await sql.query('update rate_limit_windows set hits = hits - 1 where route = $1 and address_hash = $2 and hits > 0', [route, rateLimitKey(address)]);
      },
      async sweep(before) {
        const rows = await sql.query<{ one: number }>('delete from rate_limit_windows where window_end < $1::timestamptz returning 1 as one', [before]);
        return rows.length;
      },
    },

    stationSync: {
      async seen(groupId, pull) {
        await sql.query(
          `insert into station_sync_seen (group_id, station_id, pulled_at, through, blocked) values ($1, $2, $3::timestamptz, $4, $5::jsonb)
            on conflict (group_id, station_id) do update set pulled_at = excluded.pulled_at, through = excluded.through, blocked = excluded.blocked`,
          [groupId, pull.stationId, pull.pulledAt, pull.through, pull.blocked === null ? null : JSON.stringify(pull.blocked)],
        );
      },
      async all(groupId) {
        const rows = await sql.query<{ station_id: string; pulled_at: string; through: string; blocked: StationPull['blocked'] }>(
          `select station_id, ${utc('pulled_at')} as pulled_at, through::text as through, blocked from station_sync_seen where group_id = $1 order by station_id`,
          [groupId],
        );
        return rows.map((row) => ({ stationId: row.station_id as StationId, pulledAt: row.pulled_at as Instant, through: Number(row.through) as Sequence | 0, blocked: row.blocked }));
      },
    },

    exclusively: (key, work) => sql.exclusive(key, work),

    staff: staffAccountRows(sql),

    groups: {
      async open(groupId, at) {
        await sql.query('insert into groups (group_id, opened_at) values ($1::uuid, $2::timestamptz) on conflict (group_id) do nothing', [groupId, at]);
      },
      async exists(groupId) {
        const rows = await sql.query<{ one: number }>('select 1 as one from groups where group_id = $1::uuid', [groupId]);
        return rows.length > 0;
      },
    },

    outcomes: {
      async append(groupId, row) {
        await sql.query('insert into command_outcomes (group_id, decided_at, row) values ($1::uuid, $2::timestamptz, $3::text::jsonb)', [groupId, row.decidedAt, JSON.stringify(row)]);
      },
      async list(groupId, page) {
        const rows = await sql.query<{ position: string; row: string }>(
          `select position::text as position, row::text as row from command_outcomes
            where group_id = $1::uuid and ($2::bigint is null or position < $2::bigint) and row @> $3::text::jsonb
            order by position desc limit $4::int`,
          [groupId, page.after ?? null, JSON.stringify(page.filter ?? {}), page.limit],
        );
        return rows.map((row) => CommandOutcomeRow.parse({ ...(JSON.parse(row.row) as object), position: row.position }));
      },
      async sweep(before) {
        const [row] = await sql.query<{ n: number }>('with gone as (delete from command_outcomes where decided_at < $1::timestamptz returning 1) select count(*)::int as n from gone', [before]);
        await sql.query('delete from rejection_counts where window_start < $1::timestamptz', [before]);
        // A taken inbox row only keeps its minute; a day later nothing can collide with it.
        await sql.query("delete from event_inbox where taken_at < now() - interval '1 day'");
        await sql.query("delete from inbox_commands where put_at < now() - interval '1 day'");
        return row?.n ?? 0;
      },
      async countRejection(reason, route, at) {
        await sql.query(
          `insert into rejection_counts (reason, route, window_start, count) values ($1, $2, date_trunc('hour', $3::timestamptz), 1)
            on conflict (reason, route, window_start) do update set count = rejection_counts.count + 1`,
          [reason, route, at],
        );
      },
      async rejections(limit) {
        const rows = await sql.query<{ reason: RejectionReason; route: string; window_start: string; count: string }>(
          `select reason, route, ${utc('window_start')} as window_start, count::text as count from rejection_counts order by window_start desc, reason, route limit $1::int`,
          [limit],
        );
        return rows.map((row) => ({ reason: row.reason, route: row.route, windowStart: Instant.parse(row.window_start), count: Number(row.count) }));
      },
    },

    processCursors: {
      async get(groupId, process) {
        const [row] = await sql.query<{ cursor: string }>('select cursor::text as cursor from process_cursors where group_id = $1::uuid and process = $2', [groupId, process]);
        return row ? (row.cursor as GroupCursor) : GROUP_CURSOR_START;
      },
      async set(groupId, process, cursor) {
        await sql.query(
          `insert into process_cursors (group_id, process, cursor) values ($1::uuid, $2, $3::bigint)
            on conflict (group_id, process) do update set cursor = excluded.cursor`,
          [groupId, process, Number(cursor)],
        );
      },
      async start(groupId, processes) {
        if (processes.length === 0) return;
        await sql.query(
          `insert into process_cursors (group_id, process, cursor)
            select $1::uuid, named.process,
              case when exists (select 1 from process_cursors where group_id = $1::uuid)
                then coalesce((select max(position) from events where group_id = $1::uuid), 0)
                else 0 end
            from jsonb_array_elements_text($2::jsonb) as named(process)
            on conflict (group_id, process) do nothing`,
          [groupId, JSON.stringify(processes)],
        );
      },
    },

    async foldBacklog() {
      const behind = await sql.query<{ group_id: string }>('select distinct group_id::text as group_id from projection_backlog');
      for (const { group_id } of behind) {
        const groupId = group_id as GroupId;
        await sql.begin(async (tx) => {
          await lockStream(tx, groupId);
          await takeBuilds(tx, groupId);
        });
      }
    },

    async heartbeat() {
      await sql.query('update cloud_revisions set last_seen = now() where revision = $1', [revision]);
    },

    async sweepStores() {
      // Deletable: a retired store, or a built one of a definition that is not the build in force and that no revision seen within SERVING_WINDOW reads.
      const idle = `(s.state = 'retired' or (s.state = 'built'
        and s.fingerprint is distinct from (select fingerprint from projection_builds b where b.projection = s.projection)
        and not exists (select 1 from cloud_revisions r where r.last_seen > now() - ${SERVING_WINDOW} and s.projection || '@' || s.fingerprint = any(r.projections))))`;
      const stores = await sql.query<{ stored: string }>(`select stored from projection_stores s where ${idle} order by created_at`);
      let batches = 0;
      for (const { stored } of stores) {
        for (;;) {
          if (batches >= SWEEP_BATCHES) return;
          batches += 1;
          // The rule is checked again in the delete itself, so a store a revision starts reading meanwhile keeps its rows.
          const gone = await sql.query(
            `delete from projection_rows where ctid = any(array(select ctid from projection_rows where projection = $1 limit $2::int))
              and exists (select 1 from projection_stores s where s.stored = $1 and ${idle}) returning 1`,
            [stored, SWEEP_BATCH],
          );
          if (gone.length < SWEEP_BATCH) break;
        }
        await sql.query(`delete from projection_stores s where s.stored = $1 and ${idle} and not exists (select 1 from projection_rows where projection = $1)`, [stored]);
      }
    },

    async revisions() {
      const [row] = await sql.query<{ newest: string }>('select revision as newest from cloud_revisions order by registered desc limit 1');
      return { mine: revision, newest: row?.newest ?? revision };
    },

    async migrate() {
      const superseded = await sql.begin(async (tx) => {
        await withoutTimeLimits(tx);
        await tx.query(`select pg_advisory_xact_lock(${String(MIGRATION_LOCK)})`);
        await tx.exec('create table if not exists schema_migrations (version int primary key, applied_at timestamptz not null default now())');
        const applied = new Set((await tx.query<{ version: number }>('select version from schema_migrations')).map((row) => row.version));
        await refuseFirstStoresDeployWithRebuild(tx, applied);
        for (const migration of MIGRATIONS) {
          if (applied.has(migration.version)) continue;
          await tx.exec(readFileSync(new URL(`./${migration.file}`, import.meta.url), 'utf8'));
          await tx.query('insert into schema_migrations (version) values ($1::int)', [migration.version]);
        }
        // A restart keeps the revision's first place; it only refreshes the heartbeat.
        await tx.query('insert into cloud_revisions (revision, projections) values ($1, $2::text[]) on conflict (revision) do update set last_seen = now()', [
          revision,
          `{${registry.projections().map((projection) => `"${projection.name}@${fingerprintOf(projection)}"`).join(',')}}`,
        ]);
        // Rows from before projection_stores live under the projection's own name: they are the built store of the build in force (a data migration, run until every build has its store).
        await tx.query(
          `insert into projection_stores (stored, projection, fingerprint, state)
            select builds.projection, builds.projection, builds.fingerprint, 'built' from projection_builds builds
            where not exists (select 1 from projection_stores s where s.projection = builds.projection and s.fingerprint = builds.fingerprint and s.state = 'built')
            on conflict do nothing`,
        );
        const [later] = await tx.query<{ n: number }>('select count(*)::int as n from cloud_revisions where registered > (select registered from cloud_revisions where revision = $1)', [revision]);
        return (later?.n ?? 0) > 0;
      });
      if (superseded) return;
      await sql.exclusive(INDEX_LOCK, () =>
        // A concurrent build waits for every transaction older than it and reads the whole table: no time limit fits it.
        sql.unlimited(async (q) => {
          const concurrently = q.concurrently ? ' concurrently' : '';
          for (const index of INDEXES) {
            const [held] = await q.query<{ valid: boolean }>('select indisvalid as valid from pg_index where indexrelid = to_regclass($1)', [index.name]);
            // A concurrent build that failed leaves its index invalid: it is dropped and built again.
            if (held?.valid === false) await q.exec(`drop index${concurrently} if exists ${index.name}`);
            await q.exec(`create index${concurrently} if not exists ${index.name} on ${index.on}`);
          }
        }),
      );
      for (const projection of outletsFirst(registry.projections()).flat()) await rebuildIfStale(projection);
      // A projection this revision no longer declares: an old revision still writing it sees no build, so owns it and keeps its rows.
      const names = `{${[...registered.keys()].join(',')}}`;
      await sql.begin(async (tx) => {
        await withoutTimeLimits(tx);
        await tx.query('delete from projection_builds where projection <> all($1::text[])', [names]);
        await tx.query('delete from projection_backlog where projection <> all($1::text[])', [names]);
      });
    },

    purge: (groupId, choose) =>
      sql.begin(async (tx) => {
        // Wait out a rebuild in flight, of any revision's projection, and hold new ones back: its shadow rows were folded from events this purge deletes.
        await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [REBUILD_LOCK]);
        await lockStream(tx, groupId);
        const pageAfter = (after: number) =>
          tx.query<EventRow>(`select ${EVENT_COLUMNS} from events where group_id = $1::uuid and position > $2::bigint order by events.position limit $3::int`, [groupId, after, REBUILD_PAGE]);
        const events: StoredEvent[] = [];
        for (let rows = await pageAfter(0); rows.length > 0; rows = await pageAfter(Number(rows.at(-1)?.position))) events.push(...rows.map(fromRow));
        const chosen = choose(events);
        if (chosen.eventIds.length === 0 && chosen.ids.length === 0) return chosen;
        // An across-groups row is not the group's to rebuild: refuse to delete an event one folds, and rebuild only the group's own.
        const own = registry.projections().filter((projection) => projection.acrossGroups !== true);
        const shared = registry.projections().filter((projection) => projection.acrossGroups === true);
        const picked = new Set(chosen.eventIds);
        const feedsShared = events.find((event) => picked.has(event.eventId) && shared.some((projection) => rowKeyOf(projection, event) !== null));
        if (feedsShared !== undefined) throw new Error(`purge: '${feedsShared.kind}' ${feedsShared.eventId} feeds a projection across groups, which a purge of one group does not rebuild`);
        const array = (values: readonly string[]) => `{${values.join(',')}}`;
        const ids = array(chosen.ids);
        const eventIds = array(chosen.eventIds);
        const namesOne = (column: string) => `exists (select 1 from unnest($2::text[]) as named (id) where ${column}::text like '%' || named.id || '%')`;
        // DDL is transactional: the trigger is off only inside this transaction, and only for this delete.
        await tx.exec('alter table events disable trigger events_no_update_or_delete');
        await tx.query('delete from events where group_id = $1::uuid and event_id = any($2::uuid[])', [groupId, eventIds]);
        await tx.exec('alter table events enable trigger events_no_update_or_delete');
        // A kept-aside body is a station event as sent, so it may name a purged id: it goes with the events it copies.
        await tx.exec('alter table kept_aside_events disable trigger kept_aside_no_update_or_delete');
        await tx.query(`delete from kept_aside_events where group_id = $1::uuid and (event_id = any($3::uuid[]) or ${namesOne('body')})`, [groupId, ids, eventIds]);
        await tx.exec('alter table kept_aside_events enable trigger kept_aside_no_update_or_delete');
        const records = await tx.query<{ record: string; id: string }>(`delete from records where group_id = $1::uuid and (id::text = any($2::text[]) or ${namesOne('data')}) returning record, id::text as id`, [groupId, ids]);
        for (const { record, id } of records) await tx.query('delete from record_identities where group_id = $1::uuid and record = $2 and id = $3::uuid', [groupId, record, id]);
        await tx.query(`delete from event_inbox where group_id = $1::uuid and ${namesOne('event')}`, [groupId, ids]);
        await tx.query(`delete from command_outcomes where group_id = $1::uuid and ${namesOne('row')}`, [groupId, array([...chosen.ids, ...chosen.eventIds])]);
        const purgedIds = new Set(chosen.eventIds);
        const purgedCommands = events.filter((event) => purgedIds.has(event.eventId)).map((event) => event.commandId);
        await tx.query('delete from command_receipts where group_id = $1::uuid and command_id = any($2::uuid[])', [groupId, array(purgedCommands)]);
        // A projection another revision owns is left to it: its rows go, and every kept event is queued for it to fold again.
        const theirs = theirsIn(await tx.query<{ projection: string; fingerprint: string }>('select projection, fingerprint from projection_builds'));
        const held = await tx.query<{ projection: string }>(
          'select distinct s.projection from projection_rows r join projection_stores s on s.stored = r.projection where r.group_id = $1::uuid',
          [groupId],
        );
        const requeued = held.map((row) => row.projection).filter((name) => theirs.has(name));
        const refolded = own.filter((projection) => !theirs.has(projection.name));
        await tx.query('delete from projection_rows where group_id = $1::uuid', [groupId]);
        await tx.query('delete from projection_backlog where group_id = $1::uuid and projection = any($2::text[])', [groupId, array([...refolded.map((projection) => projection.name), ...requeued])]);
        const gone = new Set(chosen.eventIds);
        const kept = events.filter((event) => !gone.has(event.eventId));
        // The code index follows the events: the keys of a deleted event go with it.
        await tx.query('delete from code_index where group_id = $1::uuid', [groupId]);
        await indexCodes(tx, kept);
        if (kept.length > 0) for (const name of requeued) await toBacklog(tx, groupId, name, kept);
        for (const projections of outletsFirst(refolded)) for (let at = 0; at < kept.length && projections.length > 0; at += REBUILD_PAGE) await project(tx, projections, kept.slice(at, at + REBUILD_PAGE));
        return chosen;
      }),
  };
}
