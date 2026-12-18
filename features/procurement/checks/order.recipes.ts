import { recipe, type RecipeStep } from '@makan/cli/kit';
import { feature as org } from '../../organisation/domain/index.ts';
import { StaffAdded, StaffStockLocationsSet, feature as staff } from '../../staff/domain/index.ts';
import { SupplierDeliveryRecorded, feature as wms } from '../../wms/domain/index.ts';
import { feature } from '../domain/index.ts';

const WAREHOUSE_MANAGER = '01a20000-0000-7000-8000-00000000e001';
const asWarehouseManager = `--as staff:${WAREHOUSE_MANAGER}`;
const WANTED_BY = '2099-02-01';
const pf = feature.name;

const beefLine = { stockItemId: '{beefId}', baseUnits: 40_000, pack: { name: 'carton', count: 4 }, costSen: 128_000 };
const soyaLine = { stockItemId: '{soyaId}', baseUnits: 480, pack: { name: 'carton', count: 20 }, costSen: 52_800 };
const raise = (lines: readonly object[], extra: object = {}) => JSON.stringify({ stockLocationId: '{warehouseId}', supplierId: '{supplierId}', wantedBy: WANTED_BY, lines, ...extra });

const orderFiles: Readonly<Record<string, string>> = {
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
  'soya.json': JSON.stringify({ code: 'S1', name: 'Canned soya drink', baseUnit: 'piece', category: 'drinks-and-add-ons', packSizes: [{ name: 'carton', baseUnits: 24 }] }),
  'opening-warehouse.json': JSON.stringify({ stockLocationId: '{warehouseId}', lines: [{ stockItemId: '{beefId}', baseUnits: 40_000, costSen: 120_000 }] }),
  'order.json': raise([beefLine, soyaLine]),
  'order-at-outlet.json': raise([beefLine], { stockLocationId: '{trxId}' }),
  'order-zero.json': raise([{ ...beefLine, baseUnits: 0, pack: null }]),
  'order-unknown-pack.json': raise([{ ...beefLine, pack: { name: 'pallet', count: 1 } }]),
  'order-past.json': raise([beefLine], { wantedBy: '2000-01-01' }),
  'order-big.json': raise([{ ...beefLine, baseUnits: 200_000, pack: { name: 'carton', count: 20 }, costSen: 640_000 }]),
  'change.json': JSON.stringify({ purchaseOrderId: '{orderId}', wantedBy: WANTED_BY, lines: [{ ...beefLine, lineNumber: 1, baseUnits: 30_000, pack: { name: 'carton', count: 3 }, costSen: 96_000 }] }),
  'change-unknown-line.json': JSON.stringify({ purchaseOrderId: '{orderId}', wantedBy: WANTED_BY, lines: [{ ...beefLine, lineNumber: 9 }] }),
  'proposal.json': JSON.stringify({ purchaseOrderId: '{orderId}', wantedBy: '2099-02-03', lines: [{ lineNumber: 2, baseUnits: 240 }] }),
  'proposal-nothing.json': JSON.stringify({ purchaseOrderId: '{orderId}', wantedBy: WANTED_BY, lines: [] }),
  'order-test.json': raise([beefLine], { stockLocationId: '{testWarehouseId}' }),
  'order-dear.json': raise([{ ...soyaLine, baseUnits: 100, pack: null, costSen: 50_000_000 }]),
  'proposal-dear.json': JSON.stringify({ purchaseOrderId: '{dearId}', wantedBy: WANTED_BY, lines: [{ lineNumber: 1, baseUnits: 1_000 }] }),
  'proposal-more.json': JSON.stringify({ purchaseOrderId: '{orderId}', wantedBy: WANTED_BY, lines: [{ lineNumber: 2, baseUnits: 4_800 }] }),
  'change-big-more.json': JSON.stringify({ purchaseOrderId: '{bigId}', wantedBy: WANTED_BY, lines: [{ ...beefLine, lineNumber: 1, baseUnits: 250_000, pack: { name: 'carton', count: 25 }, costSen: 800_000 }] }),
  'change-big-double.json': JSON.stringify({ purchaseOrderId: '{bigId}', wantedBy: WANTED_BY, lines: [{ ...beefLine, lineNumber: 1, baseUnits: 400_000, pack: { name: 'carton', count: 40 }, costSen: 640_000 }] }),
  'change-big-least.json': JSON.stringify({ purchaseOrderId: '{bigId}', wantedBy: WANTED_BY, lines: [{ ...beefLine, lineNumber: 1, baseUnits: 160_000, pack: { name: 'carton', count: 16 }, costSen: 512_000 }] }),
  'change-big-less.json': JSON.stringify({ purchaseOrderId: '{bigId}', wantedBy: WANTED_BY, lines: [{ ...beefLine, lineNumber: 1, baseUnits: 180_000, pack: { name: 'carton', count: 18 }, costSen: 576_000 }] }),
  'delivery.json': JSON.stringify({
    stockLocationId: '{warehouseId}',
    supplierId: '{supplierId}',
    documentKind: 'delivery order',
    documentNumber: 'DO-7001',
    documentDate: null,
    quantitiesFrom: 'counted',
    purchaseOrderId: '{orderId}',
    lines: [{ stockItemId: '{beefId}', baseUnits: 30_000, costSen: 96_000, pack: { name: 'carton', count: 3 }, purchaseOrderLineId: '{beefLineId}' }],
  }),
  'notices-email-only.json': JSON.stringify({
    'new order': { email: true, whatsapp: false },
    'order changed': { email: true, whatsapp: false },
    'change answered': { email: true },
    reminder: { email: true, whatsapp: false },
    'invoice disputed': { email: true, whatsapp: false },
    'invoice signed off': { email: false },
  }),
  'notices-whatsapp-on-answer.json': JSON.stringify({
    'new order': { email: true, whatsapp: true },
    'order changed': { email: true, whatsapp: true },
    'change answered': { email: true, whatsapp: true },
    reminder: { email: false, whatsapp: true },
    'invoice disputed': { email: true, whatsapp: true },
    'invoice signed off': { email: true },
  }),
};

