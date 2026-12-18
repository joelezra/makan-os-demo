import { Instant, StorageFull, marketOf, partsOf, stationStream, type Sequence, type StationId, type StationStream, type Series, type SeriesJoin, type AnyStationEffect, type EffectStatus, type AdapterCheck, type CommandId, type Registry, type StationContext } from '@makan/contracts';
import { registry } from '@makan/domain';
import { emulators, type Emulators } from '@makan/emulators';
import type { StationBinding } from './binding.ts';
import { stationPorts } from '../ports.gen.ts';
import { checkStationAdapters, offlineAdapter, pickAdapter, stationSeams, type StationAdapters, type StationSeam } from './adapters.ts';
import { stationExecutor, type Replica, type StationBase, type StationExecutor } from './executor.ts';
import { stationEffects, type StationEffects } from './effects.ts';
import { oneTimeValues, type OneTimeValues } from './one-time-values.ts';
import { stationIds, webCryptoRandom, type SecureRandom } from './ids.ts';
import { readsOf, syncOnce, syncScope, type SyncTurn } from './sync.ts';

/** The scale as a station reads it: the port's adapter (seams/scale/port), its emulator or a device adapter. */
export type StationScale = StationAdapters['scale'];
/** The scanner as a station reads it: the port's adapter (seams/scanner/port), its emulator or a device adapter. */
export type StationScanner = StationAdapters['scanner'];

/** A running station: its context, its devices, its executor, and whether it may open sales. */
export interface Station {
  readonly binding: StationBinding;
  readonly context: () => StationContext;
  /** The device emulators (test controls, the demo panel, `pos seam ...`): the seams whose binding picks `emulator` run on these. */
  readonly devices: Emulators;
  /** The scale this station weighs on: the emulator's, or the device adapter its binding picks (`adapters.scale`, seams/scale/device). */
  readonly scale: StationScale;
  /** The scanner this station reads codes from: the emulator's, or the device adapter its binding picks (`adapters.scanner`, seams/scanner/device). */
  readonly scanner: StationScanner;
  /** The card terminal's probe and declaration, on the adapter the picker started (its offline terminal when none did): the pay screen asks the probe whether to offer the terminal's rails, and counts the terminal's own card wait. */
  readonly cardTerminal: Pick<StationAdapters['card terminal'], 'probe' | 'declared'>;
  readonly executor: StationExecutor;
  /** Where it keeps its station login: the keystore on the kiosk (pickAdapter). The claim keeps one, the cloud calls read it. */
  readonly login: StationLoginStore;
  /** The station event store it runs on: the one its binding chose (pickAdapter), or the one it was handed. */
  readonly store: StationStore;
  /** F16, run at start: a station that fails it shows why and opens no sales. */
  readonly adapters: AdapterCheck;
  /** One turn of station sync (fnb-pos docs/spec/station-sync.md): what the kiosk may do now, and whether to turn again at once. Rejects for a station booted with no cloud link. */
  sync(): Promise<SyncTurn>;
  /** The photos this kiosk keeps, by media id (station-sync.md 3): filled by `sync` from the photos its copy points at, a new map each time one is kept; empty with no cloud link. */
  photos(): ReadonlyMap<string, { readonly uri: string }>;
  /** The cloud copy in use as the last sync turn left it: its key and how many turns took in down events or switched copies, so it changes only then and the app reads its views again. Empty before the first copy, and with no cloud link. */
  copy(): string;
  /** Run one cloud command as this kiosk, online only (a member lookup, station-sync.md 4); undefined with no cloud link. */
  readonly command?: StationAdapters['cloud link']['command'];
  /** Read one cloud projection as this kiosk, online only (a scanned member's vouchers); undefined with no cloud link. */
  readonly show?: StationAdapters['cloud link']['show'];
  /** Each station effect this station runs, and what holds it (paper out, a terminal held after no answer): the staff screen reads it. */
  effects(): readonly EffectStatus[];
  /** The station's clock: what its events and its effects' holds are timed by. */
  clock(): Instant;
  /** Resolves once boot's effect recovery is done and no effect loop is working: each is done, or waiting on a retry or a held seam. */
  effectsIdle(): Promise<void>;
  /** Called after every accepted append and whenever `effects()` may have changed; returns the call that stops it. */
  changed(listener: () => void): () => void;
  /** A fresh command id from this station's id source, for a cloud command the kiosk runs (a member lookup): a repeat under the same id gets the first answer. */
  newCommandId(): CommandId;
  /** Where the group's public site is (its origin, the cloud's by default, and the group), for a link a diner opens on their phone; null with no cloud link. */
  readonly siteOrigin: { readonly origin: string; readonly groupId: string } | null;
  /** The one-time values its effects give, in memory only (runtime/one-time-values.ts): what a screen shows once and never keeps. */
  readonly oneTimeValues: Pick<OneTimeValues, 'peek' | 'hold' | 'watch' | 'size'>;
}

