import type { MarketFormat, ShownRow } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import { STATION_SOURCES, isOwnListing, type MENU } from '../domain/values.ts';
import { ti } from './item-strings.ts';

/** A row of the `menu-items` projection, as the menu item page reads it. */
export type MenuItem = ShownRow<typeof feature, typeof MENU.menuItems>;
/** A row of the `option-groups` projection. */
export type Group = ShownRow<typeof feature, typeof MENU.optionGroups>;
/** One listing of a menu item. */
export type Listing = MenuItem['listings'][number];
/** A listing's price as `set listing` takes it. */
export type Price = Listing['price'];
/** The menu section an item sells in. */
export type Section = Price['section'];

/** The grams a customer reads every weighed price per (J03). */
export const SHOWN_GRAMS = 50;
const PER_100G = 100 / SHOWN_GRAMS;
/** The most picks a group may ask for: the most options a group holds. */
export const MOST_PICKS = 20;

const ADD_ON_MOST_OF_ONE = 2;
const ORDERING_SITE = 'ordering site' as const;
const LAST_POSITION = 999;

type PortionLabel = Extract<Extract<Price, { readonly section: 'ingredient' }>['sold'], { readonly per: 'portion' }>['label'];

/** The price boxes as typed, by section. */
export type PriceDraft =
  | { readonly section: 'base'; readonly per50: string; readonly fixed: string; readonly spice: boolean }
  | { readonly section: 'add-on'; readonly unit: string }
  | { readonly section: 'drink'; readonly unit: string }
  | { readonly section: 'spice'; readonly chillies: string }
  | { readonly section: 'ingredient'; readonly per: 'portion'; readonly per50: string; readonly grams: string; readonly label: PortionLabel }
  | { readonly section: 'ingredient'; readonly per: 'piece'; readonly piece: string };

/** One option of a group as typed. */
export interface OptionDraft {
  readonly key: string;
  readonly optionId?: string;
  readonly name: string;
  readonly nameMs: string | null;
  readonly nameZh: string | null;
  readonly price: string;
  readonly usesItem: string | null;
}

/** One option group as typed; `optionGroupId` once the group is saved. */
export interface GroupDraft {
  readonly key: string;
  readonly optionGroupId?: string;
  readonly name: string;
  readonly nameMs: string | null;
  readonly nameZh: string | null;
  readonly min: string;
  readonly max: string;
  readonly mostOfOne: string;
  readonly defaultKey: string | null;
  readonly shownAs: Group['shownAs'];
  readonly onlyWith: string | null;
  readonly options: readonly OptionDraft[];
}

/** The whole page as typed: `price` is null on an item not on sale yet until its kind is picked. */
export interface Draft {
  readonly price: PriceDraft | null;
  readonly site: boolean;
  readonly groups: readonly GroupDraft[];
  readonly image: string | null;
}

/** One thing to fix before a save: where (`at`), the field's label, and what to do. */
export interface Found {
  readonly at: string;
  readonly label: string;
  readonly message: string;
}

/** What a save would send as the listing's price, or what to fix first. */
export type Checked = { readonly ok: true; readonly price: Price } | { readonly ok: false; readonly found: readonly Found[] };

let made = 0;
const nextKey = (): string => {
  made += 1;
  return `new-${String(made)}`;
};

const typedOf = (format: MarketFormat, minor: number): string => (minor / 10 ** format.facts.currency.minorUnits).toFixed(format.facts.currency.minorUnits);

/** What was typed as an amount in minor units, an empty box as zero, or null when it is not an amount. */
export function amountZeroAllowed(format: MarketFormat, typed: string): number | null {
  const bare = typed.replace(format.facts.currency.symbol, '').trim();
  if (bare === '' || /^0+(\.0*)?$/.test(bare)) return 0;
  return format.parseMoney(bare);
}

