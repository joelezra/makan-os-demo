import { row } from '@makan/contracts';
import { menuItems } from '../../menu-catalogue/domain/index.ts';
import type { BowlToPrice, DiscountTerms, DraftToDiscount } from './bill.values.ts';
import type { drafts } from './projections.ts';

type Draft = NonNullable<ReturnType<typeof drafts.apply>>;
type Held = NonNullable<Draft['discount']>;

/** A voucher or card with its terms, before anything is priced. */
export type Holding = { readonly kind: 'voucher'; readonly voucher: Extract<Held, { kind: 'voucher' }>['voucher'] } | { readonly kind: 'card'; readonly card: Extract<Held, { kind: 'card' }>['card'] };

type MenuRow = NonNullable<ReturnType<typeof menuItems.apply>>;
export type LineMenu = Readonly<Record<`menu ${string}`, MenuRow | undefined>>;

/**
 * The menu rows of the draft's lines (and `more` items), keyed `menu <itemId>`,
 * loaded only while a voucher or card is held or applied: food only leaves the
 * drinks out (an item's section never changes, menu-catalogue `section is
 * fixed`).
 */
export function lineMenu(draft: Draft | undefined, more: readonly string[] = []) {
  const ids = [...(draft?.lines ?? []).map((line) => line.itemId), ...more];
  return Object.fromEntries(ids.map((itemId) => [`menu ${itemId}`, row(menuItems, itemId)])) as Record<`menu ${string}`, ReturnType<typeof row<typeof menuItems>>>;
}

/** The terms a held voucher or card prices by: a card is an amount off of its face value (cash-voucher-cards R1). */
export function termsOf(held: Holding): DiscountTerms {
  const { minSpendSen, minSpendGrams, foodOnly } = held.kind === 'voucher' ? held.voucher : held.card;
  return { benefit: held.kind === 'voucher' ? held.voucher.benefit : { kind: 'amount off', sen: held.card.faceSen }, minSpendSen, minSpendGrams, foodOnly };
}

/** What pricing reads of a draft: the bowls added to it (each at its soup's tariff and fixed amount) and its counted lines. A soup picked for a bowl not yet added costs nothing. */
export type PricedDraft = Pick<Draft, 'bowls' | 'lines'>;

/** The draft's bowls as the money engine prices them, in the order they were added, each with the options picked for it. */
export const bowlsToPrice = (draft: PricedDraft): readonly BowlToPrice[] => draft.bowls.map((bowl) => ({ senPer100g: bowl.base.senPer100g, fixedAmount: bowl.base.fixedAmount, netGrams: bowl.netGrams, choices: bowl.choices }));

/** The draft's lines with whether each is a drink, as discount pricing reads them (food only leaves drinks out). */
export function discountDraftOf(draft: PricedDraft, menu: LineMenu): DraftToDiscount {
  return { bowls: bowlsToPrice(draft), lines: draft.lines.map((line) => ({ ...line, drink: menu[`menu ${line.itemId}`]?.price?.section === 'drink' })) };
}