/** What a station starts with beside its binding: its clock, the device emulators it drives, the cloud events it holds read-only, and its app build. */
export interface StationStart {
  readonly clock?: () => Instant;
  /** The device emulators: a fresh set by default; the CLI's emulator target hands its own, so `pos seam scale feed` reaches this station, and a boot tried again after a full disk passes the same ones, so it reopens the same store. */
  readonly devices?: Emulators;
  /** The cloud's events this station holds read-only when it has no cloud link: the laptop app's and the tests' sample data. */
  readonly replica?: Replica;
  /** The station's link to its cloud: given, the station reads the cloud's events from the copy its store holds, which `sync` fills, and `replica` is not read. */
  readonly cloud?: { readonly link: StationAdapters['cloud link']; readonly warn: (line: string) => void };
  /** The app build (the bundle's commit SHA): rows kept under another build are rebuilt once; null or absent when unknown, so every boot rebuilds. */
  readonly build?: string | null;
  /** Where the runtime reports a fault it carries on past (a station reaction it skips, a day step it holds); nowhere by default. */
  readonly warn?: (line: string) => void;
  /** Tests and the laptop browser's `?day-step=unreadable` only: the registry the station runs, made from the generated one (a decider made to refuse, a fault no real step reaches). */
  readonly registry?: (generated: Registry) => Registry;
  /** The secure random source its ids come from: the runtime's Web Crypto by default. With none, the boot rejects with NoSecureRandom. */
  readonly random?: SecureRandom;
  /** The station event store to run on: by default the one its binding chose (pickAdapter). */
  readonly store?: StationStore;
  /**
   * A test outlet's timing lines, for the tap latency check on the kiosk: how
   * long each store write took (an append is a tap's write to the disk, a
   * rebuild the boot's). Never on a live outlet: there it times nothing.
   */
  readonly timing?: (line: string) => void;
  /** Resolves after `ms` of the station's time, for the effects' backoff and call timeouts: a real timer by default; tests hand one they move by hand. */
  readonly after?: (ms: number) => Promise<void>;
  /** The origin of the public site a diner's link opens: by default the cloud link's own origin (STATION_CLOUD_ORIGIN), with a cloud link only. */
  readonly siteOrigin?: string;
}

/** The store with its writes timed: an append and a rebuild each say how long they took. */
function timed(store: StationStore, say: (line: string) => void): StationStore {
  const time = async <T>(what: string, write: () => Promise<T>): Promise<T> => {
    const start = performance.now();
    try {
      return await write();
    } finally {
      say(`station store ${what} took ${(performance.now() - start).toFixed(1)} ms`);
    }
  };
  return {
    ...store,
    append: (events, writeProjections) => time('append', () => store.append(events, writeProjections)),
    rebuildProjections: (view, build) => time('rebuild', () => store.rebuildProjections(view, build)),
  };
}

/** Why the store would not open as the binding's owner (spec 2.1). */
export type StoreRefusal = Extract<Awaited<ReturnType<StationStore['open']>>, { readonly status: 'refused' }>['reason'];

/**
 * The station event store refused to open as the binding's owner: it holds
 * another station, a later series, or events with no owner. The boot is
 * refused, so the kiosk shows its closed screen (StationNotStarted) and opens
 * no sales; nothing in the store changed. Never retried as a full disk is.
 */
export class StoreRefused extends Error {
  readonly stream: StationStream;
  readonly reason: StoreRefusal;
  constructor(stream: StationStream, reason: StoreRefusal) {
    super(`the station event store refused to open as ${stream}: ${reason}`);
    this.name = 'StoreRefused';
    this.stream = stream;
    this.reason = reason;
  }
}

/** A station event store as the station runs it: the port's operations, whether its emulator or a device adapter answers them. */
export type StationStore = StationAdapters['station event store'];
/** Where a station keeps its login, whether its emulator or the keystore answers. */
export type StationLoginStore = StationAdapters['station login'];