const strayDelivery = (documentNumber: string, extra: object) =>
  JSON.stringify({ ...(JSON.parse(orderFiles['delivery.json'] ?? '{}') as object), documentNumber, lines: [{ stockItemId: '{beefId}', baseUnits: 10_000, costSen: 32_000, pack: null, purchaseOrderLineId: '{beefLineId}' }], ...extra });

const arrivalFiles: Readonly<Record<string, string>> = {
  ...orderFiles,
  'delivery-elsewhere.json': strayDelivery('DO-7002', { stockLocationId: '{northId}' }),
  'delivery-other-supplier.json': strayDelivery('DO-7003', { supplierId: '{otherSupplierId}' }),
  'delivery-after-close.json': strayDelivery('DO-7004', {}),
};

const orderSetUp: readonly RecipeStep[] = [
  { line: `${org.name} set-brand --name KampongMala`, expect: 'accepted', capture: { brandId: 'events.0.payload.brandId' } },
  { line: `${org.name} set-outlet --brand-id {brandId} --name TRX --reporting-hour 4`, expect: 'accepted', capture: { outletId: 'events.0.payload.outletId' } },
  { line: `${org.name} set-legal-entity --from km-legal-entity.json`, expect: 'accepted', capture: { legalEntityId: 'events.0.payload.legalEntityId' } },
  { line: `${org.name} set-outlet-legal-entity --outlet-id {outletId} --legal-entity-id {legalEntityId}`, expect: 'accepted' },
  { line: `${wms.name} add-outlet-stock-location --outlet-id {outletId} --name "KM TRX" --address "TRX, Kuala Lumpur"`, expect: 'accepted', capture: { trxId: 'events.0.payload.stockLocationId' } },
  { line: `${wms.name} add-warehouse --legal-entity-id {legalEntityId} --name "KM warehouse" --address "Lot 12, Jalan Utas 15/7, Shah Alam"`, expect: 'accepted', capture: { warehouseId: 'events.0.payload.stockLocationId' } },
  { line: `${wms.name} add-stock-item --from beef.json`, expect: 'accepted', capture: { beefId: 'events.0.payload.stockItemId' } },
  { line: `${wms.name} add-stock-item --from soya.json`, expect: 'accepted', capture: { soyaId: 'events.0.payload.stockItemId' } },
  { line: `${wms.name} add-supplier --code AS01 --name "Ah Seng Meat Supply"`, expect: 'accepted', capture: { supplierId: 'events.0.payload.supplierId' } },
  { line: `${wms.name} record-opening-balance --from opening-warehouse.json`, expect: 'accepted' },
  { line: `${staff.name} add-staff --staff-id ${WAREHOUSE_MANAGER} --role warehouse-manager --stock-location-ids {warehouseId}`, expect: 'accepted', events: [StaffAdded.kind, StaffStockLocationsSet.kind] },
];