/** A saved price as the boxes show it: a weighed price per 50 g, never per 100 g (J03). */
export function priceDraftOf(format: MarketFormat, price: Price): PriceDraft {
  switch (price.section) {
    case 'base':
      return { section: 'base', per50: typedOf(format, price.senPer100g / PER_100G), fixed: typedOf(format, price.fixedAmount), spice: price.spice === true };
    case 'add-on':
    case 'drink':
      return { section: price.section, unit: typedOf(format, price.unitPrice) };
    case 'spice':
      return { section: 'spice', chillies: String(price.chillies) };
    case 'ingredient':
      return price.sold.per === 'portion'
        ? { section: 'ingredient', per: 'portion', per50: typedOf(format, (price.sold.price * SHOWN_GRAMS) / price.sold.grams), grams: String(price.sold.grams), label: price.sold.label }
        : { section: 'ingredient', per: 'piece', piece: typedOf(format, price.sold.price) };
  }
}

/** Empty price boxes for an item first put on sale in a section: a soup asks for a spice level until the owner says it never does. */
export function emptyPriceDraft(section: Section): PriceDraft {
  switch (section) {
    case 'base':
      return { section: 'base', per50: '', fixed: '0.00', spice: true };
    case 'add-on':
    case 'drink':
      return { section, unit: '' };
    case 'spice':
      return { section: 'spice', chillies: '0' };
    case 'ingredient':
      return { section: 'ingredient', per: 'portion', per50: '', grams: String(SHOWN_GRAMS), label: null };
  }
}

/** A saved group as the boxes show it. */
export function groupDraftOf(format: MarketFormat, group: Group): GroupDraft {
  return {
    key: group.optionGroupId,
    optionGroupId: group.optionGroupId,
    name: group.name,
    nameMs: group.nameMs,
    nameZh: group.nameZh,
    min: String(group.min),
    max: String(group.max),
    mostOfOne: String(group.mostOfOne),
    defaultKey: group.defaultOption,
    shownAs: group.shownAs,
    onlyWith: group.onlyWith,
    options: group.options.map((option) => ({ key: option.optionId, optionId: option.optionId, name: option.name, nameMs: option.nameMs, nameZh: option.nameZh, price: typedOf(format, option.price), usesItem: option.usesItem })),
  };
}

/** The item's own listing: the one that shares its id. */
export const ownListingOf = (item: MenuItem): Listing | undefined => item.listings.find((listing) => isOwnListing(listing, item.itemId));

/** The page as saved: the own listing's price, groups and order sources, or empty boxes on an item not on sale yet. */
export function draftOf(format: MarketFormat, item: MenuItem, groups: readonly Group[]): Draft {
  const own = ownListingOf(item);
  if (own === undefined) return { price: null, site: false, groups: [], image: item.image };
  return {
    price: priceDraftOf(format, own.price),
    site: own.orderSources.includes(ORDERING_SITE),
    groups: own.optionGroups.flatMap((id) => {
      const group = groups.find((each) => each.optionGroupId === id);
      return group === undefined ? [] : [groupDraftOf(format, group)];
    }),
    image: item.image,
  };
}

/** An empty option, or one named and priced. */
export const optionDraft = (name = '', price = '0.00', from: Partial<Pick<OptionDraft, 'nameMs' | 'nameZh' | 'usesItem'>> = {}): OptionDraft => ({
  key: nextKey(),
  name,
  nameMs: from.nameMs ?? null,
  nameZh: from.nameZh ?? null,
  price,
  usesItem: from.usesItem ?? null,
});

const groupOf = (made: Pick<GroupDraft, 'name' | 'min' | 'max' | 'options'> & Partial<Pick<GroupDraft, 'mostOfOne'>>): GroupDraft => ({ key: nextKey(), nameMs: null, nameZh: null, mostOfOne: '1', defaultKey: null, shownAs: 'chips', onlyWith: null, ...made });

/**
 * The Add-ons group as it starts: named Add-ons (Joel), with one empty option
 * for the owner to name and price, each taken up to twice (Joel 2026-12-15:
 * x1 or x2, and both). It takes no add-on item on sale, since the stations
 * sell those as snacks on their own (Potato Chips), never in a bowl.
 */
export const addOnsGroup = (): GroupDraft => groupOf({ name: ti.options.templates.addOns, min: '0', max: String(ADD_ON_MOST_OF_ONE), mostOfOne: String(ADD_ON_MOST_OF_ONE), options: [optionDraft()] });

/** The items a bowl can hold that a group may need: each still offered with an ingredient listing, by name. */
export function bowlItemsOf(items: readonly MenuItem[]): readonly MenuItem[] {
  return items.filter((item) => item.active && item.listings.some((listing) => listing.price.section === 'ingredient')).toSorted((a, b) => a.name.localeCompare(b.name));
}

