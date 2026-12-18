import { describe, expect, it } from 'vitest';
import { OutletId, StaffId, StationId, rebuild, type FoldAt, type StationContext } from '@makan/contracts';
import { fixtureStream, given, type FixtureEvent } from '@makan/contracts/testing';
import { feature, kdsPriorities, kitchenQueue } from '../index.ts';
import { stationReactions } from '../reactions.ts';

/**
 * A manager's priority for an order not on the KDS yet (K27): the KDS answers
 * it at once, the queue holds it, and the order queues prioritised when it
 * arrives. Taking it off before then drops it. Each answer clears what the
 * KDS owed, so the reaction never answers one twice.
 */
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const outletId = OutletId.parse('0192a1b2-0000-7000-8000-0000000de301');
const outlet = { outletId, businessDay: { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } };
const ORDER = '0192a1b2-0000-7000-8000-00000000a012';
const PRIORITY = '0192a1b2-0000-7000-8000-00000000d001';
const UNPRIORITY = '0192a1b2-0000-7000-8000-00000000d002';
const MANAGER = '0192a1b2-0000-7000-8000-0000000ca5e2';
const SOUP = '0192a1b2-0000-7000-8000-00000000b001';
const order = { orderId: ORDER, callNumber: 12, dining: 'dine in', placedAt: '2026-11-18T12:05:00+08:00', receiptNumber: 41, bowls: [{ position: 1, clip: 31, grams: 455, soup: SOUP, spice: null, addOns: [], remarks: [] }], snacks: [], drinks: [] };
const kds: FoldAt = { station: StationId.parse('kds-1'), kind: 'kds' };
const kdsContext = { stationId: StationId.parse('kds-1'), kind: 'kds', outletId } as unknown as StationContext;

const manager = { kind: 'staff', staffId: StaffId.parse(MANAGER), role: 'outlet-manager' } as const;
const prioritised: FixtureEvent = { kind: 'order prioritised', payload: { order: PRIORITY, ticketId: ORDER, reason: { reason: 'rider waiting', note: null } }, at: '2026-11-18T12:04:00+08:00', outlet };
const unprioritised: FixtureEvent = { kind: 'order unprioritised', payload: { order: UNPRIORITY, ticketId: ORDER }, at: '2026-11-18T12:04:30+08:00', outlet };
const heldAnswer: FixtureEvent = {
  kind: 'kds ticket prioritised',
  payload: { order: PRIORITY, ticketId: ORDER, manager: MANAGER, reason: { reason: 'rider waiting', note: null }, orderedAt: '2026-11-18T12:04:00+08:00', held: true },
  at: '2026-11-18T12:04:01+08:00',
  outlet,
  station: 'kds-1',
};
const received: FixtureEvent = {
  kind: 'kds ticket received',
  payload: { ticketId: ORDER, kiosk: 'u1', order, receivedAt: '2026-11-18T12:05:01+08:00', restored: false, deadline: '2026-11-18T12:13:00+08:00', units: [{ unit: { part: 'bowl', position: 1 }, department: 'kitchen', cookSeconds: 240, startBy: '2026-11-18T12:09:00+08:00' }], priority: null },
  at: '2026-11-18T12:05:01+08:00',
  outlet,
  station: 'kds-1',
};

/** The stream as the KDS holds it: a manager gave the cloud's priority orders (fixtures stamp a device otherwise). */
const stream = (events: readonly FixtureEvent[]) => fixtureStream(feature, groupId, events).map((event) => (event.kind === 'order prioritised' || event.kind === 'order unprioritised' ? { ...event, actor: manager } : event));
const queueOf = (events: readonly FixtureEvent[]) => rebuild(kitchenQueue, stream(events), kds).get('kds-1');
const owedOf = (events: readonly FixtureEvent[]) => rebuild(kdsPriorities, stream(events), kds).get('kds-1')?.owed ?? [];
const apply = (events: readonly FixtureEvent[], body: object) =>
  given(feature, groupId).events(events).when({ kind: 'apply priority', body }, { actor: { kind: 'device', stationId: 'kds-1' }, at: '2026-11-18T12:04:01+08:00', stationContext: kdsContext }).decision;

describe('a priority for an order not on the KDS yet', () => {
  it('is owed once the KDS holds it, and the answer clears it', () => {
    expect(owedOf([prioritised]).map((o) => o.order)).toEqual([PRIORITY]);
    expect(owedOf([prioritised, heldAnswer])).toEqual([]);
  });

  it('is answered as held, since no ticket is on the board', () => {
    const decision = apply([], { order: PRIORITY, ticketId: ORDER, manager: MANAGER, orderedAt: '2026-11-18T12:04:00+08:00', prioritised: true, reason: { reason: 'rider waiting', note: null } });
    expect(decision).toMatchObject({ outcome: 'accepted', events: [{ kind: 'kds ticket prioritised', payload: { held: true } }] });
  });

  it('makes the order queue prioritised when it arrives, by when the manager set it', () => {
    const queue = queueOf([heldAnswer, received]);
    expect(queue?.held).toEqual([]);
    expect(queue?.open.map((o) => o.prioritised)).toEqual(['2026-11-18T12:04:00+08:00']);
  });

  it('is dropped when the manager takes it off before the order arrives', () => {
    const heldOff: FixtureEvent = { kind: 'kds ticket unprioritised', payload: { order: UNPRIORITY, ticketId: ORDER, manager: MANAGER, orderedAt: '2026-11-18T12:04:30+08:00', held: true }, at: '2026-11-18T12:04:31+08:00', outlet, station: 'kds-1' };
    expect(owedOf([prioritised, heldAnswer, unprioritised]).map((o) => o.order)).toEqual([UNPRIORITY]);
    const queue = queueOf([heldAnswer, heldOff, received]);
    expect(queue?.open.map((o) => o.prioritised)).toEqual([null]);
  });
});

describe('station reactions on a cold boot', () => {
  it('owe nothing before the station opens a business day: every command they issue is stamped with the day', () => {
    const cold = { ...kdsContext, businessDay: null } as StationContext;
    const row = { stationId: 'kds-1', departments: [{ department: 'soup', cooks: 2 }], rule: {}, changedAt: '2026-11-18T08:00:00+08:00', owed: [], open: [], bumps: [], readies: [], waiting: [], toPaper: [], untaken: [] };
    for (const reaction of stationReactions) expect(reaction.owed(row as never, cold, '2026-11-18T08:00:00+08:00' as never)).toEqual([]);
  });
});
