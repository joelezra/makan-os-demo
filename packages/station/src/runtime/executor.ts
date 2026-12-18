import {
  Actor,
  authorityOf,
  whenClosedOf,
  CommandId,
  rebuild,
  rowKeyOf,
  seesTrading,
  type AnyEventKind,
  type AnyProjection,
  type DecidedAt,
  type GroupId,
  type HeldRead,
  type IdMinter,
  type Instant,
  type NewEvent,
  type Registry,
  type Sequence,
  type StateEntry,
  type StateSpec,
  type StationContext,
  type StationDayJoin,
  type StationId,
  type StationStream,
  stationStream,
  type StoredEvent,
  type TradingStamp,
} from '@makan/contracts';
import type { StationAdapters } from './adapters.ts';

type ProjectionTable = Parameters<Parameters<StationAdapters['station event store']['rebuildProjections']>[1]>[0];
/** A place in the store's local order, as the store hands it out. */
type LocalPosition = Awaited<ReturnType<StationAdapters['station event store']['readLocal']>>[number]['position'];

/** An event as the station holds it: stamped with its station, outlet, business day and trading stamp. */
export type StationEvent = StoredEvent & { readonly trading: TradingStamp };

/** An event a station holds: its own (stamped), or the cloud's read-only (group-scoped, no trading stamp). */
type HeldEvent = StoredEvent & { readonly trading?: TradingStamp };

/** The cloud's events a station holds read-only, as it reads them: the kinds asked for, after a sequence, at an outlet when one is named. */
export type Replica = (read: HeldRead) => Promise<readonly StoredEvent[]>;

/** The cloud's events a station holds in memory (the laptop app's, the CLI's, a test's), by kind and outlet in sequence order. */
export interface HeldReplica {
  /** Hold the cloud's next events, oldest first: one at or below the last sequence held is held already, and skipped. */
  hold(events: readonly StoredEvent[]): void;
  /** The last sequence held, 0 before any. */
  last(): Sequence | 0;
  /** A read finds its first event by binary search in each kind and outlet it names, and walks only the events it returns. */
  readonly read: Replica;
}

export function heldReplica(events: readonly StoredEvent[] = []): HeldReplica {
  const byKind = new Map<string, Map<string, StoredEvent[]>>();
  let last: Sequence | 0 = 0;
  const hold = (next: readonly StoredEvent[]) => {
    for (const event of next) {
      if (event.sequence <= last) continue;
      const outlet = (event as { readonly outletId?: string }).outletId ?? '';
      const outlets = byKind.get(event.kind) ?? new Map<string, StoredEvent[]>();
      byKind.set(event.kind, outlets);
      const held = outlets.get(outlet);
      if (held === undefined) outlets.set(outlet, [event]);
      else held.push(event);
      last = event.sequence;
    }
  };
  const after = (held: readonly StoredEvent[], sequence: Sequence | 0) => {
    let low = 0;
    for (let high = held.length; low < high; ) {
      const middle = (low + high) >> 1;
      const at = held[middle];
      if (at !== undefined && at.sequence <= sequence) low = middle + 1;
      else high = middle;
    }
    return held.slice(low);
  };
  hold(events);
  return {
    hold,
    last: () => last,
    read: (read: HeldRead) => {
      const found = read.kinds.flatMap((kind) => {
        const outlets = byKind.get(kind);
        if (outlets === undefined) return [];
        const lists = read.outletId === undefined ? [...outlets.values()] : [outlets.get(read.outletId) ?? []];
        return lists.flatMap((held) => after(held, read.after));
      });
      return Promise.resolve(found.sort((a, b) => a.sequence - b.sequence));
    },
  };
}

