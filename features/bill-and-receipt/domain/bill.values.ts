import { sen, type Sen } from '@makan/contracts/client';
import { lineAmount, priceBill, subtotal, type BillLineInput, type DiscountInput, type LineAmount, type LineInput } from '../../money-engine/domain/values.ts';
import { discountOfBenefit } from '../../crm/domain/values.ts';

/**
 * A draft priced by the money engine, by value (R20), so the kiosk's order
 * page shows the same amounts the decider emits: the decider prices a draft
 * with these, and the page prices its live preview (the bowl still on the
 * scale) with the same code, never its own math.
 */

/** What pricing needs of one bowl in the order: its soup's tariff and fixed amount, the grams it weighed, and the options picked for it at the price each was picked at (none: a bowl with no options). */
export interface BowlToPrice {
  readonly senPer100g: number;
  readonly fixedAmount: number;
  readonly netGrams: number;
  readonly choices?: readonly { readonly price: number; readonly count: number }[];
}

/** What pricing needs of a draft: the bowls added to it and its add-on and drink lines. A soup picked for a bowl not yet added is no part of it. */
export interface DraftToPrice {
  readonly bowls: readonly BowlToPrice[];
  readonly lines: readonly { readonly itemId: string; readonly count: number; readonly unitPrice: number }[];
}

/** A whole-number amount from the money engine, or a defect: a line with no tariff never reaches a draft (a base's tariff is at least 1 sen). */
function amountOf(line: ReturnType<typeof lineAmount>): LineAmount {
  if ('refused' in line) throw new Error(`the money engine refused line ${line.lineId}: ${line.refused}`);
  return line;
}

/** The bowl's amount by weight alone: no minimum charge, ever (Joel 2026-11-06). */
export function bowlAmount(netGrams: number, senPer100g: number): Sen {
  return amountOf(lineAmount({ lineId: 'bowl', parentLineId: null, quantity: { kind: 'weighed', netGrams, senPer100g: sen(senPer100g), minimumCharge: null } })).menuAmount;
}

/** A count line's amount: `count x unitPrice`. */
export function countAmount(count: number, unitPrice: number): Sen {
  return amountOf(lineAmount({ lineId: 'count', parentLineId: null, quantity: { kind: 'count', count, unitPrice: sen(unitPrice) } })).menuAmount;
}

/** The line id of a bowl (1-based, in the order it was added) and of its soup's fixed amount; an add-on or drink line is named by its item id. */
const bowlLineId = (index: number) => `bowl-${String(index + 1)}`;
const baseLineId = (index: number) => `base-${String(index + 1)}`;
const optionLineId = (index: number, choice: number) => `option-${String(index + 1)}-${String(choice + 1)}`;

/**
 * The draft's lines as the money engine takes them: each bowl by its own
 * weight, its soup's fixed amount and each paid option picked for it as their
 * own lines under that bowl (a free option is no line), and each add-on and
 * drink once for the order (its item id as the line id).
 */
export function draftLineInputs(draft: DraftToPrice): readonly LineInput[] {
  const bowls = draft.bowls.flatMap((bowl, index): LineInput[] => {
    const lineId = bowlLineId(index);
    const weighed: LineInput = { lineId, parentLineId: null, quantity: { kind: 'weighed', netGrams: bowl.netGrams, senPer100g: sen(bowl.senPer100g), minimumCharge: null } };
    const base: LineInput[] = bowl.fixedAmount === 0 ? [] : [{ lineId: baseLineId(index), parentLineId: lineId, quantity: { kind: 'count', count: 1, unitPrice: sen(bowl.fixedAmount) } }];
    const options = (bowl.choices ?? []).flatMap((choice, at): LineInput[] => (choice.price === 0 ? [] : [{ lineId: optionLineId(index, at), parentLineId: lineId, quantity: { kind: 'count', count: choice.count, unitPrice: sen(choice.price) } }]));
    return [weighed, ...base, ...options];
  });
  const counted = draft.lines.map((line): LineInput => ({ lineId: line.itemId, parentLineId: null, quantity: { kind: 'count', count: line.count, unitPrice: sen(line.unitPrice) } }));
  return [...bowls, ...counted];
}

