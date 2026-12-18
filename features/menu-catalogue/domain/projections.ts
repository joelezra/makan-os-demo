import { z } from 'zod';
import { GROUP_ROW, Instant, ItemCode, MediaId, MenuItemId, OutletId, StaffId, StationId, defineProjection } from '@makan/contracts';
import { Category, CategoryLocalNamesSet, ItemCreated, ItemDeactivated, ItemLocalNamesSet, ItemName, ItemUpdated, PieceGrams } from '../../menu-item-list/domain/index.ts';
import { CabinetPlace, CalendarDate, ItemCost, ListingId, ListingPrice, MenuItemLook, OptionGroupId, Position, SenAmount } from './commands.ts';
import { CabinetPlaceSet, ItemCostSet, ItemImageSet, ItemMarkedAvailable, ItemMarkedSoldOut, ListingFacts, ListingRemoved, ListingSet, MenuItemLookSet, OptionGroupFacts, OptionGroupSet, PriceOrTariffChanged } from './events.ts';
import { isOwnListing } from './values.ts';

const MenuListing = ListingFacts.extend({ cabinetPlace: CabinetPlace.nullable() });
type Listing = z.infer<typeof MenuListing>;

/** The row's own-listing fields read from its listings: an item's own listing shares the item's id and is always first. */
function withListings<R extends { readonly itemId: string }>(row: R, listings: readonly Listing[]): R & { price: ListingPrice | null; position: number | null; listings: Listing[] } {
  const own = listings.find((listing) => isOwnListing(listing, row.itemId));
  if (own === undefined) return { ...row, price: null, position: null, listings: [...listings] };
  return { ...row, price: own.price, position: own.position, listings: [own, ...listings.filter((listing) => listing !== own)] };
}

/**
 * One row per item of the menu item list, keyed by its id: what a station
 * offers and prices from, and what `pos menu show menu-items` prints. The
 * item's name, codes and whether it is offered are the menu item list's;
 * `price` and `position` are the item's own listing's, the first `set
 * listing` made for it and the one the stations sell (an ingredient they
 * never sell), both null until it is made; `listings` holds it first, then
 * any other. `look` and each listing's `cabinetPlace` are the ordering
 * site's, read by `set menu item look` and `set cabinet place` for the `was`
 * of their events.
 */
export const menuItems = defineProjection({
  name: 'menu-items',
  /** Shared group data: the menu an outlet manager's stations sell (staff-roles section 2). */
  staffReads: { 'outlet-manager': 'all' },
  intent:
    "Every item of the menu item list as it is sold: name and its own Malay and Chinese names, code, category, piece weight, its own listing's section, place and price (whether a base offers a spice level), none until it is on sale, every listing with its order sources, option groups and an ingredient's cabinet place, picture, look, and whether it is still offered. No cost.",
  consumes: [ItemCreated, ItemUpdated, ItemLocalNamesSet, ItemDeactivated, ListingSet, ListingRemoved, PriceOrTariffChanged, ItemImageSet, MenuItemLookSet, CabinetPlaceSet],
  row: z.object({
    itemId: MenuItemId,
    name: ItemName,
    nameMs: ItemName.nullable(),
    nameZh: ItemName.nullable(),
    code: ItemCode.nullable(),
    category: Category.nullable(),
    pieceGrams: PieceGrams.nullable(),
    position: Position.nullable(),
    price: ListingPrice.nullable(),
    listings: z.array(MenuListing),
    image: MediaId.nullable(),
    look: MenuItemLook.nullable(),
    active: z.boolean(),
  }),
  keyOf: (event) => event.payload.itemId,
  apply: (current, event) => {
    if (event.kind === ItemCreated.kind) {
      const { itemId, name, code, category, pieceGrams } = event.payload;
      return { itemId, name, nameMs: null, nameZh: null, code, category, pieceGrams, position: null, price: null, listings: [], image: null, look: null, active: true };
    }
    // The decider refuses 'unknown item', so an event on no row is a defect.
    if (current === undefined) throw new Error(`'${event.kind}' for item ${event.payload.itemId}, which was never created`);
    const row = current;
    switch (event.kind) {
      case ItemUpdated.kind: {
        const { name, code, category, pieceGrams } = event.payload;
        return { ...row, name, code, category, pieceGrams };
      }
      case PriceOrTariffChanged.kind: {
        const own = row.listings.find((at) => isOwnListing(at, row.itemId));
        if (own === undefined) throw new Error(`'${event.kind}' for item ${row.itemId}, which has no own listing`);
        return withListings(row, row.listings.map((at) => (at === own ? { ...own, price: event.payload.price } : at)));
      }
      case ListingSet.kind: {
        const { listingId, price, position, orderSources, optionGroups: groups } = event.payload;
        const held = row.listings.find((at) => at.listingId === listingId);
        const listing = { listingId, price, position, orderSources, optionGroups: groups, cabinetPlace: held?.cabinetPlace ?? null };
        return withListings(row, held === undefined ? [...row.listings, listing] : row.listings.map((at) => (at === held ? listing : at)));
      }
      case CabinetPlaceSet.kind:
        return { ...row, listings: row.listings.map((at) => (at.listingId === event.payload.listingId ? { ...at, cabinetPlace: event.payload.place } : at)) };
      case MenuItemLookSet.kind:
        return { ...row, look: event.payload.look };
      case ListingRemoved.kind:
        return withListings(row, row.listings.filter((at) => at.listingId !== event.payload.listingId));
      case ItemImageSet.kind:
        return { ...row, image: event.payload.image };
      case ItemDeactivated.kind:
        return { ...row, active: false };
      case ItemLocalNamesSet.kind:
        return { ...row, nameMs: event.payload.nameMs, nameZh: event.payload.nameZh };
    }
  },
});