const raiseOrder = recipe('a warehouse manager raises a purchase order to a supplier; it takes the group\'s next number, and an outlet\'s stock location, a quantity of zero, an unknown pack and a wanted-by day in the past are refused in plain words', {
  journey: 'procurement.raise-order',
  intent:
    "The KM warehouse's manager orders 40 kg of beef slices (4 cartons, RM 1,280) and 480 cans of soya drink (20 cartons, RM 528) from Ah Seng, wanted by a day ahead. It lands as PO number 1, raised, RM 1,808 expected. An order at KM TRX is refused `not a warehouse`, since outlets order only through the warehouse; a line of zero, a pallet the beef does not come in, and a wanted-by day in the past are refused, and nothing is recorded. A second order takes number 2. An order at the test warehouse takes number 1 of the test series, so rehearsing never uses up a real PO number.",
  files: orderFiles,
  steps: [
    ...orderSetUp,
    { line: `${pf} raise-purchase-order --from order-at-outlet.json ${asWarehouseManager}`, expect: { refused: 'outside your stock locations' } },
    { line: `${pf} raise-purchase-order --from order-at-outlet.json`, expect: { refused: 'not a warehouse' } },
    { line: `${pf} raise-purchase-order --from order-zero.json ${asWarehouseManager}`, expect: { refused: 'quantity of zero' } },
    { line: `${pf} raise-purchase-order --from order-unknown-pack.json ${asWarehouseManager}`, expect: { refused: 'unknown pack' } },
    { line: `${pf} raise-purchase-order --from order-past.json ${asWarehouseManager}`, expect: { refused: 'day in the past' } },
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order raised'], capture: { orderId: 'events.0.payload.purchaseOrderId' } },
    {
      line: `${pf} show purchase-orders --stock-location-id {warehouseId} ${asWarehouseManager}`,
      expect: 'rows',
      row: { purchaseOrderId: '{orderId}', number: 1, supplierId: '{supplierId}', state: 'raised', signedOff: false, totalSen: 180_800, lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnits: 40_000, costSen: 128_000 }, { lineNumber: 2, stockItemId: '{soyaId}', baseUnits: 480, costSen: 52_800 }] },
    },
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { secondId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} show purchase-orders --stock-location-id {warehouseId}`, expect: 'rows', row: { purchaseOrderId: '{secondId}', number: 2, trading: 'live' } },
    { line: `${wms.name} add-warehouse --legal-entity-id {legalEntityId} --name "KM test warehouse" --address "Lot 14, Jalan Utas 15/7, Shah Alam" --trading test`, expect: 'accepted', capture: { testWarehouseId: 'events.0.payload.stockLocationId' } },
    { line: `${pf} raise-purchase-order --from order-test.json`, expect: 'accepted', capture: { testOrderId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} show purchase-orders --stock-location-id {testWarehouseId}`, expect: 'rows', row: { purchaseOrderId: '{testOrderId}', number: 1, trading: 'test' } },
    { line: `${pf} send-purchase-order --purchase-order-id {testOrderId} --way portal`, expect: { refused: 'test order on the portal' } },
    { line: `${pf} send-purchase-order --purchase-order-id {testOrderId} --way "outside portal"`, expect: 'accepted', events: ['purchase order sent'] },
  ],
});

