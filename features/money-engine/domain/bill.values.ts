import { sen, type Sen } from '@makan/contracts/client';
import { allocate, halfUp, whole } from './arithmetic.values.ts';
import { lineAmount, type LineAmount, type LineInput, type LineRefusal } from './line.values.ts';

/**
 * A bill's money, end to end (fnb-pos docs/spec/money-engine.md rules 5 to 12, ADR
 * 0002 rule 3): line menu amounts, discounts, service charge, taxable amount, tax per
 * class allocated back to the lines, totals, one bill rounding, the cashback tender.
 * Every figure is stored where it is first produced, so a refund replays it.
 */

/** Any change to these rules increments it; a stored bill is never re-priced (ADR 0002 rule 10). */
/** 2: an amount off larger than its lines is capped at them, the bill's floor RM 0.00 (rule 5, Joel 2026-11-08). */
export const MONEY_RULES_VERSION = 2;

interface TaxClassInput {
  readonly taxClass: string;
  readonly rateBp: number;
}

export interface BillLineInput extends LineInput {
  readonly taxClass: TaxClassInput;
  /** Whether the outlet's service charge applies to this line. */
  readonly serviceCharge: boolean;
}

export type DiscountInput = { readonly discountId: string } & (
  | {
      readonly scope: 'line';
      readonly lineId: string;
      readonly benefit: { readonly kind: 'amount'; readonly amount: Sen } | { readonly kind: 'free grams'; readonly grams: number } | { readonly kind: 'free item' };
    }
  | {
      readonly scope: 'bill';
      readonly eligibleLineIds: readonly string[];
      readonly benefit: { readonly kind: 'amount'; readonly amount: Sen } | { readonly kind: 'percent'; readonly rateBp: number; readonly cap: Sen | null };
    }
);

export interface BillInput {
  readonly lines: readonly BillLineInput[];
  /** Applied in the order given: line discounts first, then bill discounts. */
  readonly discounts: readonly DiscountInput[];
  /** Rate 0 at Kampong Mala; `outside` the tax base by default (ADR 0002 rule 7). */
  readonly serviceCharge: { readonly rateBp: number; readonly taxBase: 'outside' | 'inside' };
  /** `display` is a per-outlet setting, default exclusive (Joel, 2026-11-06). */
  readonly tax: { readonly registered: boolean; readonly display: 'exclusive' | 'inclusive' };
  readonly rounding: 'nearest 5 sen';
  /** Cashback spent on this bill, a tender after tax and rounding; 0 when none. */
  readonly cashback: Sen;
}

interface BillLine extends LineAmount {
  readonly parentLineId: string | null;
  /** How many units the line sold: its count, or 1 for a weighed line, which refunds whole. */
  readonly units: number;
  readonly discountShares: readonly { readonly discountId: string; readonly amount: Sen }[];
  readonly discountedValue: Sen;
  readonly serviceChargeShare: Sen;
  readonly taxClass: string;
  readonly taxRateBp: number;
  readonly taxableAmount: Sen;
  readonly tax: Sen;
}

interface BillDiscount {
  readonly discountId: string;
  /** What the benefit is worth before any cap. */
  readonly faceValue: Sen;
  /** What was given. */
  readonly amount: Sen;
  /** `faceValue - amount` is the unused part when capped at a line or at the lines: never kept or paid out. */
  readonly capped: 'no' | 'at line' | 'at lines' | 'at benefit cap';
}

export interface BillMoney {
  readonly version: typeof MONEY_RULES_VERSION;
  /** As the outlet's setting stood: inclusive amounts hold their tax, and net sales are net of it. */
  readonly display: 'exclusive' | 'inclusive';
  readonly lines: readonly BillLine[];
  readonly discounts: readonly BillDiscount[];
  readonly serviceCharge: Sen;
  readonly taxClasses: readonly { readonly taxClass: string; readonly rateBp: number; readonly taxableBase: Sen; readonly tax: Sen }[];
  readonly totals: {
    readonly menuAmount: Sen;
    readonly discounts: Sen;
    readonly netSales: Sen;
    readonly serviceCharge: Sen;
    readonly tax: Sen;
    readonly totalSales: Sen;
    readonly rounding: Sen;
    readonly collected: Sen;
  };
  /** `due` is what the card or QR pays: the exact remainder after cashback. */
  readonly tenders: { readonly cashback: Sen; readonly due: Sen };
}