/**
 * One row for the group: each base still offered, with its tariff. A decider
 * loads rows by key, never a whole view, so a rule that must hold across every
 * base reads this one row. A base is an
 * item's own listing, whose section is fixed once `set listing` made it, and
 * an item taken off the menu item list never returns, so a base leaves the
 * row once, on `item deactivated`.
 */
export const baseTariffs = defineProjection({
  name: 'base-tariffs',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each base still on the menu with its tariff per 100 g, in one row for the group.",
  consumes: [PriceOrTariffChanged, ListingSet, ItemDeactivated],
  row: z.object({ bases: z.array(z.object({ itemId: MenuItemId, senPer100g: SenAmount })) }),
  keyOf: () => GROUP_ROW,
  apply: (current, event) => {
    const bases = current?.bases ?? [];
    const others = bases.filter((base) => base.itemId !== event.payload.itemId);
    if (event.kind === ItemDeactivated.kind) return { bases: others };
    const { itemId, price } = event.payload;
    if (price.section === 'base') return { bases: [...others, { itemId, senPer100g: price.senPer100g }] };
    // Another section's listing of an item leaves its base, if any, as it is.
    return event.kind === ListingSet.kind ? { bases } : { bases: others };
  },
});

/**
 * One row per item with a cost: each cost with the day it applies from,
 * earliest first. An owner or an operations manager reads it; no outlet
 * manager or station reads a row holding a cost, so margin per day stays theirs.
 */
export const itemCosts = defineProjection({
  name: 'item-costs',
  staffReads: { 'operations-manager': 'all' },
  intent: 'What each item costs the business, every cost kept with the day it applies from.',
  consumes: [ItemCostSet],
  row: z.object({ itemId: MenuItemId, costs: z.array(z.object({ cost: ItemCost, appliesFrom: CalendarDate })) }),
  keyOf: (event) => event.payload.itemId,
  apply: (current, event) => {
    const { itemId, cost, appliesFrom } = event.payload;
    const others = (current?.costs ?? []).filter((held) => held.appliesFrom !== appliesFrom);
    return { itemId, costs: [...others, { cost, appliesFrom }].sort((a, b) => (a.appliesFrom < b.appliesFrom ? -1 : a.appliesFrom > b.appliesFrom ? 1 : 0)) };
  },
});

/** One row per option group the owner made, whole. None until the owner makes one: no option group is seeded. */
export const optionGroups = defineProjection({
  name: 'option-groups',
  /** Shared group data, like the menu. */
  staffReads: { 'outlet-manager': 'all' },
  intent: 'Every option group the owner made: names, how few and how many options a diner chooses, how many of one, the default, how it is shown, and each option with its price.',
  consumes: [OptionGroupSet],
  row: OptionGroupFacts,
  keyOf: (event) => event.payload.optionGroupId,
  apply: (_current, event) => event.payload,
});