/** The body with each `fromDevice` field set to that device's latest reading: the device wins over whatever the caller sent. */
function fillFromDevices(command: { readonly fromDevice?: Readonly<Record<string, string>> }, body: unknown, readDevice: ((seam: string) => unknown) | undefined): unknown {
  const fields = Object.entries(command.fromDevice ?? {});
  if (fields.length === 0) return body;
  if (readDevice === undefined) throw new Error('a command reads a device, and this station was given none');
  const given = typeof body === 'object' && body !== null ? body : {};
  return { ...given, ...Object.fromEntries(fields.map(([field, seam]) => [field, readDevice(seam)])) };
}

/** What the runtime answers a new sale (a command declared `whenClosed: 'refused'`) while it holds a day step: the kiosk shows the station-unavailable screen. */
export const STATION_UNAVAILABLE = 'station unavailable';

/** What the station answers a command: the runtime's own refusals sit beside the decider's. */
export type StationAnswer =
  | { readonly outcome: 'accepted'; readonly events: readonly StationEvent[] }
  | { readonly outcome: 'refused'; readonly refusal: string; readonly detail?: Readonly<Record<string, string | number | boolean>> };

export interface StationExecutorDeps {
  readonly registry: Registry;
  /** The station event store: its emulator, or the SQLite device adapter. */
  readonly store: Pick<StationAdapters['station event store'], 'owner' | 'ownStreams' | 'append' | 'read' | 'readLocal' | 'ingest' | 'byCommand' | 'row' | 'rows' | 'projectionView' | 'rebuildProjections'>;
  readonly groupId: GroupId;
  /** Read at every command: what the binding says (the open business day the executor adds from the station's own stream). */
  readonly context: () => StationBase;
  readonly ids: IdMinter;
  readonly clock: () => Instant;
  /**
   * The JS bundle this station runs (its commit SHA, never the binary version alone), passed
   * at boot: rows kept under another build are rebuilt once, since an update
   * may have changed any fold. null when the build is unknown: every boot
   * then rebuilds.
   */
  readonly build: string | null;
  /**
   * The cloud's events this station holds read-only (the menu, an outlet's
   * settings): its replica of the cloud until station sync lands, which the
   * emulator target reads from its in-process cloud and the laptop app seeds.
   */
  readonly replica?: Replica;
  /** A device's latest reading by seam name, for a command's `fromDevice` fields. */
  readonly readDevice?: (seam: string) => unknown;
  /** Told the seams an accepted command read (its `fromDevice` fields) once its events are stored: the scale's tracker starts waiting for the plate to clear again. */
  readonly readingUsed?: (seam: string) => void;
  /** Where the runtime reports a fault it carries on past (a station reaction it skips, a day step it holds): the app's log until the station alert channel lands. */
  readonly warn?: (line: string) => void;
  /** Told after every accepted append, with the events it stored: the station effects wake on it, the app reads its views again. */
  readonly onAppended?: (events: readonly StationEvent[]) => void;
}

/** The station context as the binding gives it, before the executor adds the open business day. */
/** What the binding gives the context; the executor adds the series from its store's owner, and the open day. */
export type StationBase = Omit<StationContext, 'businessDay' | 'day' | 'endsAt' | 'series'>;

/** The projection-table row the executor keeps the last sequence of the station's current stream in, keyed by that stream: the day steps read it. */
const HEAD = 'station stream head';

export interface StationExecutor {
  /** Decide a station command on this station, against its own store, and append what it emits. */
  execute(kind: string, body: unknown, actor: Actor, commandId?: CommandId): Promise<StationAnswer>;
  /** A projection's rows as this station sees them, its trading filter applied; throws for one no feature registers. */
  rows(projection: AnyProjection): Promise<ReadonlyMap<string, unknown>>;
  /** The station context now: the binding and the open business day. */
  context(): StationContext;
  /** Run the day steps that are due (the timer at the day's end and the order poll call it; every command runs it first). */
  keepDay(): Promise<void>;
  /** The day steps this process holds, one line each (refused, or owed again after they ran): while any is held the station takes no new sale, until it restarts. */
  held(): readonly string[];
  /**
   * Take a peer's events (its batch over the LAN): kept by event id, those new
   * folded into this station's projections in the same write, then the day
   * steps and reactions due run (a KDS takes the order it just received).
   * Returns the highest contiguous sequence of `stream` it holds.
   */
  ingest(stream: StationStream, events: readonly StoredEvent[]): Promise<Sequence | 0>;
}

