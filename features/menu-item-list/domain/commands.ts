import { z } from 'zod';
import { OPERATIONS_GATE, ItemCode, MenuItemId, defineCommand } from '@makan/contracts';
import { MENU_ITEM_SOURCES, MOST_SOURCE_ID_CHARS } from './values.ts';

/** An item's name as the menu shows it, like "Mala dry" or "Iced lemon tea". An item may also carry its own Malay and Chinese names (kds.md K33). */
export const ItemName = z.string().trim().min(1).max(40).brand<'ItemName'>();
export type ItemName = z.infer<typeof ItemName>;

/** The owner's grouping of menu items, such as "Vegetables & Mushrooms". Never a menu section (the product's) or a department (the kitchen's). */
export const Category = z.string().trim().min(1).max(40).brand<'Category'>();
export type Category = z.infer<typeof Category>;

/** What one piece of an item weighs, in whole grams. */
export const PieceGrams = z.number().int().min(1).max(10_000);

/** An item's id in an outside POS, as that system gives it (C9: a source id, never a field named after the system). */
export const SourceId = z.string().trim().min(1).max(MOST_SOURCE_ID_CHARS).brand<'SourceId'>();
export type SourceId = z.infer<typeof SourceId>;

/** An outside POS a menu item can carry an id in. */
export const MenuItemSource = z.enum(MENU_ITEM_SOURCES);

/** An item's id in each outside POS, or none. */
export const SourceIds = z.object({ feedme: SourceId.nullable(), storehub: SourceId.nullable() });
export type SourceIds = z.infer<typeof SourceIds>;

export const SetMenuItem = defineCommand({
  kind: 'set menu item',
  intent:
    "Add an item to the group's menu item list (no itemId), or change an existing one's name, PLU code, category and piece weight. Code, category and piece weight left out stay as they are (none on a new item); a code another item holds or held, case aside, is refused. What it sells for is the POS menu's listing, not this list's.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({
    itemId: MenuItemId.optional(),
    name: ItemName,
    code: ItemCode.optional(),
    category: Category.nullable().optional(),
    /** What one piece weighs, so an ingredient sold by the piece counts toward a bowl's minimum weight; none counts it outside the minimum. */
    pieceGrams: PieceGrams.nullable().optional(),
  }),
});

export const SetItemLocalNames = defineCommand({
  kind: 'set item local names',
  intent: 'Give an item its own Malay and Chinese names, or none (null): a KDS set to Malay or Chinese shows that name, else the English one (kds.md K33).',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ itemId: MenuItemId, nameMs: ItemName.nullable(), nameZh: ItemName.nullable() }),
});

export const SetMenuItemSourceIds = defineCommand({
  kind: 'set menu item source ids',
  intent:
    "Give an item its id in FeedMe, in StoreHub, or both, so a sales import from that system finds the item by it. A system left out keeps its id; null clears it. An id another item holds in that system, matched case aside as WMS matches its outside codes, is refused; a cleared id may go to another item.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ itemId: MenuItemId, feedme: SourceId.nullable().optional(), storehub: SourceId.nullable().optional() }),
});

export const DeactivateMenuItem = defineCommand({
  kind: 'deactivate menu item',
  intent: 'Take an item off the menu for good: no station offers it again; bills and stock records that hold it keep it, and it keeps its code and outside ids.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ itemId: MenuItemId }),
});

export const SetCategoryLocalNames = defineCommand({
  kind: 'set category local names',
  intent:
    "Give a category its own Malay and Chinese names, or none (null): the ordering site shows a category in the diner's language, else in English. The category's English name, as exact text, is what the names belong to: they hold for every item in that category, now or later, and an item moved to a renamed category does not carry them. Refused (unknown category) when a name is given and no item still on the list holds the category; clearing both names is never refused, so a category no item holds any more can still be cleared.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ category: Category, nameMs: Category.nullable(), nameZh: Category.nullable() }),
});

export const commands = [SetMenuItem, SetItemLocalNames, SetMenuItemSourceIds, DeactivateMenuItem, SetCategoryLocalNames] as const;