/** The draft's subtotal: every bowl added to it and every counted line, summed by the money engine. */
export function draftSubtotal(draft: DraftToPrice): Sen {
  return subtotal(draftLineInputs(draft).map((line) => amountOf(lineAmount(line))));
}

/** The most bowls one order holds (shop policy, Joel confirmed 6 on 19 Nov 2026). `weigh bowl` refuses the next one. */
export const MOST_BOWLS = 6;

/** The heaviest reading a bowl can be (commands.ts `Grams`): over it the reading is the scale's fault, never a bowl to price. */
export const MOST_GRAMS = 20_000;

/** The most of one add-on or drink a draft holds (commands.ts `LineCount`): the kiosk's + stops there. */
export const MOST_OF_ONE_ITEM = 20;

/**
 * The grams a reading puts in the bowl: its net weight while it is one a bowl
 * can weigh, else 0 (nothing on the plate, the bowl lifted off its tare, or a
 * reading over MOST_GRAMS). The order page shows and prices these.
 */
export function bowlGrams(reading: { readonly netGrams: number }): number {
  return reading.netGrams > 0 && reading.netGrams <= MOST_GRAMS ? reading.netGrams : 0;
}

/** A scale reading as the station's scale gives it. */
export interface ScaleReadingValue {
  readonly netGrams: number;
  readonly stable: boolean;
  readonly checksumOk: boolean;
  /** Whether the plate has read empty since the station last took a weight from it (commands.ts ScaleReading, the scale seam's `emptiedSinceTaken`). */
  readonly emptiedSinceLastBowl: boolean;
}

export type LockRefusal = 'no bowl on the scale' | 'last bowl still on the scale' | 'scale not steady' | 'scale reading failed' | 'bowl under minimum weight' | 'no base picked' | 'no spice picked';

/**
 * Why the bowl's weight cannot be taken yet, in the order the kiosk explains
 * why Review is off (board, B with pictures), or null when it can: the
 * decider refuses `weigh bowl` with it, and the order page says it before
 * the diner taps.
 */
export function whyNotLocked(reading: ScaleReadingValue, minimumGrams: number, draft: { readonly base: { readonly offersSpice?: boolean | undefined } | null; readonly spice: object | null; readonly bowls: readonly unknown[] }): LockRefusal | null {
  if (reading.netGrams <= 0) return 'no bowl on the scale';
  // A next bowl waits until the plate has read empty since the last one was added: one bowl is never added and charged twice.
  if (draft.bowls.length > 0 && !reading.emptiedSinceLastBowl) return 'last bowl still on the scale';
  if (!reading.stable) return 'scale not steady';
  if (!reading.checksumOk || reading.netGrams > MOST_GRAMS) return 'scale reading failed';
  if (reading.netGrams < minimumGrams) return 'bowl under minimum weight';
  if (draft.base === null) return 'no base picked';
  // Only a base that offers a spice level waits for one (a base that never said offers one).
  if (draft.base.offersSpice !== false && draft.spice === null) return 'no spice picked';
  return null;
}

/** A benefit as the hold fixed it (commands.ts HeldBenefit; a card is an `amount off` of its face). */
export type DiscountBenefit =
  | { readonly kind: 'amount off'; readonly sen: number }
  | { readonly kind: 'percent off'; readonly percent: number; readonly capSen: number | null }
  | { readonly kind: 'free item'; readonly item: string }
  | { readonly kind: 'free grams'; readonly grams: number };

/** The terms a voucher or card holds the draft to: its benefit, a minimum spend in sen or in bowl grams (null: none), and whether only food counts. */
export interface DiscountTerms {
  readonly benefit: DiscountBenefit;
  readonly minSpendSen: number | null;
  readonly minSpendGrams: number | null;
  readonly foodOnly: boolean;
}