const orderApproval = recipe('an order above the amount the owner set waits for sign-off before it can be sent; one below it goes without', {
  journey: 'procurement.order-approval',
  intent:
    "The owner sets sign-off for orders above RM 5,000. The warehouse manager's RM 6,400 beef order is refused `sign-off needed` when sent, and the warehouse manager may not sign it off; the owner signs it off and it goes. The RM 1,808 order needs none: signing it off is refused `sign-off not needed`. A sent order is never raised past sign-off by changing it (Joel 2026-12-13: the manager withdraws it and raises a new one): taking the signed-off RM 6,400 order to RM 8,000 is refused `sign-off needed`, and so is doubling its beef while leaving the line at RM 6,400, which is weighed at the beef's old price as RM 12,800; cutting it to RM 5,760, under what was signed off, goes and keeps its sign-off, and a second cut to RM 5,120 goes too. Ah Seng proposes ten times the soya on the RM 1,808 order, RM 6,560 in all: agreeing to it is refused `sign-off needed` and the order stays as it was.",
  files: orderFiles,
  steps: [
    ...orderSetUp,
    { line: `${pf} set-purchase-order-settings --sign-off-above-sen 500000 --prices-shown-to-supplier --answer-reminder-hours 24`, expect: 'accepted', events: ['purchase order settings set'] },
    { line: `${pf} raise-purchase-order --from order-big.json ${asWarehouseManager}`, expect: 'accepted', capture: { bigId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} send-purchase-order --purchase-order-id {bigId} --way "outside portal" ${asWarehouseManager}`, expect: { refused: 'sign-off needed' } },
    { line: `${pf} sign-off-purchase-order --purchase-order-id {bigId} ${asWarehouseManager}`, expect: 'not allowed' },
    { line: `${pf} sign-off-purchase-order --purchase-order-id {bigId}`, expect: 'accepted', events: ['purchase order signed off'] },
    { line: `${pf} send-purchase-order --purchase-order-id {bigId} --way "outside portal" ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order sent'] },
    { line: `${pf} show purchase-orders --stock-location-id {warehouseId}`, expect: 'rows', row: { purchaseOrderId: '{bigId}', state: 'sent', signedOff: true, way: 'outside portal' } },
    { line: `${pf} change-purchase-order --from change-big-more.json ${asWarehouseManager}`, expect: { refused: 'sign-off needed' } },
    { line: `${pf} change-purchase-order --from change-big-double.json ${asWarehouseManager}`, expect: { refused: 'sign-off needed' } },
    { line: `${pf} show purchase-orders --stock-location-id {warehouseId}`, expect: 'rows', row: { purchaseOrderId: '{bigId}', state: 'sent', signedOff: true, totalSen: 640_000, lines: [{ lineNumber: 1, baseUnits: 200_000, costSen: 640_000 }] } },
    { line: `${pf} change-purchase-order --from change-big-less.json ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order changed'] },
    { line: `${pf} show purchase-orders --stock-location-id {warehouseId}`, expect: 'rows', row: { purchaseOrderId: '{bigId}', state: 'sent', signedOff: true, totalSen: 576_000 } },
    { line: `${pf} change-purchase-order --from change-big-least.json ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order changed'] },
    { line: `${pf} show purchase-orders --stock-location-id {warehouseId}`, expect: 'rows', row: { purchaseOrderId: '{bigId}', state: 'sent', signedOff: true, totalSen: 512_000 } },
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { orderId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} sign-off-purchase-order --purchase-order-id {orderId}`, expect: { refused: 'sign-off not needed' } },
    { line: `${pf} send-purchase-order --purchase-order-id {orderId} --way "outside portal" ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} propose-purchase-order-change --from proposal-more.json ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} agree-proposed-change --purchase-order-id {orderId} ${asWarehouseManager}`, expect: { refused: 'sign-off needed' } },
    { line: `${pf} show purchase-orders --stock-location-id {warehouseId}`, expect: 'rows', row: { purchaseOrderId: '{orderId}', state: 'change proposed', totalSen: 180_800 } },
  ],
});

const sendOrder = recipe('a manager sends an order outside the portal to a supplier with no contact on it, and confirms for the supplier; on the portal it is refused until the supplier has a contact', {
  journey: 'procurement.send-order',
  intent:
    "Ah Seng has no contact on the portal yet, so sending PO 1 on the portal is refused `no supplier contact`. The warehouse manager sends it outside the portal (a phone call) and confirms it for Ah Seng; sending it again is refused `purchase order already sent`.",
  files: orderFiles,
  steps: [
    ...orderSetUp,
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { orderId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} confirm-purchase-order --purchase-order-id {orderId} ${asWarehouseManager}`, expect: { refused: 'purchase order not sent' } },
    { line: `${pf} send-purchase-order --purchase-order-id {orderId} --way portal ${asWarehouseManager}`, expect: { refused: 'no supplier contact' } },
    { line: `${pf} send-purchase-order --purchase-order-id {orderId} --way "outside portal" ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order sent'] },
    { line: `${pf} send-purchase-order --purchase-order-id {orderId} --way "outside portal" ${asWarehouseManager}`, expect: { refused: 'purchase order already sent' } },
    { line: `${pf} confirm-purchase-order --purchase-order-id {orderId} ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order confirmed'] },
    { line: `${pf} show purchase-orders --stock-location-id {warehouseId} ${asWarehouseManager}`, expect: 'rows', row: { purchaseOrderId: '{orderId}', state: 'confirmed', way: 'outside portal' } },
  ],
});

