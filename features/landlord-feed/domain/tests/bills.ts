import { rebuild, type StoredEvent } from '@makan/contracts';
import { fixtureStream, type FixtureEvent } from '@makan/contracts/testing';
import { BillIssued, PaymentConfirmed, feature as billAndReceipt } from '../../../bill-and-receipt/domain/index.ts';
import { feature, landlordDays, type DayFigures } from '../index.ts';

/**
 * Fabricated kiosk bills, as bill-and-receipt writes them (a `payment
 * confirmed` and its `bill issued` in one append): what the cloud will hold
 * once the kiosk upload stack lands, for proving the fold, the split, the
 * selection and the format on bills now.
 */
const GROUP = '0192a1b2-0000-7000-8000-000000000001';
const OUTLET = '0192a1b2-0000-7000-8000-0000000000c1';
const KIOSK = 'u1';

/** Who paid: a card by scheme, a wallet by the name its answer gave, or cashback alone. */
export type Payer = { readonly card: 'visa' | 'mastercard' | 'amex' | 'mydebit' | 'unknown' } | { readonly wallet: string } | 'cashback';

export interface FabricatedBill {
  /** The bill's event time, with its offset. */
  readonly at: string;
  readonly payer: Payer;
  /** sen: net sales (after discounts, before tax), tax, service charge, discounts. */
  readonly netSales: number;
  readonly tax?: number;
  readonly serviceCharge?: number;
  readonly discounts?: number;
  /** sen of the collected amount cashback paid, the rail the rest. */
  readonly cashback?: number;
  readonly station?: string;
  readonly businessDay?: { readonly date: string; readonly reportingHour: number };
}

/** The cash rounding to the nearest 5 sen. */
const roundingOf = (total: number): number => {
  const remainder = total % 5;
  return remainder <= 2 ? -remainder : 5 - remainder;
};

let next = 0;
const id = (n: number): string => `0192a1b2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

/** The events of one bill: its `payment confirmed` (unless cashback paid all of it) and its `bill issued`. */
function billEvents(bill: FabricatedBill): FixtureEvent[] {
  next += 1;
  const attemptId = id(0x100000 + next);
  const draftId = id(0x200000 + next);
  const billId = id(0x300000 + next);
  const tax = bill.tax ?? 0;
  const serviceCharge = bill.serviceCharge ?? 0;
  const totalSales = bill.netSales + tax + serviceCharge;
  const rounding = roundingOf(totalSales);
  const collected = totalSales + rounding;
  const cashback = bill.payer === 'cashback' ? collected : (bill.cashback ?? 0);
  const railAmount = collected - cashback;
  const day = bill.businessDay ?? { date: bill.at.slice(0, 10), reportingHour: 0 };
  const outlet = { outletId: OUTLET, businessDay: { date: day.date, timezone: 'Asia/Kuala_Lumpur', reportingHour: day.reportingHour } };
  const station = bill.station ?? KIOSK;
  const payer = bill.payer === 'cashback' ? null : 'card' in bill.payer ? { kind: 'card', scheme: bill.payer.card, schemeName: bill.payer.card.toUpperCase(), last4: '0004' } : { kind: 'wallet', walletName: bill.payer.wallet, walletReference: 'EPA000980020' };
  const paidBy = bill.payer !== 'cashback' && 'wallet' in bill.payer ? 'wallet' : 'card';
  const events: FixtureEvent[] = [];
  if (payer !== null && railAmount > 0) {
    const approval = { terminalId: null, merchantId: null, batch: null, terminalInvoice: '000004', trace: '000006', approvalCode: paidBy === 'card' ? '770926' : null, payer, requested: railAmount, gross: railAmount, net: 0, responseCode: '00', frameHash: 'a'.repeat(64) };
    events.push({ kind: PaymentConfirmed.kind, payload: { attemptId, draftId, rail: paidBy === 'card' ? 'card' : 'qr', amount: { requested: railAmount, captured: railAmount }, approval, heard: 'in time' }, at: bill.at, outlet, station, commandId: billId });
  }
  events.push({
    kind: BillIssued.kind,
    payload: {
      billId,
      draftId,
      receipt: { number: `A-${day.date.replaceAll('-', '')}-${String(next % 10_000).padStart(4, '0')}`, stationId: station, businessDate: day.date, counter: next },
      service: { buzzer: 1, clips: [], dining: 'dine in' },
      lines: [],
      discounts: [],
      totals: { menuAmount: bill.netSales + (bill.discounts ?? 0), discounts: bill.discounts ?? 0, netSales: bill.netSales, tax, totalSales, rounding, collected },
      tenders: { cashback: cashback > 0 ? { amount: cashback, holdId: id(0x400000 + next) } : null, rail: railAmount > 0 ? { attemptId, paidBy, amount: railAmount } : null },
      steps: { startedAt: bill.at, paymentStartedAt: bill.at, paymentConfirmedAt: bill.at },
    },
    at: bill.at,
    outlet,
    station,
    commandId: billId,
  });
  return events;
}

/** The stored events of these bills, in order, as the cloud's log would hold them. */
export function storedBills(bills: readonly FabricatedBill[]): readonly StoredEvent[] {
  return fixtureStream(feature, GROUP, bills.flatMap(billEvents), billAndReceipt);
}

/** The landlord-days row these bills fold to: one outlet's one business day. */
export function dayOf(bills: readonly FabricatedBill[]): DayFigures {
  const days = [...rebuild(landlordDays, storedBills(bills)).values()];
  if (days.length !== 1 || days[0] === undefined) throw new Error(`the bills fold to ${String(days.length)} days, not one`);
  return days[0];
}
