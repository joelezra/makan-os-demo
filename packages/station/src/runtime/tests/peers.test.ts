import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  accept,
  Actor,
  atStation,
  buildRegistry,
  deciderFor,
  declareFeature,
  defineCommand,
  defineEvent,
  defineFeature,
  defineProjection,
  defineStationReaction,
  FIRST_SERIES,
  FIRST_TEST_EPOCH,
  GroupId,
  Instant,
  OutletId,
  RecordId,
  STATION_KIND,
  StationId,
  stationStream,
  Series,
  type Sequence,
  type StationKindName,
  type TestEpoch,
  type TradingStamp,
} from '@makan/contracts';
import { emulators } from '@makan/emulators';
import { stationIds, webCryptoRandom } from '../ids.ts';
import { stationExecutor, type StationBase } from '../executor.ts';
import { keepPeersRunning, linkPeers, PEER_BATCH } from '../peers.ts';

/**
 * Two stations on one LAN, each on its own store: a toy kiosk sends an order,
 * the toy KDS takes it by a reaction on what it received, and the kiosk folds
 * the KDS's answer. The kiosk sends an order to paper once 30 s pass with no
 * answer: a reaction due from the clock.
 */
const OrderSent = defineEvent({ kind: 'toy order sent', version: 1, intent: 'x', payload: z.object({ orderId: RecordId }), traits: STATION_KIND });
const OrderTaken = defineEvent({ kind: 'toy order taken', version: 1, intent: 'x', payload: z.object({ orderId: RecordId }), traits: STATION_KIND });
const OrderOnPaper = defineEvent({ kind: 'toy order on paper', version: 1, intent: 'x', payload: z.object({ orderId: RecordId }), traits: STATION_KIND });
const DayOpened = defineEvent({ kind: 'toy kitchen day opened', version: 1, intent: 'x', payload: z.object({}), traits: STATION_KIND });
const station = { authority: 'station', whenClosed: 'runs' } as const;
const SendOrder = { ...defineCommand({ kind: 'send toy order', intent: 'x', actorKinds: ['device'], schema: z.object({ orderId: RecordId }) }), ...station };
const TakeOrder = { ...defineCommand({ kind: 'take toy order', intent: 'x', actorKinds: ['device'], schema: z.object({ orderId: RecordId }) }), ...station };
const PaperOrder = { ...defineCommand({ kind: 'paper toy order', intent: 'x', actorKinds: ['device'], schema: z.object({ orderId: RecordId }) }), ...station };

/** The KDS's inbox, keyed by the KDS: orders the kiosks sent (their events, held as replicas) against the ones it took (its own). */
const inbox = defineProjection({
  name: 'toy-inbox',
  trading: 'all',
  readsPeers: true,
  intent: 'x',
  consumes: [OrderSent, OrderTaken],
  row: z.object({ sent: z.array(z.string()), taken: z.array(z.string()) }),
  keyOf: (event) => (event.kind === 'toy order sent' ? 'kds-1' : event.stationId),
  apply: (row, event) => {
    const now = row ?? { sent: [], taken: [] };
    return event.kind === 'toy order sent' ? { ...now, sent: [...now.sent, event.payload.orderId] } : { ...now, taken: [...now.taken, event.payload.orderId] };
  },
});
/** The kiosk's path, keyed by the kiosk: what it sent and when, which the KDS took (the KDS's events), which went to paper. */
const path = defineProjection({
  name: 'toy-path',
  trading: 'all',
  readsPeers: true,
  intent: 'x',
  consumes: [OrderSent, OrderTaken, OrderOnPaper],
  row: z.object({ sent: z.array(z.object({ orderId: z.string(), at: z.string() })), taken: z.array(z.string()), paper: z.array(z.string()) }),
  keyOf: (event) => (event.kind === 'toy order taken' ? 'u1' : event.stationId),
  apply: (row, event) => {
    const now = row ?? { sent: [], taken: [], paper: [] };
    if (event.kind === 'toy order sent') return { ...now, sent: [...now.sent, { orderId: event.payload.orderId, at: event.eventTime }] };
    if (event.kind === 'toy order taken') return { ...now, taken: [...now.taken, event.payload.orderId] };
    return { ...now, paper: [...now.paper, event.payload.orderId] };
  },
});
/** Order events by the station that raised them, reading no peer: a station holds only its own row. */
const ownOrders = defineProjection({ name: 'toy-own-orders', trading: 'all', intent: 'x', consumes: [OrderSent, OrderTaken], row: z.object({ count: z.number() }), keyOf: (event) => event.stationId, apply: (row) => ({ count: (row?.count ?? 0) + 1 }) });
const days = defineProjection({ name: 'toy-kitchen-days', trading: 'all', intent: 'x', consumes: [DayOpened], row: z.object({}), keyOf: (event) => event.stationId, apply: () => ({}) });

