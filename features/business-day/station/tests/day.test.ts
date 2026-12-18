import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { FIRST_TEST_EPOCH, Instant, Series, buildRegistry, stationStream, deriveCommandId, refuse, type Registry, type StoredEvent } from '@makan/contracts';
import { heldEvents } from '@makan/station/kit';
import { DEMO_SHOP, STATION_UNAVAILABLE, bootStation, heldReplica, keepDayRunning, type HeldReplica, type Station, type StationBinding } from '@makan/station/runtime';
import { DraftEnded, DraftStarted, EndDraft, SettlementAnswered, SettlementSent, StartDraft, drafts, endDraftsOfAClosedDay } from '../../../bill-and-receipt/domain/index.ts';
import { feature as organisation } from '../../../organisation/domain/index.ts';
import { BusinessDayCloseOrdered, BusinessDayReopenOrdered, feature, openDay, stationDays } from '../../domain/index.ts';

/**
 * The station runtime keeping its day on the real registry (business-day-close.md
 * section 3): the steps run before every command, at boot and on a call to
 * `keepDay`, against the station's own store, with the manager's orders held
 * from the cloud. KM Test, auto-close 00:00; u1 and u2 each on their own store.
 */
const u1 = DEMO_SHOP['u1'] as StationBinding;
const u2 = DEMO_SHOP['u2'] as StationBinding;
const day12 = { date: '2026-11-12', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };
const close1 = '0192a1b2-0000-7000-8000-0000000000c1';
const reopen2 = '0192a1b2-0000-7000-8000-0000000000c2';
const close3 = '0192a1b2-0000-7000-8000-0000000000c3';

/** The cloud's events the stations hold: orders appended with the next sequence, each at its own time. */
function cloud() {
  const held = heldReplica();
  const order = (at: string, event: typeof BusinessDayCloseOrdered | typeof BusinessDayReopenOrdered, payload: object) => {
    held.hold(heldEvents(u1.groupId, at, 7, [{ event, payload, outlet: { outletId: u1.outletId, businessDay: day12 } }], held.last() + 1));
  };
  return {
    held,
    close: (at: string, orderId: string, reason: string) => {
      order(at, BusinessDayCloseOrdered, { orderId, businessDay: '2026-11-12', reason, closingTime: null, early: true });
    },
    reopen: (at: string, orderId: string, reason: string) => {
      order(at, BusinessDayReopenOrdered, { orderId, businessDay: '2026-11-12', reason });
    },
  };
}

function stored(devices: Station['devices']) {
  const settling: string[] = [SettlementSent.kind, SettlementAnswered.kind];
  return devices['station event store'].observed().filter((event) => !settling.includes(event.kind));
}

/** Boot a station on fresh devices, or on the devices of one booted before (a restart: the same store). */
async function boot(binding: StationBinding, held: HeldReplica, at: string, before?: Station['devices']) {
  const clock = { now: at };
  const station = await bootStation(binding, { ...(before !== undefined && { devices: before }), clock: () => Instant.parse(clock.now), replica: held.read, build: 'b1' });
  const { devices } = station;
  const kinds = () => stored(devices).map((event) => event.kind);
  const open = async () => [...(await station.executor.rows(openDay)).values()][0];
  const days = async () => [...(await station.executor.rows(stationDays)).values()];
  return { station, clock, devices, kinds, open, days };
}

