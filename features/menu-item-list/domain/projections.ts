import { z } from 'zod';
import { GROUP_ROW, ItemCode, MenuItemId, defineProjection, foldKey } from '@makan/contracts';
import { Category, ItemName, MenuItemSource, PieceGrams, SourceId, SourceIds } from './commands.ts';
import { CategoryLocalNamesSet, ItemCreated, ItemDeactivated, ItemLocalNamesSet, MenuItemSourceIdsSet, ItemUpdated } from './events.ts';
import { sourceKey } from './values.ts';

const NO_SOURCE_IDS: SourceIds = { feedme: null, storehub: null };

/**
 * One row per menu item, keyed by its id: the list every edition shares. A
 * WMS recipe points at a row of it, a sales import finds a row by its outside
 * id, and menu-catalogue sells a row at its listings' prices.
 */
export const itemList = defineProjection({
  name: 'menu-item-list',
  staffReads: { 'outlet-manager': 'all' },
  intent: "Every menu item as it stands: name and its own Malay and Chinese names, PLU code, category, piece weight, its id in FeedMe and StoreHub, and whether it is still offered. No price: that is the menu's.",
  consumes: [ItemCreated, ItemUpdated, ItemLocalNamesSet, MenuItemSourceIdsSet, ItemDeactivated],
  row: z.object({
    itemId: MenuItemId,
    name: ItemName,
    nameMs: ItemName.nullable(),
    nameZh: ItemName.nullable(),
    code: ItemCode.nullable(),
    category: Category.nullable(),
    pieceGrams: PieceGrams.nullable(),
    sourceIds: SourceIds,
    active: z.boolean(),
  }),
  keyOf: (event) => event.payload.itemId,
  apply: (current, event) => {
    if (event.kind === 'item created') return { ...event.payload, nameMs: null, nameZh: null, sourceIds: NO_SOURCE_IDS, active: true };
    if (current === undefined) throw new Error(`'${event.kind}' for item ${event.payload.itemId}, which was never created`);
    switch (event.kind) {
      case 'item updated':
        return { ...current, ...event.payload };
      case 'item local names set':
        return { ...current, nameMs: event.payload.nameMs, nameZh: event.payload.nameZh };
      case 'menu item source ids set':
        return { ...current, sourceIds: { ...current.sourceIds, [event.payload.system]: event.payload.sourceId } };
      case 'item deactivated':
        return { ...current, active: false };
    }
  },
});

/**
 * One row per PLU code ever given, keyed by its fold (`foldKey`, the case
 * rule WMS's stock item codes follow too), with the item that holds it: a
 * code is never given to another item, even after its item is taken off, so
 * an import matched by code finds the same item every time, and `S1` and `s1`
 * are one code.
 */
export const itemCodes = defineProjection({
  name: 'item-codes',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Each PLU code given in the group, case aside, with the item that holds it for good.',
  consumes: [ItemCreated, ItemUpdated],
  row: z.object({ code: ItemCode, itemId: MenuItemId }),
  keyOf: (event) => (event.payload.code === null ? null : foldKey(event.payload.code)),
  apply: (current, event) => {
    if (current !== undefined) return current;
    const { code, itemId } = event.payload;
    if (code === null) throw new Error(`'${event.kind}' for item ${itemId} has no code to hold`);
    return { code, itemId };
  },
});

/**
 * One row per outside id ever given, keyed `<system>:<id>` folded case aside (`sourceKey`),
 * with the menu item that holds it now, or none once cleared: a sales import
 * from FeedMe or StoreHub finds each sold line's item by it.
 */
export const menuItemSourceIds = defineProjection({
  name: 'menu-item-source-ids',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Each FeedMe and StoreHub item id given in the group, with the menu item that holds it now, or none once it was cleared.',
  consumes: [MenuItemSourceIdsSet],
  row: z.object({ system: MenuItemSource, sourceId: SourceId, itemId: MenuItemId.nullable() }),
  keyOf: (event) => {
    const id = event.payload.sourceId ?? event.payload.was;
    return id === null ? null : sourceKey(event.payload.system, id);
  },
  apply: (_current, event) => {
    const { system, sourceId, was, itemId } = event.payload;
    if (sourceId !== null) return { system, sourceId, itemId };
    if (was === null) throw new Error(`'menu item source ids set' for item ${itemId} gives no ${system} id`);
    return { system, sourceId: was, itemId: null };
  },
});

type CategoryRow = { readonly category: Category; readonly nameMs: Category | null; readonly nameZh: Category | null; readonly menuItemIds: MenuItemId[] };

function moved(categories: readonly CategoryRow[], itemId: MenuItemId, category: Category | null): CategoryRow[] {
  const left = categories.map((at) => ({ ...at, menuItemIds: at.menuItemIds.filter((id) => id !== itemId) }));
  const joined = category === null ? left : left.some((at) => at.category === category) ? left.map((at) => (at.category === category ? { ...at, menuItemIds: [...at.menuItemIds, itemId] } : at)) : [...left, { category, nameMs: null, nameZh: null, menuItemIds: [itemId] }];
  return joined.filter((at) => at.menuItemIds.length > 0 || at.nameMs !== null || at.nameZh !== null);
}

/**
 * One row for the group: each category an item still on the list holds, or
 * that has its own names, with those names and the items in it. A decider
 * loads rows by key, never a whole view, so `set category local names` reads
 * this one row to know a category is in use. A category is its English name
 * as exact text: an item renamed into another category moves to its row.
 */
export const menuCategories = defineProjection({
  name: 'menu-categories',
  staffReads: { 'outlet-manager': 'all' },
  intent: "Each category of the menu item list, by its English name: its own Malay and Chinese names, either none, and the items still on the list in it.",
  consumes: [ItemCreated, ItemUpdated, ItemDeactivated, CategoryLocalNamesSet],
  row: z.object({ categories: z.array(z.object({ category: Category, nameMs: Category.nullable(), nameZh: Category.nullable(), menuItemIds: z.array(MenuItemId) })) }),
  keyOf: () => GROUP_ROW,
  apply: (current, event) => {
    const categories = current?.categories ?? [];
    switch (event.kind) {
      case ItemCreated.kind:
      case ItemUpdated.kind:
        return { categories: moved(categories, event.payload.itemId, event.payload.category) };
      case ItemDeactivated.kind:
        return { categories: moved(categories, event.payload.itemId, null) };
      case CategoryLocalNamesSet.kind: {
        const { category, nameMs, nameZh } = event.payload;
        const held = categories.some((at) => at.category === category);
        const named = held ? categories.map((at) => (at.category === category ? { ...at, nameMs, nameZh } : at)) : [...categories, { category, nameMs, nameZh, menuItemIds: [] }];
        return { categories: named.filter((at) => at.menuItemIds.length > 0 || at.nameMs !== null || at.nameZh !== null) };
      }
    }
  },
});

export const projections = [itemList, itemCodes, menuItemSourceIds, menuCategories] as const;
