import type { CommandOutcomeRow, NewCommandOutcome } from '../runtime/outcome-log.ts';
import type {
  AnyProjection,
  AnyRecordKind,
  BearerRef,
  CommandId,
  DataOf,
  EventId,
  GroupId,
  IdentityOf,
  Instant,
  LoadedState,
  NewEvent,
  Personal,
  RateLimit,
  RecordId,
  RecordWrite,
  RecordsReader,
  Sequence,
  StaffId,
  StateSpec,
  StationId,
  StationStream,
  StoreRestoreNumber,
  StoredEvent,
  StreamId,
} from '@makan/contracts';

/**
 * The store: the event store seam's cloud adapter (Postgres) plus the
 * projection rows, the process cursors and the personal records, because the
 * group runtime needs all four inside one transaction. One interface, one
 * implementation (pg-store.ts) over two drivers (PGlite in-process, `postgres`
 * to a server). The contract test in tests/store.contract.test.ts runs the
 * same suite against both.
 *
 * Depth: behind `withGroupStream` sit the per-stream lock, the sequence
 * allocation, the envelope column mapping, the projection fold, the state a
 * handler loads, and the record identity index keyed by HMAC (identity-key.ts). A caller writes the decision loop (runtime/group-runtime.ts)
 * and never a SQL string.
 */
export interface Store {
  /**
   * Run `work` holding the group stream's write lock, in one transaction.
   * Commit on return, roll back on throw. ADR 0005 A.2: a stream has one
   * writer; this is where that is enforced for the cloud's own stream.
   */
  withGroupStream<T>(groupId: GroupId, work: (tx: GroupStreamTx) => Promise<T>): Promise<T>;

  /** ADR 0012 D4: the one ingest contract. Idempotent; never reorders; holds a gap; answers a clash, booking nothing of its batch. */
  ingest(batch: IngestBatch): Promise<IngestAck>;

  /** What the cloud holds of a station stream at an upload: how far it has dealt with it (booked or kept aside), and which of `events` it booked, each at its own place. */
  stationStream(groupId: GroupId, streamId: StationStream, events: readonly { readonly sequence: Sequence; readonly eventId: EventId }[]): Promise<{ readonly cursor: Sequence | 0; readonly booked: ReadonlySet<EventId> }>;

  /**
   * Keep the bodies of `events` aside, never booked or projected (fnb-pos
   * station-stream-epoch.md 10.2): each row once by (stream, sequence, event
   * id), however often it is sent. With `cursorTo`, the stream's cursor moves
   * there in the same transaction, when it stands within the kept run (at
   * `from - 1` or past it) and below it: the cloud has dealt with the run.
   * Answers the cursor after.
   */
  keepAside(kept: KeptAside): Promise<Sequence | 0>;

  /** The store's restore number (StoreRestoreNumber, @makan/contracts): 0 until the restore runbook first raises it. Every upload and pull answer names it. */
  storeRestoreNumber(): Promise<StoreRestoreNumber>;

  /**
   * The restore runbook's step, once a restored database serves again: raises
   * the restore number to the later of one past the held value and `at` in
   * milliseconds, so it never repeats one that a copy since restored away
   * named, and answers it. Stations that see it check every stream again.
   */
  raiseStoreRestoreNumber(at: Instant): Promise<StoreRestoreNumber>;

  /** Read a stream in sequence order from `after`. For replay, rebuild, plugins and the CLI. */
  readStream(streamId: StreamId, after: Sequence | 0, limit: number): Promise<readonly StoredEvent[]>;

  /** Events of a group across all its streams in recorded order, for process cursors and group-wide rebuilds. */
  readGroup(groupId: GroupId, afterRecordedCursor: GroupCursor, limit: number): Promise<{ events: readonly StoredEvent[]; next: GroupCursor }>;

  /** Every group that has an event, for the dispatcher's poll. */
  groupsWithEvents(): Promise<readonly GroupId[]>;

