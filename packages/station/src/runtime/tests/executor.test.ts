import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  accept,
  Actor,
  atStation,
  GROUP_KIND,
  type StoredEvent,
  buildRegistry,
  CommandId,
  declareFeature,
  defineCommand,
  defineEvent,
  defineFeature,
  down,
  defineProjection,
  defineStationReaction,
  deciderFor,
  FIRST_SERIES,
  FIRST_TEST_EPOCH,
  GroupId,
  Instant,
  OutletId,
  refuse,
  row,
  STATION_KIND,
  StationId,
  Series,
  stationStream,
  type StationContext,
  type StationStream,
  type TestEpoch,
} from '@makan/contracts';
import { emulators } from '@makan/emulators';
import { stationIds, webCryptoRandom } from '../ids.ts';
import { STATION_UNAVAILABLE, heldReplica, stationExecutor, type StationBase } from '../executor.ts';

/** A toy station feature: a bowl weighed at the station, at most 2000 g. */
const BowlWeighed = defineEvent({ kind: 'bowl weighed', version: 1, intent: 'x', payload: z.object({ grams: z.number().int().positive() }), traits: STATION_KIND });
const WeighBowl = { ...defineCommand({ kind: 'weigh toy bowl', intent: 'x', actorKinds: ['device'], schema: z.object({ grams: z.number().int().positive() }) }), authority: 'station' } as const;
/** A station command whose reading the station fills from its scale: whatever the body says, the device's reading is decided. */
const ReadScale = {
  ...defineCommand({ kind: 'read toy scale', intent: 'x', actorKinds: ['device'], schema: z.object({ reading: z.object({ netGrams: z.number().int().min(0), stable: z.boolean(), checksumOk: z.boolean() }) }) }),
  authority: 'station',
  fromDevice: { reading: 'scale' },
} as const;
/** A cloud-written, group-scoped kind a station holds read-only (its replica of the cloud), with no trading stamp. */
const PriceSet = defineEvent({ kind: 'toy price set', version: 1, intent: 'x', payload: z.object({ sen: z.number().int() }), traits: GROUP_KIND });
const prices = defineProjection({ name: 'toy-prices', intent: 'x', consumes: [PriceSet], row: z.object({ sen: z.number() }), keyOf: () => 'price', apply: (_row, event) => ({ sen: event.payload.sen }) });
/** A view of both: the cloud's price and the station's bowls, so it is rebuilt from the replica and the station's own stream at each read. */
const pricedBowls = defineProjection({ name: 'toy-priced-bowls', intent: 'x', consumes: [PriceSet, BowlWeighed], row: z.object({ sen: z.number(), bowls: z.number() }), keyOf: () => 'priced', apply: (current, event) => (event.kind === 'toy price set' ? { sen: event.payload.sen, bowls: current?.bowls ?? 0 } : { sen: current?.sen ?? 0, bowls: (current?.bowls ?? 0) + 1 }) });
/** A day the toy feature's station keeps open on 6 Nov with no step: these tests decide commands, the day steps are tested below and in business-day. */
const ToyDayOpened = defineEvent({ kind: 'toy bowl day opened', version: 1, intent: 'x', payload: z.object({}), traits: STATION_KIND });
const bowlDays = defineProjection({ name: 'toy-bowl-days', trading: 'all', intent: 'x', consumes: [ToyDayOpened], row: z.object({}), keyOf: (event) => event.stationId, apply: () => ({}) });
const NoteBowl = defineCommand({ kind: 'note bowl', intent: 'x', actorKinds: ['staff'], schema: z.object({}) });
const bowlSpec = {
  intent: 'x',
  consumes: [BowlWeighed],
  row: z.object({ count: z.number(), grams: z.number() }),
  keyOf: (event: { readonly stationId: string }) => event.stationId,
  apply: (current: { count: number; grams: number } | undefined, event: { readonly payload: { readonly grams: number } }) => ({ count: (current?.count ?? 0) + 1, grams: (current?.grams ?? 0) + event.payload.grams }),
};
/** A report: says nothing, so it reads live events only. */
const bowls = defineProjection({ name: 'bowls', ...bowlSpec });
/** A station's working view: reads the test events of the current epoch too. */
const workingBowls = defineProjection({ name: 'working-bowls', trading: 'all', ...bowlSpec });
const declared = declareFeature([WeighBowl, NoteBowl, ReadScale] as const, [BowlWeighed, PriceSet, ToyDayOpened] as const)({
  name: 'bowl',
  pillar: 'none',
  intent: 'x',
  commands: { 'weigh toy bowl': { command: WeighBowl, emits: ['bowl weighed'], refuses: ['too heavy'] }, 'note bowl': { command: NoteBowl, emits: [], refuses: [] }, 'read toy scale': { command: ReadScale, emits: ['bowl weighed'], refuses: [] } },
  events: { 'bowl weighed': BowlWeighed, 'toy price set': PriceSet, 'toy bowl day opened': ToyDayOpened },
});
const decider = deciderFor<typeof declared>();
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const outletId = OutletId.parse('0192a1b2-0000-7000-8000-0000000000a1');
const businessDay = { date: '2026-11-06', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };
const bowl = defineFeature(declared, {
  decider: decider.define({
    'weigh toy bowl': decider.on('weigh toy bowl', {
      load: (command) => ({ mine: row(bowls, command.station ?? '') }),
      decide: (state, command) =>
        (state.mine?.grams ?? 0) + command.body.grams > 2000 ? refuse('too heavy') : accept([BowlWeighed.emit({ grams: command.body.grams }, atStation(command))]),
    }),
    'note bowl': decider.on('note bowl', { load: () => ({}), decide: () => accept([]) }),
    'read toy scale': decider.on('read toy scale', { load: () => ({}), decide: (_state, command) => accept([BowlWeighed.emit({ grams: Math.max(1, command.body.reading.netGrams) }, atStation(command))]) }),
  }),
  records: [],
  projections: [bowls, workingBowls, prices, pricedBowls, bowlDays],
  processes: [],
  seams: [],
  consumes: [],
  toStations: [down(PriceSet)],
  stationDay: {
    projection: bowlDays,
    opens: ToyDayOpened,
    closedRefusal: 'toy bowl day closed',
    dayOf: () => businessDay,
    openDay: () => ({ businessDay, day: 'open', endsAt: Instant.parse('2026-11-07T00:00:00.000+08:00') }),
    orders: [],
    cursorOf: () => 0,
    next: () => null,
  },
});
const registry = buildRegistry([bowl]);
/** A price the cloud set, as the station's replica holds it. */
const cloudEvent = { kind: 'toy price set', kindVersion: 1, payload: { sen: 380 }, eventId: '0192a1b2-0000-7000-8000-0000000e0001', streamId: groupId, sequence: 1, commandId: '0192a1b2-0000-7000-8000-0000000c0001', groupId, actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, eventTime: '2026-11-06T09:00:00+08:00', recordedTime: '2026-11-06T09:00:00+08:00' } as unknown as StoredEvent;
const customer = Actor.parse({ kind: 'device', stationId: 'u1' });