describe('the station keeps its business day', () => {
  it('7.1 opens its first day at boot, ending at the next midnight, and stamps the context with it', async () => {
    const s = await boot(u1, heldReplica(), '2026-11-12T09:00:00+08:00');
    expect(s.kinds()).toEqual(['business day opened']);
    expect(s.station.context()).toMatchObject({ businessDay: day12, day: 'open' });
    expect(await s.open()).toMatchObject({ businessDay: day12, endsAt: '2026-11-13T00:00:00.000+08:00', day: 'open', previous: null });
  });

  it('a kiosk reset the same day boots on series 2 in the day series 1 opened: no second business day opened, the marker first on the new stream', async () => {
    const first = await boot(u1, heldReplica(), '2026-11-12T09:00:00+08:00');
    expect(first.kinds()).toEqual(['business day opened']);
    const reset = await boot({ ...u1, series: Series.parse(2) }, heldReplica(), '2026-11-12T11:00:00+08:00', first.devices);
    const second = await reset.devices['station event store'].read(stationStream(u1.stationId, Series.parse(2)), 0, 100);
    expect(second.map((event) => event.kind)).toEqual([organisation.series?.started.kind]);
    expect(reset.station.context()).toMatchObject({ series: 2, businessDay: day12, day: 'open' });
  });

  it("a kiosk reset after the day it closed on a manager's order ended boots on series 2 and opens the next day, from where series 1 ended", async () => {
    const orders = cloud();
    const first = await boot(u1, orders.held, '2026-11-12T09:00:00+08:00');
    orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
    first.clock.now = '2026-11-12T22:00:05+08:00';
    await first.station.executor.keepDay();
    expect(await first.open()).toMatchObject({ businessDay: day12, day: 'closed' });
    const series1Head = (await first.devices['station event store'].ownStreams())[0]?.head ?? 0;
    expect(series1Head).toBeGreaterThan(0);
    // Switched off overnight, then reset: u1@2 holds nothing when the next day is due.
    const reset = await boot({ ...u1, series: Series.parse(2) }, orders.held, '2026-11-13T09:00:00+08:00', first.devices);
    expect(reset.station.context()).toMatchObject({ series: 2, businessDay: { ...day12, date: '2026-11-13' }, day: 'open' });
    expect(await reset.open()).toMatchObject({ day: 'open', previous: { businessDay: '2026-11-12', lastSequence: series1Head } });
    const second = await reset.devices['station event store'].read(stationStream(u1.stationId, Series.parse(2)), 0, 100);
    expect(second.map((event) => event.kind)).toEqual(['business day opened', organisation.series?.started.kind]);
  });

  it("7.2 and 7.14 each station applies the manager's close on its own store the first time it sees it, and closes", async () => {
    const orders = cloud();
    const a = await boot(u1, orders.held, '2026-11-12T09:00:00+08:00');
    const b = await boot(u2, orders.held, '2026-11-12T09:00:00+08:00');
    orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
    a.clock.now = '2026-11-12T22:00:30+08:00';
    b.clock.now = '2026-11-12T22:00:30+08:00';
    await a.station.executor.keepDay();
    await b.station.executor.keepDay();
    for (const s of [a, b]) {
      expect(s.kinds()).toEqual(['business day opened', 'business day closed']);
      expect(s.station.context()).toMatchObject({ businessDay: day12, day: 'closed' });
      expect(await s.open()).toMatchObject({ day: 'closed', closedBy: 'manager', reason: 'Ran out of soup base' });
    }
  });

  it('7.3 a close seen again appends nothing: the order id is the command id, and the cursor has passed it', async () => {
    const orders = cloud();
    const s = await boot(u1, orders.held, '2026-11-12T09:00:00+08:00');
    orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
    s.clock.now = '2026-11-12T22:01:00+08:00';
    await s.station.executor.keepDay();
    await s.station.executor.keepDay();
    const again = await boot(u1, orders.held, '2026-11-12T22:02:00+08:00', s.devices);
    expect(again.kinds()).toEqual(['business day opened', 'business day closed']);
  });

  it('7.7 a reopen sells again on the same day; the station-days row lists close and reopen in order', async () => {
    const orders = cloud();
    const s = await boot(u1, orders.held, '2026-11-12T09:00:00+08:00');
    orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
    s.clock.now = '2026-11-12T22:01:00+08:00';
    await s.station.executor.keepDay();
    orders.reopen('2026-11-12T22:30:00+08:00', reopen2, 'Base delivered');
    s.clock.now = '2026-11-12T22:30:30+08:00';
    await s.station.executor.keepDay();
    expect(s.station.context()).toMatchObject({ businessDay: day12, day: 'open' });
    expect(await s.days()).toEqual([expect.objectContaining({ businessDay: '2026-11-12', answers: [expect.objectContaining({ answer: 'closed', reason: 'Ran out of soup base' }), expect.objectContaining({ answer: 'reopened', reason: 'Base delivered' })] })]);
  });

  it('7.38 (i) a station back after missing three orders applies them in the order the cloud took them, and ends closed', async () => {
    const orders = cloud();
    orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
    orders.reopen('2026-11-12T22:30:00+08:00', reopen2, 'Base delivered');
    orders.close('2026-11-12T23:00:00+08:00', close3, 'Done for the night');
    const s = await boot(u2, orders.held, '2026-11-12T23:10:00+08:00');
    expect(s.kinds()).toEqual(['business day opened', 'business day closed', 'business day reopened', 'business day closed']);
    expect(stored(s.devices).slice(1).map((event) => (event.payload as { orderSequence: number }).orderSequence)).toEqual([1, 2, 3]);
    expect(s.station.context().day).toBe('closed');
  });

  it('7.9 and 7.11 a day nobody closed closes itself at midnight before the next command, which belongs to the next day', async () => {
    const s = await boot(u1, heldReplica(), '2026-11-12T23:30:00+08:00');
    s.clock.now = '2026-11-13T00:00:01+08:00';
    await s.station.executor.keepDay();
    expect(s.kinds()).toEqual(['business day opened', 'business day closed', 'business day opened']);
    const [, closed, opened] = stored(s.devices);
    expect(closed).toMatchObject({ businessDay: day12, payload: { by: 'auto-close', effectiveAt: '2026-11-13T00:00:00.000+08:00' } });
    expect(opened).toMatchObject({ businessDay: { ...day12, date: '2026-11-13' }, payload: { previous: { businessDay: '2026-11-12', lastSequence: 3 } } });
    expect(s.station.context()).toMatchObject({ businessDay: { date: '2026-11-13' }, day: 'open' });
  });

  it('7.10 a day a manager closed is not closed again at midnight; the next day opens', async () => {
    const orders = cloud();
    const s = await boot(u1, orders.held, '2026-11-12T09:00:00+08:00');
    orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
    s.clock.now = '2026-11-12T22:01:00+08:00';
    await s.station.executor.keepDay();
    s.clock.now = '2026-11-13T00:00:00+08:00';
    await s.station.executor.keepDay();
    expect(s.kinds()).toEqual(['business day opened', 'business day closed', 'business day opened']);
    expect(s.station.context().day).toBe('open');
  });

  it('7.12 and 7.35 (ii) a station off from 22:00 to 15 Nov closes the 12th at its midnight, opens the 15th naming the 12th, then ignores the close it missed', async () => {
    const orders = cloud();
    const first = await boot(u1, orders.held, '2026-11-12T21:00:00+08:00');
    orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
    const back = await boot(u1, orders.held, '2026-11-15T10:00:00+08:00', first.devices);
    expect(back.kinds()).toEqual(['business day opened', 'business day closed', 'business day opened', 'business day order ignored']);
    const [, closed, opened, ignored] = stored(back.devices);
    expect(closed).toMatchObject({ businessDay: day12, payload: { by: 'auto-close', effectiveAt: '2026-11-13T00:00:00.000+08:00' } });
    expect(opened).toMatchObject({ businessDay: { date: '2026-11-15' }, payload: { previous: { businessDay: '2026-11-12', lastSequence: 3 } } });
    expect(ignored).toMatchObject({ businessDay: { date: '2026-11-15' }, payload: { order: close1, businessDay: '2026-11-12', reason: 'another day', orderSequence: 1 } });
  });

  it("a station whose clock runs behind the cloud's holds a close for the next day, and applies it once it opens that day, so it never sells on it", async () => {
    const orders = cloud();
    const s = await boot(u1, orders.held, '2026-11-12T23:55:00+08:00');
    const day13 = { ...day12, date: '2026-11-13' };
    orders.held.hold(heldEvents(u1.groupId, '2026-11-13T00:00:30+08:00', 7, [{ event: BusinessDayCloseOrdered, payload: { orderId: close1, businessDay: '2026-11-13', reason: 'Burst pipe', closingTime: null, early: true }, outlet: { outletId: u1.outletId, businessDay: day13 } }], 1));
    s.clock.now = '2026-11-12T23:58:30+08:00';
    await s.station.executor.keepDay();
    expect(s.kinds()).toEqual(['business day opened']);
    expect(s.station.context()).toMatchObject({ businessDay: day12, day: 'open' });
    s.clock.now = '2026-11-13T00:00:10+08:00';
    expect(await s.station.executor.execute(StartDraft.kind, {}, { kind: 'device', stationId: u1.stationId })).toEqual({ outcome: 'refused', refusal: 'business day closed' });
    expect(s.kinds()).toEqual(['business day opened', 'business day closed', 'business day opened', 'business day closed']);
    expect(stored(s.devices).at(-1)).toMatchObject({ businessDay: day13, payload: { by: 'manager', order: close1, reason: 'Burst pipe', orderSequence: 1 } });
  });

  it("a close for the next day held before a reboot is still held after it, and applies at the roll, so the station sells nothing on that day", async () => {
    const day13 = { ...day12, date: '2026-11-13' };
    const held = heldReplica();
    const first = await boot(u1, held, '2026-11-12T23:50:00+08:00');
    const ordered = heldEvents(u1.groupId, '2026-11-13T00:00:30+08:00', 7, [{ event: BusinessDayCloseOrdered, payload: { orderId: close1, businessDay: '2026-11-13', reason: 'Burst pipe', closingTime: null, early: true }, outlet: { outletId: u1.outletId, businessDay: day13 } }], 1);
    held.hold(ordered);
    first.clock.now = '2026-11-12T23:58:00+08:00';
    await first.station.executor.keepDay();
    // The reboot loses the in-memory replica: the app builds a new one from what the cloud still holds; only the station's store (its cursor) is durable.
    const again = await boot(u1, heldReplica(ordered), '2026-11-12T23:59:00+08:00', first.devices);
    expect(again.kinds()).toEqual(['business day opened']);
    expect(again.station.context()).toMatchObject({ businessDay: day12, day: 'open' });
    again.clock.now = '2026-11-13T00:00:05+08:00';
    expect(await again.station.executor.execute(StartDraft.kind, {}, { kind: 'device', stationId: u1.stationId })).toEqual({ outcome: 'refused', refusal: 'business day closed' });
    expect(again.kinds()).toEqual(['business day opened', 'business day closed', 'business day opened', 'business day closed']);
    expect(stored(again.devices).at(-1)).toMatchObject({ businessDay: day13, payload: { by: 'manager', order: close1, orderSequence: 1 } });
  });

  it('a close for a day two days ahead is held through the next day, which sells, and applies only when the station opens that day', async () => {
    const day14 = { ...day12, date: '2026-11-14' };
    const held = heldReplica();
    const s = await boot(u1, held, '2026-11-12T23:50:00+08:00');
    held.hold(heldEvents(u1.groupId, '2026-11-14T00:00:30+08:00', 7, [{ event: BusinessDayCloseOrdered, payload: { orderId: close1, businessDay: '2026-11-14', reason: 'Burst pipe', closingTime: null, early: true }, outlet: { outletId: u1.outletId, businessDay: day14 } }], 1));
    s.clock.now = '2026-11-13T09:00:00+08:00';
    expect((await s.station.executor.execute(StartDraft.kind, {}, { kind: 'device', stationId: u1.stationId })).outcome).toBe('accepted');
    expect(s.station.context()).toMatchObject({ businessDay: { date: '2026-11-13' }, day: 'open' });
    expect(s.kinds()).toEqual(['business day opened', 'business day closed', 'business day opened', DraftStarted.kind]);
    s.clock.now = '2026-11-14T00:00:05+08:00';
    expect(await s.station.executor.execute(StartDraft.kind, {}, { kind: 'device', stationId: u1.stationId })).toEqual({ outcome: 'refused', refusal: 'business day closed' });
    // The 13th's draft, still open at its auto-close, ends with it (B6).
    expect(stored(s.devices).slice(-4)).toMatchObject([
      { kind: 'business day closed', businessDay: { date: '2026-11-13' }, payload: { by: 'auto-close' } },
      { kind: DraftEnded.kind, businessDay: { date: '2026-11-13' }, payload: { reason: 'day closed' } },
      { kind: 'business day opened', businessDay: day14 },
      { kind: 'business day closed', businessDay: day14, payload: { by: 'manager', order: close1 } },
    ]);
  });

  it('a day step examines the same number of held events whether the station holds 10 cloud events or 2000: the work does not grow with the history', async () => {
    const otherOutlet = '0192a1b2-0000-7000-8000-0000000000b2';
    const menuNoted = { kind: 'toy menu noted', kindVersion: 1, payload: z.object({}) };
    const work = async (history: number) => {
      const touched = { count: 0 };
      const counted = (events: readonly StoredEvent[]) => events.map((event) => new Proxy(event, { get: (target, key, receiver): unknown => ((touched.count += 1), Reflect.get(target, key, receiver)) }));
      const order = (event: typeof BusinessDayCloseOrdered | typeof BusinessDayReopenOrdered, payload: object, outletId: string, sequence: number) => heldEvents(u1.groupId, '2026-11-12T20:00:00+08:00', 7, [{ event, payload, outlet: { outletId, businessDay: day12 } }], sequence);
      const held: StoredEvent[] = [
        ...order(BusinessDayCloseOrdered, { orderId: close1, businessDay: '2026-11-12', reason: 'Ran out of soup base', closingTime: null, early: true }, u1.outletId, 1),
        ...order(BusinessDayReopenOrdered, { orderId: reopen2, businessDay: '2026-11-12', reason: 'Base delivered' }, u1.outletId, 2),
      ];
      for (let i = 0; i < history; i += 1) {
        const orderId = `0192a1b2-0000-7000-8000-${(0xd0000 + i).toString(16).padStart(12, '0')}`;
        held.push(...order(BusinessDayCloseOrdered, { orderId, businessDay: '2026-11-12', reason: 'Elsewhere', closingTime: null, early: true }, otherOutlet, held.length + 1));
        held.push(...heldEvents(u1.groupId, '2026-11-12T21:00:00+08:00', 8, [{ event: menuNoted, payload: {} }], held.length + 1));
      }
      const s = await boot(u1, heldReplica(counted(held)), '2026-11-12T22:00:00+08:00');
      expect(s.station.context().day).toBe('open');
      const perStep: number[] = [];
      for (let i = 0; i < 5; i += 1) {
        touched.count = 0;
        await s.station.executor.keepDay();
        perStep.push(touched.count);
      }
      return perStep;
    };
    const small = await work(10);
    expect(await work(2_000)).toEqual(small);
  });

  it('H4 an order not given by a manager, or one the station cannot read, is answered as ignored, never thrown: the station keeps selling and later orders still apply (a held event with no outlet or sequence breaks the replica invariant, and orderOf still throws on it)', async () => {
    const orders = cloud();
    const s = await boot(u1, orders.held, '2026-11-12T09:00:00+08:00');
    const [bySystem] = heldEvents(u1.groupId, '2026-11-12T21:00:00+08:00', 7, [{ event: BusinessDayCloseOrdered, payload: { orderId: close1, businessDay: '2026-11-12', reason: 'Odd', closingTime: null, early: true }, outlet: { outletId: u1.outletId, businessDay: day12 } }], 1);
    const [garbled] = heldEvents(u1.groupId, '2026-11-12T21:30:00+08:00', 7, [{ event: BusinessDayReopenOrdered, payload: { orderId: reopen2, businessDay: '2026-11-12', reason: 'x' }, outlet: { outletId: u1.outletId, businessDay: day12 } }], 2);
    if (bySystem === undefined || garbled === undefined) throw new Error('two orders were made');
    orders.held.hold([{ ...bySystem, actor: { kind: 'system', process: 'stray' } } as unknown as StoredEvent, { ...garbled, payload: { businessDay: 'not a day' } }]);
    s.clock.now = '2026-11-12T21:31:00+08:00';
    await s.station.executor.keepDay();
    expect(stored(s.devices).slice(1)).toMatchObject([
      { kind: 'business day order ignored', payload: { order: close1, orderSequence: 1, reason: 'not from a manager' } },
      { kind: 'business day order ignored', payload: { orderSequence: 2, reason: 'unreadable' } },
    ]);
    expect((await s.station.executor.execute(StartDraft.kind, {}, { kind: 'device', stationId: u1.stationId })).outcome).toBe('accepted');
    orders.close('2026-11-12T22:00:00+08:00', close3, 'Ran out of soup base');
    s.clock.now = '2026-11-12T22:00:30+08:00';
    await s.station.executor.keepDay();
    expect(s.station.context().day).toBe('closed');
  });

  it('H4 a backlog of more orders than one round of day steps takes is answered over the next rounds, never thrown', async () => {
    const held = heldReplica();
    for (let i = 0; i < 150; i += 1) {
      const orderId = `0192a1b2-0000-7000-8000-${(0xe0000 + i).toString(16).padStart(12, '0')}`;
      const event = i % 2 === 0 ? BusinessDayCloseOrdered : BusinessDayReopenOrdered;
      const payload = i % 2 === 0 ? { orderId, businessDay: '2026-11-12', reason: 'Backlog', closingTime: null, early: true } : { orderId, businessDay: '2026-11-12', reason: 'Backlog' };
      held.hold(heldEvents(u1.groupId, '2026-11-12T20:00:00+08:00', 7, [{ event, payload, outlet: { outletId: u1.outletId, businessDay: day12 } }], held.last() + 1));
    }
    const s = await boot(u1, held, '2026-11-12T22:00:00+08:00');
    expect(s.kinds().length).toBeLessThan(151);
    await s.station.executor.keepDay();
    await s.station.executor.keepDay();
    expect(s.kinds()).toHaveLength(151);
    expect(s.station.context().day).toBe('open');
  });

  it('M6 a test outlet wiped mid-day keeps the open day and its close: the day row is outside the test-epoch filter', async () => {
    const orders = cloud();
    const s = await boot(u1, orders.held, '2026-11-12T09:00:00+08:00');
    orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
    s.clock.now = '2026-11-12T22:01:00+08:00';
    await s.station.executor.keepDay();
    const wiped = { ...u1, trading: { mode: 'test' as const, epoch: (u1.trading.mode === 'test' ? u1.trading.epoch + 1 : 2) as typeof u1.trading extends { epoch: infer E } ? E : never } };
    const after = await boot(wiped, orders.held, '2026-11-12T22:05:00+08:00', s.devices);
    expect(after.kinds()).toEqual(['business day opened', 'business day closed']);
    expect(after.station.context()).toMatchObject({ businessDay: day12, day: 'closed' });
    expect(await after.station.executor.execute(StartDraft.kind, {}, { kind: 'device', stationId: u1.stationId })).toEqual({ outcome: 'refused', refusal: 'business day closed' });
  });

  it('7.16 a clock set back keeps the open day: no new day, no reopen of an earlier one', async () => {
    const s = await boot(u1, heldReplica(), '2026-11-12T09:00:00+08:00');
    s.clock.now = '2026-11-11T20:00:00+08:00';
    await s.station.executor.keepDay();
    expect(s.kinds()).toEqual(['business day opened']);
    expect(s.station.context().businessDay).toEqual(day12);
  });
});

