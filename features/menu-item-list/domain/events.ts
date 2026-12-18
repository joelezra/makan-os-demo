import { z } from 'zod';
import { GROUP_KIND, ItemCode, MenuItemId, defineEvent } from '@makan/contracts';
import { Category, ItemName, MenuItemSource, PieceGrams, SourceId } from './commands.ts';

const ItemFacts = z.object({
  itemId: MenuItemId,
  name: ItemName,
  code: ItemCode.nullable().default(null),
  category: Category.nullable().default(null),
  pieceGrams: PieceGrams.nullable().default(null),
});

const older = (payload: unknown) => ItemFacts.parse(payload);

export const ItemCreated = defineEvent({
  kind: 'item created',
  version: 3,
  intent:
    "An item joined the group's menu item list, with its name, PLU code, category and piece weight, or none. Versions 1 and 2 belonged to the POS menu and also carried the item's own listing; they read with that listing dropped, since the menu now holds it as a listing set.",
  payload: ItemFacts,
  traits: GROUP_KIND,
  upcast: { 1: older, 2: older },
});

export const ItemUpdated = defineEvent({
  kind: 'item updated',
  version: 3,
  intent: 'An item now has this name, PLU code, category and piece weight.',
  payload: ItemFacts,
  traits: GROUP_KIND,
  upcast: { 1: older, 2: older },
});

export const ItemLocalNamesSet = defineEvent({
  kind: 'item local names set',
  version: 1,
  intent: "An item's own Malay and Chinese names from now on, either none.",
  payload: z.object({ itemId: MenuItemId, nameMs: ItemName.nullable(), nameZh: ItemName.nullable() }),
  traits: GROUP_KIND,
});

export const MenuItemSourceIdsSet = defineEvent({
  kind: 'menu item source ids set',
  version: 1,
  intent:
    "An item's id in one outside POS from now on, or none, and the id it replaced, or none: a sales import from FeedMe or StoreHub finds the item by it. A changed id is two of these, the old one cleared first, so the old id is free for another item.",
  payload: z.object({ itemId: MenuItemId, system: MenuItemSource, sourceId: SourceId.nullable(), was: SourceId.nullable() }),
  traits: GROUP_KIND,
});

export const ItemDeactivated = defineEvent({
  kind: 'item deactivated',
  version: 1,
  intent: 'An item left the menu for good.',
  payload: z.object({ itemId: MenuItemId }),
  traits: GROUP_KIND,
});

const CategoryLocalNames = z.object({ nameMs: Category.nullable(), nameZh: Category.nullable() });

export const CategoryLocalNamesSet = defineEvent({
  kind: 'category local names set',
  version: 1,
  intent: "A category's own Malay and Chinese names from now on, either none, and the names they replaced (none the first time).",
  payload: z.object({ category: Category, nameMs: Category.nullable(), nameZh: Category.nullable(), was: CategoryLocalNames.nullable() }),
  traits: GROUP_KIND,
});

export const events = [ItemCreated, ItemUpdated, ItemLocalNamesSet, MenuItemSourceIdsSet, ItemDeactivated, CategoryLocalNamesSet] as const;
