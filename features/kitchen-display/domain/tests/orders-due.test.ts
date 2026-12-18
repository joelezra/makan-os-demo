import { describe, expect, it } from 'vitest';
import { StationId, rebuild, type StationContext } from '@makan/contracts';
import { fixtureStream, type FixtureEvent } from '@makan/contracts/testing';
import { MOST_GRAMS } from '../../../bill-and-receipt/domain/values.ts';
import { BillIssued, BowlAdded, BowlRemoved, DraftEnded, LineAdded, LineQuantityChanged, LineRemoved, feature as billAndReceipt } from '../../../bill-and-receipt/domain/index.ts';
import { ListingSet, feature as menu } from '../../../menu-catalogue/domain/index.ts';
import { feature } from '../index.ts';
import { SendOrderToKitchen } from '../commands.ts';
import { ordersDue } from '../orders-due.ts';
import { sendPaidOrders } from '../reactions.ts';

/**
 * The kiosk's paid orders it owes the kitchen (K1): each ticket is made from
 * the kiosk's own order as it was built and the bill that paid it. Add-ons
 * ride on the last bowl added before them (awaiting Joel's confirmation).
 */
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const outlet = { outletId: '0192a1b2-0000-7000-8000-0000000de301', businessDay: { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } };
const DRAFT = '0192a1b2-0000-7000-8000-00000000d001';
const BILL = '0192a1b2-0000-7000-8000-00000000f001';
const SOUP = '0192a1b2-0000-7000-8000-00000000b001';
const DRY = '0192a1b2-0000-7000-8000-00000000b002';
const SPICE = '0192a1b2-0000-7000-8000-00000000b011';
const RICE = '0192a1b2-0000-7000-8000-00000000b021';
const FISH_BALL = '0192a1b2-0000-7000-8000-00000000b022';
const TEA = '0192a1b2-0000-7000-8000-00000000b031';
const BOWL_1 = '0192a1b2-0000-7000-8000-00000000c001';
const BOWL_2 = '0192a1b2-0000-7000-8000-00000000c002';
const BOWL_3 = '0192a1b2-0000-7000-8000-00000000c003';

const at = (time: string) => `2026-11-18T${time}+08:00`;
const onU1 = (kind: string, payload: object, time = '12:00:00'): FixtureEvent => ({ kind, payload: { draftId: DRAFT, subtotal: 0, ...payload }, at: at(time), outlet, station: 'u1' });
const item = (itemId: string, section: 'add-on' | 'drink'): FixtureEvent => ({ kind: ListingSet.kind, payload: { itemId, listingId: itemId, position: 1, price: { section, unitPrice: 150 }, orderSources: ['unattended', 'cashier'], optionGroups: [] } });
const bowl = (bowlId: string, soup: string, spice: string | null, netGrams: number) =>
  onU1(BowlAdded.kind, { bowlId, base: { itemId: soup, name: 'Soup', senPer100g: 700, fixedAmount: 0 }, spice: spice === null ? null : { itemId: spice, name: 'Medium' }, choices: [], netGrams, minimumGrams: 200, menuAmount: 3000 });
const line = (kind: typeof LineAdded.kind | typeof LineQuantityChanged.kind, itemId: string, count: number) => onU1(kind, { itemId, name: 'Item', count, unitPrice: 150, menuAmount: 150 * count });
const totals = { menuAmount: 3000, discounts: 0, netSales: 3000, tax: 0, totalSales: 3000, rounding: 0, collected: 3000 };
const billIssued = (clips: readonly number[]) =>
  onU1(
    BillIssued.kind,
    {
      billId: BILL,
      receipt: { number: 'U1-20261118-0007', stationId: 'u1', businessDate: '2026-11-18', counter: 7 },
      service: { buzzer: 12, clips, dining: 'takeaway' },
      lines: [],
      discounts: [],
      totals,
      tenders: { cashback: null, rail: { attemptId: '0192a1b2-0000-7000-8000-00000000a001', paidBy: 'card', amount: 3000 } },
      steps: { startedAt: at('12:00:00'), paymentStartedAt: at('12:04:50'), paymentConfirmedAt: at('12:05:00') },
    },
    '12:05:00',
  );

const menuItems = [item(RICE, 'add-on'), item(FISH_BALL, 'add-on'), item(TEA, 'drink')];
const rowOf = (events: readonly FixtureEvent[], station = 'u1', kind: 'unattended' | 'kds' = 'unattended') =>
  rebuild(ordersDue, fixtureStream(feature, groupId, [...menuItems, ...events], billAndReceipt, menu), { station: StationId.parse(station), kind }).get(station);
const due = (events: readonly FixtureEvent[], station = 'u1', kind: 'unattended' | 'kds' = 'unattended') => rowOf(events, station, kind)?.due.map((owed) => owed.order);

