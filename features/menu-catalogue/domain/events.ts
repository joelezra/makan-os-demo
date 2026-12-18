import { z } from 'zod';
import { GROUP_KIND, MediaId, MenuItemId, OUTLET_KIND, defineEvent, type EventOf } from '@makan/contracts';
import { CabinetPlace, CalendarDate, ItemCost, ItemPrice, ListingId, ListingPrice, MenuItemLook, OptionGroupId, OptionId, OptionName, OrderSource, Position, SenAmount } from './commands.ts';
import { OPTION_GROUP_SHOWN_AS } from './values.ts';

export const ItemCostSet = defineEvent({
  kind: 'item cost set',
  version: 1,
  intent: 'What an item costs the business from a day on, and the cost it had on that day before, or none: every earlier cost is kept.',
  payload: z.object({ itemId: MenuItemId, cost: ItemCost, was: ItemCost.nullable(), appliesFrom: CalendarDate }),
  traits: GROUP_KIND,
});

/** A listing as it stands: its section and price, place, order sources and option groups. */
export const ListingFacts = z.object({ listingId: ListingId, price: ListingPrice, position: Position, orderSources: z.array(OrderSource), optionGroups: z.array(OptionGroupId) });

export const ListingSet = defineEvent({
  kind: 'listing set',
  version: 1,
  intent: "An item's listing in one section now stands as this: price, place, order sources and option groups.",
  payload: ListingFacts.extend({ itemId: MenuItemId }),
  traits: GROUP_KIND,
});

export const ListingRemoved = defineEvent({
  kind: 'listing removed',
  version: 1,
  intent: "One of an item's listings left the menu; the item and its own listing stay.",
  payload: z.object({ itemId: MenuItemId, listingId: ListingId }),
  traits: GROUP_KIND,
});

/** An option group as it stands: names, choice limits, default, how it is shown, its options, and the item a bowl must hold for it to apply (none: always). */
export const OptionGroupFacts = z.object({
  optionGroupId: OptionGroupId,
  name: OptionName,
  nameMs: OptionName.nullable(),
  nameZh: OptionName.nullable(),
  min: z.number().int().min(0),
  max: z.number().int().min(1),
  mostOfOne: z.number().int().min(1),
  defaultOption: OptionId.nullable(),
  shownAs: z.enum(OPTION_GROUP_SHOWN_AS),
  onlyWith: MenuItemId.nullable(),
  options: z.array(z.object({ optionId: OptionId, name: OptionName, nameMs: OptionName.nullable(), nameZh: OptionName.nullable(), price: SenAmount, usesItem: MenuItemId.nullable() })),
});

const OptionGroupFactsV1 = OptionGroupFacts.omit({ onlyWith: true });

export const OptionGroupSet = defineEvent({
  kind: 'option group set',
  version: 2,
  intent: 'An option group now stands as this, whole: its names, how few and how many options a diner chooses, how many of one, its default, how it is shown, each option with its price, and the item a bowl must hold for the group to apply (none: it always applies; groups set before it name none).',
  payload: OptionGroupFacts,
  upcast: { 1: (older) => ({ ...OptionGroupFactsV1.parse(older), onlyWith: null }) },
  traits: GROUP_KIND,
});

export const PriceOrTariffChanged = defineEvent({
  kind: 'price or tariff changed',
  version: 1,
  intent: "An item's price from now on (for a base, with whether it offers a spice level), and the one it replaced: drafts started after it price at the new one.",
  payload: z.object({ itemId: MenuItemId, price: ItemPrice, was: ItemPrice }),
  traits: GROUP_KIND,
});

export const ItemImageSet = defineEvent({
  kind: 'item image set',
  version: 1,
  intent: "The item's picture from now on, or none: a medium of menu-catalogue's item-image slot, read by anyone.",
  payload: z.object({ itemId: MenuItemId, image: MediaId.nullable() }),
  traits: GROUP_KIND,
});

/** Sold out is an outlet state, not a menu edit (fnb-pos mvp.md Menu rule 16): the outlet is the event's own, and whoever marked it (a staff member, or the outlet's kitchen display) its actor. */
export const ItemMarkedSoldOut = defineEvent({
  kind: 'item marked sold out',
  version: 1,
  intent: "An item is sold out at the outlet from now on: its stations show it greyed and refuse it; whoever marked it, a staff member or a kitchen display of the outlet, is the actor.",
  payload: z.object({ itemId: MenuItemId }),
  traits: OUTLET_KIND,
});

export const ItemMarkedAvailable = defineEvent({
  kind: 'item marked available',
  version: 1,
  intent: 'A sold-out item is on sale again at the outlet; whoever marked it, a staff member or a kitchen display of the outlet, is the actor.',
  payload: z.object({ itemId: MenuItemId }),
  traits: OUTLET_KIND,
});

export const MenuItemLookSet = defineEvent({
  kind: 'menu item look set',
  version: 1,
  intent: "A menu item's look in the ordering site's cabinet from now on, a shape and its colours, or none, and the look it replaced.",
  payload: z.object({ itemId: MenuItemId, look: MenuItemLook.nullable(), was: MenuItemLook.nullable() }),
  traits: GROUP_KIND,
});

export const CabinetPlaceSet = defineEvent({
  kind: 'cabinet place set',
  version: 1,
  intent: "An ingredient listing's tray sits here in the ordering site's cabinets from now on, its cabinet and the tray's position there, or in none; and the place it left.",
  payload: z.object({ itemId: MenuItemId, listingId: ListingId, place: CabinetPlace.nullable(), was: CabinetPlace.nullable() }),
  traits: GROUP_KIND,
});

/**
 * Names from fnb-pos mvp.md "Menu, four": price or tariff changed; item image
 * set is the per-item picture (pos-kiosk-demo). The ordering site's
 * (km-takeaway design 3.10): item cost set, listing set, listing removed,
 * option group set, menu item look set, cabinet place set. The item itself (item created, item updated, item
 * deactivated, item local names set) is the menu item list's (decision D4).
 */
export const events = [PriceOrTariffChanged, ItemImageSet, ItemMarkedSoldOut, ItemMarkedAvailable, ItemCostSet, ListingSet, ListingRemoved, OptionGroupSet, MenuItemLookSet, CabinetPlaceSet] as const;
export type MenuEvent = EventOf<(typeof events)[number]>;
