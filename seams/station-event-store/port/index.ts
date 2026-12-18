import { defineSeam, type CommandId, type EffectMarks, type HeldRead, type Instant, type NewEvent, type SeamTraits, type Sequence, type StationId, type StationStream, type StoredEvent, type Series, type StreamId, type TestEpoch } from '@makan/contracts';

/** The port (docs/design/2026-11-06-pos-architecture/RATIONALE.md 3.6); its emulator is seams/station-event-store/emulator, its device adapter the SQLite store in seams/station-event-store/device; both pass port/tests/contract.ts. */

/**
 * A station's own log (ADR 0012 D2: SQLite, one events table): its own
 * streams, one per series (`u1@1`, `u1@2`: fnb-pos
 * station-stream-epoch.md 2), which only it writes, plus read-only replicas
 * of its peers' streams. It appends to its current stream only; a closed one
 * still reads back. The append and the projection update are one atomic
 * write, done by the station runtime through `append`. One cursor per own
 * stream per destination (the cloud, each peer); the lowest of a stream's
 * cursors bounds what the station may forget of it (`floor`), and what it has
 * forgotten is kept apart (`forgotten`). [risk]
 */
export type Destination = 'cloud' | StationId;

/** Who a store belongs to: one station in one series, kept in the same file as its events. */
export interface StoreOwner {
  readonly stationId: StationId;
  readonly series: Series;
}

/** Why `open` refused: nothing changed, and the station opens no sales. */
export type OpenRefusal = 'another station' | 'older series' | 'store not empty';

/** What `open` answers (spec 2.1): a refusal is a result, never a thrown error. A roll names the stream it closed by its series and `head`, its last sequence, 0 when it wrote nothing. */
export type OpenResult =
  | { readonly status: 'opened' }
  | { readonly status: 'rolled'; readonly previous: { readonly series: Series; readonly head: Sequence | 0 } }
  | { readonly status: 'refused'; readonly reason: OpenRefusal };

/** One of the station's own streams, with the highest sequence ever appended to it, held or forgotten. */
export interface OwnStream {
  readonly stream: StationStream;
  readonly head: Sequence | 0;
}

/** Where an event sits in the order this store took it: increasing in that order, for paging one read; not a key kept across writes. */
export type LocalPosition = number & { readonly __brand: 'LocalPosition' };

/** An event as the store holds it, with its place in the store's local order. */
export interface LocalEvent {
  readonly position: LocalPosition;
  readonly event: StoredEvent;
}

/**
 * The projection rows the store holds, by projection name and row key, as
 * `append`'s `writeProjections` and `rebuildProjections`' `build` see them:
 * inside the write, so a read sees what this write set so far, and nothing it
 * set is kept unless the whole write is.
 */
export interface ProjectionTable {
  get(projection: string, key: string): unknown;
  set(projection: string, key: string, row: unknown): void;
}