/**
 * The station runtime's executor (RATIONALE 3.1): the same deciders the cloud
 * runs, decided on the station that issues the command, against the station's
 * own event store, offline if need be.
 *
 *  1. only a command declared `authority: 'station'` is decided here;
 *  2. commands run one at a time, so a command id this station already ran
 *     answers that run's events and appends nothing (a retry, even one sent
 *     while the first is still deciding), as the cloud runtime does;
 *  3. before it decides a command it runs the day steps that are due
 *     (registry.stationDay: open the first day, end the day at its end,
 *     apply a manager's order not yet answered), and a closed business day
 *     refuses every command declared `whenClosed: 'refused'`, the default,
 *     with the join's `closedRefusal`; while it holds a day step it could
 *     not keep, it refuses those same commands with STATION_UNAVAILABLE;
 *  4. the decider loads projection rows the store holds (ADR 0012 D2): each
 *     projection sees only the events its `trading` reads (RATIONALE 3.4); a
 *     station holds no records, so a handler that loads one is a bug;
 *  5. each emitted event is stamped with the station context (station id,
 *     outlet, business day, trading stamp): the executor owns these fields,
 *     so whatever a decider wrote there is replaced; an event that opens a day
 *     carries the day it opens;
 *  6. the store appends them to the station's own stream and, in the same
 *     write, folds them into every projection that consumes them, so a
 *     command costs the same however long the stream (no replay).
 *
 * The kept rows carry the view they were built for: the trading view (live,
 * or a test outlet's epoch) and the app build. They are rebuilt from the
 * stream, page by page, only when that view is not the station's: once at
 * the first boot of a new build, when the station is rebound (test to live)
 * or its test epoch moves on (last epoch's test events leave the working
 * views). Otherwise boot reads no event. A projection that reads the cloud's
 * events (the replica) is the exception: it is rebuilt at each read.
 */