export type BillRefusal =
  | LineRefusal
  | { readonly refused: 'duplicate line' | 'unknown line'; readonly lineId: string }
  | { readonly refused: 'no eligible lines'; readonly discountId: string }
  | { readonly refused: 'free grams on a line that is not weighed'; readonly discountId: string; readonly lineId: string }
  | { readonly refused: 'cashback exceeds the bill' | 'inclusive display with a service charge' };

const sum = (amounts: readonly number[]): Sen => sen(amounts.reduce((a, b) => a + b, 0));

/** Rule 11: to the nearest 5 sen, half-up: a remainder of 1 or 2 rounds down, 3 or 4 up. */
function roundingOf(totalSales: Sen): Sen {
  const remainder = totalSales % 5;
  if (remainder === 0) return sen(0);
  return sen(remainder <= 2 ? -remainder : 5 - remainder);
}

export function priceBill(input: BillInput): BillMoney | BillRefusal {
  const ids = new Set<string>();
  for (const line of input.lines) {
    if (ids.has(line.lineId)) return { refused: 'duplicate line', lineId: line.lineId };
    ids.add(line.lineId);
  }
  for (const line of input.lines) if (line.parentLineId !== null && !ids.has(line.parentLineId)) return { refused: 'unknown line', lineId: line.parentLineId };
  const inclusive = input.tax.display === 'inclusive';
  if (inclusive && input.serviceCharge.rateBp !== 0) return { refused: 'inclusive display with a service charge' };
  whole(input.cashback, 'cashback');

  const amounts: LineAmount[] = [];
  for (const line of input.lines) {
    const amount = lineAmount(line);
    if ('refused' in amount) return amount;
    amounts.push(amount);
  }

  const discounting = applyDiscounts(input, amounts);
  if ('refused' in discounting) return discounting;
  const { discounted, shares, discounts } = discounting;

  // Rule 6: the charge on the discounted values of the lines it applies to, apportioned to them.
  const charged = input.lines.map((line, index) => (line.serviceCharge ? (discounted[index] ?? sen(0)) : sen(0)));
  const serviceCharge = halfUp(sum(charged) * whole(input.serviceCharge.rateBp, 'a service charge rate'), 10_000);
  const chargeShares = allocate(serviceCharge, charged);

  // Rule 7: a line's tax base is its discounted value, with its charge share only inside the base.
  const base = discounted.map((value, index) => sen(value + (input.serviceCharge.taxBase === 'inside' ? (chargeShares[index] ?? 0) : 0)));
  const lineTax: Sen[] = input.lines.map(() => sen(0));
  const taxClasses: { taxClass: string; rateBp: number; taxableBase: Sen; tax: Sen }[] = [];
  if (input.tax.registered) {
    for (const line of input.lines) {
      const known = taxClasses.find((c) => c.taxClass === line.taxClass.taxClass);
      if (known === undefined) taxClasses.push({ taxClass: line.taxClass.taxClass, rateBp: line.taxClass.rateBp, taxableBase: sen(0), tax: sen(0) });
      else if (known.rateBp !== line.taxClass.rateBp) throw new RangeError(`tax class '${known.taxClass}' carries two rates on one bill`);
    }
    for (const taxClass of taxClasses) {
      const members = input.lines.flatMap((line, index) => (line.taxClass.taxClass === taxClass.taxClass ? [index] : []));
      const classBase = sum(members.map((index) => base[index] ?? 0));
      // Rule 8 exclusive, rule 9 inclusive (the tax taken out of the displayed amount).
      taxClass.tax = inclusive ? halfUp(classBase * taxClass.rateBp, 10_000 + taxClass.rateBp) : halfUp(classBase * taxClass.rateBp, 10_000);
      taxClass.taxableBase = inclusive ? sen(classBase - taxClass.tax) : classBase;
      allocate(
        taxClass.tax,
        members.map((index) => base[index] ?? sen(0)),
      ).forEach((share, k) => (lineTax[members[k] ?? 0] = share));
    }
  }

  const lines: BillLine[] = input.lines.map((line, index) => ({
    ...(amounts[index] as LineAmount),
    parentLineId: line.parentLineId,
    units: line.quantity.kind === 'count' ? line.quantity.count : 1,
    discountShares: shares[index] ?? [],
    discountedValue: discounted[index] ?? sen(0),
    serviceChargeShare: chargeShares[index] ?? sen(0),
    taxClass: line.taxClass.taxClass,
    taxRateBp: line.taxClass.rateBp,
    taxableAmount: sen((base[index] ?? 0) - (inclusive ? (lineTax[index] ?? 0) : 0)),
    tax: lineTax[index] ?? sen(0),
  }));
  const tax = sum(taxClasses.map((c) => c.tax));
  const netSales = sen(sum(discounted) - (inclusive ? tax : 0));
  const totalSales = sen(netSales + serviceCharge + tax);
  const rounding = roundingOf(totalSales);
  const collected = sen(totalSales + rounding);
  // Rule 12: cashback is a tender after tax and rounding; the card or QR pays the exact rest.
  if (input.cashback > collected) return { refused: 'cashback exceeds the bill' };
  const money: BillMoney = {
    version: MONEY_RULES_VERSION,
    display: input.tax.display,
    lines,
    discounts,
    serviceCharge,
    taxClasses,
    totals: { menuAmount: sum(amounts.map((a) => a.menuAmount)), discounts: sum(discounts.map((d) => d.amount)), netSales, serviceCharge, tax, totalSales, rounding, collected },
    tenders: { cashback: input.cashback, due: sen(collected - input.cashback) },
  };
  assertInvariants(money);
  return money;
}

