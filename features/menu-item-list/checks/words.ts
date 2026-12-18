import { defineWords } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { routes } from '../domain/values.ts';

export const words = defineWords(feature, routes, {
  title: 'Menu items',
  commands: {
    'set menu item': 'adds an item to the menu item list or changes one',
    'set item local names': 'gives an item its Malay and Chinese names',
    'set menu item source ids': 'gives an item its FeedMe and StoreHub ids, or clears one',
    'deactivate menu item': 'takes an item off the menu item list',
    'set category local names': 'gives a category its Malay and Chinese names',
  },
  events: {
    'item created': 'An item joined the menu item list',
    'item updated': "An item's name, code, category or piece weight changed",
    'item local names set': "An item's Malay and Chinese names changed",
    'menu item source ids set': "An item's FeedMe or StoreHub id was given or cleared",
    'item deactivated': 'An item left the menu item list',
    'category local names set': "A category's Malay and Chinese names changed",
  },
  projections: {
    'menu-item-list': { says: 'looks at the menu item list', screen: 'items' },
    'item-codes': { says: 'looks at which item holds each item code' },
    'menu-item-source-ids': { says: 'looks at which item holds each FeedMe and StoreHub id' },
    'menu-categories': { says: 'looks at each category, its Malay and Chinese names and its items' },
  },
  fields: {
    name: 'Name',
    nameMs: 'Malay name, empty for none',
    nameZh: 'Chinese name, empty for none',
    code: 'Item code (PLU)',
    category: 'Category, empty for none',
    pieceGrams: 'Weight of one piece in grams, empty for none',
    feedme: 'FeedMe id, empty to clear',
    storehub: 'StoreHub id, empty to clear',
    sourceIds: 'Ids in other systems',
    'sourceIds.feedme': 'FeedMe id',
    'sourceIds.storehub': 'StoreHub id',
    system: 'System',
    sourceId: 'Id in that system, empty once cleared',
    was: 'The id it held before, empty for none',
    active: 'On the menu item list',
    categories: 'Categories',
    'categories.category': 'Category',
    'categories.nameMs': 'Malay name',
    'categories.nameZh': 'Chinese name',
    'categories.menuItemIds': 'Items in it',
  },
  values: {
    feedme: 'FeedMe',
    storehub: 'StoreHub',
  },
});