const supplierProposes = recipe('the supplier proposes another day and quantity for a sent order; the manager turns one proposal down and agrees to the next, and the order takes its day and quantities', {
  journey: 'procurement.supplier-proposes',
  intent:
    "PO 1 went outside the portal, so the warehouse manager keys Ah Seng's answer: only 240 cans of soya, two days later. A proposal that changes nothing is refused. While the proposal waits, the manager can neither confirm the order nor change it (`proposed change waiting`), so a proposal is never dropped unanswered. The manager turns it down (`We need the full 480`), and the order waits on Ah Seng again. Ah Seng proposes it again and the manager agrees: the soya line is 240 cans at RM 264, the order wanted by the later day and confirmed. On an order of 100 cans at RM 500,000, a proposal of 1,000 cans would make the line cost more than a line may, and is refused `line cost past the limit`.",
  files: orderFiles,
  steps: [
    ...orderSetUp,
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { orderId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} send-purchase-order --purchase-order-id {orderId} --way "outside portal" ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} propose-purchase-order-change --from proposal-nothing.json ${asWarehouseManager}`, expect: { refused: 'proposal changes nothing' } },
    { line: `${pf} propose-purchase-order-change --from proposal.json ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order change proposed'] },
    { line: `${pf} confirm-purchase-order --purchase-order-id {orderId} ${asWarehouseManager}`, expect: { refused: 'proposed change waiting' } },
    { line: `${pf} change-purchase-order --from change.json ${asWarehouseManager}`, expect: { refused: 'proposed change waiting' } },
    { line: `${pf} show purchase-orders --stock-location-id {warehouseId} ${asWarehouseManager}`, expect: 'rows', row: { purchaseOrderId: '{orderId}', state: 'change proposed', lines: [{ lineNumber: 1, baseUnits: 40_000 }, { lineNumber: 2, baseUnits: 480 }] } },
    { line: `${pf} turn-down-proposed-change --purchase-order-id {orderId} --reason "We need the full 480" ${asWarehouseManager}`, expect: 'accepted', events: ['proposed change turned down'] },
    { line: `${pf} agree-proposed-change --purchase-order-id {orderId} ${asWarehouseManager}`, expect: { refused: 'no proposed change' } },
    { line: `${pf} propose-purchase-order-change --from proposal.json ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} agree-proposed-change --purchase-order-id {orderId} ${asWarehouseManager}`, expect: 'accepted', events: ['proposed change agreed'] },
    {
      line: `${pf} show purchase-orders --stock-location-id {warehouseId} ${asWarehouseManager}`,
      expect: 'rows',
      row: { purchaseOrderId: '{orderId}', state: 'confirmed', wantedBy: '2099-02-03', proposal: null, totalSen: 154_400, lines: [{ lineNumber: 1, baseUnits: 40_000, costSen: 128_000 }, { lineNumber: 2, baseUnits: 240, costSen: 26_400 }] },
    },
    { line: `${pf} raise-purchase-order --from order-dear.json ${asWarehouseManager}`, expect: 'accepted', capture: { dearId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} send-purchase-order --purchase-order-id {dearId} --way "outside portal" ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} propose-purchase-order-change --from proposal-dear.json ${asWarehouseManager}`, expect: { refused: 'line cost past the limit' } },
  ],
});

const changeOrWithdraw = recipe('a manager changes a sent order before anything arrives and the supplier answers again; an order with nothing arrived is withdrawn with a reason; one with a delivery against it cannot be withdrawn', {
  journey: 'procurement.change-or-cancel',
  intent:
    "PO 1 is confirmed, then the warehouse manager cuts the beef to 30 kg and drops the soya: the order is sent again, waiting on Ah Seng. A line number it never had is refused. A second order is withdrawn (`Ordered twice`) and withdrawing it again is refused. 30 kg of beef arrive against PO 1, so withdrawing it is refused `delivery already recorded`.",
  files: orderFiles,
  steps: [
    ...orderSetUp,
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { orderId: 'events.0.payload.purchaseOrderId', beefLineId: 'events.0.payload.lines.0.purchaseOrderLineId' } },
    { line: `${pf} send-purchase-order --purchase-order-id {orderId} --way "outside portal" ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} confirm-purchase-order --purchase-order-id {orderId} ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} change-purchase-order --from change-unknown-line.json ${asWarehouseManager}`, expect: { refused: 'not a line of the purchase order' } },
    { line: `${pf} change-purchase-order --from change.json ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order changed'] },
    { line: `${pf} show purchase-orders --stock-location-id {warehouseId} ${asWarehouseManager}`, expect: 'rows', row: { purchaseOrderId: '{orderId}', state: 'sent', totalSen: 96_000, lines: [{ lineNumber: 1, purchaseOrderLineId: '{beefLineId}', baseUnits: 30_000 }] } },
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { secondId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} withdraw-purchase-order --purchase-order-id {secondId} --reason "Ordered twice" ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order withdrawn'] },
    { line: `${pf} withdraw-purchase-order --purchase-order-id {secondId} --reason "Ordered twice" ${asWarehouseManager}`, expect: { refused: 'purchase order withdrawn' } },
    { line: `${wms.name} record-supplier-delivery --from delivery.json ${asWarehouseManager}`, expect: 'accepted', events: [SupplierDeliveryRecorded.kind] },
    { line: `${pf} withdraw-purchase-order --purchase-order-id {orderId} --reason "Not needed" ${asWarehouseManager}`, expect: { refused: 'delivery already recorded' } },
  ],
});

