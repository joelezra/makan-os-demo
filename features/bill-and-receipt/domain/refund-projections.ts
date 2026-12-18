import { z } from 'zod';
import { BillId, GROUP_ROW, Instant, OutletId, RecordId, StaffId, defineProjection } from '@makan/contracts';
import { ItemName, SenAmount } from '../../menu-catalogue/domain/index.ts';
import { RefundMadeAt, RefundReason, RefundReasonsSet, RefundRecorded, RefundedLine } from './refund.ts';
import { ReceiptNumber } from './tender-commands.ts';
import { BillIssued } from './tender-events.ts';

const Refund = z.object({ refundId: RecordId, amount: SenAmount, lines: z.array(RefundedLine), reason: RefundReason, madeAt: RefundMadeAt, manager: StaffId.nullable(), at: Instant });

const BillLineRefunds = z.object({
  lineId: RecordId,
  name: ItemName,
  kind: z.enum(['weighed', 'count']),
  quantity: z.number().int().min(0),
  value: SenAmount,
  refundedQuantity: z.number().int().min(0),
  refundedAmount: SenAmount,
});

/**
 * Each bill as the cloud holds it for refunds: what it collected, its lines,
 * its refunds in order and their sum. `record refund` reads it to replay a
 * refund from the bill's figures and keep the sum at or under `collected`; a
 * bill its kiosk has not uploaded yet has no row. Newest bill first. An
 * operations manager reads every bill, an outlet manager the bills of their
 * outlets only (staff-roles R7).
 */
export const billRefunds = defineProjection({
  name: 'bill-refunds',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': { outletField: 'outletId' } },
  trading: 'all',
  order: 'descending',
  intent: 'Each bill with what it collected, its lines and how much of each was refunded, and the refunds recorded against it, in order, with who recorded each and why.',
  consumes: [BillIssued, RefundRecorded],
  row: z.object({ billId: BillId, outletId: OutletId, receiptNumber: ReceiptNumber, issuedAt: Instant.nullable(), collected: SenAmount, refunded: SenAmount, lines: z.array(BillLineRefunds), refunds: z.array(Refund) }),
  query: z.object({ outletId: OutletId.optional(), receiptNumber: ReceiptNumber.optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  keyOf: (event) => event.payload.billId,
  apply: (current, event) => {
    if (event.kind === 'bill issued') {
      if (current !== undefined) return current;
      const lines = event.payload.lines.map((line) => ({
        lineId: line.lineId,
        name: line.name,
        kind: line.quantity.kind,
        quantity: line.quantity.kind === 'weighed' ? line.quantity.netGrams : line.quantity.count,
        value: line.discountedValue + line.tax,
        refundedQuantity: 0,
        refundedAmount: 0,
      }));
      return { billId: event.payload.billId, outletId: event.outletId, receiptNumber: event.payload.receipt.number, issuedAt: event.eventTime, collected: event.payload.totals.collected, refunded: 0, lines, refunds: [] };
    }
    const { refundId, amount, lines, reason, madeAt } = event.payload;
    const manager = event.actor.kind === 'staff' ? event.actor.staffId : null;
    const bill = current ?? { billId: event.payload.billId, outletId: event.outletId, receiptNumber: event.payload.receiptNumber, issuedAt: null, collected: event.payload.collected, refunded: 0, lines: [], refunds: [] };
    const taken = (lineId: string) => lines.find((line) => line.lineId === lineId);
    return {
      ...bill,
      refunded: bill.refunded + amount,
      lines: bill.lines.map((line) => {
        const took = taken(line.lineId);
        return took === undefined ? line : { ...line, refundedQuantity: line.refundedQuantity + took.quantity, refundedAmount: line.refundedAmount + took.amount };
      }),
      refunds: [...bill.refunds, { refundId, amount, lines, reason, madeAt, manager, at: event.eventTime }],
    };
  },
});

/** The group's refund reason list as the owner last set it, which every manager picks a refund's reason from; no row until then, when the default list holds (refund.values.ts DEFAULT_REFUND_REASONS). */
export const refundReasons = defineProjection({
  name: 'refund-reasons',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': 'all' },
  intent: "The group's refund reason list, as the owner last set it.",
  consumes: [RefundReasonsSet],
  row: z.object({ reasons: z.array(RefundReason) }),
  keyOf: () => GROUP_ROW,
  apply: (_current, event) => ({ reasons: event.payload.reasons }),
});

export const refundProjections = [billRefunds, refundReasons] as const;
