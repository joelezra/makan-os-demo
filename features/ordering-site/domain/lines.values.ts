import { sen, type Sen } from '@makan/contracts/client';
import type { RecordId, RowOf } from '@makan/contracts';
import type { SaleDiscount, SaleTotals } from '../../bill-and-receipt/domain/index.ts';
import { bowlAmount } from '../../bill-and-receipt/domain/values.ts';
import type { OfferDecision } from '../../crm/domain/index.ts';
import { pickOffers, type BasketLine, type LiveOffer, type OfferContext } from '../../crm/domain/values.ts';
import type { orderingSiteMenu } from '../../menu-catalogue/domain/index.ts';
import { priceBill, type BillMoney, type DiscountInput } from '../../money-engine/domain/values.ts';
import type { DinerLines } from './commands.ts';
import type { OnlineLine } from './events.ts';

/** The ordering site's menu as the lock and the page read it (menu-catalogue's `ordering-site-menu` row). */
export type SiteMenu = RowOf<typeof orderingSiteMenu>;
type SiteItem = SiteMenu['menuItems'][number];
type SiteListing = SiteItem['listings'][number];
type OptionGroup = SiteMenu['optionGroups'][number];
type Option = OptionGroup['options'][number];
type Choice = DinerLines['bowls'][number]['choices'][number];

/** Why a diner's lines cannot stand: a listing not on the ordering site, an item sold out at the outlet, or a choice its listing's option groups do not allow. */
export type LinesProblem =
  | { readonly refusal: 'not on the ordering site'; readonly detail: { readonly listingId: string } }
  | { readonly refusal: 'sold out'; readonly detail: { readonly itemId: string } }
  | { readonly refusal: 'choice not allowed'; readonly detail: { readonly listingId: string; readonly optionId: string } | { readonly listingId: string; readonly optionGroupId: string } };

interface Picked {
  readonly item: SiteItem;
  readonly listing: SiteListing;
}

interface PickedChoice {
  readonly option: Option;
  readonly count: number;
}

interface ReadBowl {
  readonly bowlId: RecordId;
  readonly base: Picked & { readonly price: Extract<SiteListing['price'], { section: 'base' }> };
  readonly fill: readonly { readonly item: SiteItem; readonly listingId: RecordId; readonly portions: number; readonly grams: number }[];
  readonly choices: readonly PickedChoice[];
  readonly grams: number;
}

interface ReadCounted {
  readonly lineId: RecordId;
  readonly picked: Picked & { readonly unitPrice: number };
  readonly count: number;
  readonly choices: readonly PickedChoice[];
}

/** A diner's lines read against the menu: each bowl with its base, fill grams and choices, and the drinks and snacks at their prices. */
export interface ReadLines {
  readonly bowls: readonly ReadBowl[];
  readonly counted: readonly ReadCounted[];
}

function listingOf(menu: SiteMenu, listingId: string): Picked | undefined {
  for (const item of menu.menuItems) {
    const listing = item.listings.find((each) => each.listingId === listingId);
    if (listing !== undefined) return { item, listing };
  }
  return undefined;
}

function choicesOf(menu: SiteMenu, listing: SiteListing, choices: readonly Choice[], whole: boolean, inBowl?: ReadonlySet<string>): readonly PickedChoice[] | LinesProblem {
  const groups = menu.optionGroups.filter((group) => listing.optionGroups.includes(group.optionGroupId) && (inBowl === undefined || group.onlyWith === null || inBowl.has(group.onlyWith)));
  const picked: PickedChoice[] = [];
  const perGroup = new Map<string, number>();
  const perOption = new Map<string, number>();
  for (const choice of choices) {
    const group = groups.find((each) => each.options.some((option) => option.optionId === choice.option));
    const option = group?.options.find((each) => each.optionId === choice.option);
    if (group === undefined || option === undefined) return { refusal: 'choice not allowed', detail: { listingId: listing.listingId, optionId: choice.option } };
    const ofOne = (perOption.get(option.optionId) ?? 0) + choice.count;
    const ofGroup = (perGroup.get(group.optionGroupId) ?? 0) + choice.count;
    if (ofOne > group.mostOfOne) return { refusal: 'choice not allowed', detail: { listingId: listing.listingId, optionId: option.optionId } };
    if (ofGroup > group.max) return { refusal: 'choice not allowed', detail: { listingId: listing.listingId, optionGroupId: group.optionGroupId } };
    perOption.set(option.optionId, ofOne);
    perGroup.set(group.optionGroupId, ofGroup);
    picked.push({ option, count: choice.count });
  }
  if (whole) {
    const short = groups.find((group) => (perGroup.get(group.optionGroupId) ?? 0) < group.min);
    if (short !== undefined) return { refusal: 'choice not allowed', detail: { listingId: listing.listingId, optionGroupId: short.optionGroupId } };
  }
  return picked;
}