async function station(trading: StationContext['trading'], store = emulators()['station event store'], extra: { replica?: readonly StoredEvent[]; scaleGrams?: number; readingUsed?: (seam: string) => void; series?: Series } = {}) {
  await store.open({ stationId: StationId.parse('u1'), series: extra.series ?? FIRST_SERIES });
  const context: StationBase = { stationId: StationId.parse('u1'), kind: 'unattended', outletId, trading, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null };
  const clock = () => Instant.parse('2026-11-06T12:00:00+08:00');
  const devices = { scale: () => ({ netGrams: extra.scaleGrams ?? 0, stable: true, checksumOk: true, emptiedSinceLastBowl: true }) };
  const replica = extra.replica ?? [];
  return { store, executor: await stationExecutor({ registry, store, groupId, context: () => context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b1', replica: heldReplica(replica).read, readDevice: (seam) => devices[seam as keyof typeof devices](), ...(extra.readingUsed !== undefined && { readingUsed: extra.readingUsed }) }) };
}

describe('station executor', () => {
  it("will not start on a registry where no feature keeps the station's business day", async () => {
    const store = emulators()['station event store'];
    await store.open({ stationId: StationId.parse('u1'), series: FIRST_SERIES });
    const context: StationBase = { stationId: StationId.parse('u1'), kind: 'unattended', outletId, trading: { mode: 'live' }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null };
    const clock = () => Instant.parse('2026-11-06T12:00:00+08:00');
    await expect(stationExecutor({ registry: buildRegistry([]), store, groupId, context: () => context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b1' })).rejects.toThrow("no feature keeps the station's business day");
    expect(store.observed()).toEqual([]);
  });

  it("will not start when a projection reads peers and a cloud kind: it would never fold a peer's event, and say nothing", async () => {
    const store = emulators()['station event store'];
    await store.open({ stationId: StationId.parse('u1'), series: FIRST_SERIES });
    const context: StationBase = { stationId: StationId.parse('u1'), kind: 'kds', outletId, trading: { mode: 'live' }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null };
    const clock = () => Instant.parse('2026-11-06T12:00:00+08:00');
    const peersAndMenu = buildRegistry([{ ...bowl, projections: bowl.projections.map((projection) => (projection === pricedBowls ? { ...projection, readsPeers: true as const } : projection)) }]);
    await expect(stationExecutor({ registry: peersAndMenu, store, groupId, context: () => context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b1' })).rejects.toThrow("the projection 'toy-priced-bowls' reads peers and a cloud kind");
  });

  it('decides a station command on the station and stamps the station context on what it appends', async () => {
    const { executor, store } = await station({ mode: 'test', epoch: FIRST_TEST_EPOCH });
    const answer = await executor.execute('weigh toy bowl', { grams: 412 }, customer);
    expect(answer.outcome).toBe('accepted');
    const [event] = store.observed();
    expect(event).toMatchObject({ kind: 'bowl weighed', payload: { grams: 412 }, streamId: 'u1@1', stationId: 'u1', sequence: 1, outletId, businessDay, trading: { mode: 'test', epoch: 1 }, groupId, actor: customer, eventTime: '2026-11-06T12:00:00+08:00' });
  });

  it('after a roll, stamps the new stream u1@2 from sequence 1, its context names series 2, and its own rows carry on from its closed stream', async () => {
    const { executor, store } = await station({ mode: 'live' });
    await executor.execute('weigh toy bowl', { grams: 1500 }, customer);
    expect(await store.open({ stationId: StationId.parse('u1'), series: Series.parse(2) })).toMatchObject({ status: 'rolled' });
    const again = await station({ mode: 'live' }, store, { series: Series.parse(2) });
    expect(again.executor.context().series).toBe(2);
    // u1@1's 1500 g still counts: the station decides against every stream it wrote, closed or current.
    expect(await again.executor.execute('weigh toy bowl', { grams: 1500 }, customer)).toEqual({ outcome: 'refused', refusal: 'too heavy' });
    expect(await again.executor.execute('weigh toy bowl', { grams: 400 }, customer)).toMatchObject({ outcome: 'accepted', events: [{ streamId: 'u1@2', sequence: 1 }] });
    expect(store.state().projections['station stream head']).toEqual({ 'u1@1': 1, 'u1@2': 1 });
    // A projection that also reads the cloud's events is rebuilt at each read: it folds the closed stream too, then the current one.
    expect((await again.executor.rows(pricedBowls)).get('priced')).toEqual({ sen: 0, bowls: 2 });
    expect((await store.read(stationStream(StationId.parse('u1'), FIRST_SERIES), 0, 10)).map((e) => e.payload)).toEqual([{ grams: 1500 }]);
  });

  it('decides against its own log: the second bowl past 2000 g is refused, and nothing is appended', async () => {
    const { executor, store } = await station({ mode: 'live' });
    await executor.execute('weigh toy bowl', { grams: 1500 }, customer);
    expect(await executor.execute('weigh toy bowl', { grams: 600 }, customer)).toEqual({ outcome: 'refused', refusal: 'too heavy' });
    expect(store.observed()).toHaveLength(1);
  });

  it('refuses a cloud command, a wrong actor and a bad body', async () => {
    expect(await (await station({ mode: 'live' })).executor.execute('note bowl', {}, Actor.parse({ kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }))).toEqual({ outcome: 'refused', refusal: 'decided in the cloud' });
    expect((await (await station({ mode: 'live' })).executor.execute('weigh toy bowl', { grams: 1 }, Actor.parse({ kind: 'system', process: 'x' }))).outcome).toBe('refused');
    expect(await (await station({ mode: 'live' })).executor.execute('weigh toy bowl', { grams: -1 }, customer)).toMatchObject({ outcome: 'refused', refusal: 'invalid body' });
  });

  it('answers a retried command id with its first run and appends nothing, also after a restore', async () => {
    const { executor, store } = await station({ mode: 'live' });
    const commandId = CommandId.parse('0192a1b2-0000-7000-8000-00000000c0aa');
    const first = await executor.execute('weigh toy bowl', { grams: 1500 }, customer, commandId);
    expect(await executor.execute('weigh toy bowl', { grams: 1500 }, customer, commandId)).toEqual(first);
    expect(store.observed()).toHaveLength(1);
    const restored = emulators({ 'station event store': JSON.parse(JSON.stringify(store.state())) as ReturnType<typeof store.state> })['station event store'];
    const again = await station({ mode: 'live' }, restored);
    expect(await again.executor.execute('weigh toy bowl', { grams: 1500 }, customer, commandId)).toEqual(first);
    expect(restored.observed()).toHaveLength(1);
  });

  it('two overlapping calls with one command id append one set of events and both answer it', async () => {
    const { executor, store } = await station({ mode: 'live' });
    const commandId = CommandId.parse('0192a1b2-0000-7000-8000-00000000c0bb');
    const [first, second] = await Promise.all([executor.execute('weigh toy bowl', { grams: 412 }, customer, commandId), executor.execute('weigh toy bowl', { grams: 412 }, customer, commandId)]);
    expect(first.outcome).toBe('accepted');
    expect(second).toEqual(first);
    expect(store.observed()).toHaveLength(1);
  });

  it("a test outlet's sales are hidden from a projection that says nothing, and seen by one that reads all in the current epoch", async () => {
    const store = emulators()['station event store'];
    await store.open({ stationId: StationId.parse('u1'), series: FIRST_SERIES });
    let trading: StationContext['trading'] = { mode: 'test', epoch: FIRST_TEST_EPOCH };
    const context = () => ({ stationId: StationId.parse('u1'), kind: 'unattended' as const, outletId, trading, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null });
    const clock = () => Instant.parse('2026-11-06T12:00:00+08:00');
    const executor = await stationExecutor({ registry, store, groupId, context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b1' });
    await executor.execute('weigh toy bowl', { grams: 300 }, customer);
    expect((await executor.rows(bowls)).size).toBe(0);
    expect([...(await executor.rows(workingBowls)).values()]).toEqual([{ count: 1, grams: 300 }]);
    // A wipe opens epoch 2: last epoch's test sales leave the working view, and the next sale starts it afresh.
    trading = { mode: 'test', epoch: 2 as TestEpoch };
    expect((await executor.rows(workingBowls)).size).toBe(0);
    await executor.execute('weigh toy bowl', { grams: 120 }, customer);
    expect([...(await executor.rows(workingBowls)).values()]).toEqual([{ count: 1, grams: 120 }]);
    expect(store.observed()).toHaveLength(2);
  });

  it('keeps the rows in the store with the append, and rebuilds the same rows from the stream at boot', async () => {
    const { executor, store } = await station({ mode: 'live' });
    await executor.execute('weigh toy bowl', { grams: 300 }, customer);
    await executor.execute('weigh toy bowl', { grams: 200 }, customer);
    expect(store.state().projections).toEqual({ bowls: { u1: { count: 2, grams: 500 } }, 'working-bowls': { u1: { count: 2, grams: 500 } }, 'station stream head': { 'u1@1': 2 } });
    // A store saved before it held rows: boot folds them from the stream, and decides against them.
    const { scenario, owner, ownStreams, streams, cursors } = store.state();
    const saved = { scenario, owner, ownStreams, streams, cursors };
    const restored = emulators({ 'station event store': saved })['station event store'];
    const again = await station({ mode: 'live' }, restored);
    expect(restored.state().projections).toEqual(store.state().projections);
    expect(await again.executor.execute('weigh toy bowl', { grams: 1501 }, customer)).toEqual({ outcome: 'refused', refusal: 'too heavy' });
  });

  it('boots on the kept rows without reading the stream under the same build, and rebuilds once under a new or unknown one', async () => {
    const { executor, store } = await station({ mode: 'live' });
    await executor.execute('weigh toy bowl', { grams: 300 }, customer);
    const saved = JSON.parse(JSON.stringify(store.state())) as ReturnType<typeof store.state>;
    // The kept row is deliberately wrong, so a boot that trusts it shows it and a rebuild corrects it.
    const tampered = { ...saved, projections: { ...saved.projections, bowls: { u1: { count: 9, grams: 9 } } } };
    const clock = () => Instant.parse('2026-11-06T12:00:00+08:00');
    const context = () => ({ stationId: StationId.parse('u1'), kind: 'unattended' as const, outletId, trading: { mode: 'live' as const }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null });
    const boot = async (build: string | null) => {
      const restored = emulators({ 'station event store': tampered })['station event store'];
      const counter = { reads: 0 };
      const counted = { ...restored, readLocal: (...args: Parameters<typeof restored.readLocal>) => ((counter.reads += 1), restored.readLocal(...args)) };
      const booted = await stationExecutor({ registry, store: counted, groupId, context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build });
      return { reads: counter.reads, rows: [...(await booted.rows(bowls)).values()] };
    };

    expect(await boot('b1')).toEqual({ reads: 0, rows: [{ count: 9, grams: 9 }] });
    expect(await boot('b2')).toEqual({ reads: 1, rows: [{ count: 1, grams: 300 }] });
    expect(await boot(null)).toEqual({ reads: 1, rows: [{ count: 1, grams: 300 }] });
  });

  it('rebuilds an older version it holds through its upcaster, as the latest version reads it', async () => {
    const { executor, store } = await station({ mode: 'live' });
    await executor.execute('weigh toy bowl', { grams: 300 }, customer);
    // The kind changes shape after the station stored a version 1: a new build reads it as version 2.
    const BowlWeighedV2 = defineEvent({ kind: 'bowl weighed', version: 2, intent: 'x', payload: z.object({ grams: z.number().int().positive(), tare: z.number().int().min(0) }), traits: STATION_KIND, upcast: { 1: (older) => ({ ...z.object({ grams: z.number() }).parse(older), tare: 20 }) } });
    const tared = defineProjection({ name: 'bowls', intent: 'x', consumes: [BowlWeighedV2], row: z.object({ net: z.number() }), keyOf: (event) => event.stationId, apply: (current, event) => ({ net: (current?.net ?? 0) + event.payload.grams - event.payload.tare }) });
    const changed = buildRegistry([{ ...bowl, events: { ...bowl.events, 'bowl weighed': BowlWeighedV2 }, projections: [tared, bowlDays] }]);
    const restored = emulators({ 'station event store': JSON.parse(JSON.stringify(store.state())) as ReturnType<typeof store.state> })['station event store'];
    const clock = () => Instant.parse('2026-11-06T12:00:00+08:00');
    const context = () => ({ stationId: StationId.parse('u1'), kind: 'unattended' as const, outletId, trading: { mode: 'live' as const }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null });
    const booted = await stationExecutor({ registry: changed, store: restored, groupId, context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b2' });
    expect([...(await booted.rows(tared)).values()]).toEqual([{ net: 280 }]);
  });

  it('rebuilds when a station is rebound from a test outlet to a live one: the test sales leave every view', async () => {
    const store = emulators()['station event store'];
    await store.open({ stationId: StationId.parse('u1'), series: FIRST_SERIES });
    let trading: StationContext['trading'] = { mode: 'test', epoch: FIRST_TEST_EPOCH };
    const context = () => ({ stationId: StationId.parse('u1'), kind: 'unattended' as const, outletId, trading, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null });
    const clock = () => Instant.parse('2026-11-06T12:00:00+08:00');
    const executor = await stationExecutor({ registry, store, groupId, context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b1' });
    await executor.execute('weigh toy bowl', { grams: 300 }, customer);
    expect(store.state().view).toMatch(/^test epoch 1 /);
    trading = { mode: 'live' };
    expect((await executor.rows(workingBowls)).size).toBe(0);
    expect(store.state().view).toMatch(/^live /);
    await executor.execute('weigh toy bowl', { grams: 120 }, customer);
    expect([...(await executor.rows(bowls)).values()]).toEqual([{ count: 1, grams: 120 }]);
  });

  it('keeps no event and no row when the projection fold throws', async () => {
    const { executor, store } = await station({ mode: 'live' });
    await executor.execute('weigh toy bowl', { grams: 300 }, customer);
    const before = store.state();
    await expect(store.append(store.observed().map((e) => ({ ...e, eventId: `${e.eventId}-again` as typeof e.eventId })), (_stored, rows) => {
      rows.set('bowls', 'u1', { count: 99, grams: 0 });
      throw new Error('fold failed');
    })).rejects.toThrow('fold failed');
    expect(store.state()).toEqual(before);
  });

  it('hands the decider its station context: the outlet and business day it emits are the station\'s', async () => {
    const { store } = await station({ mode: 'live' });
    const { executor } = await station({ mode: 'live' }, store);
    await executor.execute('weigh toy bowl', { grams: 5 }, customer);
    expect(store.observed()[0]).toMatchObject({ outletId, businessDay });
  });

  it('fills a field the command takes from a device with the device reading, whatever the body said', async () => {
    const { executor, store } = await station({ mode: 'live' }, undefined, { scaleGrams: 486 });
    const typed = { reading: { netGrams: 9999, stable: true, checksumOk: true, emptiedSinceLastBowl: true } };
    expect((await executor.execute('read toy scale', typed, customer)).outcome).toBe('accepted');
    expect((await executor.execute('read toy scale', {}, customer)).outcome).toBe('accepted');
    expect(store.observed().map((event) => (event.payload as { grams: number }).grams)).toEqual([486, 486]);
  });

  it('tells the station which device an accepted command read, once its events are stored, and nothing for a command that reads none', async () => {
    const used: string[] = [];
    const { executor } = await station({ mode: 'live' }, undefined, { scaleGrams: 486, readingUsed: (seam) => used.push(seam) });
    await executor.execute('weigh toy bowl', { grams: 5 }, customer);
    expect(used).toEqual([]);
    await executor.execute('read toy scale', {}, customer);
    expect(used).toEqual(['scale']);
  });

  it('a decider and a view see the cloud events the station holds read-only, which carry no trading stamp', async () => {
    const { executor } = await station({ mode: 'test', epoch: FIRST_TEST_EPOCH }, undefined, { replica: [cloudEvent] });
    expect([...(await executor.rows(prices)).values()]).toEqual([{ sen: 380 }]);
  });

  it("a view of the cloud's events and the station's own still sees a bowl weighed before the station restarted", async () => {
    const { executor, store } = await station({ mode: 'live' }, undefined, { replica: [cloudEvent] });
    await executor.execute('weigh toy bowl', { grams: 300 }, customer);
    const again = await station({ mode: 'live' }, store, { replica: [cloudEvent] });
    expect([...(await again.executor.rows(pricedBowls)).values()]).toEqual([{ sen: 380, bowls: 1 }]);
    expect([...(await again.executor.rows(prices)).values()]).toEqual([{ sen: 380 }]);
  });
});

describe('station executor, reading a view of the cloud and its own stream', () => {
  /** A u1 whose store records where each read of its own stream starts, on a replica the test can add to. */
  async function kiosk(reactions: readonly (typeof pricedBowlsSeen)[] = [], extraViews: readonly (typeof flakyBowls)[] = []) {
    const inner = emulators()['station event store'];
    await inner.open({ stationId: StationId.parse('u1'), series: FIRST_SERIES });
    const reads: number[] = [];
    const store = new Proxy(inner, {
      get: (target, name) => {
        if (name === 'read') return (stream: StationStream, after: number, limit: number) => (reads.push(after), target.read(stream, after as never, limit));
        const value = Reflect.get(target, name) as unknown;
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      },
    });
    const context: StationBase = { stationId: StationId.parse('u1'), kind: 'unattended', outletId, trading: { mode: 'live' }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null };
    const clock = () => Instant.parse('2026-11-06T12:00:00+08:00');
    const replica = heldReplica([cloudEvent]);
    const executor = await stationExecutor({ registry: buildRegistry([{ ...bowl, projections: [...bowl.projections, ...extraViews], stationReactions: reactions }]), store, groupId, context: () => context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b1', replica: replica.read });
    return { executor, replica, reads };
  }

  it("folds in only the station's events since the last ask, and gives the rows a rebuild would", async () => {
    const { executor, reads } = await kiosk();
    await executor.execute('weigh toy bowl', { grams: 300 }, customer);
    expect([...(await executor.rows(pricedBowls)).values()]).toEqual([{ sen: 380, bowls: 1 }]);
    reads.length = 0;
    await executor.execute('weigh toy bowl', { grams: 200 }, customer);
    expect([...(await executor.rows(pricedBowls)).values()]).toEqual([{ sen: 380, bowls: 2 }]);
    expect(reads.every((after) => after > 0)).toBe(true);
  });

  it("rebuilds in full when the cloud's events for the view change", async () => {
    const { executor, replica } = await kiosk();
    await executor.execute('weigh toy bowl', { grams: 300 }, customer);
    expect([...(await executor.rows(pricedBowls)).values()]).toEqual([{ sen: 380, bowls: 1 }]);
    replica.hold([{ ...cloudEvent, eventId: '0192a1b2-0000-7000-8000-0000000e0002', sequence: 2, payload: { sen: 420 } } as unknown as StoredEvent]);
    expect([...(await executor.rows(pricedBowls)).values()]).toEqual([{ sen: 420, bowls: 1 }]);
  });

  it('keeps the rows as they were when a fold throws, so the next ask folds the same events once', async () => {
    const { executor } = await kiosk([], [flakyBowls]);
    await executor.execute('weigh toy bowl', { grams: 300 }, customer);
    expect([...(await executor.rows(flakyBowls)).values()]).toEqual([{ bowls: 1 }]);
    await executor.execute('weigh toy bowl', { grams: 200 }, customer);
    await executor.execute('weigh toy bowl', { grams: 100 }, customer);
    flaky.throwAtBowl = 3;
    await expect(executor.rows(flakyBowls)).rejects.toThrow('flaky fold');
    expect([...(await executor.rows(flakyBowls)).values()]).toEqual([{ bowls: 3 }]);
  });

  it('two asks at once each fold the new events once', async () => {
    const { executor } = await kiosk([], [flakyBowls]);
    await executor.execute('weigh toy bowl', { grams: 300 }, customer);
    const [first, second] = await Promise.all([executor.rows(flakyBowls), executor.rows(flakyBowls)]);
    expect([...first.values(), ...second.values()]).toEqual([{ bowls: 1 }, { bowls: 1 }]);
    await executor.execute('weigh toy bowl', { grams: 200 }, customer);
    expect([...(await executor.rows(flakyBowls)).values()]).toEqual([{ bowls: 2 }]);
  });

  it('never reads the row of a reaction that runs on another kind of station', async () => {
    let asked = 0;
    const { executor } = await kiosk([{ ...pricedBowlsSeen, runsOn: ['kds'], owed: () => ((asked += 1), []) }]);
    await executor.execute('weigh toy bowl', { grams: 300 }, customer);
    expect(asked).toBe(0);
    const { executor: onKiosk } = await kiosk([{ ...pricedBowlsSeen, owed: () => ((asked += 1), []) }]);
    await onKiosk.execute('weigh toy bowl', { grams: 300 }, customer);
    expect(asked).toBeGreaterThan(0);
  });
});

/** A view of the cloud's price and the station's bowls whose fold throws once, at the bowl `throwAtBowl` names, then folds again. */
const flaky = { throwAtBowl: 0 };
const flakyBowls = defineProjection({
  name: 'toy-flaky-bowls',
  intent: 'x',
  consumes: [PriceSet, BowlWeighed],
  row: z.object({ bowls: z.number() }),
  keyOf: () => 'flaky',
  apply: (current, event) => {
    if (event.kind === 'toy price set') return { bowls: current?.bowls ?? 0 };
    const bowls = (current?.bowls ?? 0) + 1;
    if (bowls === flaky.throwAtBowl) {
      flaky.throwAtBowl = 0;
      throw new Error('flaky fold');
    }
    return { bowls };
  },
});

/** A reaction reading the view of the cloud's price and the station's bowls, owing nothing: the tests above count its reads. */
const pricedBowlsSeen = defineStationReaction({ name: 'see priced bowls', intent: 'x', reads: pricedBowls, issues: [WeighBowl], owed: () => [] });

/** A toy feature that keeps the station's day: one step opens 6 Nov already closed, so every command after it meets a closed day. */
const ToyDay = z.string().brand<'ToyDay'>();
const DayKept = defineEvent({ kind: 'toy day kept', version: 1, intent: 'x', payload: z.object({ day: ToyDay, closed: z.boolean() }), traits: STATION_KIND });
const Bumped = defineEvent({ kind: 'toy ticket bumped', version: 1, intent: 'x', payload: z.object({}), traits: STATION_KIND });
const KeepDay = { ...defineCommand({ kind: 'keep toy day', intent: 'x', actorKinds: ['device'], schema: z.object({ day: ToyDay }) }), authority: 'station', whenClosed: 'runs' } as const;
/** Says nothing about a closed day: refused on one, as a sale command forgotten in review would be. */
const StartSale = { ...defineCommand({ kind: 'start toy sale', intent: 'x', actorKinds: ['device'], schema: z.object({}) }), authority: 'station' } as const;
const Bump = { ...defineCommand({ kind: 'bump toy ticket', intent: 'x', actorKinds: ['device'], schema: z.object({}) }), authority: 'station', whenClosed: 'runs' } as const;
const toyDays = defineProjection({ name: 'toy-days', trading: 'all', intent: 'x', consumes: [DayKept], row: z.object({ day: ToyDay, closed: z.boolean() }), keyOf: (event) => event.stationId, apply: (_row, event) => event.payload });
const dayDeclared = declareFeature([KeepDay, StartSale, Bump] as const, [DayKept, Bumped] as const)({
  name: 'toy-day',
  pillar: 'none',
  intent: 'x',
  commands: { 'keep toy day': { command: KeepDay, emits: ['toy day kept'], refuses: [] }, 'start toy sale': { command: StartSale, emits: ['toy ticket bumped'], refuses: [] }, 'bump toy ticket': { command: Bump, emits: ['toy ticket bumped'], refuses: [] } },
  events: { 'toy day kept': DayKept, 'toy ticket bumped': Bumped },
});
const dayDecider = deciderFor<typeof dayDeclared>();
const toyDay = defineFeature(dayDeclared, {
  decider: dayDecider.define({
    'keep toy day': dayDecider.on('keep toy day', { load: () => ({}), decide: (_state, command) => accept([DayKept.emit({ day: command.body.day, closed: true }, { outletId, businessDay: { ...businessDay, date: command.body.day } })]) }),
    'start toy sale': dayDecider.on('start toy sale', { load: () => ({}), decide: (_state, command) => accept([Bumped.emit({}, atStation(command))]) }),
    'bump toy ticket': dayDecider.on('bump toy ticket', { load: () => ({}), decide: (_state, command) => accept([Bumped.emit({}, atStation(command))]) }),
  }),
  records: [],
  projections: [toyDays],
  processes: [],
  seams: [],
  consumes: [],
  stationDay: {
    projection: toyDays,
    opens: DayKept,
    closedRefusal: 'toy day closed',
    dayOf: (opened, place) => ({ date: (opened as { day: string }).day, timezone: place.timezone, reportingHour: place.reportingHour }),
    openDay: (row) => (row === undefined ? null : { businessDay: { ...businessDay, date: (row as { day: string }).day }, day: (row as { closed: boolean }).closed ? 'closed' : 'open', endsAt: Instant.parse('2026-11-07T00:00:00.000+08:00') }),
    orders: [],
    cursorOf: () => 0,
    next: ({ row }) => (row === undefined ? { kind: 'keep toy day', body: { day: '2026-11-06' } } : null),
  },
});

describe('station executor, on a closed business day', () => {
  async function closedStation() {
    const store = emulators()['station event store'];
    await store.open({ stationId: StationId.parse('u1'), series: FIRST_SERIES });
    const context: StationBase = { stationId: StationId.parse('u1'), kind: 'unattended', outletId, trading: { mode: 'live' }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null };
    const clock = () => Instant.parse('2026-11-06T22:00:00+08:00');
    const executor = await stationExecutor({ registry: buildRegistry([toyDay]), store, groupId, context: () => context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b1' });
    return { store, executor };
  }

  it('7.17 runs the due day step at boot, then refuses a command that declares nothing about a closed day, and appends nothing', async () => {
    const { store, executor } = await closedStation();
    expect(store.observed().map((event) => event.kind)).toEqual(['toy day kept']);
    expect(executor.context()).toMatchObject({ businessDay, day: 'closed' });
    expect(await executor.execute('start toy sale', {}, customer)).toEqual({ outcome: 'refused', refusal: 'toy day closed' });
    expect(store.observed()).toHaveLength(1);
  });

  it('runs a command declared to run on a closed day, stamped with the closed day', async () => {
    const { store, executor } = await closedStation();
    expect((await executor.execute('bump toy ticket', {}, customer)).outcome).toBe('accepted');
    expect(store.observed().at(-1)).toMatchObject({ kind: 'toy ticket bumped', businessDay });
  });
});

/**
 * A toy shop whose day is open: each boot opens 6 Nov, and a reaction owes a
 * bump for the tickets `jammed` and `fine` not bumped yet. `bump shop ticket`
 * refuses `jammed`, as `end draft` would refuse a draft it cannot end.
 */
const Ticket = z.enum(['jammed', 'fine', 'again']);
const ShopOpened = defineEvent({ kind: 'toy shop opened', version: 1, intent: 'x', payload: z.object({ day: ToyDay }), traits: STATION_KIND });
const ShopBumped = defineEvent({ kind: 'shop ticket bumped', version: 1, intent: 'x', payload: z.object({ ticket: Ticket }), traits: STATION_KIND });
const OpenShop = { ...defineCommand({ kind: 'open toy shop', intent: 'x', actorKinds: ['device'], schema: z.object({ day: ToyDay }) }), authority: 'station', whenClosed: 'runs' } as const;
const SellToy = { ...defineCommand({ kind: 'sell toy', intent: 'x', actorKinds: ['device'], schema: z.object({}) }), authority: 'station' } as const;
const BumpShop = { ...defineCommand({ kind: 'bump shop ticket', intent: 'x', actorKinds: ['device'], schema: z.object({ ticket: Ticket }) }), authority: 'station', whenClosed: 'runs' } as const;
const shopDays = defineProjection({
  name: 'toy-shop-days',
  trading: 'all',
  intent: 'x',
  consumes: [ShopOpened, ShopBumped],
  row: z.object({ day: ToyDay, bumped: z.array(Ticket) }),
  keyOf: (event) => event.stationId,
  apply: (current, event) => (event.kind === 'toy shop opened' ? { day: event.payload.day, bumped: current?.bumped ?? [] } : { day: current?.day ?? ToyDay.parse('2026-11-06'), bumped: [...(current?.bumped ?? []), event.payload.ticket] }),
});
const shopDeclared = declareFeature([OpenShop, SellToy, BumpShop] as const, [ShopOpened, ShopBumped] as const)({
  name: 'toy-shop',
  pillar: 'none',
  intent: 'x',
  commands: { 'open toy shop': { command: OpenShop, emits: ['toy shop opened'], refuses: [] }, 'sell toy': { command: SellToy, emits: ['shop ticket bumped'], refuses: [] }, 'bump shop ticket': { command: BumpShop, emits: ['shop ticket bumped'], refuses: ['jammed'] } },
  events: { 'toy shop opened': ShopOpened, 'shop ticket bumped': ShopBumped },
});
const shopDecider = deciderFor<typeof shopDeclared>();
const toyShop = defineFeature(shopDeclared, {
  decider: shopDecider.define({
    'open toy shop': shopDecider.on('open toy shop', { load: () => ({}), decide: (_state, command) => accept([ShopOpened.emit({ day: command.body.day }, { outletId, businessDay: { ...businessDay, date: command.body.day } })]) }),
    'sell toy': shopDecider.on('sell toy', { load: () => ({}), decide: (_state, command) => accept([ShopBumped.emit({ ticket: 'fine' }, atStation(command))]) }),
    'bump shop ticket': shopDecider.on('bump shop ticket', { load: () => ({}), decide: (_state, command) => (command.body.ticket === 'jammed' ? refuse('jammed') : accept([ShopBumped.emit({ ticket: command.body.ticket }, atStation(command))])) }),
  }),
  records: [],
  projections: [shopDays],
  processes: [],
  seams: [],
  consumes: [],
  stationDay: {
    projection: shopDays,
    opens: ShopOpened,
    closedRefusal: 'toy shop closed',
    dayOf: (opened, place) => ({ date: (opened as { day: string }).day, timezone: place.timezone, reportingHour: place.reportingHour }),
    openDay: (row) => (row === undefined ? null : { businessDay: { ...businessDay, date: (row as { day: string }).day }, day: 'open', endsAt: Instant.parse('2026-11-07T00:00:00.000+08:00') }),
    orders: [],
    cursorOf: () => 0,
    next: ({ row }) => (row === undefined ? { kind: 'open toy shop', body: { day: '2026-11-06' } } : null),
  },
});

/** Owes a bump for each of `jammed` and `fine` not bumped yet. */
const bumpOwedTickets = defineStationReaction({
  name: 'bump owed tickets',
  intent: 'x',
  reads: shopDays,
  issues: [BumpShop],
  owed: (row) => (row === undefined ? [] : (['jammed', 'fine'] as const).filter((ticket) => !row.bumped.includes(ticket)).map((ticket) => ({ kind: BumpShop.kind, body: { ticket }, key: ticket }))),
});
/** A reaction whose row never clears: it owes the same bump after its command has run, as a draft ended under another trading view would. */
const owesAgain = defineStationReaction({
  name: 'bump again',
  intent: 'x',
  reads: shopDays,
  issues: [BumpShop],
  owed: (row) => (row === undefined ? [] : [{ kind: BumpShop.kind, body: { ticket: 'again' as const }, key: 'again' }]),
});

/** Owes `again` as a system process once the station's clock reaches 22:00, as an abandon is owed when a park window ends. */
const bumpAtTen = defineStationReaction({
  name: 'bump at ten',
  intent: 'x',
  reads: shopDays,
  issues: [{ ...BumpShop, actorKinds: ['system'] }],
  actor: { kind: 'system', process: 'toy closer' },
  owed: (row, _context, now) => (row === undefined || row.bumped.includes('again') || now < Instant.parse('2026-11-06T22:00:00+08:00') ? [] : [{ kind: BumpShop.kind, body: { ticket: 'again' as const }, key: 'again' }]),
});

describe('station executor, running a station reaction', () => {
  async function shop(reaction: typeof bumpOwedTickets, store = emulators()['station event store']) {
    await store.open({ stationId: StationId.parse('u1'), series: FIRST_SERIES });
    const context: StationBase = { stationId: StationId.parse('u1'), kind: 'unattended', outletId, trading: { mode: 'live' }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null };
    const clock = () => Instant.parse('2026-11-06T22:00:00+08:00');
    const warned: string[] = [];
    const executor = await stationExecutor({ registry: buildRegistry([{ ...toyShop, stationReactions: [reaction] }]), store, groupId, context: () => context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b1', warn: (line) => warned.push(line) });
    const bumped = () => store.observed().filter((event) => event.kind === 'shop ticket bumped').map((event) => (event.payload as { ticket: string }).ticket);
    return { store, executor, warned, bumped };
  }

  it("is handed the station's clock, and issues as the system process it names", async () => {
    const SystemBump = { ...BumpShop, actorKinds: ['system'] } as const;
    const store = emulators()['station event store'];
    await store.open({ stationId: StationId.parse('u1'), series: FIRST_SERIES });
    const context: StationBase = { stationId: StationId.parse('u1'), kind: 'unattended', outletId, trading: { mode: 'live' }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null };
    const declared = { ...toyShop, commands: { ...toyShop.commands, 'bump shop ticket': { ...toyShop.commands['bump shop ticket'], command: SystemBump } } } as unknown as typeof toyShop;
    const boot = (at: string) => stationExecutor({ registry: buildRegistry([{ ...declared, stationReactions: [bumpAtTen] }]), store, groupId, context: () => context, ids: stationIds(() => Date.parse(at), webCryptoRandom()), clock: () => Instant.parse(at), build: 'b1' });
    await boot('2026-11-06T21:59:59+08:00');
    expect(store.observed().filter((event) => event.kind === 'shop ticket bumped')).toEqual([]);
    await boot('2026-11-06T22:00:00+08:00');
    expect(store.observed().filter((event) => event.kind === 'shop ticket bumped').map((event) => event.actor)).toEqual([{ kind: 'system', process: 'toy closer' }]);
  });

  it('a command a reaction owes that is refused is logged once and skipped: the other owed commands still run, and sales go on', async () => {
    const { executor, warned, bumped } = await shop(bumpOwedTickets);
    expect(bumped()).toEqual(['fine']);
    expect((await executor.execute('sell toy', {}, customer)).outcome).toBe('accepted');
    expect((await executor.execute('sell toy', {}, customer)).outcome).toBe('accepted');
    expect(warned).toEqual(["the station reaction 'bump owed tickets' issued 'bump shop ticket' for 'jammed', which was refused: jammed; skipped until the station restarts"]);
  });

  it('a reaction that owes again a command it has run is logged once and skipped, with no spin: the day steps and sales go on', async () => {
    const { store, executor, warned, bumped } = await shop(owesAgain);
    expect(bumped()).toEqual(['again']);
    expect((await executor.execute('sell toy', {}, customer)).outcome).toBe('accepted');
    expect(bumped()).toEqual(['again', 'fine']);
    expect(warned).toEqual(["the station reaction 'bump again' owes 'bump shop ticket' again after it ran, for 'again'; skipped until the station restarts"]);
    // A restart logs it once more and still boots and sells.
    const again = await shop(owesAgain, store);
    expect((await again.executor.execute('sell toy', {}, customer)).outcome).toBe('accepted');
    expect(again.warned).toHaveLength(1);
  });

  it('a reaction settled once its command ran owes it again with no log, then and after a restart, and never issues it twice', async () => {
    const settled = defineStationReaction({ ...owesAgain, name: 'bump once', settledOnceRun: true });
    const { store, executor, warned, bumped } = await shop(settled);
    expect(bumped()).toEqual(['again']);
    expect((await executor.execute('sell toy', {}, customer)).outcome).toBe('accepted');
    expect(bumped()).toEqual(['again', 'fine']);
    const again = await shop(settled, store);
    expect((await again.executor.execute('sell toy', {}, customer)).outcome).toBe('accepted');
    expect(bumped().filter((ticket) => ticket === 'again')).toEqual(['again']);
    expect([...warned, ...again.warned]).toEqual([]);
  });
});

type ShopDay = NonNullable<typeof toyShop.stationDay>;
/** The toy shop's day, with its next step replaced. */
function dayWith(next: ShopDay['next']): ShopDay {
  if (toyShop.stationDay === undefined) throw new Error('the toy shop keeps a day');
  return { ...toyShop.stationDay, next };
}
/** The toy shop with a day step that refuses: once the day is open, the step owed is the bump `bump shop ticket` refuses, as a close the station cannot keep would be. */
const refusedStep = dayWith(({ row }) => (row === undefined ? { kind: 'open toy shop', body: { day: '2026-11-06' } } : { kind: 'bump shop ticket', body: { ticket: 'jammed' } }));
/** The toy shop with a day step owed again after it ran: its row never clears it, as an order the station answered under another trading view would. */
const ranStep = CommandId.parse('0192a1b2-0000-7000-8000-0000000000d1');
const stepAgain = dayWith(({ row }) => (row === undefined ? { kind: 'open toy shop', body: { day: '2026-11-06' } } : { kind: 'bump shop ticket', body: { ticket: 'again' }, commandId: ranStep }));

describe('station executor, keeping a day it cannot', () => {
  async function shop(stationDay: ShopDay, store = emulators()['station event store']) {
    await store.open({ stationId: StationId.parse('u1'), series: FIRST_SERIES });
    const context: StationBase = { stationId: StationId.parse('u1'), kind: 'unattended', outletId, trading: { mode: 'live' }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null };
    const clock = () => Instant.parse('2026-11-06T22:00:00+08:00');
    const warned: string[] = [];
    let asked = 0;
    const counted = dayWith((at) => ((asked += 1), stationDay.next(at)));
    const executor = await stationExecutor({ registry: buildRegistry([{ ...toyShop, stationDay: counted }]), store, groupId, context: () => context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b1', warn: (line) => warned.push(line) });
    const bumped = () => store.observed().filter((event) => event.kind === 'shop ticket bumped').map((event) => (event.payload as { ticket: string }).ticket);
    return { executor, warned, bumped, asked: () => asked };
  }

  it('a day step the station refuses is logged once and held, with no spin: the station boots and reads, takes no new sale, and closing work still runs', async () => {
    const { executor, warned, bumped, asked } = await shop(refusedStep);
    expect(executor.held()).toEqual(["the day step 'bump shop ticket' was refused: jammed; no new sale until the station restarts"]);
    expect(await executor.execute('sell toy', {}, customer)).toEqual({ outcome: 'refused', refusal: STATION_UNAVAILABLE });
    expect(await executor.execute('sell toy', {}, customer)).toEqual({ outcome: 'refused', refusal: STATION_UNAVAILABLE });
    expect((await executor.execute('bump shop ticket', { ticket: 'fine' }, customer)).outcome).toBe('accepted');
    expect([...(await executor.rows(shopDays)).values()]).toEqual([{ day: '2026-11-06', bumped: ['fine'] }]);
    expect(bumped()).toEqual(['fine']);
    expect(warned).toEqual(["the day step 'bump shop ticket' was refused: jammed; no new sale until the station restarts"]);
    expect(asked()).toBeLessThan(10);
  });

  it('a day step owed again after it ran is logged once and held, with no spin: the station takes no new sale', async () => {
    const store = emulators()['station event store'];
    const { executor, warned, bumped, asked } = await shop(stepAgain, store);
    expect(await executor.execute('sell toy', {}, customer)).toEqual({ outcome: 'refused', refusal: STATION_UNAVAILABLE });
    expect(bumped()).toEqual(['again']);
    expect(warned).toEqual(["the day step 'bump shop ticket' is owed again after it ran; no new sale until the station restarts"]);
    expect(asked()).toBeLessThan(10);
    // A restart logs it once more, still boots and reads, and still takes no new sale.
    const again = await shop(stepAgain, store);
    expect(await again.executor.execute('sell toy', {}, customer)).toEqual({ outcome: 'refused', refusal: STATION_UNAVAILABLE });
    expect([...(await again.executor.rows(shopDays)).values()]).toHaveLength(1);
    expect(again.warned).toHaveLength(1);
  });

  it('a station whose day steps all keep takes sales and holds nothing', async () => {
    const { executor, warned } = await shop(dayWith(({ row }) => (row === undefined ? { kind: 'open toy shop', body: { day: '2026-11-06' } } : null)));
    expect((await executor.execute('sell toy', {}, customer)).outcome).toBe('accepted');
    expect(executor.held()).toEqual([]);
    expect(warned).toEqual([]);
  });
});
