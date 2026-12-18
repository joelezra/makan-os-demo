import { AppendTooLarge, MOST_EVENTS_IN_AN_APPEND, defineEmulator, partsOf, stationStream, StorageFull, type EffectMarks, type EmulatorControls, type EventId, type Instant, type Sequence, type StationStream, type StoredEvent, type StreamId, type TradingStamp } from '@makan/contracts';
import { stationEventStore, stationEventStoreTraits, type CloudCopy, type Destination, type LocalEvent, type LocalPosition, type OpenResult, type OwnStream, type ProjectionTable, type STATION_EVENT_STORE_SCENARIOS, type StationEventStoreAdapter, type StoreOwner } from '../port/index.ts';

type Scenario = (typeof STATION_EVENT_STORE_SCENARIOS)[number];

/** An event as a station holds it: the station runtime stamps the trading stamp on every event it appends. */
type Held = StoredEvent & { readonly trading?: TradingStamp };

/** A cursor as kept: how far a destination holds a stream, and when it last moved (peer retention). */
interface HeldCursor {
  readonly sequence: Sequence | 0;
  readonly at: Instant;
}

/** One of the station's own streams as kept: what `forget` dropped of it. Its head is read from its events and this. */
export interface KeptOwnStream {
  readonly stream: StationStream;
  readonly forgotten: Sequence | 0;
}

export interface StationEventStoreEmulatorState {
  readonly scenario: Scenario;
  /** Who the store belongs to: one station in one series, null before the first `open`. */
  readonly owner: StoreOwner | null;
  /** The station's own streams, oldest first: the current one last. */
  readonly ownStreams: readonly KeptOwnStream[];
  /** Every stream held: the station's own, then its peers' replicas, each in sequence order. */
  readonly streams: Readonly<Record<string, readonly Held[]>>;
  /**
   * Every event held, own and peer, in the order the store took it: its local
   * order, each with its position (increasing, and never reused here, even past a
   * `forget`). Absent in a state saved before local order: then rebuilt from
   * the streams, the own streams first, oldest first.
   */
  readonly local?: readonly LocalEntry[];
  /** One cursor per own stream per destination (the cloud, each linked peer), by stream, then destination. */
  readonly cursors: Readonly<Record<string, Readonly<Record<string, HeldCursor>>>>;
  /** Each station effect's marks (EffectMarks) per own stream, by stream, then effect name; absent in a state saved before effects. */
  readonly effects?: Readonly<Record<string, Readonly<Record<string, EffectMarks>>>>;
  /** The projection rows, by projection name, then row key. */
  readonly projections: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** What the rows were built for (`projectionView`), null before the first build. */
  readonly view: string | null;
  /** The cloud's held copies (station-sync.md 1.5): the one the station reads, and the one being built beside it. */
  readonly cloud: { readonly inUse: HeldCopy | null; readonly building: HeldCopy | null };
  /** What the station is bound to, as JSON (`binding`), null before the first claim. */
  readonly binding: unknown;
}

/** One event's place in the store's local order. */
export interface LocalEntry {
  readonly position: number;
  readonly stream: string;
  readonly eventId: EventId;
}

/** A held copy of the cloud: its key and cursor, and its down events in sequence order. */
export interface HeldCopy extends CloudCopy {
  readonly events: readonly StoredEvent[];
}

export interface StationEventStoreEmulator extends StationEventStoreAdapter, EmulatorControls<Scenario, Held> {
  state(): StationEventStoreEmulatorState;
}

export interface StationEventStoreEmulatorOptions {
  /** A saved state; one saved before the store held projection rows has none, and the runtime rebuilds them at boot. */
  readonly restored?: Omit<StationEventStoreEmulatorState, 'projections' | 'view' | 'cloud' | 'binding'> & Partial<Pick<StationEventStoreEmulatorState, 'projections' | 'view' | 'cloud' | 'binding'>>;
  /** The store's clock: the recorded time of each append, and when a cursor moved (peer retention). */
  readonly clock?: () => Instant;
  /** How long a peer whose cursor has not moved still pins the floor (station setting, default 7 days). */
  readonly peerRetentionMs?: number;
}

export const PEER_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

