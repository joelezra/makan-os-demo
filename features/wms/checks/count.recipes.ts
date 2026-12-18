import { recipe } from '@makan/cli/kit';
import { files as transferFiles, setUp } from './transfer.recipes.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const key = (count: string, lines: readonly object[]) => JSON.stringify({ countId: `{${count}}`, lines });
const scopes = (list: readonly object[]) => JSON.stringify({ scopes: list });
const everyItem = { countScopeId: 'every-item', name: 'Every item', covers: { kind: 'every stock item' } };
const drinks = { countScopeId: 'drinks', name: 'Drinks', covers: { kind: 'stock categories', categories: ['drinks-and-add-ons'] } };
const topItems = { countScopeId: 'top-items', name: 'Top items', covers: { kind: 'stock items', stockItemIds: ['{beefId}'] } };
const soupBases = { countScopeId: 'soup-bases', name: 'Soup bases', covers: { kind: 'stock categories', categories: ['soup-base'] } };

const files = {
  ...transferFiles,
  'key-beef-short.json': key('countId', [{ stockItemId: '{beefId}', baseUnits: 4_800 }]),
  'key-soya-none.json': key('countId', [{ stockItemId: '{soyaId}', baseUnits: 0 }]),
  'key-gain.json': key('gainId', [
    { stockItemId: '{beefId}', baseUnits: 5_000 },
    { stockItemId: '{soyaId}', baseUnits: 24, pack: { name: 'carton', count: 1 } },
  ]),
  'key-withdrawn.json': key('withdrawnId', [{ stockItemId: '{beefId}', baseUnits: 5_000 }]),
  'key-beef-on-drinks.json': key('drinksId', [{ stockItemId: '{beefId}', baseUnits: 5_000 }]),
  'key-soya-in-trays.json': key('drinksId', [{ stockItemId: '{soyaId}', baseUnits: 24, pack: { name: 'tray', count: 1 } }]),
  'key-soya-two-cartons.json': key('drinksId', [{ stockItemId: '{soyaId}', baseUnits: 48, pack: { name: 'carton', count: 2 } }]),
  'key-soya-one-carton.json': key('drinksId', [{ stockItemId: '{soyaId}', baseUnits: 24, pack: { name: 'carton', count: 1 } }]),
  'key-pavilion.json': key('pavilionCountId', [
    { stockItemId: '{beefId}', baseUnits: 70_500 },
    { stockItemId: '{soyaId}', baseUnits: 480, pack: { name: 'carton', count: 20 } },
  ]),
  'receive-short.json': JSON.stringify({ stockLocationId: '{trxId}', transferId: '{neverLeftId}', lines: [{ lineNumber: 1, baseUnits: 9_500 }] }),
  'scopes.json': scopes([everyItem, drinks, topItems]),
  'scopes-empty.json': scopes([]),
  'scopes-twice.json': scopes([everyItem, { ...drinks, name: 'every item' }]),
  'scopes-unknown-category.json': scopes([everyItem, { ...drinks, covers: { kind: 'stock categories', categories: ['frozen'] } }]),
  'scopes-unknown-item.json': scopes([everyItem, { ...topItems, covers: { kind: 'stock items', stockItemIds: [nowhere] } }]),
  'scopes-with-soup.json': scopes([everyItem, drinks, topItems, soupBases]),
};