const isProblem = (value: object): value is LinesProblem => 'refusal' in value;

function gramsOfPick(item: SiteItem, listing: SiteListing): number | null {
  if (listing.price.section !== 'ingredient') return null;
  return listing.price.sold.per === 'portion' ? listing.price.sold.grams : item.pieceGrams;
}

/**
 * A diner's lines read against the ordering site's menu at an outlet, or why
 * they cannot stand: every listing on the ordering site in its section, no
 * item sold out at the outlet (an option's item included), and each choice
 * one its listing's option groups allow. `whole` (at payment) also holds
 * each group to its fewest choices, which a page writing a bowl as it is
 * filled does not reach yet.
 */
export function readLines(lines: DinerLines, menu: SiteMenu, outletId: string, whole: boolean): ReadLines | LinesProblem {
  const soldOut = new Set<string>(menu.soldOut.find((each) => each.outletId === outletId)?.items ?? []);
  const notOnSite = (listingId: string): LinesProblem => ({ refusal: 'not on the ordering site', detail: { listingId } });
  const soldOutOf = (itemId: string): LinesProblem | null => (soldOut.has(itemId) ? { refusal: 'sold out', detail: { itemId } } : null);
  const optionSoldOut = (choices: readonly PickedChoice[]) => choices.map((choice) => (choice.option.usesItem === null ? null : soldOutOf(choice.option.usesItem))).find((problem) => problem !== null) ?? null;

  const bowls: ReadBowl[] = [];
  for (const bowl of lines.bowls) {
    const base = listingOf(menu, bowl.base);
    if (base?.listing.price.section !== 'base') return notOnSite(bowl.base);
    const basePrice = base.listing.price;
    const baseOut = soldOutOf(base.item.itemId);
    if (baseOut !== null) return baseOut;
    if (bowl.spice !== null) {
      const spice = listingOf(menu, bowl.spice);
      if (spice?.listing.price.section !== 'spice') return notOnSite(bowl.spice);
      const spiceOut = soldOutOf(spice.item.itemId);
      if (spiceOut !== null) return spiceOut;
    }
    const fill: ReadBowl['fill'][number][] = [];
    for (const portion of bowl.fill) {
      const picked = listingOf(menu, portion.ingredient);
      const grams = picked === undefined ? null : gramsOfPick(picked.item, picked.listing);
      if (picked === undefined || grams === null) return notOnSite(portion.ingredient);
      const out = soldOutOf(picked.item.itemId);
      if (out !== null) return out;
      fill.push({ item: picked.item, listingId: portion.ingredient, portions: portion.portions, grams: grams * portion.portions });
    }
    const choices = choicesOf(menu, base.listing, bowl.choices, whole, new Set(fill.map((each) => each.item.itemId as string)));
    if (isProblem(choices)) return choices;
    const choiceOut = optionSoldOut(choices);
    if (choiceOut !== null) return choiceOut;
    bowls.push({ bowlId: bowl.bowlId, base: { ...base, price: basePrice }, fill, choices, grams: fill.reduce((sum, each) => sum + each.grams, 0) });
  }

  const counted: ReadCounted[] = [];
  for (const line of [...lines.drinks, ...lines.snacks]) {
    const picked = listingOf(menu, line.listing);
    const price = picked?.listing.price;
    if (picked === undefined || price === undefined || (price.section !== 'drink' && price.section !== 'add-on')) return notOnSite(line.listing);
    const out = soldOutOf(picked.item.itemId);
    if (out !== null) return out;
    const choices = choicesOf(menu, picked.listing, line.choices, whole);
    if (isProblem(choices)) return choices;
    const choiceOut = optionSoldOut(choices);
    if (choiceOut !== null) return choiceOut;
    counted.push({ lineId: line.lineId, picked: { ...picked, unitPrice: price.unitPrice }, count: line.count, choices });
  }
  return { bowls, counted };
}