  /** Projection rows outside a transaction, for queries. Rows are what they are at the last commit. */
  readonly projections: ProjectionRows;
  /** Personal records, read side, for queries and process managers. */
  readonly records: RecordsReader & RecordRedaction & RecordHolders;
  /** Process cursors. */
  readonly processCursors: ProcessCursors;
  /** The groups that exist: only an opened group takes a command or gets an outcome row (R-022). */
  readonly groups: Groups;
  /** Sign-in's accounts and sessions (staff_accounts, staff_sessions): their one writer, beside `GroupStreamTx.keepStaffAccounts`. */
  readonly staff: StaffAccountRows;
  /** The command outcome log: one row per answered command, outside every stream and transaction of one. */
  readonly outcomes: CommandOutcomes;
  /** A handler's `load`, read as last committed, without the group's lock: for a deferred command. */
  read<S extends StateSpec>(groupId: GroupId, spec: S): Promise<LoadedState<S>>;
  /** Events of deferred commands, waiting for the lock (R-022). */
  readonly inbox: EventInbox;
  /** Bearer codes (kit/bearer-code.ts): minted, keyed and found here, the only place that holds their secret. */
  readonly codes: BearerCodes;
  /** The keyed hash of a secret a person typed (kit/keyed-secret.ts), as hex: an HMAC whose key is held outside the database. */
  keyedSecret(groupId: GroupId, purpose: string, secret: string): string;
  /** The per-IP limits' counters, shared by every cloud instance on the database. */
  readonly rateLimits: RateLimitCounters;
  readonly receipts: CommandReceipts;
  /** When each station last pulled its cloud (station sync, fnb-pos docs/spec/station-sync.md 5): an operational row per station, overwritten by each pull. */
  readonly stationSync: StationSyncSeen;
  /** Run `work` as the only holder of `key` across every cloud instance on the database, waiting for it (the dispatcher's run of one group); `work` calls `held.check()` before each side effect. */
  exclusively<T>(key: string, work: (held: LockHeld) => Promise<T>): Promise<T>;
  /** Fold the projection backlog of each group that has one, under the group's lock: the events an old revision wrote after a deploy swapped in a rebuilt projection, for groups with no write since. The dispatcher's poll runs it. */
  foldBacklog(): Promise<void>;
  /** Refresh this revision's heartbeat (cloud_revisions.last_seen): a store of a definition a revision seen within the last 10 minutes reads is never swept. The dispatcher's poll runs it first, whatever else fails. */
  heartbeat(): Promise<void>;
  /** Delete a batch of the rows of stores no revision still serving reads (a definition another deploy replaced): the dispatcher's poll runs it, outside every lock. */
  sweepStores(): Promise<void>;
  /** This process's deployed revision and the newest one registered (cloud_revisions): when they differ this one is superseded, and rebuilt nothing at `migrate`. */
  revisions(): Promise<{ readonly mine: string; readonly newest: string }>;
  /** Apply schema.sql and migrations. Idempotent. */
  migrate(): Promise<void>;
  /**
   * Delete from a group what `choose` picks of its events, the one way past
   * the log's append-only trigger (a one-off removal before launch, never a
   * correction: corrections are compensating events). Under the group stream's
   * lock, in one transaction: reads every event of the group, calls `choose`
   * (which throws to change nothing), deletes the events it names, the records
   * whose id is one of its ids or whose data names one (with their identity
   * keys), the inbox and outcome rows that name one or a deleted event, the
   * receipts of the deleted events' commands, then
   * rebuilds every projection row of the group from the events that stay. A
   * projection across groups is not the group's: an event one of them folds
   * is refused, and their rows are left as they are.
   */
  purge<P extends Purge>(groupId: GroupId, choose: (events: readonly StoredEvent[]) => P): Promise<P>;
}

export interface Purge {
  readonly eventIds: readonly string[];
  readonly ids: readonly string[];
}

/** A lock `exclusively` holds: `check` throws LockLost once the lock went with its connection, so the work stops before its next side effect. */
export interface LockHeld {
  check(): Promise<void>;
}

export class LockLost extends Error {
  readonly key: string;
  constructor(key: string) {
    super(`the lock '${key}' was lost with its connection`);
    this.name = 'LockLost';
    this.key = key;
  }
}