type Discounting = { readonly discounted: Sen[]; readonly shares: { discountId: string; amount: Sen }[][]; readonly discounts: BillDiscount[] };

/**
 * Rule 5: line discounts first, in the order given, then bill discounts, each on what
 * the earlier ones left. A free item is worth one unit of its line. A free-grams or
 * free-item benefit, and an amount, is capped at what is left of its line; a bill discount at what is left of its eligible
 * lines. The bill's floor is RM 0.00 (Joel, 2026-11-08): the face is kept, the rest is unused, never kept or paid out.
 */
function applyDiscounts(input: BillInput, amounts: readonly LineAmount[]): Discounting | BillRefusal {
  const position = new Map(input.lines.map((line, index) => [line.lineId, index]));
  const left: Sen[] = amounts.map((amount) => amount.menuAmount);
  const shares: { discountId: string; amount: Sen }[][] = amounts.map(() => []);
  const given = new Map<string, BillDiscount>();
  const give = (discountId: string, index: number, amount: Sen) => {
    if (amount === 0) return;
    left[index] = sen((left[index] ?? 0) - amount);
    shares[index]?.push({ discountId, amount });
  };
  const ordered = [...input.discounts.filter((d) => d.scope === 'line'), ...input.discounts.filter((d) => d.scope === 'bill')];
  for (const discount of ordered) {
    if (given.has(discount.discountId)) throw new RangeError(`two discounts share the id '${discount.discountId}'`);
    switch (discount.scope) {
      case 'line': {
        const index = position.get(discount.lineId);
        if (index === undefined) return { refused: 'unknown line', lineId: discount.lineId };
        const line = input.lines[index]?.quantity;
        const remaining = left[index] ?? sen(0);
        const benefit = discount.benefit;
        let faceValue: Sen;
        switch (benefit.kind) {
          case 'amount':
            faceValue = benefit.amount;
            break;
          case 'free grams':
            if (line?.kind !== 'weighed') return { refused: 'free grams on a line that is not weighed', discountId: discount.discountId, lineId: discount.lineId };
            faceValue = halfUp(benefit.grams * line.senPer100g, 100);
            break;
          case 'free item':
            // One unit of the line, not the whole line (Joel, 2026-11-06); a weighed line is one unit.
            faceValue = line?.kind === 'count' ? line.unitPrice : (amounts[index]?.menuAmount ?? sen(0));
            break;
        }
        const amount = sen(Math.min(faceValue, remaining));
        given.set(discount.discountId, { discountId: discount.discountId, faceValue, amount, capped: amount < faceValue ? 'at line' : 'no' });
        give(discount.discountId, index, amount);
        break;
      }
      case 'bill': {
        const members: number[] = [];
        for (const lineId of discount.eligibleLineIds) {
          const index = position.get(lineId);
          if (index === undefined) return { refused: 'unknown line', lineId };
          members.push(index);
        }
        const weights = members.map((index) => left[index] ?? sen(0));
        const eligible = sum(weights);
        if (eligible === 0) return { refused: 'no eligible lines', discountId: discount.discountId };
        const benefit = discount.benefit;
        let faceValue: Sen;
        let offered: Sen;
        switch (benefit.kind) {
          case 'amount':
            faceValue = offered = benefit.amount;
            break;
          case 'percent':
            faceValue = halfUp(eligible * benefit.rateBp, 10_000);
            offered = benefit.cap === null ? faceValue : sen(Math.min(faceValue, benefit.cap));
            break;
        }
        const amount = sen(Math.min(offered, eligible));
        const capped = amount < offered ? 'at lines' : offered < faceValue ? 'at benefit cap' : 'no';
        given.set(discount.discountId, { discountId: discount.discountId, faceValue, amount, capped });
        allocate(amount, weights).forEach((share, k) => { give(discount.discountId, members[k] ?? 0, share); });
        break;
      }
    }
  }
  return { discounted: left, shares, discounts: input.discounts.flatMap((d) => given.get(d.discountId) ?? []) };
}