/** Whether what was read is a problem rather than lines. */
export const isLinesProblem = (read: ReadLines | LinesProblem): read is LinesProblem => isProblem(read);

/** The first bowl lighter than the outlet's minimum weight, each bowl on its own (as at the kiosk), or none. */
export const bowlUnderMinimum = (read: ReadLines, minimumGrams: number): RecordId | null => read.bowls.find((bowl) => bowl.grams < minimumGrams)?.bowlId ?? null;

/**
 * A bowl's amounts, priced the kiosk way (conflict C1): its grams at its
 * base's tariff, as `bowlAmount` weighs a bowl at the kiosk (RM3.50/50g),
 * plus the base's fixed amount. Each ingredient's amount is its own grams at
 * the tariff, the last one taking the rounding so the fill sums to the bowl.
 */
export function bowlPrice(bowl: ReadBowl): { readonly weighed: Sen; readonly fill: readonly Sen[]; readonly menuAmount: Sen } {
  const weighed = bowlAmount(bowl.grams, bowl.base.price.senPer100g);
  const each = bowl.fill.map((portion) => bowlAmount(portion.grams, bowl.base.price.senPer100g) as number);
  const before = each.slice(0, -1).reduce((sum, amount) => sum + amount, 0);
  const fill = each.map((amount, index) => sen(index === each.length - 1 ? weighed - before : amount));
  return { weighed, fill, menuAmount: sen(weighed + bowl.base.price.fixedAmount) };
}

const NO_TAX = { taxClass: 'none', rateBp: 0 } as const;

const asRecordId = (id: string): RecordId => id as RecordId;

type SaleLineDraft = Omit<OnlineLine, 'discountShares' | 'discountedValue' | 'serviceChargeShare' | 'taxRateBp' | 'tax' | 'taxClass'>;

function choiceLines(parent: { readonly lineId: RecordId; readonly itemId: RecordId }, choices: readonly PickedChoice[], times: number, dinerId: RecordId, childIdOf: (parent: RecordId, ordinal: number) => RecordId) {
  return choices.flatMap((choice, index): SaleLineDraft[] => {
    if (choice.option.price === 0) return [];
    const count = choice.count * times;
    return [
      {
        lineId: childIdOf(parent.lineId, index + 1),
        parentLineId: parent.lineId,
        itemId: choice.option.usesItem === null ? parent.itemId : asRecordId(choice.option.usesItem),
        listingId: null,
        name: choice.option.name as string as OnlineLine['name'],
        section: null,
        quantity: { kind: 'count', count, unitPrice: choice.option.price },
        menuAmount: sen(count * choice.option.price),
        dinerId,
        freeChoices: [],
      },
    ];
  });
}

const freeChoicesOf = (choices: readonly PickedChoice[]) => choices.filter((choice) => choice.option.price === 0).map((choice) => ({ option: choice.option.optionId, count: choice.count }));

/** The lines as sold, before discounts: each bowl and its priced choices, then each drink and snack and theirs. */
export function saleLinesOf(read: ReadLines, dinerId: RecordId, childIdOf: (parent: RecordId, ordinal: number) => RecordId): readonly SaleLineDraft[] {
  const bowls = read.bowls.flatMap((bowl): SaleLineDraft[] => {
    const price = bowlPrice(bowl);
    const line: SaleLineDraft = {
      lineId: bowl.bowlId,
      parentLineId: null,
      itemId: asRecordId(bowl.base.item.itemId),
      listingId: bowl.base.listing.listingId,
      name: bowl.base.item.name,
      section: 'base',
      quantity: {
        kind: 'portions',
        grams: bowl.grams,
        fixedAmount: bowl.base.price.fixedAmount,
        fill: bowl.fill.map((portion, index) => ({ itemId: asRecordId(portion.item.itemId), listingId: portion.listingId, portions: portion.portions, grams: portion.grams, amount: price.fill[index] ?? sen(0) })),
      },
      menuAmount: price.menuAmount,
      dinerId,
      freeChoices: freeChoicesOf(bowl.choices),
    };
    return [line, ...choiceLines({ lineId: bowl.bowlId, itemId: asRecordId(bowl.base.item.itemId) }, bowl.choices, 1, dinerId, childIdOf)];
  });
  const counted = read.counted.flatMap((each): SaleLineDraft[] => {
    const { item, listing, unitPrice } = each.picked;
    const line: SaleLineDraft = {
      lineId: each.lineId,
      parentLineId: null,
      itemId: asRecordId(item.itemId),
      listingId: listing.listingId,
      name: item.name,
      section: listing.price.section,
      quantity: { kind: 'count', count: each.count, unitPrice },
      menuAmount: sen(each.count * unitPrice),
      dinerId,
      freeChoices: freeChoicesOf(each.choices),
    };
    return [line, ...choiceLines({ lineId: each.lineId, itemId: asRecordId(item.itemId) }, each.choices, each.count, dinerId, childIdOf)];
  });
  return [...bowls, ...counted];
}