/** What discount pricing needs of a draft beyond its price: each line's menu name (a free item names one) and whether it is a drink (food only leaves drinks out). */
export interface DraftToDiscount extends DraftToPrice {
  readonly lines: readonly { readonly itemId: string; readonly name: string; readonly count: number; readonly unitPrice: number; readonly drink: boolean }[];
}

/** What the discount takes off the draft as it stands (events.ts DiscountMoney). */
export interface DiscountMoneyValue {
  readonly reached: boolean;
  readonly amount: Sen;
  readonly unused: Sen;
}

/** The draft's lines as the engine takes them, those a discount applies to (every line, or with `foodOnly` all but drinks), and their value before tax. */
function eligibleOf(draft: DraftToDiscount, terms: DiscountTerms) {
  const inputs = draftLineInputs(draft);
  const drinks = new Set(draft.lines.filter((line) => line.drink).map((line) => line.itemId));
  const eligible = inputs.filter((line) => !(terms.foodOnly && drinks.has(line.lineId)));
  return { inputs, eligible, eligibleValue: subtotal(eligible.map((line) => amountOf(lineAmount(line)))) };
}

/** How far the draft is toward a voucher's minimum, for the kiosk's progress chip (kiosk-vouchers section 3). */
export interface MinimumProgress {
  /** The minimum shown: a spend in sen or the bowls' grams; null with none. */
  readonly minimum: { readonly sen: number } | { readonly grams: number } | null;
  /** What counts toward it, in its unit. */
  readonly counted: number;
  /** What is still missing, in its unit; 0 once reached. */
  readonly shortBy: number;
  /** Every minimum the terms hold is met (always true with none). */
  readonly reached: boolean;
  readonly foodOnly: boolean;
}

/**
 * The draft against the terms' minimum. A minimum spend counts the eligible
 * lines' value before tax (one discount on a draft, so no other comes off
 * first; with `foodOnly`, drinks never count). A minimum in grams counts
 * every bowl of the draft together (Joel via KDS, 19 Nov 2026): the added
 * ones, in the decider and on the order page alike. With both, the one still short shows, the spend first;
 * `reached` needs both. draftDiscount reads `reached` from here, so the chip
 * and the discount never disagree.
 */
export function minimumProgress(draft: DraftToDiscount, terms: DiscountTerms): MinimumProgress {
  const parts = [
    ...(terms.minSpendSen === null ? [] : [{ minimum: { sen: terms.minSpendSen }, need: terms.minSpendSen, counted: eligibleOf(draft, terms).eligibleValue as number }]),
    ...(terms.minSpendGrams === null ? [] : [{ minimum: { grams: terms.minSpendGrams }, need: terms.minSpendGrams, counted: draft.bowls.reduce((grams, bowl) => grams + bowl.netGrams, 0) }]),
  ];
  const reached = parts.every((part) => part.counted >= part.need);
  const shown = parts.find((part) => part.counted < part.need) ?? parts[0];
  if (shown === undefined) return { minimum: null, counted: 0, shortBy: 0, reached, foodOnly: terms.foodOnly };
  return { minimum: shown.minimum, counted: shown.counted, shortBy: Math.max(0, shown.need - shown.counted), reached, foodOnly: terms.foodOnly };
}

/**
 * The money engine's input for what `terms` take off the draft, on the line
 * ids draftLineInputs gives (each bowl, its base, each item id), or null when
 * the minimum is not reached or nothing it covers is on the draft. The one
 * place a voucher or card becomes an engine discount: draftDiscount prices it
 * alone, and the bill prices it with tax and rounding in one pass.
 */
