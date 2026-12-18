import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  accept,
  Actor,
  buildRegistry,
  declareFeature,
  defineCommand,
  defineEvent,
  defineFeature,
  defineProjection,
  deciderFor,
  GroupId,
  Instant,
  OutletId,
  row,
  STATION_KIND,
  FIRST_SERIES,
  StationId,
  stationStream,
  type Sequence,
} from '@makan/contracts';
import { emulators } from '@makan/emulators';
import { stationIds, webCryptoRandom } from '../ids.ts';
import { stationExecutor, type StationBase } from '../executor.ts';

/**
 * A kiosk tap costs the same on day 300 as on day 1: a live station never
 * deletes an event, so a command that replayed its stream would slow down
 * forever. Measured, not guessed: the median command on a 100k-event stream
 * against the median on a 100-event one.
 */
const Tapped = defineEvent({ kind: 'screen tapped', version: 1, intent: 'x', payload: z.object({}), traits: STATION_KIND });
const Tap = { ...defineCommand({ kind: 'tap screen', intent: 'x', actorKinds: ['device'], schema: z.object({}) }), authority: 'station' } as const;
const taps = defineProjection({
  name: 'taps',
  intent: 'x',
  consumes: [Tapped],
  row: z.object({ count: z.number() }),
  keyOf: (event) => event.stationId,
  apply: (current) => ({ count: (current?.count ?? 0) + 1 }),
});
/** A day the toy station keeps open on 6 Nov with no step: the cost of the real day steps is measured in business-day's station tests. */
const DayOpened = defineEvent({ kind: 'toy tap day opened', version: 1, intent: 'x', payload: z.object({}), traits: STATION_KIND });
const tapDays = defineProjection({ name: 'toy-tap-days', trading: 'all', intent: 'x', consumes: [DayOpened], row: z.object({}), keyOf: (event) => event.stationId, apply: () => ({}) });
const declared = declareFeature([Tap] as const, [Tapped, DayOpened] as const)({
  name: 'tap',
  pillar: 'none',
  intent: 'x',
  commands: { 'tap screen': { command: Tap, emits: ['screen tapped'], refuses: [] } },
  events: { 'screen tapped': Tapped, 'toy tap day opened': DayOpened },
});
const decider = deciderFor<typeof declared>();
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const outletId = OutletId.parse('0192a1b2-0000-7000-8000-0000000000a1');
const stationId = StationId.parse('u1');
const businessDay = { date: '2026-11-06', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };
const tap = defineFeature(declared, {
  decider: decider.define({
    'tap screen': decider.on('tap screen', {
      load: (command) => ({ mine: row(taps, command.station ?? '') }),
      decide: (_state, command) => accept([Tapped.emit({}, { outletId: command.outletId ?? outletId, businessDay })]),
    }),
  }),
  records: [],
  projections: [taps, tapDays],
  processes: [],
  seams: [],
  consumes: [],
  stationDay: {
    projection: tapDays,
    opens: DayOpened,
    closedRefusal: 'toy tap day closed',
    dayOf: () => businessDay,
    openDay: () => ({ businessDay, day: 'open', endsAt: Instant.parse('2026-11-07T00:00:00.000+08:00') }),
    orders: [],
    cursorOf: () => 0,
    next: () => null,
  },
});
const registry = buildRegistry([tap]);
const customer = Actor.parse({ kind: 'device', stationId: 'u1' });
const context: StationBase = { stationId, kind: 'unattended', outletId, trading: { mode: 'live' }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, stationCode: null };
const clock = () => Instant.parse('2026-11-06T12:00:00+08:00');

/** A station whose store already holds `count` taps, restored as a kiosk's store is after a restart. */
async function stationHolding(count: number) {
  const seed = emulators()['station event store'];
  await seed.open({ stationId, series: FIRST_SERIES });
  const seeding = await stationExecutor({ registry, store: seed, groupId, context: () => context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b1' });
  await seeding.execute('tap screen', {}, customer);
  const [first] = seed.observed();
  if (first === undefined) throw new Error('the seed tap was not appended');
  const state = seed.state();
  const events = Array.from({ length: count }, (_, i) => ({ ...first, eventId: `${first.eventId}-${String(i)}` as typeof first.eventId, commandId: `${first.commandId}-${String(i)}` as typeof first.commandId, sequence: (i + 1) as Sequence }));
  // Saved with no rows, so this boot folds the 100k events once, page by page.
  const { scenario, owner, ownStreams, cursors } = state;
  const store = emulators({ 'station event store': { scenario, owner, ownStreams, cursors, streams: { [stationStream(stationId, FIRST_SERIES)]: events } } })['station event store'];
  const executor = await stationExecutor({ registry, store, groupId, context: () => context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b1' });
  return { executor, store };
}

async function medianCommandMs(executor: Awaited<ReturnType<typeof stationExecutor>>, runs: number): Promise<number> {
  const times: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    const answer = await executor.execute('tap screen', {}, customer);
    times.push(performance.now() - start);
    expect(answer.outcome).toBe('accepted');
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(runs / 2)] ?? Number.NaN;
}

describe('station executor cost per command', () => {
  it('stays flat on a 100k-event stream: no command replays the stream', { timeout: 30_000 }, async () => {
    const small = await stationHolding(100);
    const large = await stationHolding(100_000);
    // Warm both paths first, so the JIT does not count against either.
    await medianCommandMs(small.executor, 20);
    await medianCommandMs(large.executor, 20);
    const onSmall = await medianCommandMs(small.executor, 200);
    const onLarge = await medianCommandMs(large.executor, 200);
    console.info(`median command: ${onSmall.toFixed(3)} ms on 100 events, ${onLarge.toFixed(3)} ms on 100k events`);
    expect(onLarge).toBeLessThan(onSmall * 3 + 0.5);
    // The rows still count every tap: the 100k the stream held, the 220 just run.
    expect([...(await large.executor.rows(taps)).values()]).toEqual([{ count: 100_000 + 220 }]);
  });

  it('a new build rebuilds the kept rows page by page, never holding the whole stream', { timeout: 30_000 }, async () => {
    const { store } = await stationHolding(12_000);
    const saved = store.state();
    const restored = emulators({ 'station event store': saved })['station event store'];
    const pages: number[] = [];
    const counted = { ...restored, readLocal: async (...args: Parameters<typeof restored.readLocal>) => { const page = await restored.readLocal(...args); pages.push(page.length); return page; } };
    const executor = await stationExecutor({ registry, store: counted, groupId, context: () => context, ids: stationIds(() => Date.parse(clock()), webCryptoRandom()), clock, build: 'b2' });
    expect(pages).toEqual([5_000, 5_000, 2_000]);
    expect([...(await executor.rows(taps)).values()]).toEqual([{ count: 12_000 }]);
  });
});