const STORE = 'station event store';

/** Where an earlier own stream ends: its series and `head`, its last sequence, 0 when it wrote nothing. */
export interface ClosedOwnStream {
  readonly series: Series;
  readonly head: Sequence | 0;
}

/**
 * What boot must mark before any sale (spec 2.2, 10.8; D-026 addendum
 * 12.1), or null: when the current own stream holds no `series
 * started` and an earlier own stream exists, where the latest earlier own
 * stream that holds events ends, else the latest earlier series through 0.
 * Whether the marker is there is read by its kind, never by the stream being
 * empty: the day steps run before it, so a crash between `business day
 * opened` and the marker leaves a stream that holds events and no marker.
 */
export function streamToMark(own: Awaited<ReturnType<StationStore['ownStreams']>>, currentHoldsMarker: boolean): ClosedOwnStream | null {
  const earlier = own.slice(0, -1);
  const closed = earlier.findLast((each) => each.head > 0) ?? earlier.at(-1);
  if (currentHoldsMarker || closed === undefined) return null;
  return { series: partsOf(closed.stream).series, head: closed.head };
}

const PAGE = 100;

/** Whether a stream holds an event of kind `marker`, read page by page; the marker sits after the day steps and before any sale, so the first page finds it. */
async function holdsMarker(store: Pick<StationStore, 'read'>, stream: StationStream, marker: string): Promise<boolean> {
  for (let after: Sequence | 0 = 0; ; ) {
    const page = await store.read(stream, after, PAGE);
    if (page.some((event) => event.kind === marker)) return true;
    const last = page.at(-1);
    if (last === undefined || page.length < PAGE) return false;
    after = last.sequence;
  }
}

/**
 * The first step of a new series on a device that still holds an
 * earlier one (streamToMark), appended through the registry's
 * `series().start` before any sale; a registry that declares none
 * marks nothing. It runs at every boot, whatever `open` answered,
 * so a crash between the roll and the marker is repaired on the next boot.
 * The executor opens the business day before any command, so the marker
 * comes after that day's `business day opened` and carries its day. Its
 * command id is derived from the current stream, so a retry appends nothing.
 */
async function startSeries(join: SeriesJoin | undefined, store: Pick<StationStore, 'ownStreams' | 'read'>, executor: Pick<StationExecutor, 'execute'>, stationId: StationId, ids: Pick<ReturnType<typeof stationIds>, 'derivedCommandId'>): Promise<void> {
  if (join === undefined) return;
  const own = await store.ownStreams();
  const current = own.at(-1);
  if (current === undefined) return;
  const previous = streamToMark(own, await holdsMarker(store, current.stream, join.started.kind));
  if (previous === null) return;
  const answer = await executor.execute(join.start.kind, { previous }, { kind: 'device', stationId }, ids.derivedCommandId(join.start.kind, current.stream));
  if (answer.outcome === 'refused') throw new Error(`the station could not mark where ${stationStream(stationId, previous.series)} ends before selling on ${current.stream}: ${answer.refusal}`);
}

const storeDidNotStart = (problems: readonly string[]): Error => new Error(`the station event store did not start: ${problems.join('; ')}`);

/** F16 for a binding: every seam it runs (stationSeams) has an adapter, and on a live outlet none is an emulator. A device adapter of this app's composition is live. */
export function adapterCheck(binding: StationBinding, effects: readonly AnyStationEffect[] = registry.stationEffects()): AdapterCheck {
  const { seams, problems } = stationSeams(binding.kind, effects);
  const checked = checkStationAdapters(binding.trading.mode, binding.adapters, seams);
  const all = [...problems, ...(checked.ok ? [] : checked.problems)];
  return all.length === 0 ? { ok: true } : { ok: false, problems: all };
}

/**
 * Every seam's adapter for a station (STN-08): for each seam it runs, the one
 * its binding picks (pickAdapter), or one it was handed (`given`); for every
 * other seam, the port's offline adapter. `failed` names each seam whose
 * adapter did not start, and `problems` says why, with F16's.
 */
