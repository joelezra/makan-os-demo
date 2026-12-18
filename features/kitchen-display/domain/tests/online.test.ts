import { describe, expect, it } from 'vitest';
import { Instant, OutletId, StationId, rebuild, type StationContext } from '@makan/contracts';
import { fixtureStream, given, type FixtureEvent } from '@makan/contracts/testing';
import { OnlineOrderSentToKitchen, feature as orderingSite } from '../../../ordering-site/domain/index.ts';
import { feature, kdsBoard, kdsOnlineOrders, kdsTicket, kitchenQueue } from '../index.ts';
import { stationReactions } from '../reactions.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const outletId = OutletId.parse('0192a1b2-0000-7000-8000-0000000de301');
const dayOf = (date: string) => ({ outletId, businessDay: { date, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } });
const outlet = dayOf('2026-11-18');
const ONLINE = '0192a1b2-0000-7000-8000-00000000c001';
const KIOSK_ORDER = '0192a1b2-0000-7000-8000-00000000a012';
const BASE = '0192a1b2-0000-7000-8000-00000000b001';
const BASE_LISTING = '0192a1b2-0000-7000-8000-00000000b101';
const RICE = '0192a1b2-0000-7000-8000-00000000b021';
const RICE_LISTING = '0192a1b2-0000-7000-8000-00000000b121';
const TEA = '0192a1b2-0000-7000-8000-00000000b031';
const OPTION = '0192a1b2-0000-7000-8000-00000000e001';
const BOWL = '0192a1b2-0000-7000-8000-00000000f001';
const TEA_LINE = '0192a1b2-0000-7000-8000-00000000f002';
const kds = { station: StationId.parse('kds-1'), kind: 'kds' } as const;
const kdsContext = { stationId: StationId.parse('kds-1'), kind: 'kds', outletId, businessDay: outlet.businessDay } as unknown as StationContext;
const device = { kind: 'device', stationId: 'kds-1' } as const;

const onlinePayload = (orderId = ONLINE, number = 1234, dueAt = '2026-11-18T12:30:00+08:00') => ({
  orderId,
  draftId: orderId,
  callNumber: { kind: 'online', number },
  fulfilment: 'pickup',
  due: { basis: 'slot start', at: dueAt },
  bowls: [{ bowlId: BOWL, dinerIndex: 0, base: { itemId: BASE, listingId: BASE_LISTING }, spice: null, fill: [{ itemId: RICE, listingId: RICE_LISTING, portions: 6, grams: 300 }], choices: [{ option: OPTION, count: 1 }], grams: 300 }],
  drinks: [{ itemId: TEA, listingId: TEA, lineId: TEA_LINE, choices: [], count: 2 }],
  snacks: [],
});
const paidOnline = (orderId = ONLINE, at = '2026-11-18T12:05:00+08:00', where = outlet, dueAt = '2026-11-18T12:30:00+08:00'): FixtureEvent => ({ kind: OnlineOrderSentToKitchen.kind, payload: onlinePayload(orderId, 1234, dueAt), at, outlet: where });

const stream = (events: readonly FixtureEvent[]) => fixtureStream(feature, groupId, events, orderingSite);
const heldOn = (events: readonly FixtureEvent[]) => rebuild(kdsOnlineOrders, stream(events), kds).get('kds-1');
const receive = (events: readonly FixtureEvent[], orderId = ONLINE) =>
  given(feature, groupId, orderingSite).events(events).when({ kind: 'receive kds ticket', body: { orderId, kiosk: null } }, { actor: device, at: '2026-11-18T12:05:02+08:00', stationContext: kdsContext }).decision;
const receivedEvent = (events: readonly FixtureEvent[]): FixtureEvent => {
  const decision = receive(events);
  if (decision.outcome !== 'accepted' || decision.events[0] === undefined) throw new Error('the online order was not received');
  return { kind: 'kds ticket received', payload: decision.events[0].payload, at: '2026-11-18T12:05:02+08:00', outlet, station: 'kds-1' };
};

