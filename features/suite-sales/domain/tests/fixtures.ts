import { storedEvent } from '@makan/contracts/testing';
import { BillIssued, RefundRecorded } from '../../../bill-and-receipt/domain/index.ts';
import { BusinessDayClosed } from '../../../business-day/domain/index.ts';

const stored = (kind: Parameters<typeof storedEvent>[0], payload: object, envelope: Parameters<typeof storedEvent>[2]) => storedEvent(kind, payload, envelope);

const id = (n: number) => `0192a1b2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

const groupId = id(1);
export const outletId = id(2);
export const baseId = id(10);
export const teaId = id(11);
const billA = id(20);
const billB = id(21);
/** Bill A's lines: its bowl weighed, the same bowl's soup fixed amount, and a tea. */
export const bowlA = id(30);
export const fixedA = id(31);
export const teaA = id(32);
const bowlB = id(33);

const outlet = (date: string) => ({ outletId, businessDay: { date, timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } });

const priced = { menuAmount: 0, discountedValue: 0, taxRateBp: 0, tax: 0 };

const bill = (billId: string, counter: number, lines: readonly object[]) => ({
  billId,
  draftId: id(100 + counter),
  receipt: { number: `A-20261118-000${String(counter)}`, stationId: 'u1', businessDate: '2026-11-18', counter },
  service: { buzzer: 12, clips: [], dining: 'dine in' },
  lines,
  discounts: [],
  totals: { menuAmount: 0, discounts: 0, netSales: 0, tax: 0, totalSales: 0, rounding: 0, collected: 0 },
  tenders: { cashback: null, rail: { attemptId: id(200 + counter), paidBy: 'card', amount: 0 } },
  steps: { startedAt: '2026-11-18T12:00:00+08:00', paymentStartedAt: '2026-11-18T12:05:00+08:00', paymentConfirmedAt: '2026-11-18T12:05:10+08:00' },
});

const weighed = (lineId: string, itemId: string, netGrams: number) => ({ lineId, itemId, name: 'Signature mala', quantity: { kind: 'weighed', netGrams, senPer100g: 700 }, ...priced });
const counted = (lineId: string, itemId: string, name: string, count: number, unitPrice: number) => ({ lineId, itemId, name, quantity: { kind: 'count', count, unitPrice }, ...priced });

/** Bill A on 18 Nov: a 486 g bowl of Signature mala with its RM2.00 soup fixed amount, and one iced lemon tea. */
export const issuedA = stored(BillIssued, bill(billA, 1, [weighed(bowlA, baseId, 486), counted(fixedA, baseId, 'Signature mala', 1, 200), counted(teaA, teaId, 'Iced lemon tea', 1, 350)]), { groupId, sequence: 1, eventId: id(301), outlet: outlet('2026-11-18'), station: 'u1' });

/** Bill B on 18 Nov: a 314 g bowl of Signature mala and its fixed amount. */
export const issuedB = stored(BillIssued, bill(billB, 2, [weighed(bowlB, baseId, 314), counted(id(34), baseId, 'Signature mala', 1, 200)]), { groupId, sequence: 2, eventId: id(302), outlet: outlet('2026-11-18'), station: 'u2' });

/** A refund recorded on `date` against bill A's lines. */
export const refunded = (date: string, lines: readonly { readonly lineId: string; readonly quantity: number }[], n = 0) =>
  stored(RefundRecorded, { refundId: id(400 + n), billId: billA, receiptNumber: 'A-20261118-0001', lines: lines.map((line) => ({ ...line, amount: 100 })), amount: 100 * lines.length, reason: 'Wrong order', madeAt: { at: 'terminal', terminalInvoice: '000042' }, collected: 3550, refundedBefore: 0 }, { groupId, sequence: 10 + n, eventId: id(500 + n), outlet: outlet(date) });

/** A station of the outlet closing `date`. */
export const closed = (date: string, station = 'u1', n = 0) =>
  storedEvent(BusinessDayClosed, { businessDay: date, by: 'manager', order: id(600 + n), manager: id(700), reason: 'Done for the night', orderedAt: `${date}T22:00:00+08:00`, orderSequence: 1, effectiveAt: `${date}T22:00:00+08:00` }, { groupId, sequence: 20 + n, eventId: id(800 + n), outlet: outlet(date), station });