describe('a close ends the drafts of the closed day (B6)', () => {
  const kiosk = { kind: 'device', stationId: u2.stationId } as const;
  const startDraft = async (s: Awaited<ReturnType<typeof boot>>) => {
    const answer = await s.station.executor.execute(StartDraft.kind, {}, kiosk);
    if (answer.outcome !== 'accepted') throw new Error(`start draft refused: ${answer.refusal}`);
    return (answer.events[0]?.payload as { draftId: string }).draftId;
  };
  const ended = (s: Awaited<ReturnType<typeof boot>>) =>
    stored(s.devices).filter((event) => event.kind === DraftEnded.kind).map((event) => ({ ...(event.payload as object), day: (event as unknown as { readonly businessDay: { readonly date: string } }).businessDay.date }));

  it('7.4 a draft open at the close ends at once with the reason day closed, before any other command; the drafts row shows it ended', async () => {
    const orders = cloud();
    const s = await boot(u2, orders.held, '2026-11-12T21:58:00+08:00');
    const first = await startDraft(s);
    const second = await startDraft(s);
    orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
    s.clock.now = '2026-11-12T22:00:30+08:00';
    await s.station.executor.keepDay();
    expect(s.kinds()).toEqual(['business day opened', DraftStarted.kind, DraftStarted.kind, 'business day closed', DraftEnded.kind, DraftEnded.kind]);
    expect(ended(s)).toEqual([
      { draftId: first, reason: 'day closed', day: '2026-11-12' },
      { draftId: second, reason: 'day closed', day: '2026-11-12' },
    ]);
    expect((await s.station.executor.rows(drafts)).get(first)).toMatchObject({ status: 'ended', ended: 'day closed' });
  });

  it('a station stopped between the close and ending its drafts ends them at its next boot, once (crash gap)', async () => {
    const orders = cloud();
    const s = await boot(u2, orders.held, '2026-11-12T21:58:00+08:00');
    const draft = await startDraft(s);
    orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
    s.clock.now = '2026-11-12T22:00:30+08:00';
    const store = s.devices['station event store'];
    const append = store.append.bind(store);
    // The power goes the moment the close is written: the store takes no further write.
    const cut = vi.spyOn(store, 'append').mockImplementation(async (events, write) => {
      if (events.some((event) => event.kind === DraftEnded.kind)) throw new Error('power cut');
      return append(events, write);
    });
    await expect(s.station.executor.keepDay()).rejects.toThrow('power cut');
    cut.mockRestore();
    expect(s.kinds()).toEqual(['business day opened', DraftStarted.kind, 'business day closed']);
    const again = await boot(u2, orders.held, '2026-11-12T22:05:00+08:00', s.devices);
    await again.station.executor.keepDay();
    expect(ended(again)).toEqual([{ draftId: draft, reason: 'day closed', day: '2026-11-12' }]);
    expect(again.kinds()).toEqual(['business day opened', DraftStarted.kind, 'business day closed', DraftEnded.kind]);
  });

  it('the reaction run twice ends a draft once: its command id is derived from the reaction, the trading view and the draft, so the executor replays it', async () => {
    const orders = cloud();
    const s = await boot(u2, orders.held, '2026-11-12T21:58:00+08:00');
    const draft = await startDraft(s);
    orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
    s.clock.now = '2026-11-12T22:00:30+08:00';
    await s.station.executor.keepDay();
    await s.station.executor.keepDay();
    const once = stored(s.devices).filter((event) => event.kind === DraftEnded.kind);
    expect(once).toHaveLength(1);
    const replay = await s.station.executor.execute(EndDraft.kind, { draftId: draft, reason: 'day closed' }, kiosk, deriveCommandId(endDraftsOfAClosedDay.name, `test epoch ${String(FIRST_TEST_EPOCH)} ${draft}`));
    expect(replay).toMatchObject({ outcome: 'accepted', events: [{ eventId: once[0]?.eventId }] });
    expect(ended(s)).toHaveLength(1);
  });

  it("a draft started on the next day after a close keeps going; only the closed day's leftover draft ends", async () => {
    const orders = cloud();
    const s = await boot(u2, orders.held, '2026-11-12T21:58:00+08:00');
    const leftover = await startDraft(s);
    orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
    s.clock.now = '2026-11-12T22:00:30+08:00';
    const store = s.devices['station event store'];
    const append = store.append.bind(store);
    const cut = vi.spyOn(store, 'append').mockImplementation(async (events, write) => {
      if (events.some((event) => event.kind === DraftEnded.kind)) throw new Error('power cut');
      return append(events, write);
    });
    await expect(s.station.executor.keepDay()).rejects.toThrow('power cut');
    cut.mockRestore();
    // Back on after midnight: the 12th's leftover draft ends, the 13th opens.
    const again = await boot(u2, orders.held, '2026-11-13T00:00:05+08:00', s.devices);
    const next = await startDraft(again);
    await again.station.executor.keepDay();
    await startDraft(again);
    expect(ended(again)).toEqual([{ draftId: leftover, reason: 'day closed', day: '2026-11-12' }]);
    expect((await again.station.executor.rows(drafts)).get(next)).toMatchObject({ status: 'open' });
  });
});

