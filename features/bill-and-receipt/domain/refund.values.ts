import { foldKey } from '@makan/contracts/client';

/**
 * The refund reasons a group picks from until its owner sets its own list in
 * the command center (J02: the code keeps the default and the bounds, the
 * business keeps the list). This module is zod-free (R20): the refunds page
 * reads it too.
 */
export const DEFAULT_REFUND_REASONS = ['Wrong order served', 'Food quality', 'Item not available', 'Long wait', 'Charged twice', 'Other'] as const;

/** How long the refund reason list may be, and how long one reason. */
export const REFUND_REASON_BOUNDS = { least: 1, most: 12, mostChars: 40 } as const;

/** No control or format character in a reason: it is shown on a page and printed as typed. */
export const PLAIN_REASON = /^[^\p{Cc}\p{Cf}]*$/u;

/** Whether two reasons are the same one, case and spacing aside. */
export const sameReason = (one: string, other: string): boolean => foldKey(one.trim().replace(/\s+/g, ' ')) === foldKey(other.trim().replace(/\s+/g, ' '));

/** A line of a bill as a refund reads it: how much of it the bill sold (grams of a weighed bowl, the count of an add-on or drink), what it cost the diner, and how much of both earlier refunds took. */
export interface RefundableLine<Id extends string = string> {
  readonly lineId: Id;
  readonly kind: 'weighed' | 'count';
  readonly quantity: number;
  readonly value: number;
  readonly refundedQuantity: number;
  readonly refundedAmount: number;
}

/** A bill as a refund reads it: what it collected, what its refunds paid back so far, and its lines. */
export interface RefundableBill<Id extends string = string> {
  readonly collected: number;
  readonly refunded: number;
  readonly lines: readonly RefundableLine<Id>[];
}

/** A line a manager picks to refund, and how much of it: all its grams for a weighed bowl, a count for an add-on or drink. */
export interface LinePicked<Id extends string = string> {
  readonly lineId: Id;
  readonly quantity: number;
}

type RefundFault = 'unknown line' | 'line named twice' | 'line already refunded' | 'part of a weighed bowl' | 'more than the line holds';

/** A refund replayed from its bill: each line's share at the bill's figures, and what goes back in all. */
export type RefundReplay<Id extends string = string> =
  | { readonly fault: null; readonly lines: readonly { readonly lineId: Id; readonly quantity: number; readonly amount: number }[]; readonly amount: number }
  | { readonly fault: RefundFault; readonly lineId: Id };

/**
 * What a refund of `picked` pays back, replayed from the bill's own figures,
 * so nobody types an amount. A weighed bowl goes back whole or not at all; an
 * add-on or drink by its count, its share rounded down, and the last of a line
 * takes what is left of it. The refund that takes the bill's last line pays
 * back all that is left of what the bill collected, its rounding included;
 * no refund pays back more than is left, so a bill's refunds never add up to
 * more than it collected.
 */
export function replayRefund<Id extends string>(bill: RefundableBill<Id>, picked: readonly LinePicked<Id>[]): RefundReplay<Id> {
  const lines: { lineId: Id; quantity: number; amount: number }[] = [];
  for (const pick of picked) {
    const fault = (why: RefundFault): RefundReplay<Id> => ({ fault: why, lineId: pick.lineId });
    if (lines.some((line) => line.lineId === pick.lineId)) return fault('line named twice');
    const line = bill.lines.find((held) => held.lineId === pick.lineId);
    if (line === undefined) return fault('unknown line');
    const left = line.quantity - line.refundedQuantity;
    if (left <= 0) return fault('line already refunded');
    if (line.kind === 'weighed' && pick.quantity !== line.quantity) return fault('part of a weighed bowl');
    if (pick.quantity > left) return fault('more than the line holds');
    const amount = pick.quantity === left ? line.value - line.refundedAmount : Math.floor((line.value * pick.quantity) / line.quantity);
    lines.push({ lineId: pick.lineId, quantity: pick.quantity, amount });
  }
  const leftOfBill = Math.max(0, bill.collected - bill.refunded);
  const lastLines = bill.lines.every((line) => line.refundedQuantity >= line.quantity || lines.some((taken) => taken.lineId === line.lineId && taken.quantity === line.quantity - line.refundedQuantity));
  const share = lines.reduce((sum, line) => sum + line.amount, 0);
  return { fault: null, lines, amount: lastLines ? leftOfBill : Math.min(share, leftOfBill) };
}