const closeShort = recipe('what arrived against an order shows beside what was ordered; the manager closes it when no more is coming, and an order not yet sent cannot be closed', {
  journey: 'procurement.close-short',
  intent:
    "30 kg of PO 1's 40 kg of beef arrive on Ah Seng's DO-7001, none of the soya. The arrivals show 30 kg against the beef line. A delivery naming PO 1 at the north warehouse, one from another supplier, and one after PO 1 is closed each count as not matched and move nothing against it. Closing a raised order is refused `purchase order not sent`. The warehouse manager closes PO 1 (`Ah Seng out of stock`): it is closed, and closing it again is refused.",
  files: arrivalFiles,
  steps: [
    ...orderSetUp,
    { line: `${wms.name} add-warehouse --legal-entity-id {legalEntityId} --name "KM north warehouse" --address "Lot 3, Jalan Kepong, Kuala Lumpur"`, expect: 'accepted', capture: { northId: 'events.0.payload.stockLocationId' } },
    { line: `${wms.name} add-supplier --code BL01 --name "Bukit Lima Foods"`, expect: 'accepted', capture: { otherSupplierId: 'events.0.payload.supplierId' } },
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { orderId: 'events.0.payload.purchaseOrderId', beefLineId: 'events.0.payload.lines.0.purchaseOrderLineId' } },
    { line: `${pf} close-purchase-order --purchase-order-id {orderId} --reason "Not needed" ${asWarehouseManager}`, expect: { refused: 'purchase order not sent' } },
    { line: `${pf} send-purchase-order --purchase-order-id {orderId} --way "outside portal" ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${wms.name} record-supplier-delivery --from delivery.json ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${wms.name} record-supplier-delivery --from delivery-elsewhere.json`, expect: 'accepted' },
    { line: `${wms.name} record-supplier-delivery --from delivery-other-supplier.json ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} show purchase-order-arrivals --purchase-order-id {orderId} ${asWarehouseManager}`, expect: 'rows', row: { purchaseOrderId: '{orderId}', stockLocationId: '{warehouseId}', supplierId: '{supplierId}', open: true, deliveries: 1, notMatched: 2, lines: [{ purchaseOrderLineId: '{beefLineId}', baseUnitsArrived: 30_000 }] } },
    { line: `${pf} close-purchase-order --purchase-order-id {orderId} --reason "Ah Seng out of stock" ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order closed'] },
    { line: `${wms.name} record-supplier-delivery --from delivery-after-close.json ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} show purchase-order-arrivals --purchase-order-id {orderId} ${asWarehouseManager}`, expect: 'rows', row: { purchaseOrderId: '{orderId}', open: false, deliveries: 1, notMatched: 3, lines: [{ purchaseOrderLineId: '{beefLineId}', baseUnitsArrived: 30_000 }] } },
    { line: `${pf} close-purchase-order --purchase-order-id {orderId} --reason "Ah Seng out of stock" ${asWarehouseManager}`, expect: { refused: 'purchase order closed' } },
    { line: `${pf} show purchase-orders --stock-location-id {warehouseId}`, expect: 'rows', row: { purchaseOrderId: '{orderId}', state: 'closed', reason: 'Ah Seng out of stock' } },
  ],
});

const AH_SENG_EMAIL = 'orders@ahseng.example.com';
const AH_SENG_PASS = 'ahsengportalpassdrawnbythebrowser0000000001';
const KAYU_EMAIL = 'sales@bukitkayu.example.com';
const KAYU_PASS = 'bukitkayuportalpassdrawnbythebrowser0000001';

const signedIn = (email: string, pass: string, challenge: string): readonly RecipeStep[] => [
  { line: `${pf} start-supplier-sign-in --email ${email} --as customer`, expect: 'accepted', capture: { [challenge]: 'events.0.payload.challengeId' } },
  { line: `seam outbound-message inbox --key ${email}`, capture: { [`${challenge}Token`]: 'token' } },
  { line: `${pf} sign-in-supplier --challenge-id {${challenge}} --token {${challenge}Token} --pass ${pass} --as customer`, expect: 'accepted', events: ['supplier signed in'] },
];

const supplierIsolation = recipe("a supplier's contacts see only the orders sent to that supplier on the portal; another supplier's contact sees none of them and cannot answer them, and prices show only where the owner shows them", {
  journey: 'procurement.supplier-isolation',
  intent:
    "Ah Seng and Bukit Kayu each have a contact signed in to the portal. PO 1 to Ah Seng is hidden from Ah Seng while raised; sent on the portal, Ah Seng's contact sees it with the KM warehouse's address, each item by name, its expected prices (RM 1,808) and no one who raised it, and Bukit Kayu's contact sees nothing of it and is answered `unknown purchase order` when confirming it. Ah Seng's contact confirms it and the warehouse manager sees it confirmed. Neither contact may read the group's own purchase orders. The owner then hides prices: PO 2 reaches Ah Seng's portal with no cost on its lines and no total, while PO 1 keeps the prices it was sent with. On an order whose prices Ah Seng cannot see, any quantity Ah Seng proposes is taken, so no refusal tells Ah Seng what a line costs; the manager's agreeing to one that would cost more than a line may is refused `line cost past the limit`. PO 3, sent outside the portal, never shows there.",
  files: orderFiles,
  steps: [
    ...orderSetUp,
    { line: `${wms.name} add-supplier --code BK02 --name "Bukit Kayu Produce"`, expect: 'accepted', capture: { kayuId: 'events.0.payload.supplierId' } },
    { line: `${pf} add-supplier-contact --supplier-id {supplierId} --name "Mei Ling" --email ${AH_SENG_EMAIL}`, expect: 'accepted' },
    { line: `${pf} add-supplier-contact --supplier-id {kayuId} --name "Raju" --email ${KAYU_EMAIL}`, expect: 'accepted' },
    ...signedIn(AH_SENG_EMAIL, AH_SENG_PASS, 'ahSengChallenge'),
    ...signedIn(KAYU_EMAIL, KAYU_PASS, 'kayuChallenge'),
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { orderId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} show supplier-purchase-orders --as supplier:${AH_SENG_PASS}`, expect: 'rows', noRow: { purchaseOrderId: '{orderId}' } },
    { line: `${pf} send-purchase-order --purchase-order-id {orderId} --way portal ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order sent'] },
    {
      line: `${pf} show supplier-purchase-orders --as supplier:${AH_SENG_PASS}`,
      expect: 'rows',
      row: { purchaseOrderId: '{orderId}', number: 1, trading: 'live', supplierId: '{supplierId}', deliverTo: { name: 'KM warehouse', address: 'Lot 12, Jalan Utas 15/7, Shah Alam' }, state: 'sent', pricesShown: true, totalSen: 180_800, lines: [{ lineNumber: 1, code: '119', name: 'Beef slices', baseUnits: 40_000, costSen: 128_000 }, { lineNumber: 2, name: 'Canned soya drink', costSen: 52_800 }] },
    },
    { line: `${pf} show supplier-purchase-orders --as supplier:${KAYU_PASS}`, expect: 'rows', noRow: { purchaseOrderId: '{orderId}' } },
    { line: `${pf} confirm-purchase-order --purchase-order-id {orderId} --as supplier:${KAYU_PASS}`, expect: { refused: 'unknown purchase order' } },
    { line: `${pf} show purchase-orders --as supplier:${AH_SENG_PASS}`, expect: 'not allowed' },
    { line: `${pf} confirm-purchase-order --purchase-order-id {orderId} --as supplier:${AH_SENG_PASS}`, expect: 'accepted', events: ['purchase order confirmed'] },
    { line: `${pf} show purchase-orders --stock-location-id {warehouseId} ${asWarehouseManager}`, expect: 'rows', row: { purchaseOrderId: '{orderId}', state: 'confirmed', way: 'portal' } },
    { line: `${pf} set-purchase-order-settings --sign-off-above-sen 500000 --answer-reminder-hours 24`, expect: 'accepted', events: ['purchase order settings set'] },
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { hiddenId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} send-purchase-order --purchase-order-id {hiddenId} --way portal ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} show supplier-purchase-orders --as supplier:${AH_SENG_PASS}`, expect: 'rows', row: { purchaseOrderId: '{hiddenId}', pricesShown: false, totalSen: null, lines: [{ lineNumber: 1, baseUnits: 40_000, costSen: null }, { lineNumber: 2, costSen: null }] } },
    { line: `${pf} show supplier-purchase-orders --as supplier:${AH_SENG_PASS}`, expect: 'rows', row: { purchaseOrderId: '{orderId}', state: 'confirmed', totalSen: 180_800 } },
    { line: `${pf} raise-purchase-order --from order-dear.json ${asWarehouseManager}`, expect: 'accepted', capture: { dearId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} sign-off-purchase-order --purchase-order-id {dearId}`, expect: 'accepted' },
    { line: `${pf} send-purchase-order --purchase-order-id {dearId} --way portal ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} propose-purchase-order-change --from proposal-dear.json --as supplier:${AH_SENG_PASS}`, expect: 'accepted', events: ['purchase order change proposed'] },
    { line: `${pf} agree-proposed-change --purchase-order-id {dearId} ${asWarehouseManager}`, expect: { refused: 'line cost past the limit' } },
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { phonedId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} send-purchase-order --purchase-order-id {phonedId} --way "outside portal" ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} show supplier-purchase-orders --as supplier:${AH_SENG_PASS}`, expect: 'rows', noRow: { purchaseOrderId: '{phonedId}' } },
  ],
});

