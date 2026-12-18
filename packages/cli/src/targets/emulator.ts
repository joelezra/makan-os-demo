import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { FIRST_SERIES, GroupId, Instant, OPS_PROCESS, Series, StoredEventWire, cliName, partsOf, uploadRight, type Actor, type Delivery, type EmulatorControls, type OutletId, type Registry, type StationId, type StoredEvent, type StreamBatch, type TradingStamp, type UploadGrant } from '@makan/contracts';
import { EnvelopeRefused, MAX_INGEST_EVENTS, NOT_A_COMMAND_ID, answerPull, answerUpload, asEveryStationReads, buildCloud, commandIdGiven, downSetVersion, lastObserved, stationLoginOf, tradingAt, wireOutcome, type Upload, type WireOutcome } from '@makan/cloud';
import { emulators, emulatorSeams, emulatorsState, feedEmulator, readEmulator, type Emulators, type EmulatorsState } from '@makan/emulators';
import { DEMO_SHOP, bootStation, linkPeers, type PeerLink, type Station, type StationAnswer } from '@makan/station/runtime';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { UsageError } from '../errors.ts';
import type { CallAs, Target, TargetSelection } from '../target.ts';

/**
 * The cloud in the CLI's own process: `buildCloud` with every seam on its
 * emulator adapter, PGlite under `--state <dir>` (or memory), the dispatcher run inline
 * after each command (`runOnce`) so a check sees the process manager's
 * result synchronously. The CI target and the default.
 *
 * The state directory holds `pglite/` (the store) and `emulators.json` (what
 * each emulator adapter has sent and the scenario it has armed), so separate
 * `pos` invocations continue one emulated cloud. The identity-key secret is a
 * fixed emulator one: emulator state is test data, never real phones.
 *
 * `--station <id>` names a demo shop station (u1, u2, kds-1) booted in this
 * process over the same emulator set, so `pos seam scale feed` reaches its
 * scale and its own event store persists in `stations-v2.json` (`pos seam
 * station-event-store` arms and reads those stores, by station). A station
 * command is decided there against the station's stream, with the cloud's
 * down events for its outlet (the menu, an outlet's settings) as its held
 * copy: before each command or show at a station, the station syncs through
 * the same pull answer the cloud's route gives (station sync,
 * fnb-pos docs/spec/station-sync.md), in this process, so a recipe proves what
 * reaches a kiosk. Arm the cloud link emulator `offline` (`pos seam cloud-link
 * arm offline`) and the station's pulls fail, as with no network; the
 * station keeps what it holds. `show --station` reads its own views.
 *
 * After each `--station` line every station the folder knows sends its own
 * streams to this process's cloud through the cloud link emulator's
 * `upload`, answered by the ingest route's own path (`answerUpload`): what the station's outbox will send on its own
 * turn (unit 4 of the station upload). A station sends with the login the
 * cloud's row says its device holds: the station's current login, or between
 * a reset and the take the closed series' upload-only login. `--at-station
 * <login>` on a `--station` line sends with that login instead: an old
 * kiosk's login after a reset, or one that never existed.
 */
/** The seam each station keeps its own of: the CLI holds one per demo shop station, never the set's shared one. */
const STATION_STORE = 'station event store';
const UNKNOWN_PASS = { outcome: 'unauthenticated', refusal: 'unknown member pass' } as const;
const UNKNOWN_SUPPLIER_PASS = { outcome: 'unauthenticated', refusal: 'unknown supplier pass' } as const;
const UNKNOWN_STATION = { outcome: 'unauthenticated', refusal: 'unknown station' } as const;

/** The one group the emulated cloud holds, opened from the start as a provisioned group is; `--group` names any other, which no one opened. */
export const EMULATOR_GROUP = GroupId.parse('0192a1b2-0000-7000-8000-00000000e001');

/** The dev token of an emulated cloud whose registry has no staff list; test data only, sent by nothing. */
const EMULATOR_DEV_TOKEN = 'makan-os emulator dev token, test data only';

export const EMULATOR_SECRET = new TextEncoder().encode('makan-os emulator identity key, test data only');