/**
 * The real registry with one day step's decider made to refuse ('day still
 * running'): a fault no real step reaches today, standing in for a bug in a
 * close or in the roll to the next day. `when` picks the commands it refuses.
 */
function refusing(kind: 'close at reporting hour' | 'open business day', when: (state: { readonly open?: unknown }) => boolean = () => true) {
  return (generated: Registry): Registry =>
    buildRegistry(
      generated.features.map((each) => {
        if (each.name !== feature.name) return each;
        const real = each.decider[kind];
        if (real === undefined) throw new Error(`business-day decides '${kind}'`);
        return { ...each, decider: { ...each.decider, [kind]: { ...real, decide: (state: { readonly open?: unknown }, command: never) => (when(state) ? refuse('day still running') : real.decide(state as never, command)) } } };
      }),
    );
}

describe('a day step the station cannot keep stops new sales, never the station', () => {
  const kiosk = { kind: 'device', stationId: u2.stationId } as const;
  async function held(fault: (generated: Registry) => Registry, at: string, before?: Station['devices']) {
    const clock = { now: at };
    const warned: string[] = [];
    const station = await bootStation(u2, { ...(before !== undefined && { devices: before }), clock: () => Instant.parse(clock.now), replica: heldReplica().read, build: 'b1', registry: fault, warn: (line) => warned.push(line) });
    const { devices } = station;
    const kinds = () => stored(devices).map((event) => event.kind);
    const open = async () => [...(await station.executor.rows(openDay)).values()][0];
    const startDraft = () => station.executor.execute(StartDraft.kind, {}, kiosk);
    const ended = () => devices['station event store'].observed().filter((event) => event.kind === DraftEnded.kind).map((event) => ({ ...(event.payload as object), day: (event as unknown as { readonly businessDay: { readonly date: string } }).businessDay.date }));
    return { station, clock, devices, warned, kinds, open, startDraft, ended };
  }

  it('a refused auto-close: the station boots and reads, a new draft is refused as unavailable, and nothing throws, restart included', async () => {
    const fault = refusing('close at reporting hour');
    const s = await held(fault, '2026-11-12T09:00:00+08:00');
    s.clock.now = '2026-11-13T00:00:30+08:00';
    await s.station.executor.keepDay();
    expect(s.kinds()).toEqual(['business day opened']);
    expect(await s.open()).toMatchObject({ businessDay: day12, day: 'open' });
    expect(await s.startDraft()).toEqual({ outcome: 'refused', refusal: STATION_UNAVAILABLE });
    expect(s.warned).toEqual(["the day step 'close at reporting hour' was refused: day still running; no new sale until the station restarts"]);
    const again = await held(fault, '2026-11-13T00:05:00+08:00', s.devices);
    expect(await again.open()).toMatchObject({ businessDay: day12, day: 'open' });
    expect(await again.startDraft()).toEqual({ outcome: 'refused', refusal: STATION_UNAVAILABLE });
    expect(again.warned).toHaveLength(1);
  });

  it('a refused roll to the next day: the day stays closed, a new draft is refused as unavailable, and reads go on', async () => {
    const s = await held(refusing('open business day', (state) => state.open !== undefined), '2026-11-12T09:00:00+08:00');
    s.clock.now = '2026-11-13T00:00:30+08:00';
    await s.station.executor.keepDay();
    expect(s.kinds()).toEqual(['business day opened', 'business day closed']);
    expect(await s.open()).toMatchObject({ businessDay: day12, day: 'closed' });
    expect(await s.startDraft()).toEqual({ outcome: 'refused', refusal: STATION_UNAVAILABLE });
    expect([...new Set(s.warned)]).toEqual(["the day step 'open business day' was refused: day still running; no new sale until the station restarts"]);
  });

  it("a held roll with a draft open on the closed day: the draft still ends 'day closed', and no new draft starts", async () => {
    const s = await held(refusing('open business day', (state) => state.open !== undefined), '2026-11-12T21:58:00+08:00');
    const answer = await s.startDraft();
    if (answer.outcome !== 'accepted') throw new Error(`start draft refused: ${answer.refusal}`);
    const draft = (answer.events[0]?.payload as { draftId: string }).draftId;
    s.clock.now = '2026-11-13T00:00:30+08:00';
    await s.station.executor.keepDay();
    expect(s.ended()).toEqual([{ draftId: draft, reason: 'day closed', day: '2026-11-12' }]);
    expect((await s.station.executor.rows(drafts)).get(draft)).toMatchObject({ status: 'ended', ended: 'day closed' });
    expect(await s.startDraft()).toEqual({ outcome: 'refused', refusal: STATION_UNAVAILABLE });
  });
});

