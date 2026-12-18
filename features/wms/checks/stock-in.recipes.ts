import { recipe, type RecipeStep } from '@makan/cli/kit';
import { feature as org } from '../../organisation/domain/index.ts';

export const setUp: readonly RecipeStep[] = [
  { line: `${org.name} set-brand --name KampongMala`, expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
  { line: `${org.name} set-outlet --brand-id {brandId} --name TRX --reporting-hour 4`, expect: 'accepted', capture: { outletId: 'events.0.payload.outletId' } },
  { line: `${org.name} set-outlet --brand-id {brandId} --name Pavilion --reporting-hour 4`, expect: 'accepted', capture: { pavilionId: 'events.0.payload.outletId' } },
  { line: `${org.name} set-legal-entity --from km-legal-entity.json`, expect: 'accepted', capture: { legalEntityId: 'events.0.payload.legalEntityId' } },
  { line: `${org.name} set-outlet-legal-entity --outlet-id {outletId} --legal-entity-id {legalEntityId}`, expect: 'accepted' },
  { line: `${org.name} set-outlet-legal-entity --outlet-id {pavilionId} --legal-entity-id {legalEntityId}`, expect: 'accepted' },
  { line: 'wms add-outlet-stock-location --outlet-id {outletId} --name "KM TRX" --address "TRX, Kuala Lumpur"', expect: 'accepted', capture: { trxId: 'events.0.payload.stockLocationId' } },
  { line: 'wms add-outlet-stock-location --outlet-id {pavilionId} --name "KM Pavilion" --address "Pavilion, Kuala Lumpur"', expect: 'accepted', capture: { pavilionLocationId: 'events.0.payload.stockLocationId' } },
  { line: 'wms add-stock-item --from beef.json', expect: 'accepted', capture: { beefId: 'events.0.payload.stockItemId' } },
  { line: 'wms add-stock-item --from soya.json', expect: 'accepted', capture: { soyaId: 'events.0.payload.stockItemId' } },
  { line: 'wms add-supplier --code AS01 --name "Ah Seng Meat Supply"', expect: 'accepted', capture: { supplierId: 'events.0.payload.supplierId' } },
];

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const beefLine = { stockItemId: '{beefId}', baseUnits: 60_000, costSen: 180_000, lot: 'L2312', expiry: '2099-02-01' };
const soyaLine = { stockItemId: '{soyaId}', baseUnits: 480, costSen: 52_800, pack: { name: 'carton', count: 20 } };
const opening = (lines: readonly object[], extra: object = {}) => JSON.stringify({ stockLocationId: '{trxId}', lines, ...extra });
const doorBeef = { stockItemId: '{beefId}', baseUnits: 20_000, costSen: 64_000, pack: { name: 'carton', count: 2 }, supplierItemCode: 'BF-SL-10', lot: 'L2401', expiry: '2099-02-01' };
const delivery = (lines: readonly object[], extra: object = {}) =>
  JSON.stringify({ stockLocationId: '{trxId}', supplierId: '{supplierId}', documentKind: 'delivery order', documentNumber: 'DO-4471', documentDate: null, quantitiesFrom: 'counted', lines, ...extra });

export const files = {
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
  'beef.json': JSON.stringify({ code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 10_000 }], lotTracked: true }),
  'soya.json': JSON.stringify({ code: 'S1', name: 'Canned soya drink', baseUnit: 'piece', category: 'drinks-and-add-ons', packSizes: [{ name: 'carton', baseUnits: 24 }] }),
  'soya-in-ml.json': JSON.stringify({ name: 'Canned soya drink', baseUnit: 'millilitre', category: 'drinks-and-add-ons', packSizes: [{ name: 'carton', baseUnits: 6_000 }], lotTracked: false }),
  'opening.json': opening([beefLine, soyaLine]),
  'opening-again.json': opening([{ ...beefLine, baseUnits: 1_000, costSen: 3_000 }]),
  'opening-no-lot.json': opening([{ ...beefLine, lot: null, expiry: null }]),
  'opening-zero.json': opening([beefLine, { ...soyaLine, baseUnits: 0 }]),
  'opening-unknown-item.json': opening([{ stockItemId: nowhere, baseUnits: 1_000, costSen: 3_000 }]),
  'opening-unknown-pack.json': opening([{ ...soyaLine, pack: { name: 'tray', count: 20 } }]),
  'opening-not-yet.json': opening([beefLine], { day: '2099-01-01' }),
  'opening-mid-valley.json': JSON.stringify({ stockLocationId: '{midValleyLocationId}', lines: [{ ...beefLine, baseUnits: 5_000, costSen: 15_000 }] }),
  'opening-pavilion.json': JSON.stringify({ stockLocationId: '{pavilionLocationId}', lines: [{ ...beefLine, baseUnits: 5_000, costSen: 15_000 }] }),
  'delivery.json': delivery([doorBeef]),
  'delivery-again.json': delivery([doorBeef], { documentNumber: 'do 4471' }),
  'delivery-no-document.json': delivery([doorBeef], { documentKind: null, documentNumber: null }),
  'delivery-price-off.json': delivery([{ ...doorBeef, unitPrice: { hundredthsSen: 3_500_000, per: { pack: 'carton' } } }], { documentNumber: 'DO-4472' }),
  'delivery-weighed.json': delivery(
    [
      { ...doorBeef, baseUnits: 19_850, unitPrice: { hundredthsSen: 3_200_000, per: { pack: 'carton' } } },
      { ...doorBeef, pack: null, lot: 'L2402', unitPrice: { hundredthsSen: 3_200_000, per: { pack: 'carton' } } },
    ],
    { documentNumber: 'DO-4473' },
  ),
  'delivery-zero.json': delivery([{ ...doorBeef, baseUnits: 0, costSen: 0, pack: null }], { documentNumber: 'DO-4472' }),
  'delivery-unknown-item.json': delivery([{ stockItemId: nowhere, baseUnits: 1_000, costSen: 3_000 }], { documentNumber: 'DO-4472' }),
  'delivery-no-lot.json': delivery([{ ...doorBeef, lot: null, expiry: null }], { documentNumber: 'DO-4472' }),
  'delivery-soya-lot.json': delivery([{ stockItemId: '{soyaId}', baseUnits: 24, costSen: 2_640, lot: 'L1' }], { documentNumber: 'DO-4472' }),
  'delivery-before-opening.json': delivery([doorBeef], { documentNumber: 'DO-4472', day: '2000-01-01' }),
  'delivery-warehouse.json': JSON.stringify({ stockLocationId: '{warehouseId}', supplierId: '{supplierId}', documentKind: 'delivery order', documentNumber: 'DO-5001', documentDate: null, quantitiesFrom: 'counted', lines: [{ stockItemId: '{beefId}', baseUnits: 20_000, costSen: 64_000, pack: { name: 'carton', count: 2 }, lot: 'L2403', expiry: '2099-02-01' }] }),
  'delivery-from-invoice.json': delivery([{ stockItemId: '{soyaId}', baseUnits: 240, costSen: 26_400, pack: { name: 'carton', count: 10 }, documentBaseUnits: 240, unitPrice: { hundredthsSen: 264_000, per: { pack: 'carton' } }, taxSen: 1_584, taxType: '06', classification: '022' }], { documentKind: 'invoice', documentNumber: 'INV-88', documentDate: '2026-12-01', documentTotalSen: 27_984, quantitiesFrom: 'document' }),
};