describe('a paid online order on the kitchen display', () => {
  it('waits on a KDS as the kitchen copy: W number, takeaway, no clip or receipt, each bowl with its ingredients and choices, then the drinks, placed when it went to the kitchen', () => {
    expect(heldOn([paidOnline()])?.waiting).toEqual([
      {
        orderId: ONLINE,
        order: {
          orderId: ONLINE,
          callNumber: 1234,
          dining: 'takeaway',
          placedAt: Instant.parse('2026-11-18T12:05:00+08:00'),
          receiptNumber: null,
          bowls: [{ position: 1, clip: null, grams: 300, soup: BASE, spice: null, addOns: [], remarks: [], ingredients: [{ menuItemId: RICE, portions: 6, grams: 300 }], choices: [{ option: OPTION, count: 1 }] }],
          snacks: [],
          drinks: [{ position: 1, item: TEA, count: 2, choices: [] }],
          online: { fulfilment: 'pickup', dueAt: '2026-11-18T12:30:00+08:00' },
        },
        day: '2026-11-18',
        until: '2026-11-18',
      },
    ]);
  });

  it('is held on a KDS only, never on a kiosk', () => {
    expect(rebuild(kdsOnlineOrders, stream([paidOnline()]), { station: StationId.parse('u1'), kind: 'unattended' }).size).toBe(0);
  });

  it('goes straight to the board: received with no kiosk, its deadline its due time', () => {
    const decision = receive([paidOnline()]);
    expect(decision.outcome).toBe('accepted');
    const payload = decision.outcome === 'accepted' ? (decision.events[0]?.payload as { kiosk: unknown; deadline: string; units: readonly { unit: unknown }[] }) : undefined;
    expect(payload?.kiosk).toBeNull();
    expect(payload?.deadline).toBe(Instant.parse('2026-11-18T12:30:00+08:00'));
    expect(payload?.units.map((u) => u.unit)).toEqual([{ part: 'bowl', position: 1 }, { part: 'drink', position: 1 }]);
  });

  it('takes a delivery quoted by its delivery target with its deadline that due time', () => {
    const dueAt = '2026-11-18T12:30:00.000+08:00';
    const delivery: FixtureEvent = { ...paidOnline(), payload: { ...onlinePayload(), fulfilment: 'delivery', due: { basis: 'kitchen load', at: dueAt, quotedMinutes: 25, queueDepth: 0 } } };
    const decision = receive([delivery]);
    const payload = decision.outcome === 'accepted' ? (decision.events[0]?.payload as { deadline: string; order: { online?: object } }) : undefined;
    expect(payload?.order.online).toEqual({ fulfilment: 'delivery', dueAt });
    expect(payload?.deadline).toBe(dueAt);
  });

  it('refuses an online order the KDS does not hold', () => {
    expect(receive([])).toEqual({ outcome: 'refused', refusal: 'unknown order' });
  });

  it('leaves the held list once received, and is never held again', () => {
    const events = [paidOnline()];
    const received = receivedEvent(events);
    expect(heldOn([...events, received])?.waiting).toEqual([]);
    expect(heldOn([...events, received, paidOnline(ONLINE, '2026-11-18T12:06:00+08:00')])?.waiting).toEqual([]);
  });

  it('marks the ticket and the queue online, with no buzzer or clip clash against a kiosk order on the same number', () => {
    const events = [paidOnline(ONLINE, '2026-11-18T12:05:00+08:00')];
    const received = receivedEvent(events);
    const kioskOrder = { orderId: KIOSK_ORDER, callNumber: 1234 % 1000, dining: 'dine in', placedAt: '2026-11-18T12:04:00+08:00', receiptNumber: 41, bowls: [{ position: 1, clip: 31, grams: 455, soup: BASE, spice: null, addOns: [], remarks: [] }], snacks: [], drinks: [] };
    const kioskReceived: FixtureEvent = { kind: 'kds ticket received', payload: { ticketId: KIOSK_ORDER, kiosk: 'u1', order: kioskOrder, receivedAt: '2026-11-18T12:04:01+08:00', restored: false, deadline: '2026-11-18T12:12:00+08:00', units: [], priority: null }, at: '2026-11-18T12:04:01+08:00', outlet, station: 'kds-1' };
    const all = stream([kioskReceived, ...events, received]);
    expect(rebuild(kdsTicket, all, kds).get(`kds-1 ${ONLINE}`)).toMatchObject({ kiosk: null, callNumber: 1234, receiptNumber: null, online: { fulfilment: 'pickup', dueAt: '2026-11-18T12:30:00+08:00' } });
    expect(rebuild(kdsBoard, all, kds).get('kds-1')).toMatchObject({ problems: [], open: [{ ticketId: KIOSK_ORDER, online: false }, { ticketId: ONLINE, online: true, clips: [] }] });
    expect(rebuild(kitchenQueue, all, kds).get('kds-1')?.orders.find((o) => o.ticketId === ONLINE)).toMatchObject({ online: true, callNumber: 1234, deadline: '2026-11-18T12:30:00+08:00' });
  });

  it("is put on the board only on the business day it was paid: an earlier day's is dropped", () => {
    const yesterday = paidOnline('0192a1b2-0000-7000-8000-00000000c000', '2026-11-17T12:05:00+08:00', dayOf('2026-11-17'), '2026-11-17T12:30:00+08:00');
    const row = heldOn([yesterday, paidOnline()]);
    expect(row?.waiting.map((w) => w.orderId)).toEqual([ONLINE]);
    const receiver = stationReactions.find((reaction) => reaction.reads === kdsOnlineOrders) as unknown as { readonly owed: (row: unknown, context: StationContext, now: string) => readonly unknown[] };
    const owed = (events: readonly FixtureEvent[]) => receiver.owed(heldOn(events), kdsContext, '2026-11-18T12:05:01+08:00');
    expect(owed([yesterday])).toEqual([]);
    expect(owed([yesterday, paidOnline()])).toEqual([{ kind: 'receive kds ticket', body: { orderId: ONLINE, kiosk: null }, key: ONLINE }]);
  });

  it('paid before the day changes and due after it, counts on the day it was paid, reaches the KDS on either day, and stays on the board until its due day ends', () => {
    const LATE = '0192a1b2-0000-7000-8000-00000000c0aa';
    const lateNight = paidOnline(LATE, '2026-11-17T23:40:00+08:00', dayOf('2026-11-17'), '2026-11-18T00:05:00+08:00');
    const receiver = stationReactions.find((reaction) => reaction.reads === kdsOnlineOrders) as unknown as { readonly owed: (row: unknown, context: StationContext, now: string) => readonly unknown[] };
    const ender = stationReactions.find((reaction) => reaction.name === 'end tickets of an ended day') as unknown as { readonly owed: (row: unknown, context: StationContext, now: string) => readonly unknown[] };
    const onTheOldDay = { ...kdsContext, businessDay: dayOf('2026-11-17').businessDay } as StationContext;
    const twoDaysOn = { ...kdsContext, businessDay: dayOf('2026-11-19').businessDay } as StationContext;
    const take = [{ kind: 'receive kds ticket', body: { orderId: LATE, kiosk: null }, key: LATE }];
    expect(heldOn([lateNight])?.waiting.map((w) => [w.day, w.until])).toEqual([['2026-11-17', '2026-11-18']]);
    expect(receiver.owed(heldOn([lateNight]), onTheOldDay, '2026-11-17T23:41:00+08:00')).toEqual(take);
    expect(receiver.owed(heldOn([lateNight]), kdsContext, '2026-11-18T00:10:00+08:00')).toEqual(take);
    expect(heldOn([lateNight, paidOnline()])?.waiting.map((w) => w.orderId)).toEqual([LATE, ONLINE]);
    const order = heldOn([lateNight])?.waiting[0]?.order;
    const receivedOn = (at: string, day: string): FixtureEvent => ({ kind: 'kds ticket received', payload: { ticketId: LATE, kiosk: null, order, receivedAt: at, restored: false, deadline: '2026-11-18T00:05:00+08:00', units: [], priority: null }, at, outlet: dayOf(day), station: 'kds-1' });
    const comeBack = rebuild(kdsBoard, stream([lateNight, receivedOn('2026-11-18T00:10:00+08:00', '2026-11-18')]), kds).get('kds-1');
    expect(comeBack?.open.map((o) => [o.day, o.until])).toEqual([['2026-11-17', '2026-11-18']]);
    const stayedOn = rebuild(kdsBoard, stream([lateNight, receivedOn('2026-11-17T23:40:02+08:00', '2026-11-17')]), kds).get('kds-1');
    expect(stayedOn?.open.map((o) => [o.day, o.until])).toEqual([['2026-11-17', '2026-11-18']]);
    expect(ender.owed(stayedOn, kdsContext, '2026-11-18T00:01:00+08:00')).toEqual([]);
    expect(ender.owed(stayedOn, twoDaysOn, '2026-11-19T08:00:00+08:00')).toEqual([{ kind: 'end unfinished kds ticket', body: { ticketId: LATE }, key: LATE }]);
  });

  it('recalled before midnight, keeps its due time, so it stays on the board until its due day ends', () => {
    const LATE = '0192a1b2-0000-7000-8000-00000000c0ab';
    const lateNight = paidOnline(LATE, '2026-11-17T23:40:00+08:00', dayOf('2026-11-17'), '2026-11-18T00:05:00+08:00');
    const ender = stationReactions.find((reaction) => reaction.name === 'end tickets of an ended day') as unknown as { readonly owed: (row: unknown, context: StationContext, now: string) => readonly unknown[] };
    const onTheOldDay = { ...kdsContext, businessDay: dayOf('2026-11-17').businessDay } as StationContext;
    const order = heldOn([lateNight])?.waiting[0]?.order;
    const received: FixtureEvent = { kind: 'kds ticket received', payload: { ticketId: LATE, kiosk: null, order, receivedAt: '2026-11-17T23:40:02+08:00', restored: false, deadline: '2026-11-18T00:05:00+08:00', units: [], priority: null }, at: '2026-11-17T23:40:02+08:00', outlet: dayOf('2026-11-17'), station: 'kds-1' };
    const made: FixtureEvent = { kind: 'kds ticket ready', payload: { ticketId: LATE, readyAt: '2026-11-17T23:50:00+08:00', first: true, alreadyServed: false, readyOn: 'kds-1' }, at: '2026-11-17T23:50:00+08:00', outlet: dayOf('2026-11-17'), station: 'kds-1' };
    const decision = given(feature, groupId, orderingSite).events([lateNight, received, made]).when({ kind: 'recall kds ticket', body: { ticketId: LATE } }, { actor: device, at: '2026-11-17T23:58:00+08:00', stationContext: onTheOldDay }).decision;
    if (decision.outcome !== 'accepted' || decision.events[0] === undefined) throw new Error('the recall was refused');
    const recalled = decision.events[0].payload as { readonly order: { readonly online?: { readonly dueAt: string } } };
    expect(recalled.order.online?.dueAt).toBe('2026-11-18T00:05:00+08:00');
    const back: FixtureEvent = { kind: 'kds ticket recalled', payload: decision.events[0].payload, at: '2026-11-17T23:58:00+08:00', outlet: dayOf('2026-11-17'), station: 'kds-1' };
    const board = rebuild(kdsBoard, stream([lateNight, received, made, back]), kds).get('kds-1');
    expect(board?.open.map((o) => [o.day, o.until])).toEqual([['2026-11-17', '2026-11-18']]);
    expect(ender.owed(board, kdsContext, '2026-11-18T00:01:00+08:00')).toEqual([]);
  });
});
