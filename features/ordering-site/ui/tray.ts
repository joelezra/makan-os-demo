import type { InputOf, RecordId, RowOf } from '@makan/contracts';
import { DEFAULT_MINIMUM_GRAMS, statedTariff } from '../../bill-and-receipt/domain/values.ts';
import { OFFER_COMBINING, type OfferContext } from '../../crm/domain/values.ts';
import type { orderingSiteMenu } from '../../menu-catalogue/domain/index.ts';
import { offersSpice } from '../../menu-catalogue/domain/values.ts';
import type { DinerLines, DinerViewRow, feature } from '../domain/index.ts';
import { BOWLS_MOST, bowlPrice, isLinesProblem, priceOrder, readLines, saleLinesOf, type LinesProblem } from '../domain/values.ts';

/** The ordering site's menu as `ordering-site-menu` answers it (menu-catalogue, public). */
export type SiteMenuRow = RowOf<typeof orderingSiteMenu>;
type MenuItem = SiteMenuRow['menuItems'][number];
type Listing = MenuItem['listings'][number];

/** The lines `set diner lines` sends, as its schema takes them. */
export type DinerLinesInput = InputOf<(typeof feature)['commands']['set diner lines']['command']>['lines'];

export type Language = 'en' | 'zh' | 'ms';

interface SiteOption {
  readonly optionId: string;
  readonly name: string;
  readonly price: number;
}

/** An option group on a base: how many in all and of one, and the ingredient listing ids a bowl must hold for it to apply (none: always). */
export interface SiteOptionGroup {
  readonly optionGroupId: string;
  readonly name: string;
  readonly max: number;
  readonly mostOfOne: number;
  readonly onlyWith: readonly string[] | null;
  readonly options: readonly SiteOption[];
}

/** A soup or dry base: the bowl's base listing, its tariff per 100 g (shown per 50 g, J03), the fixed amount every bowl of it adds, whether it asks for a spice level, and its option groups. */
export interface Base {
  readonly listingId: string;
  readonly itemId: string;
  readonly name: string;
  readonly image: string | null;
  readonly senPer100g: number;
  readonly fixedAmount: number;
  readonly spicy: boolean;
  readonly soldOut: boolean;
  readonly groups: readonly SiteOptionGroup[];
}

interface Spice {
  readonly listingId: string;
  readonly name: string;
  readonly chillies: number;
}

interface Ingredient {
  readonly listingId: string;
  readonly itemId: string;
  readonly name: string;
  readonly image: string | null;
  readonly per: 'portion' | 'piece';
  readonly gramsEach: number;
  readonly label: string | null;
  readonly soldOut: boolean;
}

interface Counted {
  readonly listingId: string;
  readonly itemId: string;
  readonly name: string;
  readonly image: string | null;
  readonly kind: 'snack' | 'drink';
  readonly unitPrice: number;
  readonly soldOut: boolean;
}

interface IngredientTab {
  readonly id: string;
  readonly label: string | null;
  readonly ingredients: readonly Ingredient[];
}

/** The menu an outlet's page shows, and the one row it was read from, at that outlet: what the order is priced against, as the lock prices it. */
export interface SiteMenu {
  readonly bases: readonly Base[];
  readonly spices: readonly Spice[];
  readonly tabs: readonly IngredientTab[];
  readonly counted: readonly Counted[];
  readonly row: SiteMenuRow;
  readonly outletId: string;
}

const EMPTY_ROW: SiteMenuRow = { menuItems: [], categories: [], optionGroups: [], soldOut: [] };

const OTHER_TAB = 'other';

function nameIn(item: { readonly name: string; readonly nameMs: string | null; readonly nameZh: string | null }, language: Language): string {
  if (language === 'ms') return item.nameMs ?? item.name;
  if (language === 'zh') return item.nameZh ?? item.name;
  return item.name;
}

function placeKey(listing: Listing): readonly [number, number, number] {
  const place = listing.cabinetPlace;
  return place === null ? [1, listing.position, 0] : [0, place.cabinet, place.trayPosition];
}

