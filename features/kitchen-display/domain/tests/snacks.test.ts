import { describe, expect, it } from 'vitest';
import type { FixtureEvent } from '@makan/contracts/testing';
import { buildRegistry } from '@makan/contracts';
import { feature } from '../index.ts';
import { snacksOf } from '../queue.ts';
import { DEFAULT_KITCHEN_SETTINGS } from '../values.ts';
import { SOUP, TEA, at, decideAtKds, kitchenOrder, lineBumped, outlet, queueOf, receive, received, onKds, ready, receivedAs, sent } from './kitchen.ts';

/** Kampong Mala's snacks (Joel, 29 Nov): Potato Chips and Lotus Root name Snacks. */
const CHIPS = '0192a1b2-0000-7000-8000-00000000b044';
const LOTUS = '0192a1b2-0000-7000-8000-00000000b046';
const RICE = '0192a1b2-0000-7000-8000-00000000b047';
const department = (key: string, name: string, cooks: number, cookSeconds: number, takesUnnamed: boolean): FixtureEvent => ({
  kind: 'kitchen department set',
  payload: { department: key, name, cooks, cookSeconds, takesUnnamed, dineInTargetMinutes: null, takeawayTargetMinutes: null },
  outlet,
});
const cooking = (itemId: string, key: string, cookSeconds: number | null = null): FixtureEvent => ({ kind: 'item cooking set', payload: { itemId, department: key, cookSeconds }, outlet });
const settings: FixtureEvent = { kind: 'kitchen settings set', payload: { settings: { ...DEFAULT_KITCHEN_SETTINGS, dineInTargetMinutes: 8, takeawayTargetMinutes: 5 }, was: DEFAULT_KITCHEN_SETTINGS }, outlet };
const km = [settings, department('soup', 'Soup', 2, 240, true), department('drinks', 'Drinks', 1, 60, false), department('snacks', 'Snacks', 1, 90, false), cooking(TEA, 'drinks'), cooking(CHIPS, 'snacks'), cooking(LOTUS, 'snacks', 30)];

/** Buzzer 26: one soup on clip 46, two potato chips, a lotus root and a tea. */
const order = {
  ...kitchenOrder(26, 'dine in', at('12:00:00'), [SOUP], [TEA]),
  snacks: [
    { position: 1, item: CHIPS, count: 2 },
    { position: 2, item: LOTUS, count: 1 },
  ],
};

describe('a snack, an order line of its own like a drink (kds.md K36)', () => {
  it("goes to its item's department, with its own cook time or the department's, and finishes with the order", () => {
    expect(receive(km, order).units).toEqual([
      { unit: { part: 'bowl', position: 1 }, department: 'soup', cookSeconds: 240, startBy: '2026-11-18T12:04:00.000+08:00' },
      { unit: { part: 'snack', position: 1 }, department: 'snacks', cookSeconds: 90, startBy: '2026-11-18T12:06:30.000+08:00' },
      { unit: { part: 'snack', position: 2 }, department: 'snacks', cookSeconds: 30, startBy: '2026-11-18T12:07:30.000+08:00' },
      { unit: { part: 'drink', position: 1 }, department: 'drinks', cookSeconds: 60, startBy: '2026-11-18T12:07:00.000+08:00' },
    ]);
  });

  it('goes to the department that takes unnamed items when its item names none, like a drink', () => {
    const plain = [settings, department('soup', 'Soup', 2, 240, true)];
    expect(receive(plain, order).units.map((u) => [u.unit.part, u.department])).toEqual([
      ['bowl', 'soup'],
      ['snack', 'soup'],
      ['snack', 'soup'],
      ['drink', 'soup'],
    ]);
  });

  it("counts in its own department's all-day as a snack, never in the bowl's", () => {
    const row = queueOf([received(km, order)]);
    const allDay = (key: string) => row.departments.find((d) => d.department === key)?.allDay;
    expect(allDay('soup')).toEqual([{ item: SOUP, role: 'bowl', count: 1 }]);
    expect(allDay('snacks')).toEqual([
      { item: CHIPS, role: 'snack', count: 2 },
      { item: LOTUS, role: 'snack', count: 1 },
    ]);
    expect(row.departments.find((d) => d.department === 'snacks')?.queue.map((place) => [place.callNumber, place.unit, place.item])).toEqual([
      [26, { part: 'snack', position: 1 }, CHIPS],
      [26, { part: 'snack', position: 2 }, LOTUS],
    ]);
  });

  it('keeps the order open until its snacks are done too, then makes it ready', () => {
    const before = [...km, sent(order), received(km, order)];
    // The fixture's bumps never started the ticket, so each decision starts it first.
    const kinds = (events: readonly { readonly kind: string }[]) => events.map((e) => e.kind).filter((kind) => kind !== 'kds ticket started');
    const bump = (events: readonly FixtureEvent[], part: string, position: number, when: string) => decideAtKds(events, 'bump line', { ticketId: order.orderId, part, position }, when);
    const done = [lineBumped(26, { part: 'bowl', position: 1 }, 'soup', at('12:04:00')), lineBumped(26, { part: 'drink', position: 1 }, 'drinks', at('12:05:00'))];
    const chips = bump([...before, ...done], 'snack', 1, at('12:06:00'));
    expect(chips.outcome === 'accepted' && kinds(chips.events)).toEqual(['line bumped']);
    const lotus = bump([...before, ...done, lineBumped(26, { part: 'snack', position: 1 }, 'snacks', at('12:06:00'))], 'snack', 2, at('12:06:30'));
    expect(lotus.outcome === 'accepted' && kinds(lotus.events)).toEqual(['line bumped', 'kds ticket ready']);
    expect(lotus.outcome === 'accepted' && lotus.events.find((e) => e.kind === 'line bumped')?.payload).toMatchObject({ unit: { part: 'snack', position: 2 }, department: 'snacks' });
  });

  it("names the snack when a cook can't make it", () => {
    const cant = decideAtKds([...km, sent(order), received(km, order)], 'mark item not coming', { ticketId: order.orderId, part: 'snack', position: 1, reason: 'out of stock' }, at('12:03:00'));
    expect(cant.outcome === 'accepted' && cant.events.find((e) => e.kind === 'kds item not coming')?.payload).toMatchObject({ item: CHIPS, unit: { part: 'snack', position: 1 } });
  });
});

