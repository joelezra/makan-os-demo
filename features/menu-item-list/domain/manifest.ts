import { declareFeature, defineFeature, down } from '@makan/contracts';
import { DeactivateMenuItem, SetCategoryLocalNames, SetItemLocalNames, SetMenuItemSourceIds, SetMenuItem, commands } from './commands.ts';
import { decider } from './decider.ts';
import { CategoryLocalNamesSet, ItemCreated, ItemDeactivated, ItemLocalNamesSet, MenuItemSourceIdsSet, ItemUpdated, events } from './events.ts';
import { projections } from './projections.ts';

export const declared = declareFeature(commands, events)({
  name: 'menu-item-list',
  pillar: 'none',
  intent:
    "The group's menu item list, shared by every edition (decision D4, Joel 2026-12-11): each menu item with its name, PLU code (the client's PLU, case aside), category, piece weight, its own Malay and Chinese names, and its id in FeedMe and StoreHub; and each category's own Malay and Chinese names. The POS menu sells these items at its listings' prices; a WMS recipe points at one; a sales import from an outside POS finds one by its id there.",
  commands: {
    'set menu item': { command: SetMenuItem, emits: ['item created', 'item updated'], refuses: ['item code taken', 'unknown item', 'item deactivated'] },
    'set item local names': { command: SetItemLocalNames, emits: ['item local names set'], refuses: ['unknown item', 'item deactivated'] },
    'set menu item source ids': { command: SetMenuItemSourceIds, emits: ['menu item source ids set'], refuses: ['unknown item', 'item deactivated', 'source id taken'] },
    'deactivate menu item': { command: DeactivateMenuItem, emits: ['item deactivated'], refuses: ['unknown item'] },
    'set category local names': { command: SetCategoryLocalNames, emits: ['category local names set'], refuses: ['unknown category'] },
  },
  events: {
    'item created': ItemCreated,
    'item updated': ItemUpdated,
    'item local names set': ItemLocalNamesSet,
    'menu item source ids set': MenuItemSourceIdsSet,
    'item deactivated': ItemDeactivated,
    'category local names set': CategoryLocalNamesSet,
  },
});

/** The stations name what they sell from this list, so its facts go down; the outside ids and a category's local names stay in the cloud, where the imports and the ordering site read them. */
export const manifest = defineFeature(declared, {
  decider,
  records: [],
  projections,
  processes: [],
  seams: [],
  consumes: [],
  toStations: [down(ItemCreated), down(ItemUpdated), down(ItemLocalNamesSet), down(ItemDeactivated)],
});
