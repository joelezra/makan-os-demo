import { recipe, type RecipeStep } from '@makan/cli/kit';
import { feature as org } from '../../organisation/domain/index.ts';
import { StaffAdded, StaffStockLocationsSet, feature as staff } from '../../staff/domain/index.ts';

const TRX_MANAGER = '01a20000-0000-7000-8000-00000000d001';
const WAREHOUSE_MANAGER = '01a20000-0000-7000-8000-00000000d002';
const OPERATIONS_MANAGER = '01a20000-0000-7000-8000-00000000d003';
const asTrxManager = `--as staff:${TRX_MANAGER}`;
const asWarehouseManager = `--as staff:${WAREHOUSE_MANAGER}`;

const delivery = (location: string, number: string) =>
  JSON.stringify({ stockLocationId: `{${location}}`, supplierId: '{supplierId}', documentKind: 'delivery order', documentNumber: number, documentDate: null, quantitiesFrom: 'counted', lines: [{ stockItemId: '{beefId}', baseUnits: 10_000, costSen: 32_000, pack: { name: 'carton', count: 1 } }] });
const opening = (location: string) => JSON.stringify({ stockLocationId: `{${location}}`, lines: [{ stockItemId: '{beefId}', baseUnits: 40_000, costSen: 120_000 }] });

/** The group both location journeys run in: two outlets, each with its stock location, two warehouses, beef slices and Ah Seng, each location opened with 40 kg of beef; TRX's outlet manager and the KM warehouse's warehouse manager. */
export const locationScopeFiles: Readonly<Record<string, string>> = {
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
  'beef.json': JSON.stringify({ code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 10_000 }], lotTracked: false }),
  'opening-trx.json': opening('trxId'),
  'opening-pavilion.json': opening('pavilionLocationId'),
  'opening-warehouse.json': opening('warehouseId'),
  'opening-north.json': opening('northId'),
  'delivery-trx.json': delivery('trxId', 'DO-5101'),
  'delivery-pavilion.json': delivery('pavilionLocationId', 'DO-5102'),
  'delivery-warehouse.json': delivery('warehouseId', 'DO-5103'),
  'delivery-north.json': delivery('northId', 'DO-5104'),
  'order-trx.json': JSON.stringify({ stockLocationId: '{trxId}', fromStockLocationId: '{warehouseId}', lines: [{ stockItemId: '{beefId}', baseUnits: 10_000 }] }),
  'order-pavilion.json': JSON.stringify({ stockLocationId: '{pavilionLocationId}', fromStockLocationId: '{warehouseId}', lines: [{ stockItemId: '{beefId}', baseUnits: 10_000 }] }),
  'send-to-trx.json': JSON.stringify({ stockLocationId: '{warehouseId}', toStockLocationId: '{trxId}', outletOrderId: '{orderId}', lines: [{ stockItemId: '{beefId}', baseUnits: 10_000, outletOrderLineNumber: 1 }] }),
  'send-from-north.json': JSON.stringify({ stockLocationId: '{northId}', toStockLocationId: '{trxId}', outletOrderId: null, lines: [{ stockItemId: '{beefId}', baseUnits: 5_000 }] }),
  'receive-at-trx.json': JSON.stringify({ stockLocationId: '{trxId}', transferId: '{transferId}', lines: [{ lineNumber: 1, baseUnits: 10_000 }] }),
};