export async function stationExecutor(deps: StationExecutorDeps): Promise<StationExecutor> {
  const { registry, store, groupId, ids, clock, build, replica, readDevice } = deps;
  const base = deps.context;
  const keeper = registry.stationDay();
  if (keeper === undefined) throw new Error("no feature keeps the station's business day (registry.stationDay): a station cannot date or close a sale without one");
  const join: StationDayJoin = keeper;
  const owner = await store.owner();
  if (owner === null || owner.stationId !== base().stationId) throw new Error(`the station event store is ${owner === null ? 'not opened' : `station '${owner.stationId}'`}: the executor of station '${base().stationId}' cannot run on it`);
  /** The stream this station appends to: its owner's current one, in the series it opened (fnb-pos station-stream-epoch.md 2.2). */
  const stream = stationStream(owner.stationId, owner.series);
  /** The streams this station wrote in its earlier series, oldest first: closed, so they never grow while it runs. */
  const ownStreams = await store.ownStreams();
  const closed = ownStreams.map((own) => own.stream).filter((own) => own !== stream);
  /**
   * Where the station's own log ends before its current stream wrote anything:
   * the head of the latest earlier own stream that holds events (as
   * streamToMark picks it), 0 when none does. The day steps read it until the
   * current stream holds an event, so a day closed on series 1 hands the next
   * day series 1's last sequence after a reset.
   */
  const closedHead: Sequence | 0 = ownStreams.findLast((own) => own.stream !== stream && own.head > 0)?.head ?? 0;
  /** One of this station's own streams, closed or current: `@` is in no station id, so its prefix names the station alone. */
  const ownStream = (streamId: string): boolean => streamId.startsWith(`${owner.stationId}@`);
  /** The open day as the station's own stream holds it, read at boot and after every append. */
  let open: ReturnType<StationDayJoin['openDay']> = null;
  let head: Sequence | 0 = 0;
  const context = (): StationContext => {
    const binding = base();
    return { ...binding, series: owner.series, businessDay: open?.businessDay ?? null, day: open?.day ?? 'open', endsAt: open?.endsAt ?? null };
  };
  const readDay = async () => {
    open = join.openDay((await store.row(join.projection.name, base().stationId)) as object | undefined);
    head = ((await store.row(HEAD, stream)) as Sequence | undefined) ?? closedHead;
  };

  const projections = registry.projections();
  /**
   * A projection that reads a kind no station raises (the menu, an outlet's
   * settings) folds the cloud's events this station holds read-only, which
   * change under it until station sync lands: it is not kept, but rebuilt
   * from the replica and the station's own streams at each read.
   */
  const readsReplica = new Set(projections.filter((projection) => projection.consumes.some((kind) => !kind.traits.stationRaised)).map((projection) => projection.name));
  const peersAndCloud = projections.find((projection) => projection.readsPeers === true && readsReplica.has(projection.name));
  if (peersAndCloud !== undefined) throw new Error(`the projection '${peersAndCloud.name}' reads peers and a cloud kind: a station rebuilds such a projection from the cloud's events and its own streams only, so it would never see a peer's event`);
  const consumers = new Map<string, AnyProjection[]>();
  for (const projection of projections) {
    if (readsReplica.has(projection.name)) continue;
    for (const kind of projection.consumes) {
      const key = `${kind.kind}@${String(kind.kindVersion)}`;
      consumers.set(key, [...(consumers.get(key) ?? []), projection]);
    }
  }
  /** The version each consumed kind is read at: its latest, as its feature defines it. */
  const readVersion = new Map(projections.flatMap((projection) => projection.consumes.map((kind) => [kind.kind, kind.kindVersion] as const)));
  /**
   * An event as the projections read it: an older version a station still
   * holds (written before its kind changed shape) upcast to the latest, as
   * the cloud reads its own (ADR 0005 A.7). One with no upcaster stays as it
   * was, and folds nowhere.
   */
  const asRead = <E extends StoredEvent>(event: E): E => {
    const version = readVersion.get(event.kind);
    if (version === undefined || version === event.kindVersion) return event;
    const read = registry.eventAsRead(event.kind, event.kindVersion, event.payload);
    return read === undefined ? event : { ...event, kindVersion: read.event.kindVersion, payload: read.payload };
  };

  /** What rows built under this trading stamp are: which events the projections see (every live event of the station's own streams, and the current test epoch's test events to a view that reads all), folded by which build. */
  const viewOf = (trading: TradingStamp): string => `${trading.mode === 'test' ? `test epoch ${String(trading.epoch)}` : 'live'} build ${build ?? 'unknown'}`;
  const fold = (rows: ProjectionTable, events: readonly StationEvent[], trading: TradingStamp) => {
    const current = trading.mode === 'test' ? trading.epoch : undefined;
    const { stationId: own, kind } = base();
    // The current stream's head only: a page in the store's local order interleaves it with its peers' and its closed streams' events.
    let last: Sequence | undefined;
    for (const event of events) if (event.streamId === stream) last = event.sequence;
    if (last !== undefined) rows.set(HEAD, stream, last);
    for (const stored of events) {
      const event = asRead(stored);
      for (const projection of consumers.get(`${event.kind}@${String(event.kindVersion)}`) ?? []) {
        if (!seesTrading(projection.trading, event.trading, current)) continue;
        // Every own stream, closed or current, folds into every projection: a payment left open on a closed series still settles after the roll. A peer's event folds only into a projection that reads peers.
        if (!ownStream(event.streamId) && projection.readsPeers !== true) continue;
        const key = rowKeyOf(projection, event, { station: own, kind });
        if (key !== null) rows.set(projection.name, key, projection.apply(rows.get(projection.name, key) as object | undefined, event, { station: own, kind }));
      }
    }
  };

  const PAGE = 5_000;
  const rebuildFromStream = async (trading: TradingStamp) => {
    const view = viewOf(trading);
    // Every event the store holds, its own and its peers', one page at a time in the order it took them: the order the live writes folded in.
    await store.rebuildProjections(view, async (rows) => {
      for (let after: LocalPosition | 0 = 0; ; ) {
        const page = await store.readLocal(after, PAGE);
        const events: readonly StoredEvent[] = page.map((held) => held.event);
        fold(rows, events as readonly StationEvent[], trading);
        const last = page.at(-1);
        if (last === undefined || page.length < PAGE) break;
        after = last.position;
      }
    });
    builtFor = view;
    await readDay();
  };
  /** The view the kept rows were built for, read from the store once at boot and held after; with no known build, never trusted. */
  let builtFor = build === null ? null : await store.projectionView();
  /** Rebuild when the kept rows were built for another view than the station's now. */
  const ensureView = async () => {
    const { trading } = context();
    if (builtFor !== viewOf(trading)) await rebuildFromStream(trading);
  };

  /** The cloud's events a projection reads, in the order the replica holds them, each as the projections read it (asRead). */
  const cloudFor = async (projection: AnyProjection): Promise<readonly HeldEvent[]> => (replica === undefined ? [] : (await replica({ kinds: projection.consumes.map((kind) => kind.kind), after: 0 })).map(asRead));
  /** The cloud's kinds a station may hold: only those a feature sends down (fnb-pos docs/spec/station-sync.md 1.2). */
  const down = new Set(registry.downKinds().map((sent) => sent.event.kind));
  /** Throws, naming the kind, when `reader` folds a cloud kind no feature sends down: it would wait forever for data that never reaches a station. */
  function strandedBy(reader: string, kinds: readonly AnyEventKind[]): void {
    const stranded = kinds.find((kind) => !kind.traits.stationRaised && !down.has(kind.kind));
    if (stranded !== undefined) throw new Error(`${reader} reads '${stranded.kind}', a cloud kind no feature sends down to stations`);
  }
  /**
   * Each replica-read projection's rows as last built, with what they were
   * built from and the station's own sequence they reach. An ask folds in only
   * the station's events since; it rebuilds in full, the cloud's events first
   * and then the station's own (a setting or a menu item precedes the draft
   * that reads it), only when the cloud's events for it, the station or the
   * test epoch changed. A rebuild from scratch would give the same rows.
   */
  const replicaBuilt = new Map<string, { readonly from: string; readonly through: Sequence | 0; readonly rows: Map<string, unknown> }>();
  /** A projection's rows from what the station holds; a group-scoped cloud event carries no trading stamp: it is no sale, so every view sees it. */
  const replicaRows = async (projection: AnyProjection): Promise<ReadonlyMap<string, unknown>> => {
    strandedBy(`the projection '${projection.name}'`, projection.consumes);
    const { trading } = context();
    const current = trading.mode === 'test' ? trading.epoch : undefined;
    const { stationId: station, kind } = base();
    const at = { station, kind };
    const sees = (event: HeldEvent) => event.trading === undefined || seesTrading(projection.trading, event.trading, current);
    const cloud = await cloudFor(projection);
    const from = JSON.stringify([station, kind, trading.mode, current ?? null, cloud.length, cloud.at(-1)?.eventId ?? null]);
    const kept = replicaBuilt.get(projection.name);
    const built = kept !== undefined && kept.from === from ? kept : { from, through: 0 as const, rows: new Map<string, unknown>(rebuild(projection, cloud.filter(sees), at)) };
    if (!projection.consumes.some((consumed) => consumed.traits.stationRaised)) {
      replicaBuilt.set(projection.name, built);
      return new Map(built.rows);
    }
    // Folded into a copy and kept only once the whole read folded: a fold that throws keeps the rows as they were, so the next ask folds the same events once, not twice.
    const rows = new Map(built.rows);
    const foldIn = (held: readonly HeldEvent[]) => {
      for (const stored of held) {
        const event = asRead(stored);
        if (!sees(event)) continue;
        const key = rowKeyOf(projection, event, at);
        if (key !== null) rows.set(key, projection.apply(rows.get(key) as object | undefined, event, at));
      }
    };
    // Built just now from the cloud's events alone: the closed streams fold in first, in series order, then the current one from its start.
    if (built !== kept) for (const done of closed) foldIn(await store.read(done, 0, Number.MAX_SAFE_INTEGER));
    const fresh = (await store.read(stream, built.through, Number.MAX_SAFE_INTEGER)) as readonly HeldEvent[];
    foldIn(fresh);
    // An ask that read further than this one already kept its rows: never go back to fewer events.
    const through = fresh.at(-1)?.sequence ?? built.through;
    const now = replicaBuilt.get(projection.name);
    if (now === undefined || now.from !== from || now.through <= through) replicaBuilt.set(projection.name, { from, through, rows });
    return new Map(rows);
  };

  let queue: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T>(step: () => Promise<T>): Promise<T> => {
    const run = queue.then(step, step);
    queue = run.catch(() => undefined);
    return run;
  };

  /**
   * The day steps (business-day-close.md section 3) and the station
   * reactions, one at a time until none is due, a reaction before the next
   * day step, each decided like any command, as the station's own device. A
   * reaction's command that is refused, or owed again after it ran, is logged
   * (`warn`) and its key skipped until the station restarts: the day steps and
   * the command go on. A day step the station refuses, or one owed again after
   * it ran, is logged and held until the station restarts: the steps after it
   * wait (they keep their order), and while one is held the station takes no
   * new sale (STATION_UNAVAILABLE), since the day it holds may be one that
   * should have closed. Reads, boot and closing work (`whenClosed: 'runs'`:
   * ending drafts) go on.
   * A backlog longer than one round (100 steps) carries on at the next round:
   * the next command, the order poll or the day-end timer.
   */
  strandedBy("the station's day steps", join.orders);
  const orderKinds = join.orders.map((kind) => kind.kind);
  const reactions = registry.stationReactions();
  /** (reaction, key) pairs this process gave up on: refused, or owed again after they ran. Skipped until the station restarts, so one bad row never stops sales. */
  const stuck = new Set<string>();
  const warn = deps.warn ?? (() => undefined);
  /** The first command a station reaction owes that this process has not given up on (kit/station.ts), each reading its row keyed by this station: reactions run before the next day step, so a close's work is done before a reopen in the same backlog. */
  const reactionDue = async (stationId: StationId) => {
    for (const reaction of reactions) {
      // A reaction that names the station kinds it runs on is never read on another: its row would only cost the read.
      if (reaction.runsOn !== undefined && !reaction.runsOn.includes(base().kind)) continue;
      const row = readsReplica.has(reaction.reads.name) ? (await replicaRows(reaction.reads)).get(stationId) : await store.row(reaction.reads.name, stationId);
      for (const issue of reaction.owed(row as never, context(), clock())) {
        const mark = `${reaction.name}\n${issue.key}`;
        if (stuck.has(mark)) continue;
        const commandId = ids.derivedCommandId(reaction.name, issue.key);
        if (reaction.settledOnceRun === true && (await store.byCommand(commandId)).length > 0) continue;
        return { name: reaction.name, kind: issue.kind, body: issue.body, key: issue.key, mark, commandId, actor: reaction.actor };
      }
    }
    return null;
  };
  /** Day steps this process holds (by command id, else kind and body), with their line: refused, or owed again after they ran. The day stays where it is and no new sale is taken until the station restarts; nothing throws. */
  const heldSteps = new Map<string, string>();
  const hold = (mark: string, line: string) => {
    const held = `${line}; no new sale until the station restarts`;
    heldSteps.set(mark, held);
    warn(held);
  };
  const giveUp = (owed: { readonly name: string; readonly key: string; readonly mark: string }, line: string) => {
    stuck.add(owed.mark);
    warn(`${line}; skipped until the station restarts`);
  };
  const keepDay = async () => {
    // The day row is read from the view the station runs now (a rebind or a new test epoch rebuilds it first).
    await ensureView();
    const { stationId, outletId, place } = base();
    const device = { kind: 'device', stationId } as const;
    for (let step = 0; step < 100; step += 1) {
      const owed = await reactionDue(stationId);
      if (owed !== null) {
        if ((await store.byCommand(owed.commandId)).length > 0) {
          giveUp(owed, `the station reaction '${owed.name}' owes '${owed.kind}' again after it ran, for '${owed.key}'`);
          continue;
        }
        const answer = await decideAndAppend(owed.kind, owed.body, owed.actor ?? device, owed.commandId);
        if (answer.outcome === 'refused') giveUp(owed, `the station reaction '${owed.name}' issued '${owed.kind}' for '${owed.key}', which was refused: ${answer.refusal}`);
        continue;
      }
      const row = (await store.row(join.projection.name, stationId)) as object | undefined;
      const held = replica === undefined ? [] : await replica({ kinds: orderKinds, after: join.cursorOf(row), outletId });
      const due = join.next({ row, now: clock(), place, held, head });
      if (due === null) return;
      const mark = due.commandId ?? `${due.kind}\n${JSON.stringify(due.body)}`;
      if (heldSteps.has(mark)) return;
      if (due.commandId !== undefined && (await store.byCommand(due.commandId)).length > 0) {
        hold(mark, `the day step '${due.kind}' is owed again after it ran`);
        return;
      }
      const answer = await decideAndAppend(due.kind, due.body, device, due.commandId);
      if (answer.outcome === 'refused') {
        hold(mark, `the day step '${due.kind}' was refused: ${answer.refusal}`);
        return;
      }
    }
  };

  // Boot: the kept rows when they were built for this view, else a rebuild; then the day steps due.
  await oneAtATime(async () => {
    await ensureView();
    await readDay();
    await keepDay();
  });

  return {
    rows: (projection) =>
      oneAtATime(async () => {
        if (!projections.includes(projection)) throw new Error(`no feature registers the projection '${projection.name}'`);
        await keepDay();
        if (readsReplica.has(projection.name)) return replicaRows(projection);
        await ensureView();
        return store.rows(projection.name);
      }),
    ingest: (peer, events) =>
      oneAtATime(async () => {
        await ensureView();
        const { trading } = context();
        const cursor = await store.ingest(peer, events, (kept, rows) => { fold(rows, kept as readonly StationEvent[], trading); });
        await keepDay();
        return cursor;
      }),
    execute: (kind, body, actor, commandId) =>
      oneAtATime(async () => {
        await keepDay();
        return decideAndAppend(kind, body, actor, commandId);
      }),
    context,
    keepDay: () => oneAtATime(keepDay),
    held: () => [...heldSteps.values()],
  };

  async function decideAndAppend(kind: string, body: unknown, actor: Actor, commandId?: CommandId): Promise<StationAnswer> {
    const found = registry.commandKind(kind);
    if (found === undefined) throw new Error(`no feature has the command kind '${kind}'`);
    const entry = found.feature.commands[kind];
    const handler = found.feature.decider[kind];
    if (entry === undefined || handler === undefined) throw new Error(`${found.feature.name} declares '${kind}' without a decider`);
    if (authorityOf(entry.command) !== 'station') return { outcome: 'refused', refusal: 'decided in the cloud' };
    const parsedActor = Actor.parse(actor);
    if (!entry.command.actorKinds.includes(parsedActor.kind)) return { outcome: 'refused', refusal: 'actor not allowed', detail: { actor: parsedActor.kind } };
    const filled = fillFromDevices(entry.command as DecidedAt, body, readDevice);
    const parsedBody = entry.command.schema.safeParse(filled);
    if (!parsedBody.success) return { outcome: 'refused', refusal: 'invalid body', detail: { issues: parsedBody.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') } };
    if (commandId !== undefined) {
      const ran = await store.byCommand(commandId);
      if (ran.length > 0) return { outcome: 'accepted', events: ran as readonly StationEvent[] };
    }
    const sale = whenClosedOf(entry.command as DecidedAt) === 'refused';
    if (sale && heldSteps.size > 0) return { outcome: 'refused', refusal: STATION_UNAVAILABLE };
    const now = context();
    if (now.day === 'closed' && sale) return { outcome: 'refused', refusal: join.closedRefusal };
    const issued = {
      kind,
      body: parsedBody.data,
      commandId: commandId ?? ids.commandId(),
      groupId,
      outletId: now.outletId,
      actor: parsedActor,
      station: now.stationId,
      issuedAt: clock(),
      stationContext: now,
    };

    await ensureView();
    const resolve = (state: StateEntry): Promise<unknown> => {
      if (state.from !== 'projection row') throw new Error(`'${kind}' loads a ${state.from}: a station holds no records`);
      if (readsReplica.has(state.projection.name)) return replicaRows(state.projection).then((rows) => rows.get(state.key));
      return store.row(state.projection.name, state.key);
    };
    const loadAll = async (spec: StateSpec) => Object.fromEntries(await Promise.all(Object.entries(spec).map(async ([name, s]) => [name, await resolve(s)] as const)));
    type Loaded = Parameters<typeof handler.decide>[0];
    const first = await loadAll(handler.load(issued));
    const second = handler.thenLoad === undefined ? first : { ...first, ...(await loadAll(handler.thenLoad(first as Loaded, issued))) };
    const state = handler.lastLoad === undefined ? second : { ...second, ...(await loadAll(handler.lastLoad(second as Loaded, issued))) };
    const decision = handler.decide(state as Loaded, issued);
    if (decision.outcome === 'refused') {
      if (!entry.refuses.includes(decision.refusal)) throw new Error(`'${kind}' refused '${decision.refusal}', which its manifest entry does not declare`);
      return decision.detail === undefined ? { outcome: 'refused', refusal: decision.refusal } : { outcome: 'refused', refusal: decision.refusal, detail: decision.detail };
    }
    if (decision.records.length > 0) throw new Error(`'${kind}' wrote a record: a station holds no records`);

    const stamped = (decision.events as readonly { readonly kind: string; readonly kindVersion: number; readonly payload: unknown }[]).map((emitted) => {
      const declared = found.feature.events[emitted.kind];
      if (declared === undefined || !entry.emits.includes(emitted.kind)) throw new Error(`'${kind}' emitted '${emitted.kind}', which its manifest entry does not declare`);
      if (!declared.traits.stationRaised) throw new Error(`'${kind}' emitted '${emitted.kind}', which no station raises (T09)`);
      const payload = declared.payload.parse(emitted.payload);
      const businessDay = emitted.kind === join.opens.kind ? join.dayOf(payload, now.place) : now.businessDay;
      if (businessDay === null) throw new Error(`'${kind}' emitted '${emitted.kind}' before the station opened a business day`);
      return {
        ...emitted,
        payload,
        eventId: ids.eventId(),
        streamId: stream,
        commandId: issued.commandId,
        groupId,
        actor: parsedActor,
        eventTime: issued.issuedAt,
        stationId: now.stationId,
        outletId: now.outletId,
        businessDay,
        trading: now.trading,
      } as unknown as NewEvent;
    });
    const stored = await store.append(stamped, (appended, rows) => {
      fold(rows, appended as readonly StationEvent[], now.trading);
    });
    for (const seam of Object.values((entry.command as DecidedAt).fromDevice ?? {})) deps.readingUsed?.(seam);
    await readDay();
    try {
      deps.onAppended?.(stored as readonly StationEvent[]);
    } catch (error) {
      deps.warn?.(`after an accepted '${kind}': ${String(error)}`);
    }
    return { outcome: 'accepted', events: stored as readonly StationEvent[] };
  }
}