/** The emulator's bearer code key (kit/bearer-code.ts): a fixed one, so a `--state` directory reads the codes it minted on an earlier run. Test data only. */
export const EMULATOR_CARD_CODE_KEYS = { mintWith: 1, keys: new Map([[1, new TextEncoder().encode('makan-os emulator card code key, test data only')]]) };

const EMULATOR_SITE_ORIGIN = 'http://localhost:4173';

export async function emulatorTarget(selection: TargetSelection, registry: Registry): Promise<Target> {
  const dir = selection.stateDir;
  const at = selection.at;
  const stateFile = dir === undefined ? undefined : join(dir, 'emulators.json');
  /** Each demo shop station's own store, by station id: a kiosk and the KDS each keep their stream between lines. */
  const stationsFile = dir === undefined ? undefined : join(dir, 'stations-v2.json');
  if (dir !== undefined) mkdirSync(dir, { recursive: true });
  const restored = stateFile !== undefined && existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, 'utf8')) as EmulatorsState) : undefined;
  const cloud = await buildCloud({
    registry,
    ...(dir !== undefined && { dataDir: join(dir, 'pglite') }),
    ...(restored !== undefined && { emulatorState: restored }),
    identityKeySecret: EMULATOR_SECRET,
    cardCodeKeys: EMULATOR_CARD_CODE_KEYS,
    wakeDispatcher: false,
    // Test data, as the keys above: at the real cost (N=2^17, 128 MiB, ~0.3 s a hash) each `pos staff` line paid one scrypt or two, and a busy test run timed out.
    passwordCost: { N: 2 ** 10, r: 8, p: 1 },
    ...(at !== undefined && { clock: () => at }),
    // A registry with no staff list (a test's own) holds no account: its owner is the dev owner, as a local cloud's dev token is. No request reaches this in-process cloud's routes.
    ...(registry.staffAccounts() === undefined && { staffDevToken: { token: EMULATOR_DEV_TOKEN, staffId: FIXTURE_OWNER, groupId: EMULATOR_GROUP } }),
  });
  await cloud.store.groups.open(EMULATOR_GROUP, at ?? Instant.parse(new Date().toISOString()));
  // `--as staff` is the group's owner (staff-roles R13): its first account, added once by our ops as on any cloud, so the gate reads it from the staff list like any other.
  const firstOwner = registry.staffAccounts()?.commands.addFirstOwner;
  if (firstOwner !== undefined && (await cloud.runtime.staffAccess(EMULATOR_GROUP, FIXTURE_OWNER)) === null) {
    const added = await cloud.runtime.execute(EMULATOR_GROUP, { kind: 'system', process: OPS_PROCESS }, { kind: firstOwner.kind, body: { staffId: FIXTURE_OWNER } });
    if (added.outcome !== 'accepted') throw new Error(`the emulator's owner was answered ${JSON.stringify(added)}`);
  }
  // Every seam the registry declares runs on its emulator here; a registry without seams has none.
  const set = cloud.emulators;
  type StoreState = NonNullable<EmulatorsState['station event store']>;
  const savedStores = stationsFile !== undefined && existsSync(stationsFile) ? (JSON.parse(readFileSync(stationsFile, 'utf8')) as Readonly<Record<string, StoreState>>) : {};
  /** The stores of the stations booted in this process, by station id. */
  const stores = new Map<string, Emulators['station event store']>();
  /** A station's own store, as it was saved. */
  const storeOf = (id: string): Emulators['station event store'] => {
    const known = stores.get(id);
    if (known !== undefined) return known;
    const saved = savedStores[id];
    const store = emulators(saved === undefined ? {} : { 'station event store': saved })['station event store'];
    stores.set(id, store);
    return store;
  };
  /** Write the emulators' state once every booted station's effects are idle: a receipt the run printed is in the printer's state. */
  const save = async () => {
    for (const booting of stations.values()) await booting.then(({ station }) => station.effectsIdle(), () => undefined);
    if (stateFile !== undefined && set !== undefined) writeFileSync(stateFile, `${JSON.stringify(emulatorsState(set), null, 2)}\n`);
    if (stationsFile !== undefined && stores.size > 0) {
      const all: Record<string, StoreState> = { ...savedStores };
      for (const [id, store] of stores) all[id] = store.state();
      writeFileSync(stationsFile, `${JSON.stringify(all, null, 2)}\n`);
    }
  };
  const emulatorFor = (seam: string) => {
    const found = Object.entries(set ?? {}).find(([name]) => name === seam || cliName(name) === seam);
    if (!found) throw new UsageError(`no seam '${seam}'; seams: ${Object.keys(set ?? {}).map(cliName).join(', ') || 'none'}`);
    return found[1] as EmulatorControls<string, object>;
  };

  const stations = new Map<string, Promise<{ readonly station: Station; readonly link: PeerLink }>>();
  const copy = downSetVersion(registry);
  const asTheKioskReadsIt = (event: StoredEvent): StoredEvent => StoredEventWire.parse(asEveryStationReads(event)) as unknown as StoredEvent;
  /**
   * What the cloud binds a station to (organisation `bind station`), when it
   * holds a binding for it: until the claim hands a device its binding (#290),
   * a demo shop station bound in this cloud trades at that outlet, writes the
   * station's current series and prints its receipt letters.
   */
  const boundOf = async (stationId: StationId): Promise<{ readonly outletId?: OutletId; readonly series: Series; readonly stationCode: string | null; readonly trading?: TradingStamp } | undefined> => {
    for (const feature of registry.features) {
      const join = feature.stationPass;
      if (join === undefined) continue;
      const [bound] = await cloud.store.projections.list(join.projection, selection.groupId, { limit: 1, filter: join.boundFilterOf(stationId) });
      if (bound === undefined) continue;
      const outletId = join.outletOf(bound);
      const trading = outletId === null ? undefined : await tradingAt({ registry, store: cloud.store }, selection.groupId, outletId);
      return { ...(outletId !== null && { outletId }), series: Series.parse(join.seriesOf(bound) ?? FIRST_SERIES), stationCode: join.stationCodeOf(bound), ...(trading !== undefined && { trading }) };
    }
    return undefined;
  };
  const now = () => at ?? Instant.parse(new Date().toISOString());
  /** The login a station's stream goes up under, when no line names one: the station's current login once a device took its series, else, between a reset and the take, its closed series' upload-only login. */
  const grantOf = async (stream: StreamBatch['stream']): Promise<{ readonly grant: UploadGrant; readonly loginHash: string } | null> => {
    const { station: stationId, series } = partsOf(stream);
    for (const feature of registry.features) {
      const join = feature.stationPass;
      if (join === undefined) continue;
      const row = await cloud.store.projections.get(join.projection, selection.groupId, stationId);
      if (row === undefined) return null;
      const at = { stationId, outletId: join.outletOf(row) };
      const current = join.currentLoginOf(row);
      const bound = join.seriesOf(row);
      if (current !== null && bound !== null) return { grant: { ...at, series: Series.parse(bound), login: 'current' }, loginHash: current };
      const closed = join.uploadOnlyOf(row).find((entry) => entry.series === series);
      return closed === undefined ? null : { grant: { ...at, series, login: 'upload only', until: closed.uploadUntil }, loginHash: closed.loginHash };
    }
    return null;
  };
  /** The login a `--station` line's `--at-station` names, by station id, for that line's uploads. */
  const presented = new Map<string, string>();
  /** The cloud's answer to an upload, through the ingest route's own path after its login checks, in the words the https link reads it in. */
  const uploadToCloud = async (batch: StreamBatch): Promise<Delivery> => {
    const login = presented.get(partsOf(batch.stream).station);
    const found = login === undefined ? await grantOf(batch.stream) : await stationLoginOf({ registry, store: cloud.store }, selection.groupId, login);
    if (found === null || 'refused' in found) return { status: 'unknown' };
    const right = uploadRight(found.grant, batch.stream, now());
    if (!right.ok) return right.refused === 'login expired' ? { status: 'expired' } : { status: right.refused === 'replaced' ? 'replaced' : 'not its stream' };
    // As the wire carries it: what JSON drops is not sent, and no recorded time.
    const events = batch.events.map((event) => Object.fromEntries(Object.entries(event).filter(([field]) => field !== 'recordedTime')));
    const sent = JSON.parse(JSON.stringify({ streamId: batch.stream, after: batch.after, senderClock: batch.senderClock, unsent: batch.unsent, oldestUnsentAt: batch.oldestUnsentAt, events })) as Upload;
    try {
      const answer = await answerUpload({ registry, store: cloud.store, runtime: cloud.runtime, clock: now }, { groupId: selection.groupId, ...found, sent });
      await cloud.dispatcher.runOnce(selection.groupId);
      if (answer.status === 200) return { status: 'held', cursor: answer.body.cursor, storeRestoreNumber: answer.body.storeRestoreNumber };
      return answer.body.refused === 'held back' ? { status: 'refused', cause: 'held back' } : { status: 'conflict', at: answer.body.at, cursor: answer.body.cursor };
    } catch (error) {
      if (error instanceof EnvelopeRefused) return { status: 'refused', cause: error.message };
      throw error;
    }
  };
  set?.['cloud link'].answerUploads(uploadToCloud);
  const stationAt = (id: string): Promise<Station> => {
    const binding = DEMO_SHOP[id];
    if (binding === undefined) return Promise.reject(new UsageError(`--station ${id} is no demo shop station; stations: ${Object.keys(DEMO_SHOP).join(', ')}`));
    if (binding.groupId !== selection.groupId) return Promise.reject(new UsageError(`--station ${id} belongs to the emulator group, not --group ${selection.groupId}`));
    if (set === undefined) return Promise.reject(new UsageError('--station needs the seams of a station, and this registry declares none'));
    const running = stations.get(id);
    if (running !== undefined) return running.then(({ station }) => station);
    const cloudLink = set['cloud link'];
    const lan = set['peer transport'];
    const booted = boundOf(binding.stationId).then(async (cloudBinding) => {
      const bound = cloudBinding === undefined ? binding : { ...binding, ...cloudBinding };
      /** The station's link to this process's cloud: the route's own pull answer, for the outlet the cloud binds it to; offline when the cloud link emulator is armed so. */
      const link = {
        pull: async (asked: Parameters<typeof cloudLink.pull>[0]) => {
          if (cloudLink.state().scenario !== 'answers') return { outcome: 'failed' as const, cause: `the cloud link emulator is ${cloudLink.state().scenario}` };
          const answer = await answerPull({ registry, readStream: (after, limit) => cloud.store.readStream(selection.groupId, after, limit) }, { after: asked.after, reads: asked.reads, outletId: bound.outletId });
          return { outcome: 'answered' as const, answer: { copy, ...answer, events: answer.events.map(asTheKioskReadsIt), binding: { stationId: bound.stationId, outletId: bound.outletId }, storeRestoreNumber: await cloud.store.storeRestoreNumber() } };
        },
        photo: () => Promise.resolve(null),
        command: async (request: Parameters<typeof cloudLink.command>[0]) => {
          if (cloudLink.state().scenario !== 'answers') return { outcome: 'failed' as const, cause: `the cloud link emulator is ${cloudLink.state().scenario}` };
          const outcome = wireOutcome(await cloud.runtime.execute(selection.groupId, { kind: 'device', stationId: bound.stationId }, { kind: request.kind, body: request.body, commandId: request.commandId, station: bound.stationId }));
          if (outcome.outcome === 'accepted') return { outcome: 'accepted' as const, events: outcome.events, ...(outcome.minted !== undefined && { minted: outcome.minted }) };
          if (outcome.outcome === 'refused') return { outcome: 'refused' as const, refusal: outcome.refusal };
          return { outcome: 'failed' as const, cause: outcome.outcome };
        },
        /** A read as this kiosk, through the same runtime query the route calls: only the rows naming this station. */
        show: async (request: Parameters<typeof cloudLink.show>[0]) => {
          if (cloudLink.state().scenario !== 'answers') return { outcome: 'failed' as const, cause: `the cloud link emulator is ${cloudLink.state().scenario}` };
          const answer = await cloud.runtime.query(selection.groupId, { kind: 'device', stationId: bound.stationId }, request.feature, request.projection, request.query);
          return answer.outcome === 'rows' ? { outcome: 'rows' as const, rows: answer.rows } : { outcome: 'failed' as const, cause: answer.outcome };
        },
        // Through the emulator, so its scenarios (offline, an unknown login) apply; it hands what it lets through to this process's cloud.
        upload: (batch: StreamBatch) => cloudLink.upload(batch),
        claim: (request: Parameters<typeof cloudLink.claim>[0]) => cloudLink.claim(request),
      };
      // Each station on its own store (a kiosk and the KDS keep their own streams), and on the one emulated LAN.
      const station = await bootStation(bound, { devices: { ...set, 'station event store': storeOf(id) }, cloud: { link, warn: () => undefined }, siteOrigin: EMULATOR_SITE_ORIGIN, ...(at !== undefined && { clock: () => at }) });
      const peers = linkPeers({
        self: station.binding.stationId,
        peers: () => [...stations.keys()].filter((peer) => peer !== id).map((peer) => DEMO_SHOP[peer]?.stationId).filter((peer): peer is StationId => peer !== undefined),
        store: station.devices['station event store'],
        transport: lan,
        executor: station.executor,
        clock: () => at ?? Instant.parse(new Date().toISOString()),
      });
      return { station, link: peers };
    });
    stations.set(id, booted);
    return booted.then(({ station }) => station);
  };
  /** The demo shop stations this state folder knows: those that kept a store, and those this cloud binds. */
  const knownStations = async (): Promise<readonly string[]> => {
    const known: string[] = [];
    for (const [id, binding] of Object.entries(DEMO_SHOP)) {
      if (binding.groupId !== selection.groupId) continue;
      if (savedStores[id] !== undefined || stations.has(id) || (await boundOf(binding.stationId)) !== undefined) known.push(id);
    }
    return known;
  };
  /**
   * The shop's LAN, settled: every station the folder knows is booted and
   * listening, and each delivers to the others until no cursor moves, so the
   * KDS has the kiosk's order (and the kiosk the KDS's answer) before the
   * next line reads it. Bounded, as a LAN that never settles is a bug.
   */
  const settleLan = async () => {
    // Each station pulls the cloud first, as it would on its own turn: the KDS takes an order with the outlet's settings it holds.
    for (const id of await knownStations()) await syncedStationAt(id);
    for (let round = 0; round < 20; round += 1) {
      let moved = false;
      for (const running of stations.values()) {
        const { link } = await running;
        if ((await link.deliverOnce()).some((status) => status.moved)) moved = true;
      }
      if (!moved) return;
    }
    throw new Error('the emulated LAN did not settle in 20 rounds');
  };
  /**
   * Each station the folder knows sends its own streams to the cloud, oldest
   * first, 200 events a batch with how many it still holds past it, from
   * where the cloud holds each, until the cloud holds them all or does not
   * take one: a closed stream drains before
   * the current one gets its turn (station-stream-epoch.md 3.3). Stands in
   * for the station's outbox until it lands (unit 4 of the station upload).
   */
  const uploadRound = async () => {
    for (const id of await knownStations()) {
      const station = await stationAt(id);
      const store = station.devices['station event store'];
      // The station's link hands its uploads to the cloud link emulator: its scenario applies.
      const link = station.devices['cloud link'];
      sending: for (const { stream, head } of await store.ownStreams()) {
        for (;;) {
          const { cursor } = await cloud.store.stationStream(selection.groupId, stream, []);
          const read = await store.read(stream, cursor, MAX_INGEST_EVENTS + 1);
          const events = read.slice(0, MAX_INGEST_EVENTS);
          const last = events.at(-1);
          if (last === undefined) break;
          // What it still holds past the batch: the cloud waits for the rest of an append the batch cuts.
          const unsent = Math.max(0, head - last.sequence);
          const delivery = await link.upload({ stream, after: cursor, forgotten: 0, events, senderClock: now(), unsent, oldestUnsentAt: read[MAX_INGEST_EVENTS]?.recordedTime ?? null });
          if (delivery.status !== 'held' || delivery.cursor <= cursor) break sending;
        }
      }
    }
  };
  /** The station event store is each station's own: its controls are the stores of the stations the folder knows, by station id. */
  const isStationStore = (seam: string) => seam === STATION_STORE || seam === cliName(STATION_STORE);
  const stationStores = async () => (await knownStations()).map((id) => [id, storeOf(id) as EmulatorControls<string, object>] as const);
  const armSeam = async (seam: string, scenario: string) => {
    if (isStationStore(seam)) {
      const known = await stationStores();
      if (known.length === 0) throw new UsageError(`no demo shop station keeps a store in this state folder yet: run a --station line first (stations: ${Object.keys(DEMO_SHOP).join(', ')})`);
      for (const [, store] of known) store.arm(scenario);
    } else emulatorFor(seam).arm(scenario);
    await save();
  };
  /** A station that has pulled its cloud up to now, as a kiosk does on its 30 s turn: what a recipe step at the station sees. */
  const syncedStationAt = async (id: string): Promise<Station> => {
    const station = await stationAt(id);
    for (let turn = 0; turn < 50; turn += 1) if (!(await station.sync()).more) break;
    return station;
  };

  /** Run `work` with the login a `--station` line's `--at-station` names presented as that station's. */
  const sendAs = async (as: CallAs, work: () => Promise<void>) => {
    if (as.decidedAt === undefined || as.station === undefined) return work();
    const stationId = DEMO_SHOP[as.decidedAt]?.stationId;
    if (stationId === undefined) return work();
    presented.set(stationId, as.station);
    try {
      await work();
    } finally {
      presented.delete(stationId);
    }
  };

  const callerOf = async (as: CallAs): Promise<{ readonly actor: Actor; readonly station?: StationId } | typeof UNKNOWN_PASS | typeof UNKNOWN_SUPPLIER_PASS | typeof UNKNOWN_STATION> => {
    const memberId = as.pass === undefined ? undefined : await cloud.memberOf(selection.groupId, as.pass);
    if (memberId === null) return UNKNOWN_PASS;
    const contact = as.supplierPass === undefined ? undefined : await cloud.supplierOf(selection.groupId, as.supplierPass);
    if (contact === null) return UNKNOWN_SUPPLIER_PASS;
    const actor: Actor = memberId !== undefined ? { kind: 'member', memberId } : contact !== undefined ? { kind: 'supplier', ...contact } : as.actor;
    if (as.station === undefined) return { actor };
    const station = await cloud.stationOf(selection.groupId, as.station);
    if (station === null) return UNKNOWN_STATION;
    return { actor: actor.kind === 'customer' ? { kind: 'device', stationId: station } : actor, station };
  };

  return {
    info: { kind: 'emulator', ...(dir !== undefined && { address: shortPath(dir) }), readOnly: false },
    async run(feature, command, input, as) {
      const kind = Object.keys(registry.feature(feature)?.commands ?? {}).find((k) => cliName(k) === command) ?? `${feature}/${command}`;
      const request = { kind, body: input, ...(as.commandId !== undefined && { commandId: as.commandId }) };
      if (as.decidedAt !== undefined) {
        const commandId = as.commandId === undefined ? undefined : commandIdGiven(as.commandId);
        if (commandId === null) return NOT_A_COMMAND_ID;
        const station = await syncedStationAt(as.decidedAt);
        const actor: Actor = as.actor.kind === 'customer' ? { kind: 'device', stationId: station.binding.stationId } : as.actor;
        const answer = await station.executor.execute(kind, input, actor, commandId);
        try {
          await settleLan();
          await sendAs(as, uploadRound);
        } finally {
          await save();
        }
        return wireOf(answer);
      }
      const caller = await callerOf(as);
      if ('outcome' in caller) {
        await cloud.runtime.turnAway(selection.groupId, request, caller);
        return caller;
      }
      const outcome = await cloud.runtime.execute(selection.groupId, caller.actor, { ...request, ...(caller.station !== undefined && { station: caller.station }) });
      await cloud.dispatcher.runOnce(selection.groupId);
      await save();
      return outcome;
    },
    async show(feature, projection, query, as) {
      if (as.decidedAt !== undefined) {
        const declared = registry.projection(feature, projection);
        if (!declared) return { outcome: 'unknown projection', feature, projection };
        const station = await syncedStationAt(as.decidedAt);
        try {
          await settleLan();
          await sendAs(as, uploadRound);
        } finally {
          await save();
        }
        const rows = await station.executor.rows(declared);
        await save();
        return { outcome: 'rows', rows: [...rows.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, row]) => row as object) };
      }
      const caller = await callerOf(as);
      return 'outcome' in caller ? caller : cloud.runtime.query(selection.groupId, caller.actor, feature, projection, query);
    },
    async outcomes(query, as) {
      const caller = await callerOf(as);
      return 'outcome' in caller ? caller : cloud.runtime.outcomes(selection.groupId, caller.actor, query);
    },
    async rejections(as) {
      const caller = await callerOf(as);
      return 'outcome' in caller ? caller : cloud.runtime.rejections(selection.groupId, caller.actor);
    },
    drill(feature, processName, scenario) {
      const process = registry.process(feature, processName);
      if (!process) return Promise.reject(new UsageError(`${feature} has no process '${processName}'`));
      const seam = process.seam;
      if (seam === null) return Promise.reject(new UsageError(`${feature}'s process '${processName}' calls no seam, so there is nothing to drill`));
      if (!seam.scenarios.includes(scenario)) {
        return Promise.reject(new UsageError(`'${scenario}' is not a scenario of the seam '${seam.name}': ${seam.scenarios.join(', ')}`));
      }
      return armSeam(seam.name, scenario);
    },
    async tick(_feature, schedule) {
      await cloud.dispatcher.tick(selection.groupId, schedule);
      await cloud.dispatcher.runOnce(selection.groupId);
      await save();
    },
    async observe(seam, key) {
      if (!isStationStore(seam)) return lastObserved(emulatorFor(seam), key);
      const seen = (await stationStores()).flatMap(([id, store]) => {
        const last = lastObserved(store, key);
        return last === undefined ? [] : [[id, last] as const];
      });
      return seen.length === 0 ? undefined : Object.fromEntries(seen);
    },
    arm(seam, scenario) {
      const declared = emulatorSeams().find((s) => s.name === seam);
      if (declared !== undefined && !declared.scenarios.includes(scenario)) return Promise.reject(new UsageError(`'${scenario}' is not a scenario of the seam '${seam}': ${declared.scenarios.join(', ')}`));
      return armSeam(seam, scenario);
    },
    feed(seam, value) {
      emulatorFor(seam);
      if (set === undefined) return Promise.reject(new UsageError(`no seam '${seam}'`));
      try {
        feedEmulator(set, seam, value);
      } catch (error) {
        return Promise.reject(new UsageError(error instanceof Error ? error.message : String(error)));
      }
      return save();
    },
    read(seam) {
      emulatorFor(seam);
      if (set === undefined) return Promise.reject(new UsageError(`no seam '${seam}'`));
      return Promise.resolve(readEmulator(set, seam));
    },
    addStaffAccount: (email, password, role, { outletIds, stockLocationIds }, by) => cloud.staff.add({ email, password, groupId: selection.groupId, role, outletIds, stockLocationIds, by }),
    setStaffPassword: (email, password, by) => cloud.staff.setPassword({ email, password, groupId: selection.groupId, by }),
    probe: () => Promise.resolve(`emulator: in-process cloud on PGlite ${dir === undefined ? 'in memory' : `at ${join(dir, 'pglite')}`}`),
    async close() {
      await save();
      await cloud.close();
    },
  };
}

/** A station's answer on the wire: the runtime's own refusals (closed day, a command decided in the cloud) read as refusals too. */
function wireOf(answer: StationAnswer): WireOutcome {
  return answer.outcome === 'accepted' ? { outcome: 'accepted', events: answer.events } : answer;
}

/** A state directory as a person reads it: relative to the working directory when it is inside it. */
function shortPath(dir: string): string {
  const near = relative(process.cwd(), dir);
  return near !== '' && !near.startsWith('..') ? near : dir;
}