const countStock = recipe("a manager counts every item at a stock location: the count sheet lists them blank, the manager keys each counted figure and finishes it; what was counted becomes the stock on hand, each difference is kept with its value, a loss at the item's average cost and a gain at the same average; a withdrawn count changes nothing; a second open count, finishing with an item not keyed and changing a finished or withdrawn count are refused", {
  journey: 'wms.count-stock',
  intent:
    "KM TRX holds beef slices 5 kg worth RM 150.00 and no soya drink. A manager starts a count of every item (wms.md 4.5): its sheet lists beef slices then canned soya drink, both blank, and a second count there is refused while it is open. The manager keys 4.8 kg of beef; finishing is refused while the soya drink has no figure, so the manager keys zero. Finishing makes TRX's beef 4.8 kg worth RM 144.00, and the count keeps the difference, 200 g short worth RM 6.00 at the average cost, also among TRX's stock movements; the soya drink, counted as expected, shows no difference. Finishing or keying it again is refused. A second count finds 5 kg of beef and one carton of soya drink: the 200 g found is valued at the same average, RM 6.00, and the soya drink, of which TRX held none, at nothing. A third count is withdrawn with its reason: stock on hand does not change, keying on it is refused, and a new count can start.",
  files,
  steps: [
    ...setUp,
    { line: 'wms start-count --stock-location-id {trxId} --count-scope-id every-item', expect: 'accepted', events: ['count started'], capture: { countId: 'events.0.payload.countId' } },
    { line: 'wms show stock-counts --stock-location-id {trxId}', expect: 'rows', row: { countId: '{countId}', state: 'started', countScopeId: 'every-item', lines: [{ stockItemId: '{beefId}', baseUnit: 'gram', countedBaseUnits: null }, { stockItemId: '{soyaId}', baseUnit: 'piece', countedBaseUnits: null }] } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { openCountId: '{countId}' } },
    { line: 'wms start-count --stock-location-id {trxId} --count-scope-id every-item', expect: { refused: 'count already open' } },
    { line: 'wms key-counted-quantities --from key-beef-short.json', expect: 'accepted', events: ['counted quantities keyed'] },
    { line: 'wms finish-count --count-id {countId}', expect: { refused: 'items not counted', detail: { items: 1 } } },
    { line: 'wms key-counted-quantities --from key-soya-none.json', expect: 'accepted', events: ['counted quantities keyed'] },
    { line: 'wms finish-count --count-id {countId}', expect: 'accepted', events: ['count finished'], capture: { countMovementId: 'events.0.payload.movementId' } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { openCountId: null, items: { '{beefId}': { baseUnits: 4_800, valueSen: 14_400 } } } },
    { line: 'wms show stock-counts --stock-location-id {trxId}', expect: 'rows', row: { countId: '{countId}', state: 'finished', movementId: '{countMovementId}', lines: [{ stockItemId: '{beefId}', expectedBaseUnits: 5_000, countedBaseUnits: 4_800, differenceBaseUnits: -200, differenceSen: 600 }, { stockItemId: '{soyaId}', expectedBaseUnits: 0, countedBaseUnits: 0, differenceBaseUnits: 0, differenceSen: 0 }] } },
    { line: 'wms show stock-movements --stock-location-id {trxId}', expect: 'rows', row: { movementId: '{countMovementId}', kind: 'count', lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnits: 200, costSen: 600 }] } },
    { line: 'wms finish-count --count-id {countId}', expect: { refused: 'count already finished' } },
    { line: 'wms key-counted-quantities --from key-soya-none.json', expect: { refused: 'count already finished' } },
    { line: 'wms start-count --stock-location-id {trxId} --count-scope-id every-item', expect: 'accepted', events: ['count started'], capture: { gainId: 'events.0.payload.countId' } },
    { line: 'wms key-counted-quantities --from key-gain.json', expect: 'accepted', events: ['counted quantities keyed'] },
    { line: 'wms finish-count --count-id {gainId}', expect: 'accepted', events: ['count finished'] },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 5_000, valueSen: 15_000 }, '{soyaId}': { baseUnits: 24, valueSen: 0 } } } },
    { line: 'wms show stock-counts --stock-location-id {trxId}', expect: 'rows', row: { countId: '{gainId}', state: 'finished', lines: [{ stockItemId: '{beefId}', differenceBaseUnits: 200, differenceSen: 600 }, { stockItemId: '{soyaId}', differenceBaseUnits: 24, differenceSen: 0 }] } },
    { line: 'wms start-count --stock-location-id {trxId} --count-scope-id every-item', expect: 'accepted', events: ['count started'], capture: { withdrawnId: 'events.0.payload.countId' } },
    { line: 'wms withdraw-count --count-id {withdrawnId} --reason "Started before the delivery was put away"', expect: 'accepted', events: ['count withdrawn'] },
    { line: 'wms show stock-counts --stock-location-id {trxId}', expect: 'rows', row: { countId: '{withdrawnId}', state: 'withdrawn', reason: 'Started before the delivery was put away', movementId: null } },
    { line: 'wms key-counted-quantities --from key-withdrawn.json', expect: { refused: 'count withdrawn' } },
    { line: 'wms withdraw-count --count-id {withdrawnId} --reason "Again"', expect: { refused: 'count withdrawn' } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { openCountId: null, items: { '{beefId}': { baseUnits: 5_000, valueSen: 15_000 } } } },
    { line: 'wms start-count --stock-location-id {trxId} --count-scope-id every-item', expect: 'accepted', events: ['count started'] },
  ],
});