/**
 * One row per outlet: the items sold out there, each with who marked it and
 * when. No row, or an empty list, means everything on the menu sells. A
 * station holds only its own outlet's row (station sync), and its kiosk and
 * the bill's decider read it by the station's outlet. An item sold out is
 * sold out in every section it is listed in.
 */
export const soldOutItems = defineProjection({
  name: 'sold-out-items',
  // A test outlet marks its own; rows are per outlet, so none reaches a live one.
  trading: 'all',
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  intent: "Each outlet's sold-out items, with who marked each (a staff member, or the kitchen display it was marked on) and when.",
  consumes: [ItemMarkedSoldOut, ItemMarkedAvailable],
  row: z.object({ outletId: OutletId, items: z.array(z.object({ itemId: MenuItemId, staffId: StaffId.nullable(), stationId: StationId.nullable(), at: Instant })) }),
  keyOf: (event) => event.outletId,
  apply: (row, event) => {
    const others = (row?.items ?? []).filter((item) => item.itemId !== event.payload.itemId);
    if (event.kind === 'item marked available') return { outletId: event.outletId, items: others };
    const staffId = event.actor.kind === 'staff' ? event.actor.staffId : null;
    const stationId = event.actor.kind === 'device' ? event.actor.stationId : null;
    return { outletId: event.outletId, items: [...others, { itemId: event.payload.itemId, staffId, stationId, at: event.eventTime }] };
  },
});

const SiteListing = z.object({ listingId: ListingId, price: ListingPrice, position: Position, optionGroups: z.array(OptionGroupId), cabinetPlace: CabinetPlace.nullable() });

const SiteMenuItem = z.object({
  itemId: MenuItemId,
  name: ItemName,
  nameMs: ItemName.nullable(),
  nameZh: ItemName.nullable(),
  category: Category.nullable(),
  pieceGrams: PieceGrams.nullable(),
  image: MediaId.nullable(),
  look: MenuItemLook.nullable(),
  listings: z.array(SiteListing),
});
type SiteMenuItem = z.infer<typeof SiteMenuItem>;

const EMPTY_SITE_MENU = { menuItems: [], categories: [], optionGroups: [], soldOut: [] };

/**
 * Public, one row for the group: the menu the ordering site shows, read in one
 * cached fetch by an outlet's pages (km-takeaway design 3.10). Every menu
 * item still offered, with its listings that name the ordering site; each
 * category's local names; every option group; and per outlet the items sold
 * out there, so an outlet's page greys a sold-out item in place in each of
 * its listings. An item with no listing on the ordering site (white rice, on
 * the stations only) is held with no listings and the site shows it nowhere:
 * a fold sees only its own row, so a listing that later joins the site finds
 * the item's names, category, picture and look here. Never a cost or an item
 * code: it consumes no `item cost set`.
 */
