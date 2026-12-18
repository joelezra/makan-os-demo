import { defineRoutes, foldKey } from '@makan/contracts/client';

/**
 * The values entry (rule R20): the menu item list's facts that pages, checks
 * and other features read by value, with no zod.
 */
export const routes = defineRoutes({
  items: { path: '/menu/items', access: 'staff', intent: "The group's menu items with their PLU codes, categories and their ids in FeedMe and StoreHub; the owner gives an item its outside ids here, and each category its Malay and Chinese names for the ordering site, in every edition, WMS alone included." },
});

/** The names another feature's page or check reads this one by (F04). */
export const MENU_ITEM_LIST = { feature: 'menu-item-list', setMenuItem: 'set-menu-item', items: 'menu-item-list', codes: 'item-codes', sourceIds: 'menu-item-source-ids', categories: 'menu-categories', itemDeactivated: 'item deactivated' } as const;

/**
 * The outside POS systems a menu item can carry an id in (decision D5,
 * Joel 2026-12-11): a group that runs WMS alone imports its sales from one,
 * and each sold line finds its menu item by that id.
 */
export const MENU_ITEM_SOURCES = ['feedme', 'storehub'] as const;
export type MenuItemSource = (typeof MENU_ITEM_SOURCES)[number];

/** The most characters an outside system's item id holds. */
export const MOST_SOURCE_ID_CHARS = 64;

/** The key of the `menu-item-source-ids` row for one system's id: the system, a colon, the id folded case aside (`foldKey`), as WMS matches its outside codes. */
export const sourceKey = (system: MenuItemSource, id: string): string => `${system}:${foldKey(id)}`;