const countSheet = recipe("the owner sets the count scopes, each covering every item, some stock categories or a named list of items; a count's sheet is the items its scope covers, in shelf order, and an item off the sheet is untouched when it finishes; keying an item again replaces its figure; an empty list, two scopes with one name, an unknown category or item, an unknown scope, a scope with nothing to count, an item off the sheet and an unknown pack are refused", {
  journey: 'wms.count-sheet',
  intent:
    "Until the owner sets the count scopes, every count covers every item. The owner sets three in the command centre (wms.md 4.5, a setting by ruling): every item, drinks (the drinks and add-ons category) and top items (beef slices alone). An empty list, two scopes with the same name, a category the group does not have and an item it does not have are each refused. A count at KM TRX for drinks has a sheet of the soya drink alone; keying beef slices on it is refused, as is a pack the soya drink does not have. The manager keys two cartons, then one carton, and the newest figure stands. Finishing it puts one carton of soya drink at TRX and leaves its 5 kg of beef as it was. A scope the group does not have is refused, and so is a scope for soup bases, since no item on the list is one.",
  files,
  steps: [
    ...setUp,
    { line: 'wms set-count-scopes --from scopes-empty.json', expect: { refused: 'no count scopes' } },
    { line: 'wms set-count-scopes --from scopes-twice.json', expect: { refused: 'count scope named twice' } },
    { line: 'wms set-count-scopes --from scopes-unknown-category.json', expect: { refused: 'unknown stock category', detail: { category: 'frozen' } } },
    { line: 'wms set-count-scopes --from scopes-unknown-item.json', expect: { refused: 'unknown stock item' } },
    { line: 'wms set-count-scopes --from scopes.json', expect: 'accepted', events: ['count scopes set'] },
    { line: 'wms show count-scopes', expect: 'rows', row: { scopes: [{ countScopeId: 'every-item' }, { countScopeId: 'drinks' }, { countScopeId: 'top-items' }] } },
    { line: 'wms start-count --stock-location-id {trxId} --count-scope-id drinks', expect: 'accepted', events: ['count started'], capture: { drinksId: 'events.0.payload.countId' } },
    { line: 'wms show stock-counts --stock-location-id {trxId}', expect: 'rows', row: { countId: '{drinksId}', countScopeId: 'drinks', lines: [{ stockItemId: '{soyaId}', countedBaseUnits: null }] } },
    { line: 'wms key-counted-quantities --from key-beef-on-drinks.json', expect: { refused: 'not on the count sheet' } },
    { line: 'wms key-counted-quantities --from key-soya-in-trays.json', expect: { refused: 'unknown pack', detail: { pack: 'tray' } } },
    { line: 'wms key-counted-quantities --from key-soya-two-cartons.json', expect: 'accepted', events: ['counted quantities keyed'] },
    { line: 'wms key-counted-quantities --from key-soya-one-carton.json', expect: 'accepted', events: ['counted quantities keyed'] },
    { line: 'wms show stock-counts --stock-location-id {trxId}', expect: 'rows', row: { countId: '{drinksId}', lines: [{ stockItemId: '{soyaId}', countedBaseUnits: 24 }] } },
    { line: 'wms finish-count --count-id {drinksId}', expect: 'accepted', events: ['count finished'] },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 5_000, valueSen: 15_000 }, '{soyaId}': { baseUnits: 24, valueSen: 0 } } } },
    { line: 'wms start-count --stock-location-id {trxId} --count-scope-id freezer', expect: { refused: 'unknown count scope' } },
    { line: 'wms set-count-scopes --from scopes-with-soup.json', expect: 'accepted', events: ['count scopes set'] },
    { line: 'wms start-count --stock-location-id {trxId} --count-scope-id soup-bases', expect: { refused: 'no items to count' } },
  ],
});

const countOverDifference = recipe("a count's figure stands over a transfer difference resolved later for a day on or before the count: agreeing that stock never left does not change the sender's stock when its count has already found it", {
  journey: 'wms.count-stock',
  intent:
    "Pavilion sends TRX 10 kg of beef slices worth RM 305.00, and TRX receives 9.5 kg. The manager names never left, which awaits agreement. Before it is agreed, Pavilion counts every item and finds 70.5 kg of beef, 500 g more than expected, valued at the average, RM 15.25. When never left is then agreed, the difference is resolved but Pavilion's stock stays as counted, since the count already holds the 500 g (a count's figure stands over a difference on or before its day).",
  files,
  steps: [
    ...setUp,
    { line: 'wms send-transfer --from send-beef.json', expect: 'accepted', events: ['transfer sent'], capture: { neverLeftId: 'events.0.payload.transferId' } },
    { line: 'wms receive-transfer --from receive-short.json', expect: 'accepted', events: ['transfer received'] },
    { line: 'wms resolve-transfer-difference --transfer-id {neverLeftId} --line-number 1 --outcome "never left" --reason "Left behind in the cold room"', expect: 'accepted', events: ['transfer difference named'] },
    { line: 'wms start-count --stock-location-id {pavilionLocationId} --count-scope-id every-item', expect: 'accepted', events: ['count started'], capture: { pavilionCountId: 'events.0.payload.countId' } },
    { line: 'wms key-counted-quantities --from key-pavilion.json', expect: 'accepted', events: ['counted quantities keyed'] },
    { line: 'wms finish-count --count-id {pavilionCountId}', expect: 'accepted', events: ['count finished'] },
    { line: 'wms show stock-on-hand --stock-location-id {pavilionLocationId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 70_500, valueSen: 215_025 } } } },
    { line: 'wms agree-transfer-difference --transfer-id {neverLeftId} --line-number 1', expect: 'accepted', events: ['transfer difference resolved'] },
    { line: 'wms show stock-on-hand --stock-location-id {pavilionLocationId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 70_500, valueSen: 215_025 } } } },
    { line: 'wms show transfers --to-stock-location-id {trxId}', expect: 'rows', row: { transferId: '{neverLeftId}', lines: [{ lineNumber: 1, awaitingAgreement: null, resolution: { outcome: 'never left' } }] } },
  ],
});

/**
 * The recipes that prove counts and the count sheet (fnb-pos
 * docs/spec/wms.md 4.5), on the same two locations and stock as the
 * transfer recipes. Which scopes a group counts and how often are the
 * business's settings, so the scopes here are an example, not a default.
 */
export const countRecipes = [countStock, countSheet, countOverDifference];