export const orderingSiteMenu = defineProjection({
  name: 'ordering-site-menu',
  public: true,
  trading: 'all',
  intent:
    "The ordering site's menu: each menu item still offered, with its names in English, Malay and Chinese, category, piece weight, picture and look, and its listings on the ordering site, each with its price, place, option groups and an ingredient's cabinet place; each category's Malay and Chinese names; the option groups; and each outlet's sold-out items. A page shows a cabinet's trays by their position, two at one position by listing id, and the site's ingredients with no cabinet place after the placed ones, by their listing's position; it orders a cabinet's categories by each one's lowest tray position, ingredients with no category last. It shows no item with no listings and skips a sold-out mark of an item it does not show. No cost and no item code.",
  consumes: [ItemCreated, ItemUpdated, ItemLocalNamesSet, ItemDeactivated, CategoryLocalNamesSet, ListingSet, ListingRemoved, PriceOrTariffChanged, ItemImageSet, MenuItemLookSet, CabinetPlaceSet, OptionGroupSet, ItemMarkedSoldOut, ItemMarkedAvailable],
  row: z.object({
    menuItems: z.array(SiteMenuItem),
    categories: z.array(z.object({ category: Category, nameMs: Category.nullable(), nameZh: Category.nullable() })),
    optionGroups: z.array(OptionGroupFacts),
    soldOut: z.array(z.object({ outletId: OutletId, items: z.array(MenuItemId) })),
  }),
  keyOf: () => GROUP_ROW,
  apply: (current, event) => {
    const row = current ?? EMPTY_SITE_MENU;
    const withItem = (itemId: string, change: (item: SiteMenuItem) => SiteMenuItem) => ({ ...row, menuItems: row.menuItems.map((item) => (item.itemId === itemId ? change(item) : item)) });
    switch (event.kind) {
      case ItemCreated.kind: {
        const { itemId, name, category, pieceGrams } = event.payload;
        return { ...row, menuItems: [...row.menuItems, { itemId, name, nameMs: null, nameZh: null, category, pieceGrams, image: null, look: null, listings: [] }] };
      }
      case ItemUpdated.kind: {
        const { name, category, pieceGrams } = event.payload;
        return withItem(event.payload.itemId, (item) => ({ ...item, name, category, pieceGrams }));
      }
      case ItemLocalNamesSet.kind:
        return withItem(event.payload.itemId, (item) => ({ ...item, nameMs: event.payload.nameMs, nameZh: event.payload.nameZh }));
      case ItemDeactivated.kind:
        return { ...row, menuItems: row.menuItems.filter((item) => item.itemId !== event.payload.itemId) };
      case ItemImageSet.kind:
        return withItem(event.payload.itemId, (item) => ({ ...item, image: event.payload.image }));
      case MenuItemLookSet.kind:
        return withItem(event.payload.itemId, (item) => ({ ...item, look: event.payload.look }));
      case ListingSet.kind: {
        const { listingId, price, position, orderSources, optionGroups: groups } = event.payload;
        return withItem(event.payload.itemId, (item) => {
          const held = item.listings.find((at) => at.listingId === listingId);
          const others = item.listings.filter((at) => at !== held);
          if (!orderSources.includes('ordering site')) return { ...item, listings: others };
          const listing = { listingId, price, position, optionGroups: groups, cabinetPlace: held?.cabinetPlace ?? null };
          return { ...item, listings: held === undefined ? [...item.listings, listing] : item.listings.map((at) => (at === held ? listing : at)) };
        });
      }
      case ListingRemoved.kind:
        return withItem(event.payload.itemId, (item) => ({ ...item, listings: item.listings.filter((at) => at.listingId !== event.payload.listingId) }));
      case PriceOrTariffChanged.kind:
        return withItem(event.payload.itemId, (item) => ({ ...item, listings: item.listings.map((at) => (isOwnListing(at, item.itemId) ? { ...at, price: event.payload.price } : at)) }));
      case CabinetPlaceSet.kind:
        return withItem(event.payload.itemId, (item) => ({ ...item, listings: item.listings.map((at) => (at.listingId === event.payload.listingId ? { ...at, cabinetPlace: event.payload.place } : at)) }));
      case CategoryLocalNamesSet.kind: {
        const { category, nameMs, nameZh } = event.payload;
        const others = row.categories.filter((at) => at.category !== category);
        return { ...row, categories: nameMs === null && nameZh === null ? others : [...others, { category, nameMs, nameZh }] };
      }
      case OptionGroupSet.kind: {
        const held = row.optionGroups.some((group) => group.optionGroupId === event.payload.optionGroupId);
        return { ...row, optionGroups: held ? row.optionGroups.map((group) => (group.optionGroupId === event.payload.optionGroupId ? event.payload : group)) : [...row.optionGroups, event.payload] };
      }
      case ItemMarkedSoldOut.kind:
      case ItemMarkedAvailable.kind: {
        const { itemId } = event.payload;
        const outlet = row.soldOut.find((at) => at.outletId === event.outletId);
        const items = [...(outlet?.items ?? []).filter((id) => id !== itemId), ...(event.kind === ItemMarkedSoldOut.kind ? [itemId] : [])];
        const others = row.soldOut.filter((at) => at !== outlet);
        return { ...row, soldOut: items.length === 0 ? others : [...others, { outletId: event.outletId, items }] };
      }
    }
  },
});

export const projections = [menuItems, baseTariffs, soldOutItems, itemCosts, optionGroups, orderingSiteMenu] as const;