const takeWhatArrived = defineStationReaction({
  name: 'take toy orders',
  intent: 'x',
  reads: inbox,
  issues: [TakeOrder],
  owed: (row, context) => (context.kind !== 'kds' || row === undefined ? [] : row.sent.filter((id) => !row.taken.includes(id)).map((orderId) => ({ kind: TakeOrder.kind, body: { orderId }, key: orderId }))),
});
const paperWhenUntaken = defineStationReaction({
  name: 'paper toy orders',
  intent: 'x',
  reads: path,
  issues: [PaperOrder],
  owed: (row, context, now) =>
    context.kind !== 'unattended' || row === undefined
      ? []
      : row.sent
          .filter((sent) => !row.taken.includes(sent.orderId) && !row.paper.includes(sent.orderId) && Date.parse(now) - Date.parse(sent.at) >= 30_000)
          .map((sent) => ({ kind: PaperOrder.kind, body: { orderId: sent.orderId }, key: sent.orderId })),
});

const declared = declareFeature([SendOrder, TakeOrder, PaperOrder] as const, [OrderSent, OrderTaken, OrderOnPaper, DayOpened] as const)({
  name: 'toy-kitchen',
  pillar: 'none',
  intent: 'x',
  commands: {
    'send toy order': { command: SendOrder, emits: ['toy order sent'], refuses: [] },
    'take toy order': { command: TakeOrder, emits: ['toy order taken'], refuses: [] },
    'paper toy order': { command: PaperOrder, emits: ['toy order on paper'], refuses: [] },
  },
  events: { 'toy order sent': OrderSent, 'toy order taken': OrderTaken, 'toy order on paper': OrderOnPaper, 'toy kitchen day opened': DayOpened },
});
const decider = deciderFor<typeof declared>();
const businessDay = { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };
const kitchen = defineFeature(declared, {
  decider: decider.define({
    'send toy order': decider.on('send toy order', { load: () => ({}), decide: (_s, command) => accept([OrderSent.emit({ orderId: command.body.orderId }, atStation(command))]) }),
    'take toy order': decider.on('take toy order', { load: () => ({}), decide: (_s, command) => accept([OrderTaken.emit({ orderId: command.body.orderId }, atStation(command))]) }),
    'paper toy order': decider.on('paper toy order', { load: () => ({}), decide: (_s, command) => accept([OrderOnPaper.emit({ orderId: command.body.orderId }, atStation(command))]) }),
  }),
  records: [],
  projections: [inbox, path, ownOrders, days],
  processes: [],
  seams: [],
  consumes: [],
  stationReactions: [takeWhatArrived, paperWhenUntaken],
  stationDay: {
    projection: days,
    opens: DayOpened,
    closedRefusal: 'toy kitchen day closed',
    dayOf: () => businessDay,
    openDay: () => ({ businessDay, day: 'open', endsAt: Instant.parse('2026-11-19T00:00:00.000+08:00') }),
    orders: [],
    cursorOf: () => 0,
    next: () => null,
  },
});
const registry = buildRegistry([kitchen]);
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const outletId = OutletId.parse('0192a1b2-0000-7000-8000-0000000000a1');
const u1 = StationId.parse('u1');
const kds = StationId.parse('kds-1');
/** Each station's stream in its first series: what it appends to, and what its peers hold a replica of. */
const u1e1 = stationStream(u1, FIRST_SERIES);
const kdsE1 = stationStream(kds, FIRST_SERIES);
const order = (n: number) => RecordId.parse(`0192a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`);

/** A shared clock the test moves, as both stations read it. */
function clockAt(iso: string) {
  let now = Instant.parse(iso);
  return { clock: () => now, set: (to: string) => (now = Instant.parse(to)) };
}

async function shop(trading: TradingStamp = { mode: 'live' }) {
  const time = clockAt('2026-11-18T12:00:00+08:00');
  const lan = emulators()['peer transport'];
  const boot = async (stationId: StationId, kind: StationKindName, store = emulators()['station event store'], build = 'b1', series = FIRST_SERIES) => {
    await store.open({ stationId, series });
    const context: StationBase = { stationId, kind, outletId, trading, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null };
    const executor = await stationExecutor({ registry, store, groupId, context: () => context, ids: stationIds(() => Date.parse(time.clock()), webCryptoRandom()), clock: time.clock, build });
    const link = linkPeers({ self: stationId, peers: () => [u1, kds].filter((peer) => peer !== stationId), store, transport: lan, executor, clock: time.clock });
    return { store, executor, link };
  };
  const kiosk = await boot(u1, 'unattended');
  const kitchenScreen = await boot(kds, 'kds');
  return { time, lan, kiosk, kitchenScreen, boot };
}
const device = Actor.parse({ kind: 'device', stationId: 'u1' });