function basketOf(lines: readonly SaleLineDraft[]): readonly BasketLine[] {
  return lines.map((line) => ({ lineId: line.lineId, parentLineId: line.parentLineId, quantity: { kind: 'count', count: 1, unitPrice: sen(line.menuAmount) }, taxClass: NO_TAX, serviceCharge: false, dinerId: line.dinerId, itemId: line.itemId, kind: 'menu' }));
}

/** An online order priced once: its lines with their discounts, the discounts, the totals and the offer decision. */
export interface PricedOrder {
  readonly lines: readonly OnlineLine[];
  readonly discounts: readonly SaleDiscount[];
  readonly totals: SaleTotals;
  readonly offers: OfferDecision;
}

/**
 * Prices an order: the automatic offers the offer engine picks for it under
 * the group's combining rule (best automatic offer wins under best single),
 * then the money engine prices the lines and those discounts in one pass,
 * tax and the one rounding line included, as at the kiosk. No fee on pickup.
 * `discountIdOf` names the n-th discount on the bill.
 */
export function priceOrder(lines: readonly SaleLineDraft[], offers: readonly LiveOffer[], context: OfferContext, rule: OfferDecision['rule'], discountIdOf: (index: number) => RecordId): PricedOrder {
  const basket = basketOf(lines);
  const picked = pickOffers(offers, { lines: basket }, context, rule);
  const ids = new Map(picked.discounts.map((discount, index) => [discount.discountId, discountIdOf(index)]));
  const onBill = picked.discounts.map((discount): DiscountInput => ({ ...discount, discountId: ids.get(discount.discountId) ?? discount.discountId }));
  const money: BillMoney | { readonly refused: string } = priceBill({ lines: basket, discounts: onBill, serviceCharge: { rateBp: 0, taxBase: 'outside' }, tax: { registered: false, display: 'exclusive' }, rounding: 'nearest 5 sen', cashback: sen(0) });
  if ('refused' in money) throw new Error(`the money engine refused an online order: ${money.refused}`);
  const priced = new Map(money.lines.map((line) => [line.lineId, line]));
  const offerOf = (discountId: string) => {
    const first = discountId.split('+')[0];
    return picked.decision.applied.find((applied) => applied.offer.offerId === first)?.offer ?? picked.decision.qualified.find((each) => each.offer.offerId === first)?.offer;
  };
  const discounts = picked.discounts.flatMap((discount): SaleDiscount[] => {
    const id = ids.get(discount.discountId);
    const given = money.discounts.find((each) => each.discountId === id);
    const offer = offerOf(discount.discountId);
    return id === undefined || given === undefined || offer === undefined || given.amount === 0 ? [] : [{ discountId: id, source: { kind: 'offer', offer }, amount: given.amount }];
  });
  const kept = new Set<string>(discounts.map((discount) => discount.discountId));
  const sold = lines.map((line): OnlineLine => {
    const money = priced.get(line.lineId);
    if (money === undefined) throw new Error(`the money engine did not price line ${line.lineId}`);
    return {
      ...line,
      taxClass: NO_TAX.taxClass as string as OnlineLine['taxClass'],
      discountShares: money.discountShares.filter((share) => kept.has(share.discountId)).map((share) => ({ discountId: share.discountId as RecordId, amount: share.amount })),
      discountedValue: money.discountedValue,
      serviceChargeShare: money.serviceChargeShare,
      taxRateBp: money.taxRateBp,
      tax: money.tax,
    };
  });
  const { totals } = money;
  return {
    lines: sold,
    discounts,
    totals: { menuAmount: totals.menuAmount, discounts: totals.discounts, netSales: totals.netSales, serviceCharge: totals.serviceCharge, tax: totals.tax, totalSales: totals.totalSales, fee: 0, rounding: totals.rounding, collected: totals.collected },
    offers: picked.decision,
  };
}