describe('an order the kitchen took before snacks (shape addendum 18)', () => {
  const registry = buildRegistry([feature]);
  const v1 = (() => {
    const { orderId, callNumber, dining, placedAt, receiptNumber, bowls, drinks } = kitchenOrder(27, 'dine in', at('11:00:00'), [SOUP]);
    const rest = { orderId, callNumber, dining, placedAt, receiptNumber, bowls, drinks };
    const [bowl] = rest.bowls;
    if (bowl === undefined) throw new Error('one bowl');
    return { ...rest, bowls: [{ ...bowl, addOns: [{ item: RICE, count: 2 }] }] };
  })();

  it('reads every stored version 1 event, through version dispatch, with no snacks and its add-ons still on its bowl', () => {
    const order = { ...v1, snacks: [] };
    const ticket = { ticketId: v1.orderId, kiosk: 'u1', receivedAt: at('11:00:01'), restored: false, deadline: at('11:08:00'), units: [], priority: null };
    const stored = [
      ['order sent to kitchen', { ...v1, paperDueAt: at('11:00:30') }, { ...order, paperDueAt: at('11:00:30') }],
      ['order handled on paper', { orderId: v1.orderId, order: v1, printOn: 'kiosk printer' }, { orderId: v1.orderId, order, printOn: 'kiosk printer' }],
      ['kds ticket received', { ...ticket, order: v1 }, { ...ticket, order }],
      ['kds ticket recalled', { ticketId: v1.orderId, reopened: [], deadline: at('11:08:00'), units: [], priority: null, order: v1 }, { ticketId: v1.orderId, reopened: [], deadline: at('11:08:00'), units: [], priority: null, order }],
      ['kds ticket handled on paper', { ticketId: v1.orderId, kiosk: 'u1', wasLive: false, doneBefore: [], order: v1 }, { ticketId: v1.orderId, kiosk: 'u1', wasLive: false, doneBefore: [], order }],
    ] as const;
    for (const [kind, payload, reads] of stored) {
      const read = registry.eventAsRead(kind, 1, payload);
      expect(read?.event.kindVersion, kind).toBe(2);
      expect(read?.payload, kind).toEqual(reads);
    }
  });

  it('replays stored version 1 recall and paper events: the recalled ticket is back with its add-on in the bowl, the paper order is never live', () => {
    const asStored = (event: FixtureEvent): FixtureEvent => {
      const read = registry.eventAsRead(event.kind, 1, event.payload);
      if (read === undefined) throw new Error(`no version 1 of ${event.kind}`);
      return { ...event, payload: read.payload };
    };
    const soupUnit = [{ unit: { part: 'bowl', position: 1 }, department: 'soup', cookSeconds: 240, startBy: at('11:04:00') }];
    const paperOrder = { ...v1, orderId: '0192a1b2-0000-7000-8000-00000000a028', callNumber: 28 };
    const row = queueOf([
      asStored(receivedAs(v1 as never, at('11:08:00'), soupUnit, at('11:00:01'))),
      lineBumped(27, { part: 'bowl', position: 1 }, 'soup', at('11:04:00')),
      ready(27, at('11:04:00')),
      asStored(onKds('kds ticket recalled', { ticketId: v1.orderId, reopened: [{ part: 'bowl', position: 1 }], deadline: at('11:08:00'), units: soupUnit, priority: null, order: v1 }, at('11:05:00'))),
      asStored(onKds('kds ticket handled on paper', { ticketId: paperOrder.orderId, kiosk: 'u1', wasLive: false, doneBefore: [], order: paperOrder }, at('11:06:00'))),
    ]);
    expect(row.orders.map((o) => o.ticketId)).toEqual([v1.orderId]);
    expect(row.departments.find((d) => d.department === 'soup')?.allDay).toEqual([
      { item: SOUP, role: 'bowl', count: 1 },
      { item: RICE, role: 'add-on', count: 2 },
    ]);
  });

  it("replays as it showed then: the add-ons count in the bowl's department, and snacksOf counts them with today's snacks", () => {
    const old = { ...v1, snacks: [] };
    const row = queueOf([receivedAs(old, at('11:08:00'), [{ unit: { part: 'bowl', position: 1 }, department: 'soup', cookSeconds: 240, startBy: at('11:04:00') }], at('11:00:01'))]);
    expect(row.departments.find((d) => d.department === 'soup')?.allDay).toEqual([
      { item: SOUP, role: 'bowl', count: 1 },
      { item: RICE, role: 'add-on', count: 2 },
    ]);
    expect(snacksOf(old)).toEqual([{ item: RICE, count: 2 }]);
    expect(snacksOf(order)).toEqual([
      { item: CHIPS, count: 2 },
      { item: LOTUS, count: 1 },
    ]);
  });
});