function byPlace(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * The menu an outlet's page shows, from the one public row: bases, spice
 * levels, ingredients by tab and the counted sides and drinks, each named in
 * the page's language and marked sold out at `outletId`. `imageOf` makes a
 * picture's address from its media id (the kit's media url).
 */
export function siteMenuOf(row: SiteMenuRow | undefined, outletId: string, language: Language, imageOf: (mediaId: string) => string): SiteMenu {
  if (row === undefined) return { bases: [], spices: [], tabs: [], counted: [], row: EMPTY_ROW, outletId };
  const soldOut = new Set(row.soldOut.find((at) => at.outletId === outletId)?.items ?? []);
  const bases: Base[] = [];
  const spices: (Spice & { readonly position: number })[] = [];
  const placed: { readonly ingredient: Ingredient; readonly category: string | null; readonly at: readonly [number, number, number] }[] = [];
  const counted: (Counted & { readonly position: number })[] = [];
  const listingsOfItem = (itemId: string) => row.menuItems.find((one) => one.itemId === itemId)?.listings.map((at) => at.listingId) ?? [];
  const groupsOf = (listing: Listing): readonly SiteOptionGroup[] =>
    listing.optionGroups.flatMap((id) => {
      const group = row.optionGroups.find((one) => one.optionGroupId === id);
      if (group === undefined || group.options.length === 0) return [];
      const options = group.options.map((option) => ({ optionId: option.optionId, name: nameIn(option, language), price: option.price }));
      return [{ optionGroupId: group.optionGroupId, name: nameIn(group, language), max: group.max, mostOfOne: group.mostOfOne, onlyWith: group.onlyWith === null ? null : listingsOfItem(group.onlyWith), options }];
    });
  for (const item of row.menuItems) {
    const name = nameIn(item, language);
    const image = item.image === null ? null : imageOf(item.image);
    const out = soldOut.has(item.itemId);
    for (const listing of item.listings) {
      const { price } = listing;
      switch (price.section) {
        case 'base':
          bases.push({ listingId: listing.listingId, itemId: item.itemId, name, image, senPer100g: price.senPer100g, fixedAmount: price.fixedAmount, spicy: offersSpice(price), soldOut: out, groups: groupsOf(listing) });
          break;
        case 'spice':
          spices.push({ listingId: listing.listingId, name, chillies: price.chillies, position: listing.position });
          break;
        case 'ingredient': {
          const sold = price.sold;
          const ingredient: Ingredient =
            sold.per === 'portion'
              ? { listingId: listing.listingId, itemId: item.itemId, name, image, per: 'portion', gramsEach: sold.grams, label: sold.label, soldOut: out }
              : { listingId: listing.listingId, itemId: item.itemId, name, image, per: 'piece', gramsEach: item.pieceGrams ?? 0, label: null, soldOut: out };
          placed.push({ ingredient, category: item.category, at: placeKey(listing) });
          break;
        }
        case 'add-on':
        case 'drink':
          counted.push({ listingId: listing.listingId, itemId: item.itemId, name, image, kind: price.section === 'drink' ? 'drink' : 'snack', unitPrice: price.unitPrice, soldOut: out, position: listing.position });
          break;
      }
    }
  }
  placed.sort((a, b) => byPlace(a.at, b.at) || (a.ingredient.listingId < b.ingredient.listingId ? -1 : 1));
  const firstAt = new Map<string, readonly [number, number, number]>();
  for (const one of placed) if (!firstAt.has(one.category ?? OTHER_TAB)) firstAt.set(one.category ?? OTHER_TAB, one.at);
  const local = new Map(row.categories.map((at) => [at.category as string, at]));
  const tabs = [...firstAt.entries()]
    .sort(([a, at], [b, bt]) => Number(a === OTHER_TAB) - Number(b === OTHER_TAB) || byPlace(at, bt))
    .map(([id]): IngredientTab => {
      const names = local.get(id);
      const label = id === OTHER_TAB ? null : nameIn({ name: id, nameMs: names?.nameMs ?? null, nameZh: names?.nameZh ?? null }, language);
      return { id, label, ingredients: placed.filter((one) => (one.category ?? OTHER_TAB) === id).map((one) => one.ingredient) };
    });
  return {
    bases: bases.sort((a, b) => a.name.localeCompare(b.name)),
    spices: spices.sort((a, b) => a.chillies - b.chillies || a.position - b.position).map(({ listingId, name, chillies }) => ({ listingId, name, chillies })),
    tabs,
    counted: counted.sort((a, b) => Number(a.kind === 'drink') - Number(b.kind === 'drink') || a.position - b.position).map(({ listingId, itemId, name, image, kind, unitPrice, soldOut }) => ({ listingId, itemId, name, image, kind, unitPrice, soldOut })),
    row,
    outletId,
  };
}