describe('an idle station keeps its day on its own timers', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("H1 and 7.35 (i) an idle kiosk applies the manager's 22:00 close within its 30 s order poll, recorded as the manager's, and opens the next day at midnight with no command", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-12T21:00:10+08:00'));
    const orders = cloud();
    const station = await bootStation(u1, { replica: orders.held.read, build: 'b1' });
    const stop = keepDayRunning(station);
    try {
      await vi.advanceTimersByTimeAsync(59 * 60 * 1000 + 50_000);
      orders.close('2026-11-12T22:00:00+08:00', close1, 'Ran out of soup base');
      await vi.advanceTimersByTimeAsync(9_999);
      expect(station.context().day).toBe('open');
      await vi.advanceTimersByTimeAsync(1);
      expect(station.context().day).toBe('closed');
      await vi.advanceTimersByTimeAsync(Date.parse('2026-11-13T00:00:00+08:00') - Date.now() - 1);
      expect(station.context().businessDay?.date).toBe('2026-11-12');
      await vi.advanceTimersByTimeAsync(1);
      expect(station.context()).toMatchObject({ businessDay: { date: '2026-11-13' }, day: 'open' });
      const days = [...(await station.executor.rows(stationDays)).values()];
      expect(days).toEqual(expect.arrayContaining([expect.objectContaining({ businessDay: '2026-11-12', answers: [expect.objectContaining({ answer: 'closed', by: 'manager', reason: 'Ran out of soup base' })] })]));
    } finally {
      stop();
    }
  });

  it('a clock reset far behind the open day\'s end waits for that end instead of rounding over and over', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-12T09:00:00+08:00'));
    const station = await bootStation(u1, { replica: heldReplica().read, build: 'b1' });
    vi.setSystemTime(new Date('2025-01-01T09:00:00+08:00'));
    let rounds = 0;
    const counted = { context: station.context, executor: { ...station.executor, keepDay: () => { rounds += 1; return station.executor.keepDay(); } } };
    const stop = keepDayRunning(counted);
    try {
      await vi.advanceTimersByTimeAsync(29_000);
      expect(rounds).toBe(0);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(rounds).toBe(1);
      expect(station.context().businessDay?.date).toBe('2026-11-12');
    } finally {
      stop();
    }
  });

  it('a round that fails at the day\'s end, or ends it without moving endsAt on, is retried by the 30 s poll only, never in a loop', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-12T09:00:00+08:00'));
    const station = await bootStation(u1, { replica: heldReplica().read, build: 'b1' });
    const stuck = { ...station.context(), endsAt: Instant.parse('2026-11-13T00:00:00+08:00') };
    for (const outcome of ['rejects', 'resolves'] as const) {
      vi.setSystemTime(new Date('2026-11-13T00:00:00+08:00'));
      let rounds = 0;
      let errors = 0;
      const keepDay = () => {
        rounds += 1;
        return outcome === 'rejects' ? Promise.reject(new Error('the day step was refused')) : Promise.resolve();
      };
      const stop = keepDayRunning({ context: () => stuck, executor: { ...station.executor, keepDay } }, () => {
        errors += 1;
      });
      try {
        await vi.advanceTimersByTimeAsync(90_000);
        expect({ outcome, rounds }).toEqual({ outcome, rounds: 3 });
        expect(errors).toBe(outcome === 'rejects' ? 3 : 0);
      } finally {
        stop();
      }
    }
  });
});