function stationAdapters(binding: StationBinding, devices: Emulators, effects: readonly AnyStationEffect[], given: Partial<StationAdapters>): { readonly adapters: StationAdapters; readonly runs: ReadonlySet<StationSeam>; readonly failed: ReadonlySet<StationSeam>; readonly problems: readonly string[] } {
  const checked = adapterCheck(binding, effects);
  const all = checked.ok ? [] : [...checked.problems];
  const runs = new Set(stationSeams(binding.kind, effects).seams);
  const failed = new Set<StationSeam>();
  const each = <N extends StationSeam>(seam: N): StationAdapters[N] => {
    const handed = given[seam];
    if (handed !== undefined) return handed;
    if (!runs.has(seam)) return offlineAdapter(seam);
    const picked = pickAdapter(seam, binding, devices);
    if ('problems' in picked) {
      failed.add(seam);
      all.push(...picked.problems);
    }
    return picked.adapter;
  };
  // Keyed by each port's own seam name, which Object.fromEntries cannot type.
  const adapters = Object.fromEntries(stationPorts.map((port) => [port.seam.name, each(port.seam.name)])) as unknown as StationAdapters;
  return { adapters, runs, failed, problems: all };
}

/**
 * Start a station from its binding (RATIONALE 3.1): every seam its kind
 * needs on the adapter the binding chose, the adapter check (F16), and the
 * executor over its own event store, opened as this station before any write,
 * its projection rows kept unless `build` is not the one they were built by.
 * When the disk is full while it rebuilds those rows, it rejects with
 * StorageFull and writes nothing: the app shows the full-disk screen and boots
 * again on the same devices once there is space. The scale and the scanner run
 * the device adapter their binding names (src/seams.gen.ts); one that cannot
 * start here fails the adapter check, so the station opens no sales and reads
 * nothing from it. Every seam it runs (stationSeams: every kind's, its
 * kind's and its effects') runs the adapter its binding names, built from the
 * binding's settings for it (pickAdapter): on the kiosk, SQLite on its disk,
 * Android's keystore, the scale and scanner on their cables. A cloud link the
 * binding names a device adapter for is the one it syncs over.
 */