/** One bowl as the page builds it: its base and spice listings, and the portions of each ingredient listing. */
export interface BowlDraft {
  readonly bowlId: string;
  readonly base: string | null;
  readonly spice: string | null;
  readonly fill: Readonly<Record<string, number>>;
  readonly choices: Readonly<Record<string, number>>;
}

/** The diner's tray: the bowls, and the count of each side or drink with the line it is sent as. */
export interface TrayDraft {
  readonly bowls: readonly BowlDraft[];
  readonly counted: Readonly<Record<string, { readonly lineId: string; readonly count: number }>>;
}

/** The lightest bowl an online order takes at an outlet: the outlet's own minimum where it set one (as the server checks it), else the kiosk's default (bill-and-receipt). */
export const minimumGrams = (outlet: { readonly minimumGrams: number | null } | undefined): number => outlet?.minimumGrams ?? DEFAULT_MINIMUM_GRAMS;

const MOST_PORTIONS = 20;

export const emptyTray = (bowlId: string): TrayDraft => ({ bowls: [{ bowlId, base: null, spice: null, fill: {}, choices: {} }], counted: {} });

const ingredientsOf = (menu: SiteMenu): ReadonlyMap<string, Ingredient> => new Map(menu.tabs.flatMap((tab) => tab.ingredients.map((one) => [one.listingId, one] as const)));

export function baseOf(menu: SiteMenu, bowl: BowlDraft): Base | undefined {
  return menu.bases.find((base) => base.listingId === bowl.base);
}

/** A bowl's weight: each ingredient's portions times its grams (a piece with no piece weight counts none). */
export function gramsOf(menu: SiteMenu, bowl: BowlDraft): number {
  const ingredients = ingredientsOf(menu);
  return Object.entries(bowl.fill).reduce((sum, [listingId, portions]) => sum + portions * (ingredients.get(listingId)?.gramsEach ?? 0), 0);
}

const asLines = (lines: DinerLinesInput): DinerLines => lines as DinerLines;

const NO_OFFERS_CONTEXT = (outletId: string): OfferContext => ({
  outletId,
  diningMode: 'pickup',
  at: { date: '', weekday: 'mon', minutes: 0 },
  businessDay: '',
  groupSize: 1,
  groupOrder: false,
  memberOf: () => null,
  segmentsOf: () => [],
  used: () => ({ byMember: 0, inAll: 0, sen: 0 }),
});

const placeholderId = (parent: string, ordinal: number): RecordId => `${parent}:${String(ordinal)}` as RecordId;

/** What the tray costs, priced by the domain as the lock prices it: each bowl's amount (its grams at its base's tariff per 100 g, plus the base's fixed amount) by bowl id, and the total to pay with the money engine's rounding. */
export interface DraftPrice {
  readonly bowls: Readonly<Record<string, number>>;
  readonly total: number;
}

/**
 * The tray priced by the ordering site's own pricing (domain/lines.values.ts:
 * `readLines`, `bowlPrice`, `priceOrder`), so the page shows what the lock
 * charges; or why its lines cannot stand (an item sold out since it was put
 * in). The group's automatic offers are the owner's to read (`live-offers`),
 * so the page prices with none: when one applies, `start share payment`
 * answers `total changed` with the total the diner then sees and pays.
 */
