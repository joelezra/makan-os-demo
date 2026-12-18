import { recordIdOf, sen, type CommandId } from '@makan/contracts';
import { priceBill, type BillInput, type BillLineInput, type BillMoney, type DiscountInput } from '../../money-engine/domain/values.ts';
import { discountInputOf, draftLineInputs, type DiscountTerms, type DraftToDiscount } from './bill.values.ts';
import { bowlsToPrice, termsOf } from './draft-discount.ts';
import type { drafts } from './projections.ts';

type Draft = NonNullable<ReturnType<typeof drafts.apply>>;

/**
 * The outlet's tax as the bill is priced under it. Kampong Mala's SST
 * registration is not set yet (Joel's answer is open), so a test outlet prices
 * as not registered and a live outlet refuses to take payment (`tax setting
 * missing`) rather than guess (explicit config, no silent default).
 */
export type TaxSetting = { readonly registered: false } | null;

/** Each bill line's id, stable per draft: each bowl and its base's fixed amount in the order they were added, then the add-on and drink lines in draft order (draftLineInputs' order). */
const lineIdOf = (draftId: string, ordinal: number) => recordIdOf(draftId as CommandId, 10 + ordinal);

const NO_TAX = { taxClass: 'none', rateBp: 0 } as const;

/** A voucher or card held on the draft, with the draft's lines as discount pricing reads them (which are drinks). */
export interface HeldDiscount {
  readonly terms: DiscountTerms;
  readonly draft: DraftToDiscount;
}

/** The discount's id on the bill: one discount a draft, derived from the draft (bill issued `discounts`). */
export const discountIdOf = (draftId: string) => recordIdOf(draftId as CommandId, 2);

/**
 * The draft as the money engine's bill input: the locked bowl, its base's
 * fixed amount when it has one, the count lines (the same lines the order
 * page and the discount price, draftLineInputs), and the held voucher or card
 * as the engine's discount, so the discount, tax and the one rounding line
 * come out of one pass (ruling 2026-10-19), never the subtotal minus the
 * discount.
 */
function billInputOf(draftId: string, draft: Draft, tax: { readonly registered: false }, held: HeldDiscount | null = null): BillInput {
  const engine = draftLineInputs({ bowls: bowlsToPrice(draft), lines: draft.lines });
  const ids = new Map(engine.map((line, ordinal) => [line.lineId, lineIdOf(draftId, ordinal)]));
  const idOf = (lineId: string): string => ids.get(lineId) ?? lineId;
  const lines = engine.map((line): BillLineInput => ({ lineId: idOf(line.lineId), parentLineId: line.parentLineId === null ? null : idOf(line.parentLineId), quantity: line.quantity, taxClass: NO_TAX, serviceCharge: false }));
  const discount = held === null ? null : discountInputOf(held.draft, held.terms, discountIdOf(draftId));
  return { lines, discounts: discount === null ? [] : [onBillLines(discount, idOf)], serviceCharge: { rateBp: 0, taxBase: 'outside' }, tax: { registered: tax.registered, display: 'exclusive' }, rounding: 'nearest 5 sen', cashback: sen(0) };
}

/** A discount on the order page's line ids, moved onto the bill's. */
function onBillLines(discount: DiscountInput, idOf: (lineId: string) => string): DiscountInput {
  return discount.scope === 'bill' ? { ...discount, eligibleLineIds: discount.eligibleLineIds.map(idOf) } : { ...discount, lineId: idOf(discount.lineId) };
}

/** The bill priced once by the money engine; a refusal here is a defect (the draft's own amounts came from the same engine). */
export function priceDraft(draftId: string, draft: Draft, tax: { readonly registered: false }, held: HeldDiscount | null = null): BillMoney {
  const priced = priceBill(billInputOf(draftId, draft, tax, held));
  if ('refused' in priced) throw new Error(`the money engine refused draft ${draftId}: ${priced.refused}`);
  return priced;
}

/**
 * The outlet's tax for pricing: what a manager set (`set tax registration`); with
 * none, a test outlet prices as not registered and a live outlet has no tax
 * setting, so it takes no payment (explicit config, never a silent default).
 */
export const taxAt = (set: { readonly registered: false } | undefined, trading: { readonly mode: 'live' | 'test' } | undefined): TaxSetting =>
  set ?? (trading?.mode === 'test' ? { registered: false } : null);

/** The voucher or card the draft holds, as the bill prices it (`isDrink` from the menu: food only leaves drinks out); none without one. */
export function heldDiscountOf(draft: Draft, isDrink: (itemId: string) => boolean): HeldDiscount | null {
  return draft.discount == null ? null : { terms: termsOf(draft.discount), draft: { bowls: bowlsToPrice(draft), lines: draft.lines.map((line) => ({ ...line, drink: isDrink(line.itemId) })) } };
}

/**
 * The whole bill of a locked draft as its payment prices it, for the kiosk's
 * bill sheet and pay screen: lines, the discount, tax, the one rounding line
 * and `collected`, the same figures `start tender attempt` freezes and the
 * terminal is asked for. Undefined on a live outlet with no tax setting (it
 * takes no payment).
 */
export function billOfDraft(draftId: string, draft: Draft, tax: { readonly set: { readonly registered: false } | undefined; readonly trading: { readonly mode: 'live' | 'test' } }, isDrink: (itemId: string) => boolean): BillMoney | undefined {
  const setting = taxAt(tax.set, tax.trading);
  return setting === null ? undefined : priceDraft(draftId, draft, setting, heldDiscountOf(draft, isDrink));
}
