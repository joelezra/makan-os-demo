import { recipe, type RecipeStep } from '@makan/cli/kit';
import { feature as menuItemList } from '../../menu-item-list/domain/index.ts';
import { feature as org } from '../../organisation/domain/index.ts';

const setUp: readonly RecipeStep[] = [
  { line: `${org.name} set-brand --name KampongMala`, expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
  { line: `${org.name} set-outlet --brand-id {brandId} --name TRX --reporting-hour 4`, expect: 'accepted', capture: { outletId: 'events.0.payload.outletId' } },
  { line: `${org.name} set-legal-entity --from km-legal-entity.json`, expect: 'accepted', capture: { legalEntityId: 'events.0.payload.legalEntityId' } },
  { line: `${org.name} set-outlet-legal-entity --outlet-id {outletId} --legal-entity-id {legalEntityId}`, expect: 'accepted' },
  { line: 'wms add-outlet-stock-location --outlet-id {outletId} --name "KM TRX" --address "TRX, Kuala Lumpur"', expect: 'accepted', capture: { trxId: 'events.0.payload.stockLocationId' } },
  { line: 'wms add-stock-item --from soya.json', expect: 'accepted', capture: { soyaId: 'events.0.payload.stockItemId' } },
  { line: `${menuItemList.name} set-menu-item --name "Soya cup"`, expect: 'accepted', capture: { soyaCupId: 'events.0.payload.itemId' } },
  { line: `${menuItemList.name} set-menu-item-source-ids --item-id {soyaCupId} --feedme FM-SOYA`, expect: 'accepted' },
];

const sales = (lines: readonly object[], extra: object = {}) => JSON.stringify({ stockLocationId: '{trxId}', sourceSystem: 'feedme', lines, ...extra });

const files = {
  'km-legal-entity.json': JSON.stringify({
    registeredName: 'KM Demo Sdn. Bhd.',
    ssmNumber: '202601000123',
    oldSsmNumber: null,
    tin: 'C1000000000',
    sst: null,
    msicCode: '56101',
    businessActivity: 'Restaurant',
    address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' },
    contactNumber: '+60123450100',
  }),
  'soya.json': JSON.stringify({ code: 'S1', name: 'Canned soya drink', baseUnit: 'piece', category: 'drinks-and-add-ons', packSizes: [{ name: 'carton', baseUnits: 24 }] }),
  'sales.json': sales([
    { sourceId: 'fm-soya', sold: { kind: 'count', count: 12 } },
    { sourceId: 'FM-TEA', name: 'Teh O', sold: { kind: 'count', count: 3 } },
  ]),
  'sales-again.json': sales([
    { sourceId: 'FM-SOYA', sold: { kind: 'count', count: 14 } },
    { sourceId: 'FM-TEA', name: 'Teh O', sold: { kind: 'count', count: 3 } },
  ]),
  'sales-none.json': sales([]),
  'sales-not-yet.json': sales([{ sourceId: 'FM-SOYA', sold: { kind: 'count', count: 1 } }], { day: '2099-01-01' }),
  'sales-storehub.json': sales([{ sourceId: 'SH-SOYA', sold: { kind: 'count', count: 1 } }], { sourceSystem: 'storehub' }),
  'sales-nowhere.json': sales([{ sourceId: 'FM-SOYA', sold: { kind: 'count', count: 1 } }], { stockLocationId: '0192a1b2-0000-7000-8000-00000000dead' }),
};

const soldQuantities = recipe("the owner sees each outlet's sales per business day, per menu item, as imported from FeedMe or StoreHub; items the outside POS sold that no menu item holds are listed apart; the day imported again replaces it, the same figures again change nothing, and another source, a day in the future, no lines and an unknown location are refused in plain words", {
  journey: 'wms.sold-quantities',
  intent:
    "TRX's FeedMe sales for today are imported: 12 soya cups under FeedMe's id fm-soya (the menu item holds FM-SOYA: case aside, the same id) and 3 Teh O under FM-TEA, which no menu item holds yet. The owner sees today's sales at TRX: the soya cup and how many, with Teh O listed apart as unlinked, with its name. Imported again with 14 soya cups, the day's row is the new import, which replaces the first; the same figures a third time are refused as unchanged. The same day from StoreHub is refused, since a day takes its sales from one place. An import with no lines, one for a day not yet come and one at a location the group does not have are refused, and nothing is recorded. What the recipes take from stock on hand, below zero included, needs a recipe in force on the day, which starts tomorrow at the earliest; the decider and projection tests prove it on fixed days.",
  files,
  steps: [
    ...setUp,
    { line: 'wms import-outlet-sales --from sales-none.json', expect: { refused: 'nothing to import' } },
    { line: 'wms import-outlet-sales --from sales-not-yet.json', expect: { refused: 'day in the future' } },
    { line: 'wms import-outlet-sales --from sales-nowhere.json', expect: { refused: 'unknown stock location' } },
    { line: 'wms show sold-quantities --stock-location-id {trxId}', expect: 'rows', noRow: { stockLocationId: '{trxId}' } },
    { line: 'wms import-outlet-sales --from sales.json', expect: 'accepted', events: ['outlet sales recorded'], capture: { firstId: 'events.0.payload.movementId' } },
    { line: 'wms show sold-quantities --stock-location-id {trxId}', expect: 'rows', row: { stockLocationId: '{trxId}', outletId: '{outletId}', movementId: '{firstId}', sourceSystem: 'feedme', sold: [{ menuItemId: '{soyaCupId}', sourceIds: ['fm-soya'], sold: { kind: 'count', count: 12 } }], unlinked: [{ sourceId: 'FM-TEA', name: 'Teh O', sold: { kind: 'count', count: 3 } }] } },
    { line: 'wms show unlinked-source-ids', expect: 'rows', row: { ids: { 'feedme:fm-tea': { sourceSystem: 'feedme', sourceId: 'FM-TEA', name: 'Teh O' } } } },
    { line: 'wms import-outlet-sales --from sales-again.json', expect: 'accepted', events: ['outlet sales recorded'], capture: { againId: 'events.0.payload.movementId' } },
    { line: 'wms show sold-quantities --stock-location-id {trxId}', expect: 'rows', row: { movementId: '{againId}', sold: [{ menuItemId: '{soyaCupId}', sold: { kind: 'count', count: 14 } }] } },
    { line: 'wms show sold-quantities --stock-location-id {trxId}', expect: 'rows', noRow: { movementId: '{firstId}' } },
    { line: 'wms import-outlet-sales --from sales-again.json', expect: { refused: 'outlet sales unchanged' } },
    { line: 'wms import-outlet-sales --from sales-storehub.json', expect: { refused: 'outlet sales from another source', detail: { sourceSystem: 'feedme' } } },
  ],
});

export const salesRecipes = [soldQuantities];