export function discountInputOf(draft: DraftToDiscount, terms: DiscountTerms, discountId = 'held'): DiscountInput | null {
  const { eligible, eligibleValue } = eligibleOf(draft, terms);
  if (!minimumProgress(draft, terms).reached) return null;
  const eligibleLineIds = eligible.map((line) => line.lineId);
  const { benefit } = terms;
  let discount: DiscountInput | null;
  switch (benefit.kind) {
    case 'amount off':
    case 'percent off':
      discount = eligibleValue === 0 ? null : discountOfBenefit(benefit, eligibleLineIds, discountId);
      break;
    case 'free grams': {
      const free = freeGramsValue(draft.bowls, benefit.grams);
      discount = free === 0 ? null : { discountId, scope: 'bill', eligibleLineIds: draft.bowls.map((_, index) => bowlLineId(index)), benefit: { kind: 'amount', amount: sen(free) } };
      break;
    }
    case 'free item': {
      const line = draft.lines.find((held) => held.name === benefit.item);
      discount = line === undefined ? null : discountOfBenefit(benefit, [line.itemId], discountId);
      break;
    }
  }
  return discount;
}

/**
 * What a voucher or card takes off the draft, priced by the money engine's
 * `priceBill`, so the decider and the order page show the same amount.
 * Eligible lines are every line, or with `foodOnly` every line but drinks (the
 * bowl, its base line and add-ons are food). A minimum spend counts the
 * eligible lines' value before tax; a minimum in grams counts the bowl
 * (minimumProgress). Unreached, nothing comes off (kiosk-vouchers section 3). The benefit maps to the
 * engine's DiscountInput: an amount off to a bill `amount` on the eligible
 * lines, a percent off to a bill `percent` (rateBp = percent x 100, its cap),
 * free grams to one order-level amount (freeGramsValue), a free item to `free item` on
 * the line of that menu name. An amount off larger than its lines takes the
 * lines' value, and the rest is `unused` (the RM 0.00 floor, cash-voucher-cards
 * R2); nothing to discount takes nothing off.
 */
export function draftDiscount(draft: DraftToDiscount, terms: DiscountTerms): DiscountMoneyValue {
  const { reached } = minimumProgress(draft, terms);
  if (!reached) return { reached, amount: sen(0), unused: sen(0) };
  const { benefit } = terms;
  const discount = discountInputOf(draft, terms);
  const inputs = draftLineInputs(draft);
  if (discount === null) return { reached, amount: sen(0), unused: benefit.kind === 'amount off' ? sen(benefit.sen) : sen(0) };
  const lines = inputs.map((line): BillLineInput => ({ ...line, taxClass: { taxClass: 'none', rateBp: 0 }, serviceCharge: false }));
  const money = priceBill({ lines, discounts: [discount], serviceCharge: { rateBp: 0, taxBase: 'outside' }, tax: { registered: false, display: 'exclusive' }, rounding: 'nearest 5 sen', cashback: sen(0) });
  if ('refused' in money) throw new Error(`the money engine refused the draft's discount: ${money.refused}`);
  const amount = money.totals.discounts;
  return { reached, amount, unused: benefit.kind === 'amount off' ? sen(benefit.sen - amount) : sen(0) };
}

/**
 * What free grams take off the bowls: one order-level amount, never one bowl's
 * (Joel via KDS, 19 Nov 2026), so nothing is lost when the first bowl is
 * small. The free grams, at most all the bowls' grams, come off the bowls in
 * the order they were added, each at its own tariff, as the money engine
 * prices a bowl (a bowl's amount less the amount of its grams left). Every
 * soup has the same tariff today; if they ever differ, the rule is the dearest
 * grams first (FEATURE.md), not built yet.
 */
function freeGramsValue(bowls: readonly BowlToPrice[], freeGrams: number): number {
  let left = freeGrams;
  let value = 0;
  for (const bowl of bowls) {
    const taken = Math.min(left, bowl.netGrams);
    if (taken > 0) value += bowlAmount(bowl.netGrams, bowl.senPer100g) - bowlAmount(bowl.netGrams - taken, bowl.senPer100g);
    left -= taken;
  }
  return value;
}

/** What the diner pays before tax once the voucher or card comes off: the subtotal less what it takes off, never below RM 0.00 (cash-voucher-cards R2). */
export function afterDiscount(subtotal: number, discount: { readonly amount: number } | null): Sen {
  return sen(Math.max(0, subtotal - (discount?.amount ?? 0)));
}
