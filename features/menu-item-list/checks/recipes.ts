import { recipe } from '@makan/cli/kit';
import { cliName } from '@makan/contracts';
import { CategoryLocalNamesSet, DeactivateMenuItem, ItemCreated, ItemDeactivated, ItemLocalNamesSet, MenuItemSourceIdsSet, ItemUpdated, SetCategoryLocalNames, SetItemLocalNames, SetMenuItemSourceIds, SetMenuItem, itemCodes, itemList, menuCategories, menuItemSourceIds } from '../domain/index.ts';
import { MENU_ITEM_LIST } from '../domain/values.ts';

const line = (command: { readonly kind: string }, args: string) => `${MENU_ITEM_LIST.feature} ${cliName(command.kind)} ${args}`;

const show = (projection: { readonly name: string }) => `${MENU_ITEM_LIST.feature} show ${projection.name}`;

/** Gives a menu item its FeedMe and StoreHub ids, refuses an id another item holds in other case, frees an id once its item gives it up, and reads the menu item list. */
export const sourceIdsByHand = recipe('the owner gives menu items their FeedMe and StoreHub ids; an id another item holds is refused', {
  intent: 'Signature mala takes FeedMe id FM-101 and StoreHub id SH-9. Iced lemon tea asking for fm-101 is refused, since FeedMe ids match case aside, naming the system. Once Signature mala moves to FM-102, the tea takes FM-101.',
  steps: [
    { line: line(SetMenuItem, '--name "Signature mala" --code ML-001'), expect: 'accepted', events: [ItemCreated.kind], capture: { baseId: 'events.0.payload.itemId' } },
    { line: line(SetMenuItem, '--name "Iced lemon tea"'), expect: 'accepted', events: [ItemCreated.kind], capture: { teaId: 'events.0.payload.itemId' } },
    { line: line(SetMenuItemSourceIds, '--item-id {baseId} --feedme FM-101 --storehub SH-9'), expect: 'accepted', events: [MenuItemSourceIdsSet.kind, MenuItemSourceIdsSet.kind] },
    { line: line(SetMenuItemSourceIds, '--item-id {teaId} --feedme fm-101'), expect: { refused: 'source id taken', detail: { 'sourceId.system': 'feedme', 'sourceId.id': 'FM-101' } } },
    { line: line(SetMenuItemSourceIds, '--item-id {baseId} --feedme FM-102'), expect: 'accepted', events: [MenuItemSourceIdsSet.kind, MenuItemSourceIdsSet.kind] },
    { line: line(SetMenuItemSourceIds, '--item-id {teaId} --feedme FM-101'), expect: 'accepted', events: [MenuItemSourceIdsSet.kind] },
    { line: show(itemList), expect: 'rows', row: { name: 'Signature mala', code: 'ML-001', sourceIds: { feedme: 'FM-102', storehub: 'SH-9' }, active: true } },
    { line: show(menuItemSourceIds), expect: 'rows', row: { system: 'feedme', sourceId: 'FM-101' } },
  ],
});

/** A PLU code another item holds is refused case aside; names and deactivation follow. */
export const codesByHand = recipe('an item code another menu item holds is refused, whatever its case; a deactivated item stays on the list, off sale', {
  intent: 'Signature mala holds ML-001, so White rice asking for ml-001 is refused. White rice takes ML-002, gets its Malay and Chinese names, and once deactivated reads as inactive.',
  steps: [
    { line: line(SetMenuItem, '--name "Signature mala" --code ML-001'), expect: 'accepted', events: [ItemCreated.kind] },
    { line: line(SetMenuItem, '--name "White rice" --code ml-001'), expect: { refused: 'item code taken' } },
    { line: line(SetMenuItem, '--name "White rice" --code ML-002'), expect: 'accepted', events: [ItemCreated.kind], capture: { riceId: 'events.0.payload.itemId' } },
    { line: line(SetMenuItem, '--item-id {riceId} --name "White rice" --code ML-002 --category Rice'), expect: 'accepted', events: [ItemUpdated.kind] },
    { line: line(SetItemLocalNames, '--item-id {riceId} --name-ms "Nasi putih" --name-zh 白饭'), expect: 'accepted', events: [ItemLocalNamesSet.kind] },
    { line: line(DeactivateMenuItem, '--item-id {riceId}'), expect: 'accepted', events: [ItemDeactivated.kind] },
    { line: show(itemList), expect: 'rows', row: { name: 'White rice', category: 'Rice', nameMs: 'Nasi putih', nameZh: '白饭', active: false } },
    { line: show(itemCodes), expect: 'rows' },
  ],
});

/** Names a category in Malay and Chinese, and refuses a name for a category no item still on the list holds. */
export const categoryNames = recipe('the owner names a category in Malay and Chinese; a category no item holds is refused a name', {
  intent:
    'Lotus Root is in Vegetables & Mushrooms, so the category takes Sayur & Cendawan and 蔬菜菌菇; naming Desserts, which no item holds, is refused. Once Lotus Root is taken off the list, the category can no longer be named.',
  steps: [
    { line: line(SetMenuItem, '--name "Lotus Root" --code 119 --category "Vegetables & Mushrooms"'), expect: 'accepted', events: [ItemCreated.kind], capture: { rootId: 'events.0.payload.itemId' } },
    { line: line(SetCategoryLocalNames, '--category "Vegetables & Mushrooms" --name-ms "Sayur & Cendawan" --name-zh 蔬菜菌菇'), expect: 'accepted', events: [CategoryLocalNamesSet.kind] },
    { line: line(SetCategoryLocalNames, '--category Desserts --name-ms "Pencuci mulut" --name-zh 甜品'), expect: { refused: 'unknown category' } },
    { line: show(menuCategories), expect: 'rows', row: { categories: [{ category: 'Vegetables & Mushrooms', nameMs: 'Sayur & Cendawan', nameZh: '蔬菜菌菇', menuItemIds: ['{rootId}'] }] } },
    { line: line(DeactivateMenuItem, '--item-id {rootId}'), expect: 'accepted', events: [ItemDeactivated.kind] },
    { line: line(SetCategoryLocalNames, '--category "Vegetables & Mushrooms" --name-ms Sayur --name-zh 蔬菜'), expect: { refused: 'unknown category' } },
  ],
});