export interface GroupStreamTx {
  /** Current head of the group stream, under the lock. */
  head(): Promise<Sequence | 0>;
  /** Append in order; sequences are head+1.. ; `recordedTime` is the server clock. Returns the stored envelopes. */
  append(events: readonly NewEvent[]): Promise<readonly StoredEvent[]>;
  /** Take every event waiting in the group's inbox, oldest first; they leave it when this transaction commits. */
  takeInbox(): Promise<readonly NewEvent[]>;
  /** Did an accepted command with this id already append? Returns its events for an idempotent reply. */
  eventsOfCommand(commandId: string): Promise<readonly StoredEvent[]>;
  /**
   * The receipt an accepted command left under its id for one issuer: 'same' when that issuer sent this kind and this
   * parsed body under it, 'other' when it sent something else, 'none' when it holds no receipt (never sent, or swept).
   */
  receiptOf(commandId: string, issuer: string, kind: string, body: unknown): Promise<'same' | 'other' | 'none'>;
  /** Keep the receipt of the command this transaction accepts: its kind and a keyed hash of its body, never the body. */
  keepReceipt(commandId: string, issuer: string, kind: string, body: unknown): Promise<void>;
  /** Fold `events` into every projection given (the registry's list), in order. */
  project(projections: readonly AnyProjection[], events: readonly StoredEvent[]): Promise<void>;
  /**
   * Apply record writes. A `set` merges into the record, parses the merged
   * data with the record's schema, stamps `last_written_at`, maintains the
   * identity index. An identity already held by another id of the same record
   * kind throws, so the transaction rolls back (the backstop behind one member
   * per phone); so does a `set` on an erased record. An `erase` (by id or by
   * identity) is `RecordRedaction.erase` inside this transaction.
   */
  writeRecords(groupId: GroupId, writes: readonly RecordWrite[]): Promise<void>;
  /**
   * Resolve a handler's `load` inside the transaction, so the decider sees the
   * state after the lock was taken: projection rows, records by id, records by
   * identity (through the identity key). One query per entry; CRM's largest
   * spec has three.
   */
  load<S extends StateSpec>(groupId: GroupId, spec: S): Promise<LoadedState<S>>;
  readonly projections: ProjectionRows;
  /**
   * Keep sign-in's accounts in step with the staff list, in the transaction
   * that folded the staff events (fnb-pos docs/spec/staff-roles.md section
   * 3): each account's role and end as the list now holds them, and its
   * sessions ended when `endSessions` (a password reset, an ended account,
   * R11), and a reset's new hash written with the credential generation
   * moved on; its carry-over mark is cleared, so the migration never carries it
   * again. An account sign-in does not hold (one with no password, as a
   * recipe's) is left alone.
   */
  keepStaffAccounts(groupId: GroupId, accounts: readonly KeptStaffAccount[]): Promise<void>;
}

/** An account as the staff list holds it, for `keepStaffAccounts`. */
export interface KeptStaffAccount {
  readonly staffId: StaffId;
  readonly role: string;
  readonly endedAt: Instant | null;
  readonly endSessions: boolean;
  /** A reset's new password hash: written with the credential generation moved on, beside the sessions it ends; refused (a throw) for an account not live in the group. */
  readonly passwordHash?: string;
}

/**
 * The accounts staff sign in with: the email, the password hash and the
 * sessions, never a business fact (the staff list holds those). The role and
 * the end are the staff list's, kept in step by `keepStaffAccounts`; `insert`
 * writes the role an account is added with, which the staff event that adds
 * it holds too.
 */
/** One account as `StaffAccountRows.ofGroup` lists it: its email stays personal until the answer that shows it. */
export interface ListedStaffAccount {
  readonly staffId: StaffId;
  readonly email: Personal<string>;
  readonly endedAt: Instant | null;
}

/** One account as `GET /api/g/:groupId/staff-accounts` answers it: the store is the exit its email leaves by. */
export interface StaffAccountsAnswerRow {
  readonly staffId: StaffId;
  readonly email: string;
  readonly endedAt: Instant | null;
}