const systemClock = (): Instant => new Date().toISOString() as Instant;
type Rows = Map<string, Map<string, unknown>>;
const rowsOf = (saved: StationEventStoreEmulatorState['projections']): Rows => new Map(Object.entries(saved).map(([name, rows]) => [name, new Map(Object.entries(rows))]));

/**
 * A write's view of the rows: reads fall through to a copy of what is kept,
 * so a fold that mutates the row it was handed changes nothing kept; sets
 * stay in `staged` until the write commits them with `commit`.
 */
function stagedTable(kept: Rows): { readonly table: ProjectionTable; commit(into: Rows): void } {
  const staged: Rows = new Map();
  return {
    table: {
      get: (projection, key) => {
        const mine = staged.get(projection);
        return mine?.has(key) === true ? mine.get(key) : structuredClone(kept.get(projection)?.get(key));
      },
      set: (projection, key, row) => {
        const mine = staged.get(projection) ?? new Map<string, unknown>();
        mine.set(key, row);
        staged.set(projection, mine);
      },
    },
    commit(into) {
      for (const [projection, rows] of staged) {
        const target = into.get(projection) ?? new Map<string, unknown>();
        for (const [key, value] of rows) target.set(key, value);
        into.set(projection, target);
      }
    },
  };
}

/** The index of the first event after `after` in a stream held in sequence order. */
function firstAfter(events: readonly Held[], after: number): number {
  let low = 0;
  let high = events.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((events[middle]?.sequence ?? 0) > after) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** A held event, deep-frozen: what the store hands out is the event itself, so no caller can change it in place. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    for (const inner of Object.values(value)) frozen(inner);
    Object.freeze(value);
  }
  return value;
}
/** A copy of an event the store did not make, frozen: the caller keeps its own object and may change it. */
const keep = <T>(event: T): T => frozen(structuredClone(event));

const isTest = (event: Held): event is Held & { readonly trading: { readonly mode: 'test'; readonly epoch: number } } => event.trading?.mode === 'test';