export function draftPriceOf(menu: SiteMenu, tray: TrayDraft): DraftPrice | LinesProblem {
  const read = readLines(asLines(linesOf(menu, tray)), menu.row, menu.outletId, false);
  if (isLinesProblem(read)) return read;
  const bowls = Object.fromEntries(read.bowls.map((bowl) => [bowl.bowlId, bowlPrice(bowl).menuAmount as number]));
  if (read.bowls.length === 0 && read.counted.length === 0) return { bowls, total: 0 };
  const lines = saleLinesOf(read, placeholderId('diner', 0), placeholderId);
  const priced = priceOrder(lines, [], NO_OFFERS_CONTEXT(menu.outletId), OFFER_COMBINING[0], (index) => placeholderId('discount', index));
  return { bowls, total: priced.totals.collected };
}

/** Whether what `draftPriceOf` answered is why the tray cannot stand. */
export const isDraftProblem = (priced: DraftPrice | LinesProblem): priced is LinesProblem => 'refusal' in priced;

/** A base's tariff per 50 g, the unit every weighed price a customer reads is in (J03), rounded as the kiosk and the receipt state it. */
export const per50gOf = (base: Pick<Base, 'senPer100g'>): number => statedTariff(base.senPer100g);

/** How far a bowl is toward and past the minimum: `start` empty, `short` by `missing` grams, `enough`, or `big` at twice the minimum. */
export type Fullness = { readonly kind: 'start' } | { readonly kind: 'short'; readonly missing: number } | { readonly kind: 'enough' } | { readonly kind: 'big' };

export function fullnessOf(grams: number, minimum: number): Fullness {
  if (grams === 0) return { kind: 'start' };
  if (grams < minimum) return { kind: 'short', missing: minimum - grams };
  return grams >= 2 * minimum ? { kind: 'big' } : { kind: 'enough' };
}

/** Whether the tray can be paid for: at least one bowl, each with a base, its spice when the base asks for one, and at least the minimum weight. */
export function trayReady(menu: SiteMenu, tray: TrayDraft, minimum: number): boolean {
  return (
    tray.bowls.length > 0 &&
    tray.bowls.every((bowl) => {
      const base = baseOf(menu, bowl);
      return base !== undefined && (!base.spicy || bowl.spice !== null || menu.spices.length === 0) && gramsOf(menu, bowl) >= minimum;
    })
  );
}

const clamp = (n: number): number => Math.max(0, Math.min(MOST_PORTIONS, n));

/** The tray with one bowl's portions of an ingredient moved by `by`, kept between none and MOST_PORTIONS. */
export function withPortions(tray: TrayDraft, bowlId: string, listingId: string, by: number): TrayDraft {
  return {
    ...tray,
    bowls: tray.bowls.map((bowl) => {
      if (bowl.bowlId !== bowlId) return bowl;
      const { [listingId]: held = 0, ...others } = bowl.fill;
      const now = clamp(held + by);
      return { ...bowl, fill: now === 0 ? others : { ...others, [listingId]: now } };
    }),
  };
}

/** The tray with a side's or drink's count moved by `by`; a new line takes `lineId`. */
export function withCount(tray: TrayDraft, listingId: string, by: number, lineId: string): TrayDraft {
  const { [listingId]: held, ...others } = tray.counted;
  const now = clamp((held?.count ?? 0) + by);
  return { ...tray, counted: now === 0 ? others : { ...others, [listingId]: { lineId: held?.lineId ?? lineId, count: now } } };
}

/** The option groups a bowl is asked now: its base's, each that applies only with an ingredient once the bowl holds it. */
export function groupsOn(menu: SiteMenu, bowl: BowlDraft): readonly SiteOptionGroup[] {
  const groups = baseOf(menu, bowl)?.groups ?? [];
  return groups.filter((group) => group.onlyWith === null || group.onlyWith.some((listingId) => (bowl.fill[listingId] ?? 0) > 0));
}

