import { sen, type Sen } from '@makan/contracts/client';
import { allocate } from './arithmetic.values.ts';
import type { BillMoney } from './bill.values.ts';

/**
 * Slice 6 (fnb-pos docs/spec/money-engine.md rule 13, ADR 0002 rule 9): a refund
 * replays the bill's stored figures, never today's rates. A whole line goes back with
 * its child lines; part of a count line goes back unit by unit, each stored figure
 * split over the units by the one allocation rule and taken first unit first. The bill
 * rounding goes back only on the refund that completes the bill, and no refund returns
 * more than is left of what the bill collected, so every refund of a bill sums to what
 * it collected.
 */

export type RefundPick = readonly ({ readonly lineId: string } | { readonly lineId: string; readonly units: number })[];

interface RefundLine {
  readonly lineId: string;
  readonly units: number;
  readonly discountedValue: Sen;
  readonly serviceChargeShare: Sen;
  readonly tax: Sen;
  readonly total: Sen;
}

export interface RefundMoney {
  readonly lines: readonly RefundLine[];
  /** What the refund adds to its lines: the rest of the bill rounding on the refund that completes the bill, else 0, or negative where the lines pass what is left to return. */
  readonly rounding: Sen;
  readonly total: Sen;
  /** Pro rata to what each tender paid (Joel, 2026-11-06); the refund that completes the bill settles each exactly. */
  readonly tenders: { readonly due: Sen; readonly cashback: Sen };
}

export type RefundRefusal = { readonly refused: 'unknown line' | 'already refunded' | 'part of a weighed line'; readonly lineId: string };

const sum = (amounts: readonly number[]): Sen => sen(amounts.reduce((a, b) => a + b, 0));

export function refund(bill: BillMoney, already: readonly RefundMoney[], pick: RefundPick): RefundMoney | RefundRefusal {
  if (pick.length === 0) throw new RangeError('a refund picks at least one line');
  const done = new Map<string, number>();
  for (const earlier of already) for (const line of earlier.lines) done.set(line.lineId, (done.get(line.lineId) ?? 0) + line.units);

  // Each picked line, with a whole line's children, and how many of its units go back now.
  const taking = new Map<string, number>();
  const pickedWhole = new Set(pick.filter((picked) => !('units' in picked)).map((picked) => picked.lineId));
  const covered = new Set<string>();
  for (const picked of pick) {
    const line = bill.lines.find((l) => l.lineId === picked.lineId);
    if (line === undefined) return { refused: 'unknown line', lineId: picked.lineId };
    if (line.parentLineId !== null && pickedWhole.has(line.parentLineId)) {
      if (covered.has(line.lineId)) throw new RangeError(`line '${line.lineId}' is picked twice`);
      covered.add(line.lineId);
      continue;
    }
    const left = line.units - (done.get(line.lineId) ?? 0);
    const whole = !('units' in picked);
    if (!whole && line.weighedAmount !== null) return { refused: 'part of a weighed line', lineId: line.lineId };
    const units = whole ? left : picked.units;
    if (!Number.isSafeInteger(units) || units < (whole ? 0 : 1)) throw new RangeError(`units to refund must be a positive whole number: ${String(units)}`);
    if (units === 0 || units > left) return { refused: 'already refunded', lineId: line.lineId };
    const family = whole ? [line, ...bill.lines.filter((child) => child.parentLineId === line.lineId)] : [line];
    for (const member of family) {
      if (taking.has(member.lineId)) throw new RangeError(`line '${member.lineId}' is picked twice`);
      const memberLeft = member.units - (done.get(member.lineId) ?? 0);
      if (member !== line && memberLeft === 0) continue;
      taking.set(member.lineId, member === line ? units : memberLeft);
    }
  }

  const inclusive = bill.display === 'inclusive';
  const lines: RefundLine[] = bill.lines.flatMap((line) => {
    const units = taking.get(line.lineId);
    if (units === undefined) return [];
    const from = done.get(line.lineId) ?? 0;
    const part = (amount: Sen): Sen => sum(allocate(amount, Array.from({ length: line.units }, () => sen(1))).slice(from, from + units));
    const discountedValue = part(line.discountedValue);
    const serviceChargeShare = part(line.serviceChargeShare);
    const tax = part(line.tax);
    // Inclusive amounts already hold their tax.
    return [{ lineId: line.lineId, units, discountedValue, serviceChargeShare, tax, total: sen(discountedValue + serviceChargeShare + (inclusive ? 0 : tax)) }];
  });

  const completes = bill.lines.every((line) => (done.get(line.lineId) ?? 0) + (taking.get(line.lineId) ?? 0) === line.units);
  const lineSum = sum(lines.map((l) => l.total));
  // Rule 13 refinement for negative rounding (Joel, 2026-11-06): a refund never returns more than is left of
  // what the bill collected, and the one that completes the bill returns exactly what is left.
  const earlier = sum(already.map((r) => r.total));
  const left = bill.totals.collected - earlier;
  const total = sen(completes ? left : Math.min(lineSum, left));
  const rounding = sen(total - lineSum);

  // The running refunded total is split pro rata, so each tender's running share only rises and stays within what it paid.
  const paidBack = { due: sum(already.map((r) => r.tenders.due)), cashback: sum(already.map((r) => r.tenders.cashback)) };
  const dueLeft = bill.tenders.due - paidBack.due;
  const cashbackLeft = bill.tenders.cashback - paidBack.cashback;
  const [dueAll = sen(0)] = allocate(sen(earlier + total), [bill.tenders.due, bill.tenders.cashback]);
  const due = sen(completes ? dueLeft : Math.min(Math.max(dueAll - paidBack.due, 0, total - cashbackLeft), total, dueLeft));
  return { lines, rounding, total, tenders: { due, cashback: sen(total - due) } };
}