export interface StaffAccountRows {
  /** A new account, unless the email is taken. */
  insert(account: { readonly staffId: StaffId; readonly email: string; readonly passwordHash: string; readonly groupId: GroupId; readonly role: string; readonly createdAt: Instant }): Promise<'inserted' | 'email taken'>;
  /** Take back an account the staff list refused to add, before anyone signed in with it. */
  remove(staffId: StaffId): Promise<void>;
  /** The account an email signs in as: never an ended one. `generation` is its credential generation, which each new password moves on. */
  byEmail(email: string): Promise<{ readonly staffId: StaffId; readonly groupId: GroupId; readonly passwordHash: string; readonly generation: number } | null>;
  /**
   * Start a session (only the token's hash is kept), sweeping the expired
   * ones: only while the account is not ended and still at the credential
   * generation its password was checked at, so a sign-in that checked a
   * password a reset has since replaced opens none. Whether it opened.
   */
  openSession(session: { readonly tokenHash: string; readonly staffId: StaffId; readonly generation: number; readonly expiresAt: Instant; readonly now: Instant }): Promise<boolean>;
  /** Swap an account's password hash for the same password hashed at a higher cost, only while the account is not ended and still holds the hash and credential generation sign-in checked: the generation stays, so no session ends, and a reset since then wins. Whether it wrote. */
  rehash(change: { readonly staffId: StaffId; readonly generation: number; readonly from: string; readonly to: string }): Promise<boolean>;
  endSession(tokenHash: string): Promise<void>;
  /** The account of a live session: unexpired, of an account not ended, opened at the account's credential generation now. */
  sessionOf(tokenHash: string, now: Instant): Promise<{ readonly staffId: StaffId; readonly email: string; readonly groupId: GroupId } | null>;
  /** Every account of one group, ended ones too, in the order they were added (by staff id when added at once). It only lists: the Staff page's emails. */
  ofGroup(groupId: GroupId): Promise<readonly ListedStaffAccount[]>;
  /** `ofGroup` with each email revealed, for the answer of `GET /api/g/:groupId/staff-accounts` and nothing else: the one exit a listed email leaves by. */
  staffAccountsAnswer(groupId: GroupId): Promise<readonly StaffAccountsAnswerRow[]>;
  /** The accounts migration 16 marked that the staff list does not hold yet, ended or not, with the role sign-in holds for each: what the migration carries into the staff list (staff-roles section 4). */
  toCarryOver(): Promise<readonly { readonly staffId: StaffId; readonly groupId: GroupId; readonly role: string }[]>;
}

export interface ProjectionRows {
  get<P extends AnyProjection>(projection: P, groupId: GroupId, key: string): Promise<RowOfP<P> | undefined>;
  /**
   * Keys sort as strings, in the projection's `order`; UUIDv7 keys sort by
   * creation, so `descending` lists newest first. `after` pages on in that order.
   * `filter` keeps the rows that hold each of its fields with that value
   * (JSON containment), which is how a projection's query fields narrow a `show`.
   * `within` keeps only the rows where one of its fields holds one of its
   * values, in the same statement: how an outlet manager reads the rows of
   * their outlets only, and a warehouse manager a transfer sent from or to
   * their warehouse, whatever the query asks for (staff-roles R7).
   */
  list<P extends AnyProjection>(projection: P, groupId: GroupId, page: ListPage): Promise<readonly RowOfP<P>[]>;
  count(projection: AnyProjection, groupId: GroupId): Promise<number>;
}
/** A page of a `list`: see ProjectionRows.list. */
export interface ListPage {
  readonly after?: string;
  readonly limit: number;
  readonly filter?: Readonly<Record<string, unknown>>;
  readonly within?: { readonly fields: readonly string[]; readonly values: readonly string[] };
}

export type RowOfP<P> = P extends AnyProjection ? ReturnType<P['apply']> : never;

export interface RecordHolders {
  /** The id of the record that holds this identity and has data; null when none does or it was erased. */
  holderOf(record: AnyRecordKind, groupId: GroupId, identity: object): Promise<RecordId | null>;
}

