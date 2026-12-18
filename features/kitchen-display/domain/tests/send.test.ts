import { describe, expect, it } from 'vitest';
import { OutletId, StationId, rebuild, type StationContext } from '@makan/contracts';
import { fixtureStream, given, type FixtureEvent } from '@makan/contracts/testing';
import { feature, kdsBoard, kitchenPath } from '../index.ts';

/**
 * A kiosk sends a paid order once (ADR 0006): a re-send of an order the KDS
 * already took, still open or already ready, is refused, so it never lands
 * back in the kiosk's untaken list nor the KDS's waiting orders.
 */
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const outletId = OutletId.parse('0192a1b2-0000-7000-8000-0000000de301');
const outlet = { outletId, businessDay: { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } };
const ORDER_12 = '0192a1b2-0000-7000-8000-00000000a012';
const SOUP = '0192a1b2-0000-7000-8000-00000000b001';
const order12 = { orderId: ORDER_12, callNumber: 12, dining: 'dine in', placedAt: '2026-11-18T12:05:00+08:00', receiptNumber: 41, bowls: [{ position: 1, clip: 31, grams: 455, soup: SOUP, spice: null, addOns: [], remarks: [] }], snacks: [], drinks: [] };

const sent: FixtureEvent = { kind: 'order sent to kitchen', payload: { ...order12, paperDueAt: '2026-11-18T12:05:30+08:00' }, at: '2026-11-18T12:05:00+08:00', outlet, station: 'u1' };
const received: FixtureEvent = {
  kind: 'kds ticket received',
  payload: { ticketId: ORDER_12, kiosk: 'u1', order: order12, receivedAt: '2026-11-18T12:05:01+08:00', restored: false, deadline: '2026-11-18T12:20:00+08:00', units: [], priority: null },
  at: '2026-11-18T12:05:01+08:00',
  outlet,
  station: 'kds-1',
};
const ready: FixtureEvent = { kind: 'kds ticket ready', payload: { ticketId: ORDER_12, readyAt: '2026-11-18T12:09:00+08:00', first: true, alreadyServed: false, readyOn: 'kds-1' }, at: '2026-11-18T12:09:00+08:00', outlet, station: 'kds-1' };

const kiosk = { stationId: StationId.parse('u1'), kind: 'unattended', outletId } as unknown as StationContext;
const resend = (events: readonly FixtureEvent[]) =>
  given(feature, groupId).events(events).when({ kind: 'send order to kitchen', body: order12 }, { actor: { kind: 'device', stationId: 'u1' }, at: '2026-11-18T12:10:00+08:00', stationContext: kiosk }).decision;

describe('send order to kitchen', () => {
  it('is accepted the first time', () => {
    expect(resend([]).outcome).toBe('accepted');
  });

  it('refuses a re-send the KDS has not taken yet, has taken, or has made ready', () => {
    expect(resend([sent])).toEqual({ outcome: 'refused', refusal: 'order already sent' });
    expect(resend([sent, received])).toEqual({ outcome: 'refused', refusal: 'order already sent' });
    expect(resend([sent, received, ready])).toEqual({ outcome: 'refused', refusal: 'order already sent' });
  });

  it("still refuses a re-send after another KDS's answer dated on an earlier business day arrives late", () => {
    const ORDER_11 = '0192a1b2-0000-7000-8000-00000000a011';
    const order11 = { ...order12, orderId: ORDER_11, callNumber: 11, receiptNumber: 40, placedAt: '2026-11-17T23:55:00+08:00' };
    const yesterday = { outletId, businessDay: { ...outlet.businessDay, date: '2026-11-17' } };
    const takenByKds2: FixtureEvent = { ...received, station: 'kds-2' };
    const lateFromKds1: FixtureEvent = {
      kind: 'kds ticket received',
      payload: { ticketId: ORDER_11, kiosk: 'u1', order: order11, receivedAt: '2026-11-17T23:55:01+08:00', restored: false, deadline: '2026-11-18T00:10:00+08:00', units: [], priority: null },
      at: '2026-11-17T23:55:01+08:00',
      outlet: yesterday,
      station: 'kds-1',
    };
    expect(resend([sent, takenByKds2, lateFromKds1])).toEqual({ outcome: 'refused', refusal: 'order already sent' });
  });
});

describe('where the kitchen views fold', () => {
  const stream = fixtureStream(feature, groupId, [sent, received, ready]);

  it("folds the board on a KDS only, never on the kiosk that sent the order", () => {
    expect([...rebuild(kdsBoard, stream, { station: StationId.parse('kds-1'), kind: 'kds' }).keys()]).toEqual(['kds-1']);
    expect(rebuild(kdsBoard, stream, { station: StationId.parse('u1'), kind: 'unattended' }).size).toBe(0);
  });

  it("folds the kitchen path on the kiosk only, never on a KDS", () => {
    expect([...rebuild(kitchenPath, stream, { station: StationId.parse('u1'), kind: 'unattended' }).keys()]).toEqual(['u1']);
    expect(rebuild(kitchenPath, stream, { station: StationId.parse('kds-1'), kind: 'kds' }).size).toBe(0);
  });
});