export async function bootStation(binding: StationBinding, start: StationStart = {}): Promise<Station> {
  const clock = start.clock ?? (() => Instant.parse(new Date().toISOString()));
  const after = start.after ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const devices = start.devices ?? emulators();
  // Before anything opens: a station that cannot mint unguessable ids never starts.
  const ids = stationIds(() => Date.parse(clock()), start.random ?? webCryptoRandom());
  const running = start.registry === undefined ? registry : start.registry(registry);
  const declared = running.stationEffects();
  const picked = stationAdapters(binding, devices, declared, start.store === undefined ? {} : { [STORE]: start.store });
  // The one seam a station cannot open without: with no event store it has nothing to run on, so the app shows the station not started.
  if (picked.failed.has(STORE)) throw storeDidNotStart(picked.problems);
  const scale = picked.adapters.scale;
  const chosenLink = binding.adapters['cloud link'];
  // A cloud link the binding names a device adapter for (https on the kiosk) is the one it syncs over; the emulator's is handed in by the laptop app and the tests.
  const cloud = start.cloud ?? (chosenLink === undefined || chosenLink === 'emulator' || picked.failed.has('cloud link') ? undefined : { link: picked.adapters['cloud link'], warn: start.warn ?? (() => undefined) });
  const effectSeams = effectAdapters(binding, declared, picked, cloud?.link);
  const adapters: AdapterCheck = picked.problems.length === 0 ? { ok: true } : { ok: false, problems: picked.problems };
  // The staff read a plain line (closed.tsx); each problem goes to the log.
  if (!adapters.ok) for (const problem of adapters.problems) start.warn?.(problem);
  const market = marketOf(binding.market);
  const base: StationBase = {
    stationId: binding.stationId,
    kind: binding.kind,
    outletId: binding.outletId,
    trading: binding.trading,
    stationCode: binding.stationCode,
    place: { utcOffsetMinutes: market.utcOffsetMinutes, timezone: market.timezone, reportingHour: binding.reportingHour },
  };
  const store = picked.adapters[STORE];
  const login = picked.adapters['station login'];
  // As the binding's owner: a later series rolls the store; a refusal opens no sales.
  const opened = await store.open({ stationId: binding.stationId, series: binding.series });
  if (opened.status === 'refused') throw new StoreRefused(stationStream(binding.stationId, binding.series), opened.reason);
  // The devices a command's `fromDevice` field reads, by seam name: a scale that gives no reading (unplugged) reads as no bowl, unsteady.
  // Under range (dashes on the scale) reads as no bowl too: never a weight.
  // The scale's reading carries whether the plate has read empty since a bowl was last taken (the scale seam keeps it), and an accepted
  // command that took a weight marks it taken, so a bowl still on the plate is never added twice.
  const readings: Readonly<Record<string, () => unknown>> = {
    scale: () => {
      const now = scale.reading();
      const emptiedSinceLastBowl = scale.emptiedSinceTaken();
      return now === undefined || 'underRange' in now ? { netGrams: 0, stable: false, checksumOk: false, emptiedSinceLastBowl } : { ...now, emptiedSinceLastBowl };
    },
    // The card terminal's own declaration, frozen on each tender attempt: its longest wait and which adapter it is. Read off the adapter the picker started (its offline terminal when none did).
    'card terminal.declared': () => {
      const { railTimeoutMs, railBrand, mode } = picked.adapters['card terminal'].declared;
      return { railTimeoutMs, adapter: { brand: railBrand, mode } };
    },
  };
  const readingUsed = (seam: string): void => {
    if (seam === 'scale') scale.taken();
  };
  const readDevice = (seam: string): unknown => {
    const read = readings[seam];
    if (read === undefined) throw new Error(`this station reads no device for the seam '${seam}'`);
    return read();
  };
  const replica: Replica | undefined = cloud === undefined ? start.replica : (read) => store.readCloud(read);
  const writes = binding.trading.mode === 'test' && start.timing !== undefined ? timed(store, start.timing) : store;
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners)
      try {
        listener();
      } catch (error) {
        start.warn?.(`a station change listener threw: ${String(error)}`);
      }
  };
  // Late bound: the executor tells the effects of each append, and the effects settle through the executor.
  const late: { effects?: StationEffects } = {};
  const executor = await stationExecutor({
    registry: running,
    store: writes,
    groupId: binding.groupId,
    context: () => base,
    ids,
    clock,
    build: start.build ?? null,
    readDevice,
    readingUsed,
    onAppended: (events) => {
      try {
        late.effects?.appended(events);
      } catch (error) {
        start.warn?.(`the station effects could not take an append: ${String(error)}`);
      }
      changed();
    },
    ...(replica !== undefined && { replica }),
    ...(start.warn !== undefined && { warn: start.warn }),
  });
  const held = oneTimeValues(after);
  const pagesOrigin = cloud === undefined ? undefined : (start.siteOrigin ?? originOf(binding.settings?.['cloud link']?.['STATION_CLOUD_ORIGIN']));
  const siteOrigin = pagesOrigin === undefined ? null : { origin: pagesOrigin, groupId: binding.groupId };
  const effects = stationEffects({
    effects: effectSeams.effects,
    store,
    stationId: binding.stationId,
    execute: (kind, body, actor, commandId) => executor.execute(kind, body, actor, commandId),
    rows: (projection) => executor.rows(projection),
    context: () => executor.context(),
    adapterFor: effectSeams.adapterFor,
    derivedCommandId: (namespace, name) => ids.derivedCommandId(namespace, name),
    clock,
    after,
    ...(start.warn !== undefined && { warn: start.warn }),
    changed,
    oneTimeValues: held,
    siteOrigin,
  });
  late.effects = effects;
  await startSeries(running.series(), store, executor, binding.stationId, ids);
  // Not awaited: recovery may wait on a device (a terminal asked what happened), and boot never waits on a device.
  const recovering = effects.start().catch((error: unknown) => start.warn?.(`the station effects did not start: ${String(error)}`));
  const reads = readsOf(registry);
  const photoKinds = registry.downKinds().filter((sent) => sent.photo !== undefined).map((sent) => sent.event.kind);
  let photos: ReadonlyMap<string, { readonly uri: string }> = new Map();
  let copy = { key: '', turns: 0 };
  /** Fetch each photo the copy in use points at that this kiosk does not keep yet; one that fails is asked for again on the next turn. */
  const keepPhotos = async (link: Pick<StationAdapters['cloud link'], 'photo'>) => {
    for (const event of await store.readCloud({ kinds: photoKinds, after: 0 })) {
      const ref = registry.photoOf(event);
      if (ref === null || photos.has(ref.mediaId)) continue;
      const kept = await link.photo(ref);
      if (kept !== null) photos = new Map([...photos, [ref.mediaId, kept]]);
    }
  };
  // The cloud this station syncs with (its HTTPS link's origin; `emulated` for the emulator's), its group and its outlet.
  const scope = syncScope(binding.settings?.['cloud link']?.['STATION_CLOUD_ORIGIN'] ?? 'emulated', binding.groupId, binding.outletId);
  const sync = async () => {
    if (cloud === undefined) throw new Error('this station was booted with no cloud link: there is nothing to sync');
    const turn = await syncOnce({ link: cloud.link, store, reads, binding: { stationId: binding.stationId, outletId: binding.outletId }, scope, warn: cloud.warn });
    if (!turn.more) await keepPhotos(cloud.link);
    const key = (await store.cloudCopies()).inUse?.key ?? '';
    if (turn.held > 0 || key !== copy.key) copy = { key, turns: copy.turns + 1 };
    return turn;
  };
  const link = cloud?.link;
  return { binding, context: () => executor.context(), devices, scale, scanner: picked.adapters.scanner, cardTerminal: { probe: () => picked.adapters['card terminal'].probe(), declared: picked.adapters['card terminal'].declared }, executor, login, store, adapters, sync, photos: () => photos, copy: () => (copy.key === '' ? '' : `${copy.key}#${String(copy.turns)}`), newCommandId: () => ids.commandId(), ...(link !== undefined && { command: (request: Parameters<typeof link.command>[0]) => link.command(request), show: (request: Parameters<typeof link.show>[0]) => link.show(request) }),
    effects: () => effects.status(),
    clock,
    siteOrigin,
    oneTimeValues: held,
    effectsIdle: () => recovering.then(() => effects.idle()),
    changed: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * The station effects this station runs, and each one's seam adapter: those
 * that name its kind, on the adapter its binding picked for their seam. One
 * whose adapter did not start does not run here; the adapter check says why.
 */
function effectAdapters(binding: StationBinding, declared: readonly AnyStationEffect[], picked: { readonly adapters: StationAdapters; readonly runs: ReadonlySet<StationSeam>; readonly failed: ReadonlySet<StationSeam> }, cloudLink: StationAdapters['cloud link'] | undefined): { readonly effects: readonly AnyStationEffect[]; readonly adapterFor: (seam: string) => unknown } {
  const started = new Map<string, unknown>([...picked.runs].filter((seam) => !picked.failed.has(seam) && seam !== 'cloud link').map((seam) => [seam, picked.adapters[seam]]));
  // An effect that tells the cloud runs over the link the station syncs over; a station with none (the laptop demo) has no cloud to tell.
  if (cloudLink !== undefined) started.set('cloud link', cloudLink);
  return {
    effects: declared.filter((effect) => effect.kinds.includes(binding.kind) && started.has(effect.seam.name)),
    adapterFor: (seam) => {
      if (!started.has(seam)) throw new Error(`this station runs no adapter for the ${seam}`);
      return started.get(seam);
    },
  };
}

export interface BootWhenStoredOptions extends StationStart {
  /** Called each time a boot is refused for a full disk: the app shows the full-disk screen. */
  readonly onFull: () => void;
  /** How long it waits before it tries again (default 3 s). */
  readonly retryMs?: number;
  readonly wait?: (ms: number) => Promise<void>;
}

/**
 * Boot, and while the disk is full say so (`onFull`) and try again on the
 * same devices and store every `retryMs` (a store the full disk would not
 * let it build is built on a later try), so a station that boots on a full
 * disk shows why and opens once space is back, never a crash loop. Any other
 * failure rejects at once.
 */
export async function bootWhenStored(binding: StationBinding, options: BootWhenStoredOptions): Promise<Station> {
  const { onFull, retryMs = 3000, wait = (ms) => new Promise<void>((done) => setTimeout(done, ms)), devices = emulators(), ...boot } = options;
  // Built once it builds: every try after a full disk reopens the same store, never a new one.
  let store = boot.store;
  for (;;) {
    try {
      if (store === undefined) {
        const picked = pickAdapter(STORE, binding, devices);
        if ('problems' in picked) throw storeDidNotStart(picked.problems);
        store = picked.adapter;
      }
      return await bootStation(binding, { ...boot, devices, store });
    } catch (error) {
      if (!(error instanceof StorageFull)) throw error;
      onFull();
      await wait(retryMs);
    }
  }
}

function originOf(address: string | undefined): string | undefined {
  if (address === undefined) return undefined;
  try {
    return new URL(address).origin;
  } catch {
    return undefined;
  }
}
