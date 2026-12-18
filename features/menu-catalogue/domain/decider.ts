import { GROUP_ROW, accept, type Actor, businessDayAt, deciderFor, marketAt, recordIdOf, refuse, row, type Instant } from '@makan/contracts';
import { ItemDeactivated, itemList } from '../../menu-item-list/domain/index.ts';
import { market, outlets, stations, type OutletRow, type StationRow } from '../../organisation/domain/index.ts';
import { ListingId, OptionGroupId, OptionId, type ListingPrice } from './commands.ts';
import { CabinetPlaceSet, ItemCostSet, ItemImageSet, ItemMarkedAvailable, ItemMarkedSoldOut, ListingRemoved, ListingSet, MenuItemLookSet, OptionGroupSet, PriceOrTariffChanged } from './events.ts';
import type { declared } from './manifest.ts';
import { itemCosts, menuItems, optionGroups, soldOutItems } from './projections.ts';
import { SELLS_OUT, STATION_SECTIONS, STATION_SOURCES, isOwnListing } from './values.ts';

const { on, define } = deciderFor<typeof declared>();

/** The outlet and the business day an outlet-scoped event belongs to, in the outlet's own market. */
function atOutlet(outlet: OutletRow, at: Instant, groupMarket: Parameters<typeof marketAt>[1]) {
  const local = marketAt(outlet, groupMarket);
  return { outletId: outlet.outletId, businessDay: businessDayAt(at, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: outlet.reportingHour }) };
}

const atOutletItem = (command: { body: { outletId: string; itemId: string }; actor: Actor }) => ({
  outlet: row(outlets, command.body.outletId),
  station: row(stations, command.actor.kind === 'device' ? command.actor.stationId : ''),
  item: row(menuItems, command.body.itemId),
  soldOut: row(soldOutItems, command.body.outletId),
  market: row(market, GROUP_ROW),
});

const marksAt = (actor: Actor, station: StationRow | undefined, outletId: string): boolean => actor.kind !== 'device' || (station?.role === 'kds' && station.outletId === outletId && station.unboundAt === null);

/** Option groups by id, keyed `group <id>`. */
const groupRows = (ids: readonly string[]) => Object.fromEntries(ids.map((id) => [`group ${id}`, row(optionGroups, id)])) as Record<`group ${string}`, ReturnType<typeof row<typeof optionGroups>>>;
/** Menu items by id, keyed `item <id>`. */
const itemRows = (ids: readonly string[]) => Object.fromEntries(ids.map((id) => [`item ${id}`, row(itemList, id)])) as Record<`item ${string}`, ReturnType<typeof row<typeof itemList>>>;

/** Whether two plain values (rows, payloads) hold the same data. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  const left = Object.entries(a).filter(([, value]) => value !== undefined);
  const right = new Map(Object.entries(b).filter(([, value]) => value !== undefined));
  return left.length === right.size && left.every(([key, value]) => right.has(key) && same(value, right.get(key)));
}

const withoutPlace = <L extends { readonly cabinetPlace?: unknown }>(listing: L | undefined) => (listing === undefined ? undefined : { ...listing, cabinetPlace: undefined });

const isStationSection = (section: ListingPrice['section']) => (STATION_SECTIONS as readonly string[]).includes(section);

/**
 * The order sources a listing in this section must name, while the stations
 * sell by item: a station section's listing is the item's own, and the
 * stations sell it, so it names both stations (and the ordering site, or
 * not); an ingredient is sold on the ordering site only.
 */
function sourcesFit(section: ListingPrice['section'], sources: readonly string[]): boolean {
  if (isStationSection(section)) return STATION_SOURCES.every((source) => sources.includes(source));
  return sources.length === 1 && sources[0] === 'ordering site';
}