/**
 * The group with one more empty option. A group that takes more than one of
 * an option (Add-ons) and whose Most picks let every option be taken in full
 * keeps doing so: two eggs and two cheese, not two in all.
 */
export function withOption(group: GroupDraft): GroupDraft {
  const ofOne = whole(group.mostOfOne);
  const max = whole(group.max);
  const full = ofOne !== null && ofOne > 1 && max === group.options.length * ofOne;
  return { ...group, options: [...group.options, optionDraft()], ...(full && { max: String(max + ofOne) }) };
}

/** The group without one option: Most picks comes down with it where it would ask for more than the options give. */
export function withoutOption(group: GroupDraft, key: string): GroupDraft {
  const options = group.options.filter((kept) => kept.key !== key);
  const ofOne = whole(group.mostOfOne);
  const max = whole(group.max);
  const most = ofOne === null ? null : Math.max(1, options.length * ofOne);
  return { ...group, options, defaultKey: group.defaultKey === key ? null : group.defaultKey, ...(max !== null && most !== null && max > most && { max: String(most) }) };
}

/** A group the owner names and fills: one empty option, picked at most once. */
export const blankGroup = (): GroupDraft => groupOf({ name: '', min: '0', max: '1', options: [optionDraft()] });

/** The place a new own listing takes: after every own listing in its section, at most the last place. */
export function nextPosition(items: readonly MenuItem[], section: Section): number {
  const taken = items.flatMap((item) => {
    const own = ownListingOf(item);
    return own?.price.section === section ? [own.position] : [];
  });
  return taken.length === 0 ? 0 : Math.min(LAST_POSITION, Math.max(...taken) + 1);
}

/** A place an order for a listing comes from. */
export type OrderSource = Listing['orderSources'][number];

/** Where an own listing sells: the stations for every section they sell, and the ordering site when ticked; an ingredient sells on the ordering site only. */
export function orderSourcesOf(section: Section, site: boolean, kept: readonly OrderSource[] = STATION_SOURCES): OrderSource[] {
  if (section === 'ingredient') return [ORDERING_SITE];
  const stations = kept.filter((source) => source !== ORDERING_SITE);
  return site ? [...stations, ORDERING_SITE] : stations;
}

const whole = (typed: string): number | null => (/^\d+$/.test(typed.trim()) ? Number.parseInt(typed.trim(), 10) : null);

/** A field's id on the page, so a problem links to its box. */
export const anchorOf = (at: string): string => `fix-${at}`;

/**
 * What a save would send as the price, or every box to fix first, each with
 * words for that box: a price above zero, an amount that may be zero, a whole
 * count in its range. No group may need a pick yet, because the kiosk and the
 * ordering site do not show options to customers: a group that needed one
 * would refuse every online checkout of the item.
 */