describe('stations on one LAN', () => {
  it("a kiosk's order reaches the KDS, which takes it on its own stream, and its answer comes back to the kiosk", async () => {
    const { kiosk, kitchenScreen } = await shop();
    await kiosk.executor.execute('send toy order', { orderId: order(1) }, device);
    expect(await kiosk.link.deliverOnce()).toEqual([{ peer: kds, stream: u1e1, reached: true, cursor: 1, moved: true }]);
    expect((await kitchenScreen.executor.rows(inbox)).get('kds-1')).toEqual({ sent: [order(1)], taken: [order(1)] });
    expect((await kitchenScreen.store.read(kdsE1, 0, 10)).map((event) => event.kind)).toEqual(['toy order taken']);
    await kitchenScreen.link.deliverOnce();
    expect((await kiosk.executor.rows(path)).get('u1')).toMatchObject({ taken: [order(1)], paper: [] });
  });

  it('peer-down: nothing moves and the cursor stays; once the LAN is back, everything the KDS missed arrives in order', async () => {
    const { lan, kiosk, kitchenScreen } = await shop();
    lan.arm('peer-down');
    await kiosk.executor.execute('send toy order', { orderId: order(1) }, device);
    await kiosk.executor.execute('send toy order', { orderId: order(2) }, device);
    expect(await kiosk.link.deliverOnce()).toEqual([{ peer: kds, stream: u1e1, reached: false, cursor: 0, moved: false }]);
    expect(await kiosk.store.cursor(u1e1, kds)).toBe(0);
    lan.arm('connected');
    expect(await kiosk.link.deliverOnce()).toEqual([{ peer: kds, stream: u1e1, reached: true, cursor: 2, moved: true }]);
    expect((await kitchenScreen.executor.rows(inbox)).get('kds-1')).toEqual({ sent: [order(1), order(2)], taken: [order(1), order(2)] });
  });

  it('lost-ack: the KDS took the batch but the kiosk never heard; the re-send changes nothing on the KDS', async () => {
    const { lan, kiosk, kitchenScreen } = await shop();
    await kiosk.executor.execute('send toy order', { orderId: order(1) }, device);
    lan.arm('lost-ack');
    expect(await kiosk.link.deliverOnce()).toEqual([{ peer: kds, stream: u1e1, reached: false, cursor: 0, moved: false }]);
    lan.arm('connected');
    expect(await kiosk.link.deliverOnce()).toEqual([{ peer: kds, stream: u1e1, reached: true, cursor: 1, moved: true }]);
    expect((await kitchenScreen.executor.rows(inbox)).get('kds-1')).toEqual({ sent: [order(1)], taken: [order(1)] });
    expect(await kitchenScreen.store.read(kdsE1, 0, 10)).toHaveLength(1);
  });

  it('a reaction due from the clock: 30 s with no answer from the KDS and the kiosk sends the order to paper, on the tick alone', async () => {
    const { time, lan, kiosk } = await shop();
    lan.arm('peer-down');
    await kiosk.executor.execute('send toy order', { orderId: order(1) }, device);
    time.set('2026-11-18T12:00:29+08:00');
    await kiosk.executor.keepDay();
    expect((await kiosk.executor.rows(path)).get('u1')).toMatchObject({ paper: [] });
    time.set('2026-11-18T12:00:30+08:00');
    await kiosk.executor.keepDay();
    expect((await kiosk.executor.rows(path)).get('u1')).toMatchObject({ paper: [order(1)] });
  });

  it("a projection that does not read peers folds only the station's own events: the kiosk never holds the KDS's rows", async () => {
    const { kiosk, kitchenScreen } = await shop();
    await kiosk.executor.execute('send toy order', { orderId: order(1) }, device);
    await kiosk.link.deliverOnce();
    await kitchenScreen.link.deliverOnce();
    expect(Object.fromEntries(await kiosk.executor.rows(ownOrders))).toEqual({ u1: { count: 1 } });
    expect(Object.fromEntries(await kitchenScreen.executor.rows(ownOrders))).toEqual({ 'kds-1': { count: 1 } });
  });

  it('knows when it last heard from each peer, from a batch with no events too (the heartbeat)', async () => {
    const { time, kiosk, kitchenScreen } = await shop();
    expect(kitchenScreen.link.heardFrom().get(u1)).toBeUndefined();
    time.set('2026-11-18T12:00:05+08:00');
    await kiosk.link.deliverOnce();
    expect(kitchenScreen.link.heardFrom().get(u1)).toBe('2026-11-18T12:00:05+08:00');
  });

  it('below floor: a KDS away while the kiosk forgot what it missed takes everything after the gap, over many batches', async () => {
    const { lan, kiosk, kitchenScreen } = await shop({ mode: 'test', epoch: FIRST_TEST_EPOCH });
    const send = async (from: number, through: number) => {
      for (let n = from; n <= through; n++) await kiosk.executor.execute('send toy order', { orderId: order(n) }, device);
    };
    lan.arm('lost-ack');
    await send(1, 5);
    await kiosk.link.deliverOnce();
    lan.arm('peer-down');
    await send(6, 10);
    await kiosk.store.advance(u1e1, 'cloud', 10 as Sequence);
    expect(await kiosk.store.forget(u1e1, { testEpochBefore: (FIRST_TEST_EPOCH + 1) as TestEpoch })).toBe(10);
    const last = 10 + PEER_BATCH + 50;
    await send(11, last);
    lan.arm('connected');
    for (let round = 0; round < 5 && (await kiosk.link.deliverOnce()).some((status) => status.moved); round++);
    expect(await kiosk.store.cursor(u1e1, kds)).toBe(last);
    const expected = [1, 2, 3, 4, 5, ...Array.from({ length: last - 10 }, (_, i) => 11 + i)].map(order);
    expect((await kitchenScreen.executor.rows(inbox)).get('kds-1')).toMatchObject({ sent: expected });
    const reads = vi.spyOn(kitchenScreen.store, 'read');
    await kiosk.link.deliverOnce();
    expect(reads.mock.calls.filter(([stream]) => stream === u1e1).map(([, after]) => after)).toEqual([last]);
  });

  it('after a kiosk rolls to a new series, its closed stream drains to the KDS first, then the new one, each on its own cursor', async () => {
    const { lan, kiosk, kitchenScreen, boot } = await shop();
    lan.arm('peer-down');
    await kiosk.executor.execute('send toy order', { orderId: order(1) }, device);
    kiosk.link.stop();
    const u1e2 = stationStream(u1, Series.parse(2));
    const rolled = await boot(u1, 'unattended', kiosk.store, 'b1', Series.parse(2));
    await rolled.executor.execute('send toy order', { orderId: order(2) }, device);
    lan.arm('connected');
    expect(await rolled.link.deliverOnce()).toEqual([{ peer: kds, stream: u1e1, reached: true, cursor: 1, moved: true }]);
    expect(await rolled.link.deliverOnce()).toEqual([{ peer: kds, stream: u1e2, reached: true, cursor: 1, moved: true }]);
    expect([await rolled.store.cursor(u1e1, kds), await rolled.store.cursor(u1e2, kds)]).toEqual([1, 1]);
    expect((await kitchenScreen.executor.rows(inbox)).get('kds-1')).toEqual({ sent: [order(1), order(2)], taken: [order(1), order(2)] });
  });

  it("a KDS rebuilt from its store gives the rows its live folds gave, its own and the kiosk's events interleaved", async () => {
    const { kiosk, kitchenScreen, boot } = await shop();
    for (const n of [1, 2]) {
      await kiosk.executor.execute('send toy order', { orderId: order(n) }, device);
      await kiosk.link.deliverOnce();
    }
    const live = await kitchenScreen.executor.rows(inbox);
    kitchenScreen.link.stop();
    const rebuilt = await boot(kds, 'kds', kitchenScreen.store, 'b2');
    expect(await rebuilt.executor.rows(inbox)).toEqual(live);
  });
});

describe('keeping peers running', () => {
  it('every second it delivers to its peers and runs what the clock made due; stopping ends both', async () => {
    vi.useFakeTimers();
    try {
      const rounds: string[] = [];
      const stop = keepPeersRunning({
        link: { deliverOnce: () => (rounds.push('deliver'), Promise.resolve([])) },
        executor: { keepDay: () => (rounds.push('keep day'), Promise.resolve()) },
      });
      await vi.advanceTimersByTimeAsync(2_000);
      expect(rounds).toEqual(['deliver', 'keep day', 'deliver', 'keep day']);
      stop();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(rounds).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a round that fails is reported and the next second tries again', async () => {
    vi.useFakeTimers();
    try {
      const errors: unknown[] = [];
      let calls = 0;
      const stop = keepPeersRunning({
        link: { deliverOnce: () => ((calls += 1) === 1 ? Promise.reject(new Error('lan gone')) : Promise.resolve([])) },
        executor: { keepDay: () => Promise.resolve() },
        onError: (error) => errors.push(error),
      });
      await vi.advanceTimersByTimeAsync(2_000);
      expect(errors).toHaveLength(1);
      expect(calls).toBe(2);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
