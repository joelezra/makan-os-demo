import { defineRoutes, type MediaSlotSpec } from '@makan/contracts/client';

/**
 * The values entry (rule R20): the menu's facts a station screen reads by
 * value. Its command-center pages are the group's menu and the outlet's
 * sold-out list; the client's own menu replaces the sample through the menu
 * item list's `set menu item`, then `set listing` and `set item image`.
 */
export const routes = defineRoutes({
  menu: { path: '/menu', access: 'staff', intent: "The group's menu page. Its first section is the spice level per base: whether the kiosk asks for one on a bowl of each base, with the bases that do not say yet flagged; the owner changes it. Its second is each base's price as every customer sees it, per 50 g; the owner changes it. Its third is each add-on's, drink's and ingredient's price, a weighed ingredient per 50 g; the owner changes it. A menu import lands here too, later." },
  soldOut: { path: '/menu/sold-out', access: 'staff', intent: "A manager marks an outlet's bases, ingredients, add-ons and drinks sold out, and available again: the outlet's kiosks grey a sold-out item and refuse it." },
  item: { path: '/menu/item/:itemId', access: 'staff', intent: "One menu item as every customer meets it, in one form: its photo, cut to 3:2 and previewed as each screen crops it; its price as the customer reads it (a soup per 50 g); its option groups (spice, toppings, or any group operations make themselves), each with how few and how many a customer picks and each option's extra; and where it sells. The owner or an operations manager saves it once." },
});

/** The feature's and its projections' names for another feature's page to read by (F04): the KDS pages name items from `menu-items`. */
export const MENU = { feature: 'menu-catalogue', menuItems: 'menu-items', optionGroups: 'option-groups', soldOutItems: 'sold-out-items', orderingSiteMenu: 'ordering-site-menu' } as const;

/**
 * The menu sections, fixed by the product, each priced its own way, in the
 * order the menu shows them: a base (the bowl's soup or dry style, weighed),
 * an ingredient (filling a bowl on the ordering site, by the portion or the
 * piece), a spice level, an add-on and a drink (counted lines).
 */
export const MENU_SECTIONS = ['base', 'ingredient', 'spice', 'add-on', 'drink'] as const;
export type MenuSectionName = (typeof MENU_SECTIONS)[number];

/** The sections the stations sell an item in: an item's own listing is in one of them, or is an ingredient the stations never sell. */
export const STATION_SECTIONS = ['base', 'spice', 'add-on', 'drink'] as const satisfies readonly MenuSectionName[];

/** The sections an outlet can sell out of: a spice level never sells out (fnb-pos mvp.md Menu rule 16). */
export const SELLS_OUT = ['base', 'ingredient', 'add-on', 'drink'] as const satisfies readonly MenuSectionName[];

/** The order sources a listing may name (CONTEXT.md): an unattended station, a cashier, the ordering site. */
export const ORDER_SOURCES = ['unattended', 'cashier', 'ordering site'] as const;

/** The stations' order sources: until they sell by listing, they sell every listing an item has in its own section, so that listing names both. */
export const STATION_SOURCES = ['unattended', 'cashier'] as const satisfies readonly (typeof ORDER_SOURCES)[number][];

/** How the ordering site shows an option group: chips on the line, or the sauce cabinet. */
export const OPTION_GROUP_SHOWN_AS = ['chips', 'sauce cabinet'] as const;

/**
 * The shapes the ordering site's cabinet draws a menu item's look from
 * (km-takeaway design 5.2): a fixed list the site builds, covering the
 * costing file's 127 ingredients. The colours are the owner's.
 */
export const LOOK_SHAPES = ['slice', 'ball', 'leaf', 'stem', 'mushroom cap', 'ring', 'cube', 'stick', 'nest', 'dumpling', 'puff', 'egg'] as const;

/** menu-catalogue's media slots (the manifest's `media`): an item's picture, public (read by anyone), 3:2 and at least 1,200 px wide, the shape and size of the sample photos, so every screen's crop of it (the kiosk's wide tile, the order page's card) comes from one stored picture. The menu item page cuts a picked photo to this shape before it uploads it. */
export const MEDIA_SLOTS = {
  'item-image': { types: ['image/png', 'image/jpeg'], maxBytes: 2 * 1024 * 1024, public: true, size: { aspect: { width: 3, height: 2 }, minWidth: 1200 }, usedOn: ['Kiosk: menu', 'Ordering site: menu', 'Menu item page'] },
} as const satisfies Readonly<Record<string, MediaSlotSpec>>;

/** Whether a base offers a spice level: only when its price says so. The manager always says (`set listing` refuses a base without it); a base stored before the setting offers none until the manager says, so the kiosk never guesses a level. */
export const offersSpice = (base: { readonly spice?: boolean | undefined }): boolean => base.spice === true;

/** Whether a listing is its item's own: the one the stations sell, which shares the item's id. */
export const isOwnListing = (listing: { readonly listingId: string }, itemId: string): boolean => listing.listingId === itemId;
