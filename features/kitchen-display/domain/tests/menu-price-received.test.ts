import { describe, expect, it } from 'vitest';
import { StationId, rebuild } from '@makan/contracts';
import { fixtureStream, type FixtureEvent } from '@makan/contracts/testing';
import { BillIssued, BowlAdded, LineAdded, feature as billAndReceipt } from '../../../bill-and-receipt/domain/index.ts';
import { ListingSet, PriceOrTariffChanged, feature as menu } from '../../../menu-catalogue/domain/index.ts';
import { feature } from '../index.ts';
import { ordersDue } from '../orders-due.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const outlet = { outletId: '0192a1b2-0000-7000-8000-0000000de301', businessDay: { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } };
const DRAFT = '0192a1b2-0000-7000-8000-00000000d001';
const BILL = '0192a1b2-0000-7000-8000-00000000f001';
const SOUP = '0192a1b2-0000-7000-8000-00000000b001';
const RICE = '0192a1b2-0000-7000-8000-00000000b021';
const TEA = '0192a1b2-0000-7000-8000-00000000b031';
const BOWL = '0192a1b2-0000-7000-8000-00000000c001';

const at = (time: string) => `2026-11-18T${time}+08:00`;
const onU1 = (kind: string, payload: object, time = '12:00:00'): FixtureEvent => ({ kind, payload: { draftId: DRAFT, subtotal: 0, ...payload }, at: at(time), outlet, station: 'u1' });
const listed = (itemId: string, section: 'add-on' | 'drink', unitPrice: number): FixtureEvent => ({
  kind: ListingSet.kind,
  payload: { itemId, listingId: itemId, position: 1, price: { section, unitPrice }, orderSources: ['unattended', 'cashier'], optionGroups: [] },
});
const repriced = (itemId: string, was: { section: 'add-on' | 'drink'; unitPrice: number }, price: { section: 'add-on' | 'drink'; unitPrice: number }): FixtureEvent => ({ kind: PriceOrTariffChanged.kind, payload: { itemId, price, was } });

const bowl = onU1(BowlAdded.kind, { bowlId: BOWL, base: { itemId: SOUP, name: 'Soup', senPer100g: 700, fixedAmount: 0 }, spice: null, choices: [], netGrams: 400, minimumGrams: 200, menuAmount: 2800 });
const added = (itemId: string) => onU1(LineAdded.kind, { itemId, name: 'Item', count: 1, unitPrice: 180, menuAmount: 180 });
const billIssued = onU1(
  BillIssued.kind,
  {
    billId: BILL,
    receipt: { number: 'U1-20261118-0007', stationId: 'u1', businessDate: '2026-11-18', counter: 7 },
    service: { buzzer: 12, clips: [31], dining: 'takeaway' },
    lines: [],
    discounts: [],
    totals: { menuAmount: 3160, discounts: 0, netSales: 3160, tax: 0, totalSales: 3160, rounding: 0, collected: 3160 },
    tenders: { cashback: null, rail: { attemptId: '0192a1b2-0000-7000-8000-00000000a001', paidBy: 'card', amount: 3160 } },
    steps: { startedAt: at('12:00:00'), paymentStartedAt: at('12:04:50'), paymentConfirmedAt: at('12:05:00') },
  },
  '12:05:00',
);
const paidOrder = [bowl, added(RICE), added(TEA), billIssued];

const rowAt = (events: readonly FixtureEvent[], station: string, kind: 'unattended' | 'kds') => rebuild(ordersDue, fixtureStream(feature, groupId, events, billAndReceipt, menu), { station: StationId.parse(station), kind }).get(station);
const kioskRow = (events: readonly FixtureEvent[]) => rowAt(events, 'u1', 'unattended');
const ticketOf = (events: readonly FixtureEvent[]) => kioskRow(events)?.due[0]?.order;

describe("orders due: the menu's repricing of an item, received at the kiosk", () => {
  it('keeps a repriced drink among the drinks, held once, and prints it under drinks on the ticket', () => {
    const events = [listed(RICE, 'add-on', 150), listed(TEA, 'drink', 150), repriced(TEA, { section: 'drink', unitPrice: 150 }, { section: 'drink', unitPrice: 180 }), ...paidOrder];
    expect(kioskRow(events)?.drinks).toEqual([TEA]);
    expect(ticketOf(events)?.drinks).toEqual([{ position: 1, item: TEA, count: 1 }]);
    expect(ticketOf(events)?.snacks).toEqual([{ position: 1, item: RICE, count: 1 }]);
  });

  it('keeps a repriced add-on a snack, never a drink', () => {
    const events = [listed(RICE, 'add-on', 150), listed(TEA, 'drink', 150), repriced(RICE, { section: 'add-on', unitPrice: 150 }, { section: 'add-on', unitPrice: 180 }), ...paidOrder];
    expect(kioskRow(events)?.drinks).toEqual([TEA]);
    expect(ticketOf(events)?.snacks).toEqual([{ position: 1, item: RICE, count: 1 }]);
    expect(ticketOf(events)?.drinks).toEqual([{ position: 1, item: TEA, count: 1 }]);
  });

  it('folds a repricing on a kiosk only, never on a KDS', () => {
    expect(rowAt([repriced(TEA, { section: 'drink', unitPrice: 150 }, { section: 'drink', unitPrice: 180 })], 'kds-1', 'kds')).toBeUndefined();
    expect(rowAt([repriced(TEA, { section: 'drink', unitPrice: 150 }, { section: 'drink', unitPrice: 180 })], 'u1', 'unattended')?.drinks).toEqual([TEA]);
  });
});