const MEI_LING_NUMBER = '+60123450102';

const noticeSettings = recipe("the owner sets how each message to a supplier's people goes; WhatsApp is not offered on a message that asks nothing of the supplier, and a new order then goes by email alone", {
  journey: 'procurement.notice-settings',
  intent:
    "The owner turns WhatsApp off on every message, keeping email. Turning WhatsApp on for `change answered`, which asks Ah Seng to do nothing, is turned away as invalid. PO 1 then goes on the portal: Mei Ling, who gave a WhatsApp number, hears of it by email only, and the log shows that email and no WhatsApp message.",
  files: orderFiles,
  steps: [
    ...orderSetUp,
    { line: `${pf} add-supplier-contact --supplier-id {supplierId} --name "Mei Ling" --email ${AH_SENG_EMAIL} --whatsapp ${MEI_LING_NUMBER}`, expect: 'accepted', capture: { contactId: 'events.0.payload.supplierContactId' } },
    { line: `${pf} set-supplier-notice-settings --from notices-email-only.json`, expect: 'accepted', events: ['supplier notice settings set'] },
    { line: `${pf} set-supplier-notice-settings --from notices-whatsapp-on-answer.json`, expect: { invalid: 'Unrecognized key: "whatsapp"' } },
    { line: `${pf} show supplier-notice-settings`, expect: 'rows', row: { 'new order': { email: true, whatsapp: false }, 'change answered': { email: true }, 'invoice signed off': { email: false } } },
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { orderId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} send-purchase-order --purchase-order-id {orderId} --way portal ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order sent'] },
    { line: `${pf} show supplier-notices --purchase-order-id {orderId}`, expect: 'rows', row: { purchaseOrderId: '{orderId}', message: 'new order', supplierContactId: '{contactId}', channel: 'email', reason: null }, noRow: { channel: 'whatsapp' } },
  ],
});