export interface RecordRedaction {
  /**
   * PDPA erasure: delete the data; keep or drop the identity key per the
   * record's `retention.keepIdentityKeyOnErasure`. The log is untouched.
   */
  erase(record: AnyRecordKind, groupId: GroupId, id: RecordId, at: Instant): Promise<void>;
  /**
   * Delete every record of a kind whose `retention` is `expires` and whose last
   * write is older than its window, identity row included. The dispatcher's
   * poll runs it; a challenge with a plaintext phone does not outlive the day.
   */
  sweepExpired(record: AnyRecordKind, now: Instant): Promise<number>;
}

export interface EventInbox {
  /** Keep nothing when this command id already put its events (a retry, however late); else keep each event unless one of its kind and payload is already kept for the same minute of its event time. Answers the ones kept. */
  put(groupId: GroupId, commandId: CommandId, events: readonly NewEvent[]): Promise<readonly NewEvent[]>;
  /** Whether any event waits, read without the lock, so a run with nothing to drain takes none. */
  waiting(groupId: GroupId): Promise<boolean>;
}

export interface Groups {
  /** Provision a group; opening one already open changes nothing. */
  open(groupId: GroupId, at: Instant): Promise<void>;
  exists(groupId: GroupId): Promise<boolean>;
}

export interface CommandOutcomes {
  append(groupId: GroupId, row: NewCommandOutcome): Promise<void>;
  /** Newest first; `after` pages to older rows; `filter` keeps the rows holding each of its fields with that value. */
  list(groupId: GroupId, page: { readonly after?: string; readonly limit: number; readonly filter?: Readonly<Record<string, unknown>> }): Promise<readonly CommandOutcomeRow[]>;
  /** Delete every row decided before `before`, in every group; answers how many. */
  sweep(before: Instant): Promise<number>;
  /** Count one request kept out of the log, in its hour. */
  countRejection(reason: RejectionReason, route: string, at: Instant): Promise<void>;
  /** The counts, newest hour first. */
  rejections(limit: number): Promise<readonly RejectionCount[]>;
}

export interface BearerCodes {
  /**
   * Draw `count` distinct codes from the operating system's random source, each with its key under the
   * newest secret. Nothing is written: the codes live in the caller's memory, and the keys reach the
   * index when the event carrying them is appended.
   */
  mint(groupId: GroupId, count: number): Promise<{ readonly keyId: number; readonly codes: readonly { readonly code: string; readonly codeKey: string }[] }>;
  /** What the index says a code (hashed exactly as given) names in this group, under any secret still held; null when it names nothing. */
  resolve(groupId: GroupId, code: string): Promise<BearerRef | null>;
  /** Write every index row the events call for and the index lacks (a lost or restored table); answers how many. */
  reindex(): Promise<number>;
}

export interface RateLimitCounters {
  /**
   * Count one request of `address` on `route` in its fixed window, which
   * opens with the first request and lasts `limit.windowMs`. The address is
   * kept only as its HMAC under the identity-key secret. Past `limit.max` in the window, answers when it ends.
   */
  hit(route: string, address: string, limit: RateLimit, at: Instant): Promise<{ readonly ok: true } | { readonly ok: false; readonly retryAfterSeconds: number }>;
  /** Close the window of `address` on `route` (sign-in's misses of an account, once it signs in): its next hit opens a new one. */
  clear(route: string, address: string): Promise<void>;
  /** The hits of `address` on `route` in its window open `at`, or 0 with none open; counts nothing. */
  hits(route: string, address: string, at: Instant): Promise<number>;
  /** Uncount one hit of `address` on `route` in its window, never below none (sign-in's tries of an account, given back when the password was right). */
  giveBack(route: string, address: string): Promise<void>;
  /** Delete the windows that ended before `before`; answers how many. */
  sweep(before: Instant): Promise<number>;
}

/** The command receipts kept for retries (GroupStreamTx.receiptOf), past their day. */
export interface CommandReceipts {
  /** Delete the receipts kept before `before`; answers how many. */
  sweep(before: Instant): Promise<number>;
}

export type RejectionReason = 'unknown group' | 'rate limited';
export interface RejectionCount {
  readonly reason: RejectionReason;
  readonly route: string;
  readonly windowStart: Instant;
  readonly count: number;
}