export const locationScopeSetUp: readonly RecipeStep[] = [
  { line: `${org.name} set-brand --name KampongMala`, expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
  { line: `${org.name} set-outlet --brand-id {brandId} --name TRX --reporting-hour 4`, expect: 'accepted', capture: { outletId: 'events.0.payload.outletId' } },
  { line: `${org.name} set-outlet --brand-id {brandId} --name Pavilion --reporting-hour 4`, expect: 'accepted', capture: { pavilionId: 'events.0.payload.outletId' } },
  { line: `${org.name} set-legal-entity --from km-legal-entity.json`, expect: 'accepted', capture: { legalEntityId: 'events.0.payload.legalEntityId' } },
  { line: `${org.name} set-outlet-legal-entity --outlet-id {outletId} --legal-entity-id {legalEntityId}`, expect: 'accepted' },
  { line: `${org.name} set-outlet-legal-entity --outlet-id {pavilionId} --legal-entity-id {legalEntityId}`, expect: 'accepted' },
  { line: 'wms add-outlet-stock-location --outlet-id {outletId} --name "KM TRX" --address "TRX, Kuala Lumpur"', expect: 'accepted', capture: { trxId: 'events.0.payload.stockLocationId' } },
  { line: 'wms add-outlet-stock-location --outlet-id {pavilionId} --name "KM Pavilion" --address "Pavilion, Kuala Lumpur"', expect: 'accepted', capture: { pavilionLocationId: 'events.0.payload.stockLocationId' } },
  { line: 'wms add-warehouse --legal-entity-id {legalEntityId} --name "KM warehouse" --address "Lot 12, Jalan Utas 15/7, Shah Alam"', expect: 'accepted', capture: { warehouseId: 'events.0.payload.stockLocationId' } },
  { line: 'wms add-warehouse --legal-entity-id {legalEntityId} --name "KM north warehouse" --address "Lot 3, Jalan Kepong, Kuala Lumpur"', expect: 'accepted', capture: { northId: 'events.0.payload.stockLocationId' } },
  { line: 'wms add-stock-item --from beef.json', expect: 'accepted', capture: { beefId: 'events.0.payload.stockItemId' } },
  { line: 'wms add-supplier --code AS01 --name "Ah Seng Meat Supply"', expect: 'accepted', capture: { supplierId: 'events.0.payload.supplierId' } },
  { line: 'wms record-opening-balance --from opening-trx.json', expect: 'accepted' },
  { line: 'wms record-opening-balance --from opening-pavilion.json', expect: 'accepted' },
  { line: 'wms record-opening-balance --from opening-warehouse.json', expect: 'accepted' },
  { line: 'wms record-opening-balance --from opening-north.json', expect: 'accepted' },
  { line: `${staff.name} add-staff --staff-id ${TRX_MANAGER} --role outlet-manager --outlet-ids {outletId}`, expect: 'accepted', events: [StaffAdded.kind] },
  { line: `${staff.name} add-staff --staff-id ${WAREHOUSE_MANAGER} --role warehouse-manager --stock-location-ids {warehouseId}`, expect: 'accepted', events: [StaffAdded.kind, StaffStockLocationsSet.kind] },
];

/** The two managers a location journey acts as: TRX's outlet manager, the KM warehouse's warehouse manager. */
export const locationManagers = { trx: { staffId: TRX_MANAGER, as: asTrxManager }, warehouse: { staffId: WAREHOUSE_MANAGER, as: asWarehouseManager } } as const;

const locationScope = recipe("an outlet manager records stock only at their outlet's stock location and a warehouse manager only at their warehouse; another location's stock is hidden from each, and a movement there is refused", {
  journey: 'wms.location-scope',
  intent:
    "TRX's outlet manager records Ah Seng's DO-5101 at KM TRX and orders 10 kg of beef from the KM warehouse; DO-5102 at KM Pavilion and an order for Pavilion are refused `outside your stock locations`, with nothing recorded. They read KM TRX's stock on hand and none of Pavilion's or the warehouses'. The KM warehouse's manager records DO-5103 there, sees TRX's order addressed to the warehouse, and sends it; DO-5104 at the north warehouse and a transfer sent from it are refused, and the north warehouse's stock is hidden from them. TRX's manager receives the transfer at KM TRX. The owner still reads every location. Stock months are read in the same scope, and closed by the owner or an operations manager: the warehouse manager is not allowed to close January at the KM warehouse, nor TRX's manager at KM TRX; an operations manager closes the KM warehouse's January and the owner the north warehouse's, and each location manager reads only their own locations' stock months.",
  files: locationScopeFiles,
  steps: [
    ...locationScopeSetUp,
    { line: `wms record-supplier-delivery --from delivery-trx.json ${asTrxManager}`, expect: 'accepted', events: ['supplier delivery recorded'] },
    { line: `wms record-supplier-delivery --from delivery-pavilion.json ${asTrxManager}`, expect: { refused: 'outside your stock locations' } },
    { line: `wms place-outlet-order --from order-pavilion.json ${asTrxManager}`, expect: { refused: 'outside your stock locations' } },
    { line: `wms place-outlet-order --from order-trx.json ${asTrxManager}`, expect: 'accepted', events: ['outlet order placed'], capture: { orderId: 'events.0.payload.outletOrderId' } },
    { line: `wms show stock-on-hand ${asTrxManager}`, expect: 'rows', row: { stockLocationId: '{trxId}' }, noRow: { stockLocationId: '{pavilionLocationId}' } },
    { line: `wms show stock-on-hand ${asTrxManager}`, expect: 'rows', row: { stockLocationId: '{trxId}' }, noRow: { stockLocationId: '{warehouseId}' } },
    { line: `wms record-supplier-delivery --from delivery-warehouse.json ${asWarehouseManager}`, expect: 'accepted', events: ['supplier delivery recorded'] },
    { line: `wms record-supplier-delivery --from delivery-north.json ${asWarehouseManager}`, expect: { refused: 'outside your stock locations' } },
    { line: `wms show outlet-orders ${asWarehouseManager}`, expect: 'rows', row: { outletOrderId: '{orderId}', fromStockLocationId: '{warehouseId}', state: 'placed' } },
    { line: `wms send-transfer --from send-from-north.json ${asWarehouseManager}`, expect: { refused: 'outside your stock locations' } },
    { line: `wms send-transfer --from send-to-trx.json ${asWarehouseManager}`, expect: 'accepted', events: ['transfer sent'], capture: { transferId: 'events.0.payload.transferId' } },
    { line: `wms show stock-on-hand ${asWarehouseManager}`, expect: 'rows', row: { stockLocationId: '{warehouseId}' }, noRow: { stockLocationId: '{northId}' } },
    { line: `wms receive-transfer --from receive-at-trx.json ${asTrxManager}`, expect: 'accepted', events: ['transfer received'] },
    { line: 'wms show stock-on-hand', expect: 'rows', row: { stockLocationId: '{northId}' } },
    { line: `${staff.name} add-staff --staff-id ${OPERATIONS_MANAGER} --role operations-manager`, expect: 'accepted', events: [StaffAdded.kind] },
    { line: `wms close-stock-month --stock-location-id {warehouseId} --month 2026-01 ${asWarehouseManager}`, expect: 'not allowed' },
    { line: `wms close-stock-month --stock-location-id {trxId} --month 2026-01 ${asTrxManager}`, expect: 'not allowed' },
    { line: `wms close-stock-month --stock-location-id {warehouseId} --month 2026-01 --as staff:${OPERATIONS_MANAGER}`, expect: 'accepted', events: ['stock month closed'] },
    { line: 'wms close-stock-month --stock-location-id {northId} --month 2026-01', expect: 'accepted', events: ['stock month closed'] },
    { line: `wms show stock-months ${asWarehouseManager}`, expect: 'rows', row: { stockLocationId: '{warehouseId}', closedThrough: '2026-01' }, noRow: { stockLocationId: '{northId}' } },
    { line: `wms show stock-months ${asTrxManager}`, expect: 'rows', row: { stockLocationId: '{trxId}' }, noRow: { stockLocationId: '{warehouseId}' } },
  ],
});

export const locationScopeRecipes = [locationScope] as const;