const settle = <T>(work: () => T): Promise<T> => {
  try {
    return Promise.resolve(work());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
};

/**
 * The station's own log, in memory (the device adapter is SQLite, ADR 0012 D2).
 *
 *  healthy    -> every write lands
 *  disk-full  -> `open` (when it would change the owner), `append`, `ingest` and `rebuildProjections` reject with StorageFull and write nothing; reads still answer
 *
 * The station runtime opens the store as its owner (a station in a series)
 * before any write. A later series rolls: the current stream closes and
 * the new one is current from then on. Before `open`, `append`, `ingest` and
 * `rebuildProjections` refuse; after it, an append to any other stream than
 * the current one, or an ingest of any stream of its own station, is a bug in
 * the runtime and throws. `append` is atomic with `writeProjections`: when
 * that throws, nothing is kept.
 *
 * Live events are never dropped: `forget` drops only test events of an epoch
 * before the one it is given, at or below that stream's `floor()` (RATIONALE
 * 3.4; Joel 2026-11-06: a live station keeps every event after it pushed it).
 */
export function stationEventStoreEmulator(options: StationEventStoreEmulatorOptions = {}): StationEventStoreEmulator {
  const { restored, clock = systemClock, peerRetentionMs = PEER_RETENTION_MS } = options;
  let scenario: Scenario = restored?.scenario ?? 'healthy';
  let owner: StoreOwner | null = restored?.owner ?? null;
  let ownStreams: KeptOwnStream[] = [...(restored?.ownStreams ?? [])];
  let streams = new Map<string, Held[]>(Object.entries(restored?.streams ?? {}).map(([id, events]) => [id, events.map(keep)]));
  let cursors = new Map(Object.entries(restored?.cursors ?? {}).map(([stream, by]) => [stream, new Map(Object.entries(by))]));
  /** The local order: every event held, in the order taken. */
  const ownRank = (stream: string): number => {
    const at = ownStreams.findIndex((own) => own.stream === stream);
    return at === -1 ? ownStreams.length : at;
  };
  let local: LocalEntry[] =
    restored?.local !== undefined
      ? [...restored.local]
      : [...streams.entries()]
          .sort(([a], [b]) => ownRank(a) - ownRank(b))
          .flatMap(([stream, events]) => events.map((event) => ({ stream, eventId: event.eventId })))
          .map((entry, i) => ({ ...entry, position: i + 1 }));
  let nextPosition = (local.at(-1)?.position ?? 0) + 1;
  const take = (stream: string, events: readonly Held[]) => {
    for (const event of events) {
      local.push({ position: nextPosition++, stream, eventId: event.eventId });
      heldIndex.set(keyOf(stream, event.eventId), event);
    }
  };
  /** Every held event by stream and event id, so `readLocal` finds each in one step. */
  const keyOf = (stream: string, eventId: string) => `${stream}\u0000${eventId}`;
  const indexHeld = () => new Map([...streams].flatMap(([stream, events]) => events.map((event) => [keyOf(stream, event.eventId), event] as const)));
  let heldIndex = indexHeld();
  const heldEvent = (stream: string, eventId: string): Held | undefined => heldIndex.get(keyOf(stream, eventId));
  let effects = new Map(Object.entries(restored?.effects ?? {}).map(([stream, by]) => [stream, new Map(Object.entries(by))]));
  let projections: Rows = rowsOf(restored?.projections ?? {});
  let view: string | null = restored?.view ?? null;
  let inUse: HeldCopy | null = restored?.cloud?.inUse ?? null;
  let building: HeldCopy | null = restored?.cloud?.building ?? null;
  let binding: unknown = restored?.binding ?? null;
  const cursorOfCopy = (copy: HeldCopy | null): CloudCopy | null => (copy === null ? null : { key: copy.key, through: copy.through, complete: copy.complete });

  /** The stream the owner appends to, undefined before `open`. */
  const current = (): StationStream | undefined => (owner === null ? undefined : stationStream(owner.stationId, owner.series));
  const ownEvents = (): Held[] => ownStreams.flatMap((own) => streams.get(own.stream) ?? []);
  const indexByCommand = () => {
    const index = new Map<string, Held[]>();
    for (const event of ownEvents()) index.set(event.commandId, [...(index.get(event.commandId) ?? []), event]);
    return index;
  };
  let byCommand = indexByCommand();
  /** The event ids the current stream holds: one is held once, so an append reusing one is refused. */
  const indexIds = () => {
    const now = current();
    return new Set((now === undefined ? [] : (streams.get(now) ?? [])).map((event) => event.eventId));
  };
  let currentIds = indexIds();
  /** The highest of `from` and every sequence in `events`, by reduce: spreading a long stream into Math.max throws RangeError. */
  const highest = (from: Sequence | 0, events: readonly Held[]): Sequence | 0 => events.reduce<Sequence | 0>((top, e) => (e.sequence > top ? e.sequence : top), from);
  const keptOwn = (stream: string): KeptOwnStream | undefined => ownStreams.find((own) => own.stream === stream);
  const forgottenOf = (stream: string): Sequence | 0 => keptOwn(stream)?.forgotten ?? 0;
  /** The highest sequence ever appended to an own stream, held or forgotten; 0 for any other stream. */
  const head = (stream: string): Sequence | 0 => (keptOwn(stream) === undefined ? 0 : (Math.max(forgottenOf(stream), streams.get(stream)?.at(-1)?.sequence ?? 0) as Sequence | 0));
  const refuseWhenFull = () => {
    if (scenario === 'disk-full') throw new StorageFull(stationEventStore.name);
  };

  const cursorOf = (stream: string, destination: Destination): Sequence | 0 => cursors.get(stream)?.get(destination)?.sequence ?? 0;
  const marksOf = (stream: string, effect: string): EffectMarks | null => effects.get(stream)?.get(effect) ?? null;
  const keepMarks = (stream: string, effect: string, marks: EffectMarks) => {
    const by = effects.get(stream) ?? new Map<string, EffectMarks>();
    by.set(effect, marks);
    effects.set(stream, by);
  };
  const floor = (stream: string): Sequence | 0 => {
    const now = Date.parse(clock());
    const pinning = [...(cursors.get(stream) ?? new Map<string, HeldCursor>()).entries()].filter(([destination, cursor]) => destination === 'cloud' || now - Date.parse(cursor.at) <= peerRetentionMs).map(([, cursor]) => cursor.sequence);
    // Never above the cloud's cursor: with no cloud cursor yet, nothing may be forgotten.
    return Math.min(cursorOf(stream, 'cloud'), ...pinning) as Sequence | 0;
  };

  const opened = (): StationStream => {
    const now = current();
    if (now === undefined) throw new Error('station event store: not opened as a station yet');
    return now;
  };

  /** Spec 2.1's table: what opening as `next` answers, and the owner it leaves. */
  const open = (next: StoreOwner): OpenResult => {
    if (owner === null) {
      if ([...streams.values()].some((events) => events.length > 0)) return { status: 'refused', reason: 'store not empty' };
      refuseWhenFull();
      owner = { stationId: next.stationId, series: next.series };
      ownStreams = [{ stream: stationStream(next.stationId, next.series), forgotten: 0 }];
      currentIds = indexIds();
      return { status: 'opened' };
    }
    if (next.stationId !== owner.stationId) return { status: 'refused', reason: 'another station' };
    if (next.series < owner.series) return { status: 'refused', reason: 'older series' };
    if (next.series === owner.series) return { status: 'opened' };
    refuseWhenFull();
    const previous = { series: owner.series, head: head(opened()) };
    owner = { stationId: next.stationId, series: next.series };
    ownStreams = [...ownStreams, { stream: stationStream(next.stationId, next.series), forgotten: 0 }];
    currentIds = indexIds();
    return { status: 'rolled', previous };
  };

  return {
    open: (next) => settle(() => open(next)),
    owner: () => Promise.resolve(owner === null ? null : { ...owner }),
    ownStreams: () => Promise.resolve(ownStreams.map((own): OwnStream => ({ stream: own.stream, head: head(own.stream) }))),
    append(events, writeProjections) {
      return settle(() => {
        const mine = opened();
        refuseWhenFull();
        if (events.length === 0) return [];
        if (events.length > MOST_EVENTS_IN_AN_APPEND) throw new AppendTooLarge(stationEventStore.name, events.length);
        const stream = events[0]?.streamId as StreamId;
        if (events.some((e) => e.streamId !== stream)) throw new Error('station event store: one append writes one stream');
        if (stream !== mine) throw new Error(`station event store: this store's current stream is '${mine}', not '${stream}'`);
        if (new Set(events.map((e) => e.eventId)).size !== events.length || events.some((e) => currentIds.has(e.eventId))) throw new Error('station event store: an event id is held once, and a held event is never replaced');
        const recordedTime = clock();
        const start = head(mine);
        const stored: Held[] = events.map((event, i) => keep({ ...event, sequence: (start + i + 1) as Sequence, recordedTime }));
        const write = stagedTable(projections);
        writeProjections(stored, write.table);
        write.commit(projections);
        const held = streams.get(mine) ?? [];
        // One by one: spreading a long append into push overflows the call stack (RangeError past about 100k arguments).
        for (const event of stored) held.push(event);
        streams.set(mine, held);
        take(mine, stored);
        for (const event of stored) currentIds.add(event.eventId);
        for (const event of stored) byCommand.set(event.commandId, [...(byCommand.get(event.commandId) ?? []), event]);
        return stored;
      });
    },
    read(stream, after, limit) {
      const events = streams.get(stream) ?? [];
      const from = firstAfter(events, after);
      return Promise.resolve(events.slice(from, from + limit));
    },
    row: (projection, key) => Promise.resolve(structuredClone(projections.get(projection)?.get(key))),
    rows: (projection) => Promise.resolve(structuredClone(new Map(projections.get(projection) ?? []))),
    projectionView: () => Promise.resolve(view),
    async rebuildProjections(built, build) {
      opened();
      refuseWhenFull();
      const write = stagedTable(new Map());
      await build(write.table);
      const fresh: Rows = new Map();
      write.commit(fresh);
      projections = fresh;
      view = built;
    },
    byCommand: (commandId) => Promise.resolve([...(byCommand.get(commandId) ?? [])]),
    readLocal(after, limit) {
      const page: LocalEvent[] = [];
      let low = 0;
      for (let high = local.length; low < high; ) {
        const middle = (low + high) >>> 1;
        if ((local[middle]?.position ?? Infinity) <= after) low = middle + 1;
        else high = middle;
      }
      for (let at = low; at < local.length && page.length < limit; at++) {
        const entry = local[at];
        if (entry === undefined) break;
        const event = heldEvent(entry.stream, entry.eventId);
        if (event !== undefined) page.push({ position: entry.position as LocalPosition, event });
      }
      return Promise.resolve(page);
    },
    ingest(stream: StationStream, events: readonly StoredEvent[], writeProjections) {
      return settle(() => {
        opened();
        refuseWhenFull();
        if (partsOf(stream).station === owner?.stationId) throw new Error(`station event store: '${stream}' is this station's own stream`);
        const held = streams.get(stream) ?? [];
        const ids = new Set(held.map((e) => e.eventId));
        const sequences = new Set<number>(held.map((e) => e.sequence));
        // New by event id and by sequence, against what is held and against the batch itself: the first copy wins, a later one changes nothing.
        const fresh: Held[] = [];
        for (const e of events) {
          if (e.streamId !== stream || ids.has(e.eventId) || sequences.has(e.sequence)) continue;
          ids.add(e.eventId);
          sequences.add(e.sequence);
          fresh.push(keep(e));
        }
        // In the same write: a fold that throws keeps neither the events nor a row.
        if (writeProjections !== undefined && fresh.length > 0) {
          const write = stagedTable(projections);
          writeProjections(fresh, write.table);
          write.commit(projections);
        }
        const kept = [...held, ...fresh].sort((a, b) => a.sequence - b.sequence);
        streams.set(stream, kept);
        take(stream, fresh);
        // Contiguous from the first sequence held: a replica restarted at an epoch starts above 1.
        let contiguous: number = kept[0] === undefined ? 0 : kept[0].sequence - 1;
        for (const event of kept) {
          if (event.sequence !== contiguous + 1) break;
          contiguous = event.sequence;
        }
        return contiguous as Sequence | 0;
      });
    },
    cursor: (stream, destination) => Promise.resolve(cursorOf(stream, destination)),
    advance(stream, destination, to) {
      return settle(() => {
        if (to > head(stream)) throw new Error(`station event store: cannot advance ${destination} on ${stream} to ${String(to)}, past the stream's head ${String(head(stream))}`);
        if (to < cursorOf(stream, destination)) throw new Error(`station event store: a cursor never goes back (${destination} is at ${String(cursorOf(stream, destination))} on ${stream})`);
        const by = cursors.get(stream) ?? new Map<string, HeldCursor>();
        by.set(destination, { sequence: to, at: clock() });
        cursors.set(stream, by);
      });
    },
    effectMarks: (stream, effect) => Promise.resolve(marksOf(stream, effect)),
    markEffect(stream, effect, mark, to) {
      return settle(() => {
        if (keptOwn(stream) === undefined) throw new Error(`station event store: cannot mark ${effect} on ${stream}, not one of its own streams`);
        const now = marksOf(stream, effect) ?? { started: 0, settled: 0, startedAt: null, heldSince: null };
        if (to > head(stream)) throw new Error(`station event store: cannot mark ${effect} ${mark} on ${stream} at ${String(to)}, past the stream's head ${String(head(stream))}`);
        if (to < now[mark]) throw new Error(`station event store: an effect mark never goes back (${effect} ${mark} is at ${String(now[mark])} on ${stream})`);
        if (mark === 'settled' && to > now.started) throw new Error(`station event store: ${effect} cannot be settled at ${String(to)} on ${stream}, above started ${String(now.started)}`);
        refuseWhenFull();
        keepMarks(stream, effect, mark === 'started' ? { ...now, started: to, startedAt: clock() } : { ...now, settled: to });
      });
    },
    holdEffect(stream, effect, since) {
      return settle(() => {
        const now = marksOf(stream, effect);
        if (now === null) throw new Error(`station event store: cannot hold ${effect} on ${stream}, an effect it has never seen there`);
        refuseWhenFull();
        keepMarks(stream, effect, { ...now, heldSince: since });
      });
    },
    floor: (stream) => Promise.resolve(floor(stream)),
    forget(stream, { testEpochBefore }) {
      const own = keptOwn(stream);
      if (own === undefined) return Promise.resolve(0 as const);
      const below = floor(stream);
      const events = streams.get(stream) ?? [];
      const dropped = events.filter((e) => e.sequence <= below && isTest(e) && e.trading.epoch < testEpochBefore);
      if (dropped.length > 0) {
        const gone = new Set(dropped.map((e) => e.eventId));
        streams.set(stream, events.filter((e) => !gone.has(e.eventId)));
        local = local.filter((entry) => entry.stream !== stream || !gone.has(entry.eventId));
        heldIndex = indexHeld();
        ownStreams = ownStreams.map((each) => (each.stream === stream ? { stream, forgotten: highest(each.forgotten, dropped) } : each));
        byCommand = indexByCommand();
        currentIds = indexIds();
      }
      return Promise.resolve(forgottenOf(stream));
    },
    forgotten: (stream) => Promise.resolve(forgottenOf(stream)),
    holdCloud(key, events, cursor) {
      return settle(() => {
        refuseWhenFull();
        const into = inUse?.key === key ? inUse : building?.key === key ? building : { key, through: 0 as Sequence | 0, complete: false, events: [] };
        if (cursor.through < into.through) throw new Error(`station event store: the cloud copy '${key}' is held through ${String(into.through)}; a cursor never goes back to ${String(cursor.through)}`);
        const held = new Set(into.events.map((event) => event.eventId));
        const fresh: StoredEvent[] = [];
        for (const event of events) {
          if (held.has(event.eventId)) continue;
          held.add(event.eventId);
          fresh.push(keep(event));
        }
        const next: HeldCopy = { key, through: cursor.through, complete: cursor.complete, events: [...into.events, ...fresh].sort((a, b) => a.sequence - b.sequence) };
        if (inUse?.key === key) {
          inUse = next;
          building = null;
        } else building = next;
      });
    },
    switchCloud(key) {
      if (building?.key !== key) return Promise.reject(new Error(`station event store: no copy '${key}' is being built`));
      if (!building.complete) return Promise.reject(new Error(`station event store: the cloud copy '${key}' is not complete`));
      inUse = building;
      building = null;
      return Promise.resolve();
    },
    readCloud(read) {
      const kinds = new Set(read.kinds);
      const found = (inUse?.events ?? []).filter(
        (event) => kinds.has(event.kind) && event.sequence > read.after && (read.outletId === undefined || (event as { readonly outletId?: string }).outletId === read.outletId),
      );
      return Promise.resolve(found);
    },
    cloudCopies: () => Promise.resolve({ inUse: cursorOfCopy(inUse), building: cursorOfCopy(building) }),
    binding: () => Promise.resolve(binding === null ? null : JSON.parse(JSON.stringify(binding)) as unknown),
    keepBinding(next) {
      return settle(() => {
        refuseWhenFull();
        // As JSON, as the device store keeps it: a StationLogin in it is kept as `[station login]`.
        binding = JSON.parse(JSON.stringify(next)) as unknown;
      });
    },
    arm(armed) {
      if (!Object.hasOwn({ healthy: 1, 'disk-full': 1 }, armed)) throw new Error(`the station event store emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => {
      const now = current();
      return now === undefined ? [] : [...(streams.get(now) ?? [])];
    },
    state: () => ({
      scenario,
      owner,
      ownStreams: [...ownStreams],
      streams: Object.fromEntries([...streams].map(([id, events]) => [id, [...events]])),
      local: [...local],
      cursors: Object.fromEntries([...cursors].map(([stream, by]) => [stream, Object.fromEntries(by)])),
      effects: Object.fromEntries([...effects].map(([stream, by]) => [stream, Object.fromEntries(by)])),
      projections: Object.fromEntries([...projections].map(([name, rows]) => [name, Object.fromEntries(rows)])),
      view,
      cloud: { inUse, building },
      binding,
    }),
    reset() {
      scenario = 'healthy';
      owner = null;
      ownStreams = [];
      streams = new Map();
      cursors = new Map();
      local = [];
      nextPosition = 1;
      heldIndex = new Map();
      effects = new Map();
      byCommand = new Map();
      currentIds = new Set();
      projections = new Map();
      view = null;
      inUse = null;
      building = null;
      binding = null;
    },
  };
}

export const emulator = defineEmulator({
  seam: stationEventStore,
  traits: stationEventStoreTraits,
  create: (restored?: StationEventStoreEmulatorOptions['restored']) => stationEventStoreEmulator(restored ? { restored } : {}),
  state: (emulator: StationEventStoreEmulator) => emulator.state(),
});
