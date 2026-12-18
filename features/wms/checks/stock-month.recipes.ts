import { recipe } from '@makan/cli/kit';
import { files as stockInFiles, setUp } from './stock-in.recipes.ts';

const doorBeef = { stockItemId: '{beefId}', baseUnits: 20_000, costSen: 64_000, pack: { name: 'carton', count: 2 }, supplierItemCode: 'BF-SL-10', lot: 'L2401', expiry: '2099-02-01' };
const delivery = (documentNumber: string, day: string) =>
  JSON.stringify({ stockLocationId: '{warehouseId}', supplierId: '{supplierId}', documentKind: 'delivery order', documentNumber, documentDate: null, quantitiesFrom: 'counted', day, lines: [doorBeef] });

const files = {
  ...stockInFiles,
  'opening-october.json': JSON.stringify({ stockLocationId: '{warehouseId}', day: '2026-10-01', lines: [{ stockItemId: '{beefId}', baseUnits: 60_000, costSen: 180_000, lot: 'L2312', expiry: '2099-02-01' }] }),
  'delivery-october.json': delivery('DO-4471', '2026-10-20'),
  'delivery-late-october.json': delivery('DO-4472', '2026-10-25'),
  'delivery-november.json': delivery('DO-4472', '2026-11-02'),
};

const periodLock = recipe('an owner closes a stock location\'s stock month once it is over, fixing its closing stock; a movement dated in the closed month is refused and lands in the open month instead, so the month-end pack never changes; a month closed already, or not over yet, is refused', {
  journey: 'wms.period-lock',
  intent:
    "The KM warehouse, owned by KM Demo Sdn. Bhd., opens on 1 October with beef slices 60 kg at RM 1,800, and Ah Seng's DO-4471 brings 20 kg at RM 640 on 20 October. The owner closes the October stock month there: its closing stock is 80 kg worth RM 2,440. Closing that stock month again is refused. Ah Seng's DO-4472, dated 25 October, is refused because the October stock month is closed; keyed on 2 November it lands in the open stock month, so November's stock month ends with 100 kg worth RM 3,080 and October's stays as it closed. A stock month not over yet cannot close.",
  files,
  steps: [
    ...setUp,
    { line: 'wms add-warehouse --legal-entity-id {legalEntityId} --name "KM warehouse" --address "Lot 12, Jalan Utas 15/7, Shah Alam"', expect: 'accepted', capture: { warehouseId: 'events.0.payload.stockLocationId' } },
    { line: 'wms record-opening-balance --from opening-october.json', expect: 'accepted', events: ['opening balance recorded'] },
    { line: 'wms record-supplier-delivery --from delivery-october.json', expect: 'accepted', events: ['supplier delivery recorded'] },
    { line: 'wms close-stock-month --stock-location-id {warehouseId} --month 2026-10', expect: 'accepted', events: ['stock month closed'] },
    { line: 'wms show stock-months --stock-location-id {warehouseId}', expect: 'rows', row: { stockLocationId: '{warehouseId}', closedThrough: '2026-10', months: [{ month: '2026-10', items: { '{beefId}': { baseUnits: 80_000, valueSen: 244_000 } } }] } },
    { line: 'wms close-stock-month --stock-location-id {warehouseId} --month 2026-10', expect: { refused: 'stock month already closed' } },
    { line: 'wms record-supplier-delivery --from delivery-late-october.json', expect: { refused: 'stock month closed', detail: { closedThrough: '2026-10' } } },
    { line: 'wms record-supplier-delivery --from delivery-november.json', expect: 'accepted', events: ['supplier delivery recorded'] },
    { line: 'wms show stock-months --stock-location-id {warehouseId}', expect: 'rows', row: { closedThrough: '2026-10', months: [{ month: '2026-10', items: { '{beefId}': { baseUnits: 80_000, valueSen: 244_000 } } }, { month: '2026-11', items: { '{beefId}': { baseUnits: 100_000, valueSen: 308_000 } } }] } },
    { line: 'wms close-stock-month --stock-location-id {warehouseId} --month 2099-01', expect: { refused: 'stock month not over' } },
  ],
});

const pack = recipe("a closed stock month's month-end pack holds the month's supplier deliveries by supplier and document, its opening balance apart, and its close, frozen; an open stock month's pack has no close yet", {
  journey: 'wms.month-end-pack',
  intent:
    "The KM warehouse opens on 1 October with beef slices worth RM 1,800, and Ah Seng's DO-4471 brings RM 640 on 20 October. Before the close, October's month-end pack has the delivery and no close, so its file is refused as `stock month open`. The owner closes October: the pack now names the legal entity, the closing stock of RM 2,440 and nothing in transit or below zero. Its file is one purchase invoice to Ah Seng for RM 640 at the purchases account, and a journal moving the stock account up by RM 640; the opening balance is the stock the books already hold. A delivery on 2 November goes to November's pack, never October's.",
  files,
  steps: [
    ...setUp,
    { line: 'wms add-warehouse --legal-entity-id {legalEntityId} --name "KM warehouse" --address "Lot 12, Jalan Utas 15/7, Shah Alam"', expect: 'accepted', capture: { warehouseId: 'events.0.payload.stockLocationId' } },
    { line: 'wms record-opening-balance --from opening-october.json', expect: 'accepted', events: ['opening balance recorded'] },
    { line: 'wms record-supplier-delivery --from delivery-october.json', expect: 'accepted', events: ['supplier delivery recorded'], capture: { octoberDeliveryId: 'events.0.payload.movementId' } },
    { line: 'wms show month-end-packs --stock-location-id {warehouseId} --month 2026-10', expect: 'rows', row: { stockLocationId: '{warehouseId}', month: '2026-10', openingValueSen: 180_000, deliveries: [{ movementId: '{octoberDeliveryId}', supplierId: '{supplierId}', documentNumber: 'DO-4471', day: '2026-10-20', costSen: 64_000 }], transfers: [], waste: [], transferDifferences: [], closed: null } },
    { line: 'wms close-stock-month --stock-location-id {warehouseId} --month 2026-10', expect: 'accepted', events: ['stock month closed'] },
    { line: 'wms record-supplier-delivery --from delivery-november.json', expect: 'accepted', events: ['supplier delivery recorded'] },
    { line: 'wms show month-end-packs --stock-location-id {warehouseId} --month 2026-10', expect: 'rows', row: { month: '2026-10', openingValueSen: 180_000, deliveries: [{ documentNumber: 'DO-4471', costSen: 64_000 }], closed: { legalEntityId: '{legalEntityId}', trading: 'live', closingValueSen: 244_000, inTransitValueSen: 0, belowZero: [] } } },
    { line: 'wms show month-end-packs --stock-location-id {warehouseId} --month 2026-11', expect: 'rows', row: { month: '2026-11', openingValueSen: null, deliveries: [{ documentNumber: 'DO-4472', day: '2026-11-02', costSen: 64_000 }], closed: null } },
  ],
});

export const stockMonthRecipes = [periodLock, pack];