describe('orders due', () => {
  it('makes the ticket from the bill: buzzer, dining, payment time, receipt counter, each bowl on its clip in the order added, then snacks, then drinks', () => {
    const tickets = due([bowl(BOWL_1, SOUP, SPICE, 455), line(LineAdded.kind, RICE, 2), line(LineAdded.kind, TEA, 1), bowl(BOWL_2, DRY, null, 310), billIssued([31, 32])]);
    expect(tickets).toEqual([
      {
        orderId: BILL,
        callNumber: 12,
        dining: 'takeaway',
        placedAt: at('12:05:00'),
        receiptNumber: 7,
        bowls: [
          { position: 1, clip: 31, grams: 455, soup: SOUP, spice: SPICE, addOns: [], remarks: [] },
          { position: 2, clip: 32, grams: 310, soup: DRY, spice: null, addOns: [], remarks: [] },
        ],
        snacks: [{ position: 1, item: RICE, count: 2 }],
        drinks: [{ position: 1, item: TEA, count: 1 }],
      },
    ]);
  });

  it('puts every line that is not a drink on the order as a snack, never on a bowl, wherever it was added and whichever bowl was removed (K36)', () => {
    const [ticket] =
      due([
        line(LineAdded.kind, RICE, 1),
        bowl(BOWL_1, SOUP, SPICE, 400),
        bowl(BOWL_2, DRY, null, 300),
        line(LineAdded.kind, FISH_BALL, 3),
        bowl(BOWL_3, SOUP, null, 350),
        onU1(BowlRemoved.kind, { bowlId: BOWL_1 }),
        billIssued([33, 34]),
      ]) ?? [];
    expect(ticket?.bowls.map((b) => ({ clip: b.clip, soup: b.soup, addOns: b.addOns }))).toEqual([
      { clip: 33, soup: DRY, addOns: [] },
      { clip: 34, soup: SOUP, addOns: [] },
    ]);
    expect(ticket?.snacks).toEqual([
      { position: 1, item: RICE, count: 1 },
      { position: 2, item: FISH_BALL, count: 3 },
    ]);
  });

  it('keeps a line at its count now, and leaves out a removed line', () => {
    const [ticket] = due([bowl(BOWL_1, SOUP, SPICE, 400), line(LineAdded.kind, RICE, 1), line(LineAdded.kind, TEA, 1), line(LineQuantityChanged.kind, RICE, 3), onU1(LineRemoved.kind, { itemId: TEA }), billIssued([31])]) ?? [];
    expect(ticket?.snacks).toEqual([{ position: 1, item: RICE, count: 3 }]);
    expect(ticket?.drinks).toEqual([]);
  });

  it('owes the order until the kiosk records it sent', () => {
    const paid = [bowl(BOWL_1, SOUP, SPICE, 400), billIssued([31])];
    expect(due(paid)).toHaveLength(1);
    const sent: FixtureEvent = { kind: 'order sent to kitchen', payload: { ...due(paid)?.[0], paperDueAt: at('12:05:30') }, at: at('12:05:01'), outlet, station: 'u1' };
    expect(due([...paid, sent])).toEqual([]);
  });

  it('owes nothing for an order that ended with no bill', () => {
    expect(due([bowl(BOWL_1, SOUP, SPICE, 400), onU1(DraftEnded.kind, { reason: 'started over' })])).toEqual([]);
  });

  it('makes a ticket the kitchen takes for the heaviest bowl billing prices', () => {
    const [ticket] = due([bowl(BOWL_1, SOUP, SPICE, MOST_GRAMS), billIssued([31])]) ?? [];
    expect(ticket?.bowls[0]?.grams).toBe(MOST_GRAMS);
    expect(SendOrderToKitchen.schema.safeParse(ticket).success).toBe(true);
  });

  it('folds on a kiosk only, never on a KDS', () => {
    expect(due([bowl(BOWL_1, SOUP, SPICE, 400), billIssued([31])], 'kds-1', 'kds')).toBeUndefined();
  });
});

describe('send paid orders', () => {
  const paid = [bowl(BOWL_1, SOUP, SPICE, 400), billIssued([31])];
  const day = (date: string) => ({ date, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 });
  const kiosk = { stationId: StationId.parse('u1'), kind: 'unattended', outletId: outlet.outletId, businessDay: day('2026-11-18') } as unknown as StationContext;
  const owed = (events: readonly FixtureEvent[], context: StationContext = kiosk) => sendPaidOrders.owed(rowOf(events), context, at('12:05:02') as never);

  it('sends each paid order of the open day once, keyed by the order, with its ticket', () => {
    expect(owed(paid)).toEqual([{ kind: 'send order to kitchen', body: due(paid)?.[0], key: BILL }]);
  });

  it('sends nothing on a second round once the kiosk records the order sent', () => {
    const sent: FixtureEvent = { kind: 'order sent to kitchen', payload: { ...due(paid)?.[0], paperDueAt: at('12:05:30') }, at: at('12:05:01'), outlet, station: 'u1' };
    expect(owed([...paid, sent])).toEqual([]);
  });

  it('never sends a sale of an earlier business day the kiosk still keeps', () => {
    expect(owed(paid, { ...kiosk, businessDay: day('2026-11-19') })).toEqual([]);
  });

  it('sends nothing before the kiosk opens a day, and nothing from a station that is not a kiosk', () => {
    expect(owed(paid, { ...kiosk, businessDay: null })).toEqual([]);
    expect(owed(paid, { ...kiosk, kind: 'kds' })).toEqual([]);
  });
});