/** The menu's selling side, on the menu item list's items: a change that changes nothing emits nothing, so a retry is harmless. */
export const decider = define({
  'set item cost': on('set item cost', {
    load: (command) => ({ held: row(itemList, command.body.itemId), costs: row(itemCosts, command.body.itemId) }),
    decide(state, command) {
      // A taken-off item's cost may still be filled in: the margin of the days it sold needs it.
      if (state.held === undefined) return refuse('unknown item');
      const { itemId, cost, appliesFrom } = command.body;
      const costs = state.costs?.costs ?? [];
      const was = costs.filter((held) => held.appliesFrom <= appliesFrom).at(-1);
      if (was?.appliesFrom === appliesFrom && same(was.cost, cost)) return accept([]);
      return accept([ItemCostSet.emit({ itemId, cost, was: was?.cost ?? null, appliesFrom }, {})]);
    },
  }),

  'set listing': on('set listing', {
    load: (command) => Object.assign({ item: row(itemList, command.body.itemId), held: row(menuItems, command.body.itemId) }, groupRows(command.body.optionGroups)),
    decide(state, command) {
      const { itemId, price, position, orderSources, optionGroups: groups } = command.body;
      if (state.item === undefined) return refuse('unknown item');
      if (!state.item.active) return refuse(ItemDeactivated.kind);
      if (price.section === 'base' && price.spice === undefined) return refuse('spice not set');
      if (price.section === 'base' && price.senPer100g % 2 !== 0) return refuse('tariff not whole per 50 g', { senPer100g: price.senPer100g });
      const listings = state.held?.listings ?? [];
      const own = listings.find((listing) => isOwnListing(listing, itemId));
      const named = command.body.listingId === undefined ? undefined : listings.find((listing) => listing.listingId === command.body.listingId);
      if (command.body.listingId !== undefined && named === undefined) return refuse('unknown listing');
      if (named !== undefined && named.price.section !== price.section) return refuse('section is fixed', { section: named.price.section });
      const inSection = listings.find((listing) => listing.price.section === price.section);
      if (own !== undefined && inSection === undefined && isStationSection(price.section)) return refuse('section is fixed', { section: own.price.section });
      if (!sourcesFit(price.section, orderSources)) return refuse('stations sell one listing', { section: price.section });
      const unknown = groups.find((id) => state[`group ${id}`] === undefined);
      if (unknown !== undefined) return refuse('unknown option group', { optionGroupId: unknown });
      const listingId = own === undefined ? ListingId.parse(itemId) : (inSection?.listingId ?? ListingId.parse(recordIdOf(command.commandId)));
      const listing = { listingId, price, position, orderSources, optionGroups: groups };
      if (same(withoutPlace(inSection), listing)) return accept([]);
      const was = own !== undefined && listingId === own.listingId ? own.price : undefined;
      if (was === undefined || same(was, price) || price.section === 'ingredient' || was.section === 'ingredient') return accept([ListingSet.emit({ itemId, ...listing }, {})]);
      const repriced = PriceOrTariffChanged.emit({ itemId, price, was }, {});
      if (same(withoutPlace({ ...own, price }), listing)) return accept([repriced]);
      return accept([repriced, ListingSet.emit({ itemId, ...listing }, {})]);
    },
  }),

  'remove listing': on('remove listing', {
    load: (command) => ({ item: row(itemList, command.body.itemId), held: row(menuItems, command.body.itemId) }),
    decide(state, command) {
      if (state.item === undefined) return refuse('unknown item');
      if (!state.item.active) return refuse(ItemDeactivated.kind);
      const { itemId, listingId } = command.body;
      const listing = state.held?.listings.find((at) => at.listingId === listingId);
      if (listing === undefined) return refuse('unknown listing');
      if (isOwnListing(listing, itemId)) return refuse('section is fixed', { section: listing.price.section });
      return accept([ListingRemoved.emit({ itemId, listingId }, {})]);
    },
  }),

  'set option group': on('set option group', {
    load: (command) =>
      Object.assign(
        { held: row(optionGroups, command.body.optionGroupId ?? OptionGroupId.parse(recordIdOf(command.commandId))) },
        itemRows([...command.body.options.flatMap((option) => (option.usesItem === null ? [] : [option.usesItem])), ...(command.body.onlyWith === null ? [] : [command.body.onlyWith])]),
      ),
    decide(state, command) {
      const { name, nameMs, nameZh, min, max, mostOfOne, defaultOption, shownAs, onlyWith } = command.body;
      const optionGroupId = command.body.optionGroupId ?? OptionGroupId.parse(recordIdOf(command.commandId));
      const held = state.held;
      if (command.body.optionGroupId !== undefined && held === undefined) return refuse('unknown option group', { optionGroupId });
      const strange = command.body.options.find((option) => option.optionId !== undefined && held?.options.some((at) => at.optionId === option.optionId) !== true);
      if (strange?.optionId !== undefined) return refuse('unknown option', { optionId: strange.optionId });
      const missing = command.body.options.find((option) => option.usesItem !== null && state[`item ${option.usesItem}`] === undefined);
      if (missing?.usesItem != null) return refuse('unknown item', { itemId: missing.usesItem });
      if (onlyWith !== null && state[`item ${onlyWith}`] === undefined) return refuse('unknown item', { itemId: onlyWith });
      const options = command.body.options.map((option, index) => ({ ...option, optionId: option.optionId ?? OptionId.parse(recordIdOf(command.commandId, index + 1)) }));
      const group = { optionGroupId, name, nameMs, nameZh, min, max, mostOfOne, defaultOption: defaultOption === null ? null : (options[defaultOption]?.optionId ?? null), shownAs, onlyWith, options };
      if (same(held, group)) return accept([]);
      return accept([OptionGroupSet.emit(group, {})]);
    },
  }),

  'set item image': on('set item image', {
    load: (command) => ({ item: row(itemList, command.body.itemId), held: row(menuItems, command.body.itemId) }),
    decide(state, command) {
      if (state.item === undefined) return refuse('unknown item');
      if (!state.item.active) return refuse(ItemDeactivated.kind);
      if ((state.held?.image ?? null) === command.body.image) return accept([]);
      return accept([ItemImageSet.emit({ itemId: command.body.itemId, image: command.body.image }, {})]);
    },
  }),

  'set menu item look': on('set menu item look', {
    load: (command) => ({ item: row(itemList, command.body.itemId), held: row(menuItems, command.body.itemId) }),
    decide(state, command) {
      if (state.item === undefined) return refuse('unknown item');
      if (!state.item.active) return refuse(ItemDeactivated.kind);
      const { itemId, look } = command.body;
      const was = state.held?.look ?? null;
      if (same(was, look)) return accept([]);
      return accept([MenuItemLookSet.emit({ itemId, look, was }, {})]);
    },
  }),

  'set cabinet place': on('set cabinet place', {
    load: (command) => ({ item: row(itemList, command.body.itemId), held: row(menuItems, command.body.itemId) }),
    decide(state, command) {
      if (state.item === undefined) return refuse('unknown item');
      if (!state.item.active) return refuse(ItemDeactivated.kind);
      const { itemId, listingId, place } = command.body;
      const listing = state.held?.listings.find((at) => at.listingId === listingId);
      if (listing === undefined) return refuse('unknown listing');
      if (listing.price.section !== 'ingredient') return refuse('not an ingredient listing', { section: listing.price.section });
      if (same(listing.cabinetPlace, place)) return accept([]);
      return accept([CabinetPlaceSet.emit({ itemId, listingId, place, was: listing.cabinetPlace }, {})]);
    },
  }),

  'mark item sold out': on('mark item sold out', {
    load: atOutletItem,
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      if (!marksAt(command.actor, state.station, command.body.outletId)) return refuse('not a kds of the outlet');
      if (state.item === undefined) return refuse('unknown item');
      if (!state.item.active) return refuse(ItemDeactivated.kind);
      if (state.item.price === null) return refuse('unknown listing');
      if (!(SELLS_OUT as readonly string[]).includes(state.item.price.section)) return refuse('spice never sells out');
      const { itemId } = command.body;
      if (state.soldOut?.items.some((item) => item.itemId === itemId) === true) return accept([]);
      return accept([ItemMarkedSoldOut.emit({ itemId }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),

  'mark item available': on('mark item available', {
    load: atOutletItem,
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      if (!marksAt(command.actor, state.station, command.body.outletId)) return refuse('not a kds of the outlet');
      if (state.item === undefined) return refuse('unknown item');
      const { itemId } = command.body;
      if (state.soldOut?.items.some((item) => item.itemId === itemId) !== true) return accept([]);
      return accept([ItemMarkedAvailable.emit({ itemId }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),
});