export function checkDraft(format: MarketFormat, draft: Draft): Checked {
  const found: Found[] = [];
  const money = (at: string, label: string, typed: string, zeroOk: boolean, notAnAmount = ti.price.notAnAmount, blankOk = true): number => {
    const sen = !blankOk && typed.trim() === '' ? null : amountZeroAllowed(format, typed);
    if (sen === null || (!zeroOk && sen === 0)) {
      found.push({ at, label, message: zeroOk ? notAnAmount : ti.price.notAPrice });
      return 0;
    }
    return sen;
  };
  const p = draft.price;
  let price: Price | null = null;
  if (p === null) found.push({ at: 'section', label: ti.basics.sellsAs, message: ti.basics.needsKind });
  else if (p.section === 'base') price = { section: 'base', senPer100g: money('per50', ti.price.per50g, p.per50, false) * PER_100G, fixedAmount: money('fixed', ti.price.perBowl, p.fixed, true), spice: p.spice };
  else if (p.section === 'add-on' || p.section === 'drink') price = { section: p.section, unitPrice: money('unit', ti.price.unit, p.unit, true, ti.price.notAnAmount, false) };
  else if (p.section === 'spice') {
    const chillies = whole(p.chillies);
    if (chillies === null || chillies > 5) found.push({ at: 'chillies', label: ti.price.chillies, message: ti.price.chilliesRange });
    price = { section: 'spice', chillies: chillies ?? 0 };
  } else if (p.per === 'portion') {
    const per50 = money('per50', ti.price.per50g, p.per50, false);
    const grams = whole(p.grams);
    const portion = (per50 * (grams ?? 0)) / SHOWN_GRAMS;
    if (grams === null || grams < 1 || grams > 10_000) found.push({ at: 'grams', label: ti.price.portionGrams, message: ti.price.gramsRange });
    else if (!Number.isInteger(portion)) found.push({ at: 'per50', label: ti.price.per50g, message: ti.price.notWhole });
    price = { section: 'ingredient', sold: { per: 'portion', grams: grams ?? 0, price: portion, label: p.label } };
  } else price = { section: 'ingredient', sold: { per: 'piece', price: money('piece', ti.price.piece, p.piece, false) } };
  draft.groups.forEach((group) => {
    const min = whole(group.min);
    const max = whole(group.max);
    const ofOne = whole(group.mostOfOne);
    if (ofOne === null || ofOne < 1 || ofOne > MOST_PICKS) found.push({ at: `${group.key}:mostOfOne`, label: ti.options.mostOfOne, message: ti.options.mostOfOneRange });
    if (group.name.trim() === '') found.push({ at: `${group.key}:name`, label: ti.options.groupName, message: ti.options.needsName });
    const empty = group.options.find((each) => each.name.trim() === '');
    if (empty !== undefined) found.push({ at: `${empty.key}:name`, label: group.name || ti.options.groupName, message: ti.options.needsOption });
    if (min === null || max === null || max < 1 || min > max) found.push({ at: `${group.key}:min`, label: ti.options.fewest, message: ti.options.fewestMoreThanMost });
    else if (min > 0) found.push({ at: `${group.key}:min`, label: ti.options.fewest, message: ti.options.noPickNeededYet });
    else if (ofOne !== null && max > group.options.length * ofOne) found.push({ at: `${group.key}:max`, label: ti.options.most, message: ti.options.mostMoreThanOptions });
    group.options.forEach((each, index) => {
      money(`${each.key}:price`, ti.options.optionPrice(index), each.price, true, ti.options.extraNotAnAmount);
    });
  });
  return found.length > 0 || price === null ? { ok: false, found } : { ok: true, price };
}

/** What `set option group` takes for a group as typed: with its id once saved, so a second save changes the group and never makes another. */
export function groupBodyOf(format: MarketFormat, group: GroupDraft) {
  const max = Number.parseInt(group.max, 10);
  const index = group.options.findIndex((each) => each.key === group.defaultKey);
  return {
    ...(group.optionGroupId !== undefined && { optionGroupId: group.optionGroupId }),
    name: group.name.trim(),
    nameMs: group.nameMs,
    nameZh: group.nameZh,
    min: Number.parseInt(group.min, 10),
    max,
    mostOfOne: Math.min(Number.parseInt(group.mostOfOne, 10), max),
    defaultOption: index === -1 ? null : index,
    shownAs: group.shownAs,
    onlyWith: group.onlyWith,
    options: group.options.map((each) => ({
      ...(each.optionId !== undefined && { optionId: each.optionId }),
      name: each.name.trim(),
      nameMs: each.nameMs,
      nameZh: each.nameZh,
      price: amountZeroAllowed(format, each.price) ?? 0,
      usesItem: each.usesItem,
    })),
  };
}

/**
 * The groups a save sends: each new one, and each whose body differs from the
 * group as stored. A group the owner already made and adds as it is (to this
 * item or another) is kept by its id alone, since `set option group` answers
 * an unchanged group with no event and so no ids to read back.
 */
export function groupsToSend(format: MarketFormat, stored: readonly Group[], draft: Draft): readonly GroupDraft[] {
  return draft.groups.filter((group) => {
    if (group.optionGroupId === undefined) return true;
    const was = stored.find((each) => each.optionGroupId === group.optionGroupId);
    return was === undefined || JSON.stringify(groupBodyOf(format, groupDraftOf(format, was))) !== JSON.stringify(groupBodyOf(format, group));
  });
}