/** The tray with how many of one option a bowl takes, kept to its group's most of one and most in all; one in a group of one replaces the last. */
export function withChoice(tray: TrayDraft, bowlId: string, group: SiteOptionGroup, optionId: string, count: number): TrayDraft {
  return {
    ...tray,
    bowls: tray.bowls.map((bowl) => {
      if (bowl.bowlId !== bowlId) return bowl;
      const inGroup = new Set(group.options.map((option) => option.optionId));
      const kept = Object.entries(bowl.choices).filter(([id]) => id !== optionId && (group.max !== 1 || !inGroup.has(id)));
      const used = kept.filter(([id]) => inGroup.has(id)).reduce((sum, [, n]) => sum + n, 0);
      const now = Math.max(0, Math.min(count, group.mostOfOne, group.max - used));
      return { ...bowl, choices: Object.fromEntries(now === 0 ? kept : [...kept, [optionId, now]]) };
    }),
  };
}

export function withBowl(tray: TrayDraft, bowlId: string, change: Partial<Pick<BowlDraft, 'base' | 'spice' | 'choices'>>): TrayDraft {
  return { ...tray, bowls: tray.bowls.map((bowl) => (bowl.bowlId === bowlId ? { ...bowl, ...change } : bowl)) };
}

/** Another bowl on the same base and spice as the last, empty; none past BOWLS_MOST. */
export function withNewBowl(tray: TrayDraft, bowlId: string): TrayDraft {
  if (tray.bowls.length >= BOWLS_MOST) return tray;
  const last = tray.bowls.at(-1);
  return { ...tray, bowls: [...tray.bowls, { bowlId, base: last?.base ?? null, spice: last?.spice ?? null, fill: {}, choices: {} }] };
}

export function withoutBowl(tray: TrayDraft, bowlId: string): TrayDraft {
  return tray.bowls.length <= 1 ? tray : { ...tray, bowls: tray.bowls.filter((bowl) => bowl.bowlId !== bowlId) };
}

/** The lines `set diner lines` sends for the tray: each bowl with a base and anything in it, and the sides as snacks and drinks. */
export function linesOf(menu: SiteMenu, tray: TrayDraft): DinerLinesInput {
  const bowls = tray.bowls.flatMap((bowl) => {
    const fill = Object.entries(bowl.fill).map(([ingredient, portions]) => ({ ingredient, portions }));
    const choices = groupsOn(menu, bowl).flatMap((group) => group.options.flatMap((option) => {
      const count = bowl.choices[option.optionId] ?? 0;
      return count > 0 ? [{ option: option.optionId, count }] : [];
    }));
    return bowl.base === null || fill.length === 0 ? [] : [{ bowlId: bowl.bowlId, base: bowl.base, spice: bowl.spice, fill, choices }];
  });
  const lines = Object.entries(tray.counted).map(([listing, line]) => ({ listing, line, kind: menu.counted.find((one) => one.listingId === listing)?.kind }));
  const counted = (kind: Counted['kind']) => lines.filter((one) => one.kind === kind).map((one) => ({ lineId: one.line.lineId, listing: one.listing, choices: [], count: one.line.count }));
  return { bowls, drinks: counted('drink'), snacks: counted('snack') };
}

/** The tray a diner's lines hold, as `diner-view` shows them after a reload; an empty one starts with `bowlId`. */
export function trayOf(lines: DinerViewRow['lines'], bowlId: string): TrayDraft {
  if (lines.bowls.length === 0 && lines.drinks.length === 0 && lines.snacks.length === 0) return emptyTray(bowlId);
  const bowls: BowlDraft[] = lines.bowls.map((bowl) => ({ bowlId: bowl.bowlId, base: bowl.base, spice: bowl.spice, fill: Object.fromEntries(bowl.fill.map((one) => [one.ingredient, one.portions])), choices: Object.fromEntries(bowl.choices.map((one) => [one.option, one.count])) }));
  const counted = Object.fromEntries([...lines.drinks, ...lines.snacks].map((line) => [line.listing, { lineId: line.lineId, count: line.count }]));
  return { bowls: bowls.length === 0 ? emptyTray(bowlId).bowls : bowls, counted };
}