/** The bill's invariants (spec, "Invariants the engine asserts"): a breach is a defect and throws, never a returned bill. */
function assertInvariants(money: BillMoney): void {
  const fail = (what: string): never => {
    throw new Error(`money engine invariant broken: ${what}`);
  };
  const { lines, totals } = money;
  for (const line of lines) {
    if (line.discountedValue !== line.menuAmount - sum(line.discountShares.map((s) => s.amount)) || line.discountedValue < 0) fail(`discounted value of ${line.lineId}`);
  }
  for (const discount of money.discounts) if (sum(lines.flatMap((l) => l.discountShares.filter((s) => s.discountId === discount.discountId).map((s) => s.amount))) !== discount.amount) fail(`shares of ${discount.discountId}`);
  if (sum(lines.map((l) => l.serviceChargeShare)) !== money.serviceCharge) fail('service charge shares');
  for (const c of money.taxClasses) if (sum(lines.filter((l) => l.taxClass === c.taxClass).map((l) => l.tax)) !== c.tax) fail(`tax of ${c.taxClass}`);
  if (totals.netSales !== sum(lines.map((l) => l.discountedValue)) - (money.display === 'inclusive' ? totals.tax : 0)) fail('net sales');
  if (totals.totalSales !== totals.netSales + totals.serviceCharge + totals.tax) fail('total sales');
  if (totals.collected !== totals.totalSales + totals.rounding || totals.collected % 5 !== 0 || Math.abs(totals.rounding) > 2) fail('rounding');
  if (money.tenders.cashback + money.tenders.due !== totals.collected) fail('tenders');
}