export interface ProcessCursors {
  get(groupId: GroupId, process: string): Promise<GroupCursor>;
  set(groupId: GroupId, process: string, cursor: GroupCursor): Promise<void>;
  /**
   * Gives each named process that has no cursor in the group one, in one
   * statement, and leaves every cursor that exists as it is. In a group no
   * process has a cursor in yet (a new group) each starts at the group's
   * start, so every process reacts to all of it; in a group that already has
   * cursors, a process new to it starts at the group's last event, so a
   * process added by a deploy reacts from then on, never to the group's past.
   */
  start(groupId: GroupId, processes: readonly string[]): Promise<void>;
}

/** A position in a group's recorded order: (recordedTime, sequence) as one opaque string. */
export type GroupCursor = string & { readonly __brand: 'GroupCursor' };
export const GROUP_CURSOR_START = '' as GroupCursor;

/** A station's event as its outbox sends it: the envelope with the station's own sequence, no recorded time yet. */
export type SequencedEvent = NewEvent & { readonly sequence: Sequence };

/** What a station's outbox sends (ADR 0012 D3, D7). Parsed from StoredEventWire at the HTTP boundary. */
export interface IngestBatch {
  /** The group the uploading station belongs to, as its login says: a station stream is keyed by (group, stream), so two groups' `u1` never meet. */
  readonly groupId: GroupId;
  readonly streamId: StationStream;
  readonly events: readonly SequencedEvent[];
  /** The sender's clock when it sent, for the offset. */
  readonly senderClock: Instant;
}
export type IngestAck =
  | { readonly outcome: 'accepted'; readonly cursor: Sequence | 0; readonly serverClock: Instant }
  /** The batch started after cursor+1: nothing inserted; resend from `cursor`. */
  | { readonly outcome: 'gap'; readonly cursor: Sequence | 0; readonly serverClock: Instant }
  /** The cloud holds `at` under another event id (a copied store or a defect): nothing of the batch is booked. */
  | { readonly outcome: 'conflict'; readonly at: Sequence; readonly cursor: Sequence | 0; readonly serverClock: Instant };

/** Station events the cloud keeps aside: why, with the upload they came in and the login that sent them. */
export interface KeptAside {
  readonly groupId: GroupId;
  readonly streamId: StationStream;
  readonly why: 'does not fit' | 'sequence conflict' | 'after conflict';
  /** The envelopes as the station sent them, each with its trading stamp when it has one. */
  readonly events: readonly SequencedEvent[];
  readonly senderClock: Instant;
  /** The hash of the login that sent them. */
  readonly loginHash: string;
  /** Where the stream's cursor moves once they are kept, the last sequence of the run; absent to leave it. */
  readonly cursorTo?: Sequence;
}

/**
 * A batch or an event the store refuses for what it says, not for a fault:
 * an envelope its kind's traits forbid, an unknown kind, a payload that does
 * not parse, an event id held at another place, a batch mixing streams or
 * groups. Ingest answers it as a refusal; from `append` it is a bug.
 */
export class EnvelopeRefused extends Error {
  override readonly name = 'EnvelopeRefused';
}

/**
 * A command's load (a projection row, or a projections read under the
 * group's lock) names a projection a newer revision rebuilt: this revision's
 * store of it no longer takes writes, so a decision on it could be stale. The
 * transaction rolls back with nothing written; the HTTP route answers 503
 * without an envelope, which the page and the CLI retry with the same command id.
 */
export class ProjectionSuperseded extends Error {
  override readonly name = 'ProjectionSuperseded';
  constructor(projection: string) {
    super(`the projection '${projection}' was rebuilt by a newer revision: retry the command`);
  }
}

export type { DataOf, IdentityOf };

/** A station's last pull, as the station sync route records it. */
export interface StationPull {
  readonly stationId: StationId;
  readonly pulledAt: Instant;
  readonly through: Sequence | 0;
  readonly blocked: { readonly kind: string; readonly version: number; readonly at: Sequence } | null;
}

export interface StationSyncSeen {
  /** Keep a station's last pull, replacing the one before. */
  seen(groupId: GroupId, pull: StationPull): Promise<void>;
  /** Every station's last pull in a group. */
  all(groupId: GroupId): Promise<readonly StationPull[]>;
}