const openingBalance = recipe("a stock location records its starting stock once, each item with its quantity and cost; its stock on hand and value start from it; a second one, a quantity of zero, an unknown item or pack, a day in the future and a lot missing are refused in plain words", {
  journey: 'wms.opening-balance',
  intent:
    "TRX's opening stock take (wms.md 3.1's example): beef slices 60 kg at RM 1,800, with the lot and expiry of the cartons on the shelf, and canned soya drink 480 cans, keyed as 20 cartons, at RM 528. Before it lands, a line of zero, an item not on the list, a pack the soya drink does not have, a day in the future and beef with no lot are each refused, and nothing is recorded. Once it lands, TRX's stock on hand starts from it, and a second opening balance is refused; Pavilion's stock is apart.",
  files,
  steps: [
    ...setUp,
    { line: 'wms record-opening-balance --from opening-zero.json', expect: { refused: 'quantity of zero' } },
    { line: 'wms record-opening-balance --from opening-unknown-item.json', expect: { refused: 'unknown stock item' } },
    { line: 'wms record-opening-balance --from opening-unknown-pack.json', expect: { refused: 'unknown pack', detail: { pack: 'tray' } } },
    { line: 'wms record-opening-balance --from opening-not-yet.json', expect: { refused: 'day in the future' } },
    { line: 'wms record-opening-balance --from opening-no-lot.json', expect: { refused: 'lot and expiry needed' } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', noRow: { stockLocationId: '{trxId}' } },
    { line: 'wms record-opening-balance --from opening.json', expect: 'accepted', events: ['opening balance recorded'], capture: { openingId: 'events.0.payload.movementId' } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { stockLocationId: '{trxId}', outletId: '{outletId}', trading: 'live', openingBalance: { movementId: '{openingId}' }, items: { '{beefId}': { baseUnits: 60_000, valueSen: 180_000 }, '{soyaId}': { baseUnits: 480, valueSen: 52_800 } } } },
    { line: 'wms record-opening-balance --from opening-again.json', expect: { refused: 'opening balance already recorded' } },
    { line: 'wms record-opening-balance --from opening-pavilion.json', expect: 'accepted', events: ['opening balance recorded'] },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 60_000, valueSen: 180_000 } } } },
    { line: `${org.name} set-outlet --brand-id {brandId} --name MidValley --reporting-hour 4`, expect: 'accepted', capture: { midValleyId: 'events.0.payload.outletId' } },
    { line: 'wms add-outlet-stock-location --outlet-id {midValleyId} --name "KM Mid Valley" --address "Mid Valley, Kuala Lumpur"', expect: 'accepted', capture: { midValleyLocationId: 'events.0.payload.stockLocationId' } },
    { line: 'wms record-opening-balance --from opening-mid-valley.json', expect: { refused: 'no legal entity' } },
  ],
});