const noticeLog = recipe("each message to a supplier's people is logged with its channel, contact and result; a message that fails says why, and an order sent outside the portal tells no one", {
  journey: 'procurement.notice-log',
  intent:
    "PO 1 goes on the portal to Ah Seng: by the default settings Mei Ling hears of it by email and on WhatsApp, each holding PO-000001 and a link to the portal, and the log shows both sent. The email service is down when the warehouse manager changes the order, so the log shows `order changed` not sent, `service down`. A warehouse manager cannot read the log. With Mei Ling removed, withdrawing the order tells no one and the log says the supplier had no contact. PO 2, sent by phone, sends no message.",
  files: orderFiles,
  steps: [
    ...orderSetUp,
    { line: `${pf} add-supplier-contact --supplier-id {supplierId} --name "Mei Ling" --email ${AH_SENG_EMAIL} --whatsapp ${MEI_LING_NUMBER}`, expect: 'accepted', capture: { contactId: 'events.0.payload.supplierContactId' } },
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { orderId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} send-purchase-order --purchase-order-id {orderId} --way portal ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order sent'] },
    { line: `seam outbound-message inbox --key ${MEI_LING_NUMBER}`, capture: { whatsappLink: 'link', whatsappOrder: 'orderNumber' } },
    { line: `seam outbound-message inbox --key PO-000001`, capture: { messageChannel: 'channel' } },
    { line: `${pf} show supplier-notices --purchase-order-id {orderId}`, expect: 'rows', row: { message: 'new order', supplierContactId: '{contactId}', channel: 'email', reason: null } },
    { line: `${pf} show supplier-notices --purchase-order-id {orderId}`, expect: 'rows', row: { message: 'new order', supplierContactId: '{contactId}', channel: 'whatsapp', reason: null } },
    { line: `${pf} show supplier-notices --purchase-order-id {orderId} ${asWarehouseManager}`, expect: 'not allowed' },
    { line: 'seam outbound-message arm service-down' },
    { line: `${pf} change-purchase-order --from change.json ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order changed'] },
    { line: 'seam outbound-message arm delivered' },
    { line: `${pf} show supplier-notices --purchase-order-id {orderId}`, expect: 'rows', row: { message: 'order changed', supplierContactId: '{contactId}', channel: 'email', reason: 'service down' } },
    { line: `${pf} remove-supplier-contact --supplier-contact-id {contactId}`, expect: 'accepted' },
    { line: `${pf} withdraw-purchase-order --purchase-order-id {orderId} --reason "Ordered twice" ${asWarehouseManager}`, expect: 'accepted', events: ['purchase order withdrawn'] },
    { line: `${pf} show supplier-notices --purchase-order-id {orderId}`, expect: 'rows', row: { message: 'order changed', supplierContactId: null, channel: null, reason: 'no contact on record' } },
    { line: `${pf} raise-purchase-order --from order.json ${asWarehouseManager}`, expect: 'accepted', capture: { phonedId: 'events.0.payload.purchaseOrderId' } },
    { line: `${pf} send-purchase-order --purchase-order-id {phonedId} --way "outside portal" ${asWarehouseManager}`, expect: 'accepted' },
    { line: `${pf} show supplier-notices`, expect: 'rows', noRow: { purchaseOrderId: '{phonedId}' } },
  ],
});

export const orderRecipes = [raiseOrder, orderApproval, sendOrder, supplierProposes, changeOrWithdraw, closeShort, supplierIsolation, noticeSettings, noticeLog];