const groupIdsOf = (draft: Draft): readonly string[] => draft.groups.flatMap((group) => (group.optionGroupId === undefined ? [] : [group.optionGroupId]));
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Whether a save has anything for `set listing`: an item not on sale yet, or a price, ordering site tick or list of groups the owner changed since the page loaded. A photo-only save sends none. */
export function listingTouched(saved: Draft, draft: Draft, groupIds: readonly string[]): boolean {
  return saved.price === null || !same(saved.price, draft.price) || saved.site !== draft.site || !same(groupIdsOf(saved), groupIds);
}

/** What `set listing` takes from the menu item page. */
export interface ListingBody {
  readonly itemId: string;
  readonly listingId?: string;
  readonly price: Price;
  readonly position: number;
  readonly orderSources: readonly OrderSource[];
  readonly optionGroups: readonly string[];
}

/**
 * The listing a save sends, built from the rows read just before sending:
 * only what the owner changed comes from the page, the rest as it stands now,
 * so a page left open never puts back a price, tick or group list another
 * screen set since it loaded. A price the owner typed over one that changed
 * elsewhere meanwhile stops, so neither change is lost unseen.
 */
export function listingSendOf(input: { readonly loaded: MenuItem; readonly rows: readonly MenuItem[]; readonly saved: Draft; readonly draft: Draft; readonly price: Price; readonly groupIds: readonly string[] }): { readonly send: ListingBody } | { readonly stop: 'taken off' | 'changed elsewhere' } {
  const { loaded, rows, saved, draft, groupIds } = input;
  const now = rows.find((each) => each.itemId === loaded.itemId);
  if (now === undefined || !now.active) return { stop: 'taken off' };
  const was = ownListingOf(loaded);
  const listing = ownListingOf(now);
  const priceTyped = saved.price === null || !same(saved.price, draft.price);
  if (priceTyped && listing !== undefined && !same(listing.price, was?.price)) return { stop: 'changed elsewhere' };
  if (listing === undefined) {
    return { send: { itemId: loaded.itemId, price: input.price, position: nextPosition(rows, input.price.section), orderSources: orderSourcesOf(input.price.section, draft.site), optionGroups: groupIds } };
  }
  return {
    send: {
      itemId: loaded.itemId,
      listingId: listing.listingId,
      price: priceTyped ? input.price : listing.price,
      position: listing.position,
      orderSources: saved.site === draft.site ? listing.orderSources : orderSourcesOf(listing.price.section, draft.site, listing.orderSources),
      optionGroups: same(groupIdsOf(saved), groupIds) ? listing.optionGroups : groupIds,
    },
  };
}

/**
 * The draft once `set option group` accepted a group: the group now holds its
 * id, and each option its id in the order sent, so a save that stops later and
 * is tried again changes that group instead of making a second one.
 */
export function withSavedGroup(draft: Draft, key: string, saved: { readonly optionGroupId: string; readonly optionIds: readonly string[] }): Draft {
  return {
    ...draft,
    groups: draft.groups.map((group) =>
      group.key === key
        ? {
            ...group,
            optionGroupId: saved.optionGroupId,
            options: group.options.map((each, index) => {
              const optionId = saved.optionIds[index];
              return optionId === undefined ? each : { ...each, optionId };
            }),
          }
        : group,
    ),
  };
}

/** The ids an accepted `option group set` event holds: the group's, and each option's in order. */
export function savedGroupOf(payload: unknown): { readonly optionGroupId: string; readonly optionIds: readonly string[] } | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { optionGroupId, options } = payload as { readonly optionGroupId?: unknown; readonly options?: unknown };
  if (typeof optionGroupId !== 'string') return null;
  const optionIds = Array.isArray(options) ? options.flatMap((each: unknown) => (typeof each === 'object' && each !== null && typeof (each as { optionId?: unknown }).optionId === 'string' ? [(each as { optionId: string }).optionId] : [])) : [];
  return { optionGroupId, optionIds };
}

/** The ids of a group the cloud accepted with no event, since it already held it as sent: the ids the page sent, when it sent every one. */
export function keptGroupOf(group: GroupDraft): { readonly optionGroupId: string; readonly optionIds: readonly string[] } | null {
  const optionIds = group.options.flatMap((each) => (each.optionId === undefined ? [] : [each.optionId]));
  return group.optionGroupId === undefined || optionIds.length !== group.options.length ? null : { optionGroupId: group.optionGroupId, optionIds };
}