const receiveDelivery = recipe("a supplier's delivery is recorded at the stock location that received it, and stock on hand there goes up by exactly its quantities; a quantity of zero, an unknown item, a document of the supplier recorded already or none at all, a printed price that misses the cost, a lot missing or given where none is kept, and a day before the opening balance are refused in plain words; the item's unit is then locked", {
  journey: 'wms.receive-delivery',
  intent:
    "After TRX's opening balance, Ah Seng's delivery order DO-4471 (wms.md 3.2's example) is counted at the door: beef slices 2 cartons (20 kg) at RM 640, with the supplier's code, the lot and the expiry from the label. TRX's beef goes from 60 kg worth RM 1,800 to 80 kg worth RM 2,440. The same delivery order again from Ah Seng (as `do 4471`: case, spaces and punctuation aside), one with no supplier document, one whose printed price per carton misses its cost, a line of zero, an item not on the list, beef with no lot (it keeps its lot and expiry), soya drink with a lot (it keeps none) and a delivery dated before the opening balance are each refused. An invoice keyed after the fact (INV-88, its quantities from the document, with its date, total, the price per carton as printed, the tax, its type and classification) adds 10 cartons of soya drink at their cost before tax. Once the soya drink has moved, changing its unit is refused (`base unit in use`). DO-4473, priced at RM 320 per carton as printed, brings 2 cartons that weigh 19,850 g at RM 640, and 20 kg keyed with no pack at RM 640: both agree with the price (by the cartons keyed, and by the grams over a carton's 10 kg), so TRX's beef comes to 119,850 g worth RM 3,720. The group's warehouse, owned by KM Demo Sdn. Bhd., receives Ah Seng's DO-5001 the same way: 2 cartons of beef at RM 640, its stock on hand at no outlet.",
  files,
  steps: [
    ...setUp,
    { line: 'wms record-opening-balance --from opening.json', expect: 'accepted', events: ['opening balance recorded'] },
    { line: 'wms record-supplier-delivery --from delivery.json', expect: 'accepted', events: ['supplier delivery recorded'], capture: { deliveryId: 'events.0.payload.movementId' } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 80_000, valueSen: 244_000 } } } },
    { line: 'wms show stock-movements --stock-location-id {trxId}', expect: 'rows', row: { movementId: '{deliveryId}', kind: 'supplier delivery', supplierId: '{supplierId}', documentKind: 'delivery order', documentNumber: 'DO-4471', quantitiesFrom: 'counted', lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnits: 20_000, baseUnit: 'gram', costSen: 64_000 }] } },
    { line: 'wms record-supplier-delivery --from delivery-again.json', expect: { refused: 'document number already recorded', detail: { documentNumber: 'do 4471' } } },
    { line: 'wms record-supplier-delivery --from delivery-no-document.json', expect: { refused: 'supplier document needed' } },
    { line: 'wms record-supplier-delivery --from delivery-price-off.json', expect: { refused: 'unit price does not match cost' } },
    { line: 'wms record-supplier-delivery --from delivery-zero.json', expect: { refused: 'quantity of zero' } },
    { line: 'wms record-supplier-delivery --from delivery-unknown-item.json', expect: { refused: 'unknown stock item' } },
    { line: 'wms record-supplier-delivery --from delivery-no-lot.json', expect: { refused: 'lot and expiry needed' } },
    { line: 'wms record-supplier-delivery --from delivery-soya-lot.json', expect: { refused: 'lot and expiry not kept' } },
    { line: 'wms record-supplier-delivery --from delivery-before-opening.json', expect: { refused: 'day before opening balance' } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 80_000, valueSen: 244_000 }, '{soyaId}': { baseUnits: 480, valueSen: 52_800 } } } },
    { line: 'wms record-supplier-delivery --from delivery-from-invoice.json', expect: 'accepted', events: ['supplier delivery recorded'] },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{soyaId}': { baseUnits: 720, valueSen: 79_200 } } } },
    { line: 'wms show stock-movements --stock-location-id {trxId}', expect: 'rows', row: { kind: 'supplier delivery', documentKind: 'invoice', documentNumber: 'INV-88', quantitiesFrom: 'document' } },
    { line: 'wms change-stock-item --from soya-in-ml.json --stock-item-id {soyaId}', expect: { refused: 'base unit in use' } },
    { line: 'wms record-supplier-delivery --from delivery-weighed.json', expect: 'accepted', events: ['supplier delivery recorded'] },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 119_850, valueSen: 372_000 } } } },
    { line: 'wms add-warehouse --legal-entity-id {legalEntityId} --name "KM warehouse" --address "Lot 12, Jalan Utas 15/7, Shah Alam"', expect: 'accepted', capture: { warehouseId: 'events.0.payload.stockLocationId' } },
    { line: 'wms record-supplier-delivery --from delivery-warehouse.json', expect: 'accepted', events: ['supplier delivery recorded'] },
    { line: 'wms show stock-on-hand --stock-location-id {warehouseId}', expect: 'rows', row: { stockLocationId: '{warehouseId}', outletId: null, trading: 'live', items: { '{beefId}': { baseUnits: 20_000, valueSen: 64_000 } } } },
  ],
});