export interface StationEventStoreAdapter {
  /**
   * Opens the store as `owner`, at boot, before any append or ingest (spec
   * 2.1). An empty store takes the owner, and the same owner again changes
   * nothing. A later series of the same station rolls: the current
   * stream is closed, and the new series' stream is the current one from
   * then on. An older series, another station, or a store holding events but
   * no owner is refused, and nothing changes.
   */
  open(owner: StoreOwner): Promise<OpenResult>;
  /** The owner the store holds: null before an `open` gave it one. */
  owner(): Promise<StoreOwner | null>;
  /** The station's own streams, oldest first, each with its head; the current stream is last, listed while still empty too. */
  ownStreams(): Promise<readonly OwnStream[]>;
  /**
   * Assigns the next sequences of this station's current stream and keeps the
   * projection rows `writeProjections` sets, in one atomic write: when it
   * throws, neither the events nor a row is kept. A full disk rejects with
   * StorageFull (@makan/contracts), as do `ingest` and `rebuildProjections`.
   * An append of more than MOST_EVENTS_IN_AN_APPEND events (one upload's)
   * rejects with AppendTooLarge and keeps nothing.
   */
  append(events: readonly NewEvent[], writeProjections: (stored: readonly StoredEvent[], rows: ProjectionTable) => void): Promise<readonly StoredEvent[]>;
  /** A projection's row by key, as the last write left it: what a decider loads. */
  row(projection: string, key: string): Promise<unknown>;
  /** Every row of a projection, by key. */
  rows(projection: string): Promise<ReadonlyMap<string, unknown>>;
  /**
   * What the held rows were built for (the runtime's own label: which events
   * its projections see and the app build that folded them), or null when nothing
   * was built yet. The runtime rebuilds when its view differs from this one,
   * and otherwise boots on the kept rows without reading the stream.
   */
  projectionView(): Promise<string | null>;
  /**
   * Drops every projection row and keeps those `build` sets instead, with
   * `view`, in one atomic write: when `build` throws, the old rows and view
   * stay. Only when the runtime's view changes (a new build at boot, a rebind,
   * a new test epoch), never inside a command's own write. `build` reads the
   * events itself, page by page through `read`, and folds each page before
   * the next, so a rebuild never holds the whole stream.
   */
  rebuildProjections(view: string, build: (rows: ProjectionTable) => Promise<void>): Promise<void>;
  /** Events of a stream after a sequence, in order: what the outbox sends and the runtime rebuilds from. */
  read(stream: StreamId, after: Sequence | 0, limit: number): Promise<readonly StoredEvent[]>;
  /** The events this station's own streams hold for a command, in order: empty when the command never ran here (a retry appends nothing). */
  byCommand(commandId: CommandId): Promise<readonly StoredEvent[]>;
  /**
   * A peer's events, each kept if its event id and its sequence are new to
   * the replica (the first copy wins), held at a gap; returns the highest
   * contiguous sequence held. Refuses every stream of its own station,
   * current or closed. The events it keeps for the first time fold through
   * `writeProjections`, in the order it took them, in the same atomic write as
   * `append`'s: when it throws, neither the events nor a row is kept. A replay
   * keeps nothing new and folds nothing.
   */
  ingest(stream: StationStream, events: readonly StoredEvent[], writeProjections?: (kept: readonly StoredEvent[], rows: ProjectionTable) => void): Promise<Sequence | 0>;
  /**
   * Every event the store holds, its own streams' and its peers', in the
   * order it took them (its local order), after `after`, at most `limit`: what
   * the runtime rebuilds projections from, so a rebuild folds in the order the
   * live writes did and gives the same rows. A position is the store's own and
   * means nothing to another station.
   */
  readLocal(after: LocalPosition | 0, limit: number): Promise<readonly LocalEvent[]>;
  /** How far `destination` holds the own stream `stream`: 0 before it acknowledged any of it. */
  cursor(stream: StationStream, destination: Destination): Promise<Sequence | 0>;
  /** Moves that cursor on: never back, and never past the stream's head. */
  advance(stream: StationStream, destination: Destination, to: Sequence): Promise<void>;
  /**
   * An effect's marks on the own stream `stream` (@makan/contracts
   * EffectMarks), null where the effect has never been marked on it. A new
   * effect is marked at the head of every own stream, so it never acts on
   * history. Kept apart from the sync cursors, so `floor()` and `forget`
   * never wait on a printer.
   */
  effectMarks(stream: StationStream, effect: string): Promise<EffectMarks | null>;
  /**
   * Moves one mark of an effect on the own stream `stream` to `to`, in its own
   * write, on the disk before it resolves (the device store runs it with
   * synchronous FULL): an at-most-once effect's `started` must survive a power
   * cut before its seam call; moving `started` also keeps the store's clock
   * time as `startedAt`. A mark never goes back, `started` never below
   * `settled`, neither past that stream's head.
   */
  markEffect(stream: StationStream, effect: string, mark: 'started' | 'settled', to: Sequence | 0): Promise<void>;
  /**
   * Writes an at-most-once effect's seam hold (EffectMarks.heldSince) on the
   * own stream `stream`, the one its held attempt is in, as `since`, or
   * clears it with null, in its own write, on the disk before it resolves
   * (synchronous FULL on the device store): the hold is written before `lost`
   * is issued, so a restart never frees a terminal still live on a call.
   */
  holdEffect(stream: StationStream, effect: string, since: Instant | null): Promise<void>;
  /**
   * The highest sequence of the own stream `stream` it MAY forget: the lowest
   * of that stream's cloud cursor and its cursor of every linked peer still
   * within peer retention (station setting, default 7 days). Computed from
   * the store's own persisted cursors, so it survives a restart. Never above
   * the cloud's cursor. It bounds `forget`; it is never sent to a peer.
   */
  floor(stream: StationStream): Promise<Sequence | 0>;
  /**
   * The highest sequence of an event of the own stream `stream` it actually
   * dropped, never the `floor()` a `forget` ran under; every event above it is
   * still held. Persisted by `forget`, so it survives a restart, and it only
   * goes up. 0 until `forget` drops an event, so always 0 at a live outlet. A
   * peer is below it only if its cursor is less than it. The outbox reads it
   * when it builds each peer batch.
   */
  forgotten(stream: StationStream): Promise<Sequence | 0>;
  /**
   * After `wipe test outlet`: drop this station's local copy of the events of
   * its own stream `stream` at or below that stream's `floor()` that are test
   * events of a test epoch before `testEpochBefore`. Test-only: live events
   * are never forgotten. The cloud keeps them (a wipe never deletes);
   * sequences continue, nothing restarts. Persists and returns the stream's
   * new `forgotten()`: the higher of the old value and the highest sequence of
   * an event this call actually dropped (never the `floor()` it ran under), so
   * a call that drops nothing leaves it as is.
   */
  forget(stream: StationStream, filter: { readonly testEpochBefore: TestEpoch }): Promise<Sequence | 0>;
  /**
   * The cloud's down events (fnb-pos docs/spec/station-sync.md 1.3, 1.5): adds
   * `events` (kept if new by event id, read in sequence order) to the copy of
   * `key` with its new cursor, in one atomic write. The copy in use when `key`
   * is its key, else the copy being built: a new key starts a new copy beside
   * the one in use (and replaces a copy being built under another key), and
   * the in-use key drops a copy being built (the cloud went back to it). A
   * cursor never goes back. A full disk rejects with StorageFull.
   */
  holdCloud(key: CloudCopyKey, events: readonly StoredEvent[], cursor: CloudCursor): Promise<void>;
  /**
   * Makes the complete copy being built under `key` the one the station reads,
   * in one atomic write; the copy it replaces is dropped. Only a held copy of
   * the cloud is ever replaced, never an event of the station's own stream.
   */
  switchCloud(key: CloudCopyKey): Promise<void>;
  /** What a station reads of the cloud (`HeldRead`), from the copy in use: empty before one is switched in. */
  readCloud(read: HeldRead): Promise<readonly StoredEvent[]>;
  /** The copy in use and the copy being built, each with its key and cursor. */
  cloudCopies(): Promise<CloudCopies>;
  /**
   * What the station is bound to (station-sync.md 2.4): the binding its claim
   * answered, kept beside its stream so a restarted kiosk knows its outlet
   * with no network. Null before the first claim. The runtime parses it; the
   * store keeps it as given, as JSON. Never the station login, which lives in
   * the keystore (seams/station-login); a StationLogin put here by mistake is
   * kept as `[station login]`, never its secret.
   */
  binding(): Promise<unknown>;
  /** Keeps `binding` in place of the kept one, in one write: a kiosk bound again keeps its new binding. A full disk rejects with StorageFull. */
  keepBinding(binding: unknown): Promise<void>;
}

/** What a held copy was built for: the cloud's down-set version and the kinds and versions the app reads (station-sync.md 1.3). */
export type CloudCopyKey = string;

/** How far a copy holds the cloud: every down event with sequence `through` or less; `complete` once a pull answered that nothing more is waiting. */
export interface CloudCursor {
  readonly through: Sequence | 0;
  readonly complete: boolean;
}

export interface CloudCopy extends CloudCursor {
  readonly key: CloudCopyKey;
}

export interface CloudCopies {
  readonly inUse: CloudCopy | null;
  readonly building: CloudCopy | null;
}

export const STATION_EVENT_STORE_SCENARIOS = ['healthy', 'disk-full'] as const;
export const stationEventStore = defineSeam<StationEventStoreAdapter>()('station event store', STATION_EVENT_STORE_SCENARIOS);
export const stationEventStoreTraits = { pays: false, runsOn: 'device' } as const satisfies SeamTraits;