const stockOnHand = recipe('the owner sees for each item at each stock location its stock on hand and value now, and every movement behind it; one location never shows another\'s', {
  journey: 'wms.stock-on-hand',
  intent:
    "TRX's opening balance and Ah Seng's delivery order are the two movements behind its beef: the owner sees 80 kg worth RM 2,440 on hand at TRX, and both movements, newest first, each with its day and lines. Pavilion, which has its own opening balance, shows only its own 5 kg, and none of TRX's movements. The read staying under a second on about 100,000 movements (three years) is the logic PR's to prove with a timing test; this recipe proves the rest of the journey.",
  files,
  steps: [
    ...setUp,
    { line: 'wms record-opening-balance --from opening.json', expect: 'accepted', events: ['opening balance recorded'], capture: { openingId: 'events.0.payload.movementId' } },
    { line: 'wms record-supplier-delivery --from delivery.json', expect: 'accepted', events: ['supplier delivery recorded'], capture: { deliveryId: 'events.0.payload.movementId' } },
    { line: 'wms record-opening-balance --from opening-pavilion.json', expect: 'accepted', events: ['opening balance recorded'] },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { stockLocationId: '{trxId}', movements: 2, items: { '{beefId}': { baseUnits: 80_000, valueSen: 244_000 }, '{soyaId}': { baseUnits: 480, valueSen: 52_800 } } } },
    { line: 'wms show stock-on-hand --stock-location-id {pavilionLocationId}', expect: 'rows', row: { stockLocationId: '{pavilionLocationId}', movements: 1, items: { '{beefId}': { baseUnits: 5_000, valueSen: 15_000 } } } },
    { line: 'wms show stock-movements --stock-location-id {trxId}', expect: 'rows', row: { movementId: '{openingId}', kind: 'opening balance', lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnits: 60_000, costSen: 180_000 }, { lineNumber: 2, stockItemId: '{soyaId}', baseUnits: 480, costSen: 52_800 }] } },
    { line: 'wms show stock-movements --stock-location-id {trxId}', expect: 'rows', row: { movementId: '{deliveryId}', kind: 'supplier delivery' } },
    { line: 'wms show stock-movements --stock-location-id {pavilionLocationId}', expect: 'rows', noRow: { stockLocationId: '{trxId}' } },
  ],
});

export const stockInRecipes = [openingBalance, receiveDelivery, stockOnHand];
