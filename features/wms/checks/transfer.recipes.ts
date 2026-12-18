import { recipe, type RecipeStep } from '@makan/cli/kit';
import { feature as org } from '../../organisation/domain/index.ts';

/** The group, its two outlets and their stock locations, two stock items, a supplier and the stock each holds before a transfer, shared by the recipes that move stock between them. */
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
  { line: 'wms record-opening-balance --from opening-pavilion.json', expect: 'accepted', events: ['opening balance recorded'] },
  { line: 'wms record-supplier-delivery --from delivery-pavilion.json', expect: 'accepted', events: ['supplier delivery recorded'] },
  { line: 'wms record-opening-balance --from opening-trx.json', expect: 'accepted', events: ['opening balance recorded'] },
];

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const orderBeef = { stockItemId: '{beefId}', baseUnits: 10_000 };
const orderSoya = { stockItemId: '{soyaId}', baseUnits: 48, pack: { name: 'carton', count: 2 } };
const order = (lines: readonly object[], extra: object = {}) => JSON.stringify({ stockLocationId: '{trxId}', fromStockLocationId: '{pavilionLocationId}', lines, ...extra });
const sentBeef = { stockItemId: '{beefId}', baseUnits: 10_000, outletOrderLineNumber: 1 };
const sentSoya = { stockItemId: '{soyaId}', baseUnits: 24, pack: { name: 'carton', count: 1 }, outletOrderLineNumber: 2 };
const send = (lines: readonly object[], extra: object = {}) => JSON.stringify({ stockLocationId: '{pavilionLocationId}', toStockLocationId: '{trxId}', outletOrderId: null, lines, ...extra });
const receive = (transfer: string, lines: readonly object[], extra: object = {}) => JSON.stringify({ stockLocationId: '{trxId}', transferId: `{${transfer}}`, lines, ...extra });
const loose = (lines: readonly object[]) => send(lines.map((line) => ({ ...line, outletOrderLineNumber: null })));

/** The files the transfer recipes key their lines from, shared by the recipes that move stock between the same two locations. */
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
  'beef.json': JSON.stringify({ code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 10_000 }], lotTracked: false }),
  'soya.json': JSON.stringify({ code: 'S1', name: 'Canned soya drink', baseUnit: 'piece', category: 'drinks-and-add-ons', packSizes: [{ name: 'carton', baseUnits: 24 }] }),
  'opening-pavilion.json': JSON.stringify({
    stockLocationId: '{pavilionLocationId}',
    lines: [
      { stockItemId: '{beefId}', baseUnits: 60_000, costSen: 180_000 },
      { stockItemId: '{soyaId}', baseUnits: 480, costSen: 52_800, pack: { name: 'carton', count: 20 } },
    ],
  }),
  'delivery-pavilion.json': JSON.stringify({ stockLocationId: '{pavilionLocationId}', supplierId: '{supplierId}', documentKind: 'delivery order', documentNumber: 'DO-4471', documentDate: null, quantitiesFrom: 'counted', lines: [{ stockItemId: '{beefId}', baseUnits: 20_000, costSen: 64_000, pack: { name: 'carton', count: 2 } }] }),
  'opening-trx.json': JSON.stringify({ stockLocationId: '{trxId}', lines: [{ stockItemId: '{beefId}', baseUnits: 5_000, costSen: 15_000 }] }),
  'order.json': order([orderBeef, orderSoya]),
  'order-zero.json': order([orderBeef, { ...orderSoya, baseUnits: 0, pack: null }]),
  'order-unknown-item.json': order([{ stockItemId: nowhere, baseUnits: 1_000 }]),
  'order-from-itself.json': order([orderBeef], { fromStockLocationId: '{trxId}' }),
  'send-for-order.json': send([sentBeef, sentSoya], { outletOrderId: '{orderId}' }),
  'send-for-withdrawn-order.json': send([sentBeef], { outletOrderId: '{withdrawnOrderId}' }),
  'send-too-much.json': loose([{ ...sentBeef, baseUnits: 90_000 }]),
  'send-to-itself.json': send([{ ...sentBeef, outletOrderLineNumber: null }], { toStockLocationId: '{pavilionLocationId}' }),
  'send-zero.json': loose([{ ...sentBeef, baseUnits: 0 }]),
  'send-not-yet.json': send([{ ...sentBeef, outletOrderLineNumber: null }], { day: '2099-01-01' }),
  'send-beef.json': loose([sentBeef]),
  'send-beef-and-soya.json': loose([sentBeef, sentSoya]),
  'send-back.json': JSON.stringify({ stockLocationId: '{trxId}', toStockLocationId: '{pavilionLocationId}', outletOrderId: null, lines: [{ stockItemId: '{beefId}', baseUnits: 2_000 }] }),
  'receive-order.json': receive('transferId', [
    { lineNumber: 1, baseUnits: 10_000 },
    { lineNumber: 2, baseUnits: 24, pack: { name: 'carton', count: 1 } },
  ]),
  'receive-short.json': receive('transferId', [{ lineNumber: 1, baseUnits: 9_500 }]),
  'receive-short-both.json': receive('transferId', [
    { lineNumber: 1, baseUnits: 9_500 },
    { lineNumber: 2, baseUnits: 24 },
  ]),
  'receive-at-pavilion.json': receive('transferId', [{ lineNumber: 1, baseUnits: 10_000 }], { stockLocationId: '{pavilionLocationId}' }),
  'receive-extra.json': receive('extraId', [{ lineNumber: 1, baseUnits: 10_500 }]),
  'receive-full.json': receive('fullId', [{ lineNumber: 1, baseUnits: 10_000 }]),
  'receive-withdrawn.json': receive('backId', [{ lineNumber: 1, baseUnits: 2_000 }], { stockLocationId: '{pavilionLocationId}' }),
};

const outletOrder = recipe("an outlet orders stock items from the warehouse, sees the order from placed to received, and cancels one before it is sent; the warehouse sees it beside its stock on hand; a quantity of zero, an unknown item and an order to itself are refused in plain words", {
  journey: 'wms.outlet-order',
  intent:
    "KM Pavilion's stock location stands in for the warehouse until warehouses join (board task #368): it opens with beef slices 60 kg and 480 cans of soya drink, then Ah Seng's DO-4471 brings 20 kg more beef. KM TRX orders beef slices 10 kg and canned soya drink 2 cartons (wms.md 4.1's example). Before that, a line of zero, an item not on the list and an order from TRX to itself are refused, and nothing is recorded. The order shows as placed, with each line's quantity, beside Pavilion's stock on hand. TRX cancels it with a reason, and a second cancel is refused. A second order is sent with 10 kg of beef and 1 carton of soya drink: it shows sent, with the 1 carton short; cancelling it now is refused. Once TRX receives the transfer the order shows received.",
  files,
  steps: [
    ...setUp,
    { line: 'wms place-outlet-order --from order-zero.json', expect: { refused: 'quantity of zero' } },
    { line: 'wms place-outlet-order --from order-unknown-item.json', expect: { refused: 'unknown stock item' } },
    { line: 'wms place-outlet-order --from order-from-itself.json', expect: { refused: 'same stock location' } },
    { line: 'wms show outlet-orders --stock-location-id {trxId}', expect: 'rows', noRow: { stockLocationId: '{trxId}' } },
    { line: 'wms place-outlet-order --from order.json', expect: 'accepted', events: ['outlet order placed'], capture: { withdrawnOrderId: 'events.0.payload.outletOrderId' } },
    {
      line: 'wms show outlet-orders --stock-location-id {trxId}',
      expect: 'rows',
      row: { outletOrderId: '{withdrawnOrderId}', fromStockLocationId: '{pavilionLocationId}', state: 'placed', lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnitsOrdered: 10_000, baseUnitsSent: null }, { lineNumber: 2, stockItemId: '{soyaId}', baseUnitsOrdered: 48, baseUnitsSent: null }] },
    },
    { line: 'wms show stock-on-hand --stock-location-id {pavilionLocationId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 80_000 }, '{soyaId}': { baseUnits: 480 } } } },
    { line: 'wms withdraw-outlet-order --outlet-order-id {withdrawnOrderId} --reason "Ordered twice"', expect: 'accepted', events: ['outlet order withdrawn'] },
    { line: 'wms show outlet-orders --stock-location-id {trxId}', expect: 'rows', row: { outletOrderId: '{withdrawnOrderId}', state: 'withdrawn', reason: 'Ordered twice' } },
    { line: 'wms withdraw-outlet-order --outlet-order-id {withdrawnOrderId} --reason "Ordered twice"', expect: { refused: 'outlet order withdrawn' } },
    { line: 'wms place-outlet-order --from order.json', expect: 'accepted', events: ['outlet order placed'], capture: { orderId: 'events.0.payload.outletOrderId' } },
    { line: 'wms send-transfer --from send-for-order.json', expect: 'accepted', events: ['transfer sent'], capture: { transferId: 'events.0.payload.transferId' } },
    {
      line: 'wms show outlet-orders --stock-location-id {trxId}',
      expect: 'rows',
      row: { outletOrderId: '{orderId}', state: 'sent', transferId: '{transferId}', lines: [{ lineNumber: 1, baseUnitsOrdered: 10_000, baseUnitsSent: 10_000, shortfall: 0 }, { lineNumber: 2, baseUnitsOrdered: 48, baseUnitsSent: 24, shortfall: 24 }] },
    },
    { line: 'wms withdraw-outlet-order --outlet-order-id {orderId} --reason "Not needed"', expect: { refused: 'outlet order already sent' } },
    { line: 'wms receive-transfer --from receive-order.json', expect: 'accepted', events: ['transfer received'] },
    { line: 'wms show outlet-orders --stock-location-id {trxId}', expect: 'rows', row: { outletOrderId: '{orderId}', state: 'received' } },
  ],
});

const sendTransfer = recipe('the sending location sends a transfer, for an outlet order or none, in either direction: the stock leaves the sender at its cost and is in transit, any shortfall against the order shows; more than is on hand is refused; a transfer sent in error is cancelled with a reason and its stock is back at the sender', {
  journey: 'wms.dispatch-transfer',
  intent:
    "Pavilion, standing in for the warehouse, holds beef slices 80 kg worth RM 2,440 after its opening balance and DO-4471: RM 30.50 a kg on the weighted average. Sending 90 kg, sending to itself, a line of zero, a day in the future, and answering an order TRX cancelled are each refused, and nothing is recorded. It picks TRX's order (wms.md 3.6's example): beef 10 kg sent of 10 kg, soya drink 1 carton of 2, 1 carton short. The beef leaves at RM 305.00 and the soya at RM 26.40 (24 of 480 cans worth RM 528): Pavilion keeps 70 kg worth RM 2,135 and 456 cans worth RM 501.60, and TRX holds none of it yet, since it is in transit. The order shows the shortfall, and a second transfer for it is refused. TRX sends 2 kg of beef back to Pavilion with no order (at RM 60.00 of its RM 150.00 for 5 kg), then cancels it as sent in error: its 5 kg worth RM 150.00 are back, the transfer stays on record as cancelled with its reason, and cancelling it again or receiving it is refused.",
  files,
  steps: [
    ...setUp,
    { line: 'wms place-outlet-order --from order.json', expect: 'accepted', events: ['outlet order placed'], capture: { withdrawnOrderId: 'events.0.payload.outletOrderId' } },
    { line: 'wms withdraw-outlet-order --outlet-order-id {withdrawnOrderId} --reason "Ordered twice"', expect: 'accepted', events: ['outlet order withdrawn'] },
    { line: 'wms place-outlet-order --from order.json', expect: 'accepted', events: ['outlet order placed'], capture: { orderId: 'events.0.payload.outletOrderId' } },
    { line: 'wms send-transfer --from send-too-much.json', expect: { refused: 'more than on hand' } },
    { line: 'wms send-transfer --from send-to-itself.json', expect: { refused: 'same stock location' } },
    { line: 'wms send-transfer --from send-zero.json', expect: { refused: 'quantity of zero' } },
    { line: 'wms send-transfer --from send-not-yet.json', expect: { refused: 'day in the future' } },
    { line: 'wms send-transfer --from send-for-withdrawn-order.json', expect: { refused: 'outlet order withdrawn' } },
    { line: 'wms send-transfer --from send-for-order.json', expect: 'accepted', events: ['transfer sent'], capture: { transferId: 'events.0.payload.transferId' } },
    { line: 'wms show stock-on-hand --stock-location-id {pavilionLocationId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 70_000, valueSen: 213_500 }, '{soyaId}': { baseUnits: 456, valueSen: 50_160 } } } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 5_000, valueSen: 15_000 } } } },
    {
      line: 'wms show transfers --from-stock-location-id {pavilionLocationId}',
      expect: 'rows',
      row: { transferId: '{transferId}', toStockLocationId: '{trxId}', outletOrderId: '{orderId}', state: 'in transit', lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnitsSent: 10_000, costSen: 30_500, outletOrderLineNumber: 1 }, { lineNumber: 2, stockItemId: '{soyaId}', baseUnitsSent: 24, costSen: 2_640, outletOrderLineNumber: 2 }] },
    },
    { line: 'wms show outlet-orders --stock-location-id {trxId}', expect: 'rows', row: { outletOrderId: '{orderId}', state: 'sent', lines: [{ lineNumber: 1, baseUnitsOrdered: 10_000, baseUnitsSent: 10_000, shortfall: 0 }, { lineNumber: 2, baseUnitsOrdered: 48, baseUnitsSent: 24, shortfall: 24 }] } },
    { line: 'wms send-transfer --from send-for-order.json', expect: { refused: 'outlet order already sent' } },
    { line: 'wms send-transfer --from send-back.json', expect: 'accepted', events: ['transfer sent'], capture: { backId: 'events.0.payload.transferId' } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 3_000, valueSen: 9_000 } } } },
    { line: 'wms withdraw-transfer --transfer-id {backId} --reason "Sent in error"', expect: 'accepted', events: ['transfer withdrawn'] },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 5_000, valueSen: 15_000 } } } },
    { line: 'wms show transfers --from-stock-location-id {trxId}', expect: 'rows', row: { transferId: '{backId}', state: 'withdrawn', reason: 'Sent in error' } },
    { line: 'wms withdraw-transfer --transfer-id {backId} --reason "Sent in error"', expect: { refused: 'transfer withdrawn' } },
    { line: 'wms receive-transfer --from receive-withdrawn.json', expect: { refused: 'transfer withdrawn' } },
  ],
});

const receiveTransfer = recipe("the receiving location receives a transfer by keying what arrived on each line: that joins its stock on hand at the cost it left with; where it differs from what was sent both are kept and the difference is named; receiving at another location, twice, or a cancelled transfer is refused in plain words", {
  journey: 'wms.receive-transfer',
  intent:
    "Pavilion sends TRX 10 kg of beef slices with no order, leaving at RM 305.00. Receiving it at Pavilion is refused: it is going to TRX. TRX keys 9.5 kg received (wms.md 4.3's example): 9.5 kg joins TRX's stock at RM 289.75, that part of the cost it left with, so TRX's beef goes from 5 kg worth RM 150.00 to 14.5 kg worth RM 439.75; the transfer keeps 10 kg sent beside 9.5 kg received, a discrepancy of 0.5 kg. Receiving it again, or cancelling it now, is refused. A second transfer of 10 kg is keyed as 10.5 kg received: only the 10 kg sent joins TRX, at its full RM 305.00, and the 0.5 kg extra is a discrepancy that joins no stock until it is resolved (wms.transfer-discrepancy). TRX's movements show each receipt with the transfer it came on.",
  files,
  steps: [
    ...setUp,
    { line: 'wms send-transfer --from send-beef.json', expect: 'accepted', events: ['transfer sent'], capture: { transferId: 'events.0.payload.transferId' } },
    { line: 'wms receive-transfer --from receive-at-pavilion.json', expect: { refused: 'not the receiving stock location' } },
    { line: 'wms receive-transfer --from receive-short.json', expect: 'accepted', events: ['transfer received'], capture: { receiptId: 'events.0.payload.movementId' } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 14_500, valueSen: 43_975 } } } },
    { line: 'wms show transfers --to-stock-location-id {trxId}', expect: 'rows', row: { transferId: '{transferId}', state: 'received', lines: [{ lineNumber: 1, baseUnitsSent: 10_000, costSen: 30_500, baseUnitsReceived: 9_500, discrepancyBaseUnits: -500 }] } },
    { line: 'wms receive-transfer --from receive-short.json', expect: { refused: 'transfer already received' } },
    { line: 'wms withdraw-transfer --transfer-id {transferId} --reason "Sent in error"', expect: { refused: 'transfer already received' } },
    { line: 'wms send-transfer --from send-beef.json', expect: 'accepted', events: ['transfer sent'], capture: { extraId: 'events.0.payload.transferId' } },
    { line: 'wms receive-transfer --from receive-extra.json', expect: 'accepted', events: ['transfer received'] },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 24_500, valueSen: 74_475 } } } },
    { line: 'wms show transfers --to-stock-location-id {trxId}', expect: 'rows', row: { transferId: '{extraId}', state: 'received', lines: [{ lineNumber: 1, baseUnitsSent: 10_000, baseUnitsReceived: 10_500, discrepancyBaseUnits: 500 }] } },
    { line: 'wms show stock-movements --stock-location-id {trxId}', expect: 'rows', row: { movementId: '{receiptId}', kind: 'transfer received', transfer: { transferId: '{transferId}', fromStockLocationId: '{pavilionLocationId}', toStockLocationId: '{trxId}' }, lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnits: 9_500, costSen: 28_975 }] } },
  ],
});

const stockInTransit = recipe("the owner sees every transfer sent and not yet fully received, what is on it and the day it left; stock in transit is on neither location's stock on hand; a line received short stays in transit, and a transfer received in full or cancelled is no longer in transit", {
  journey: 'wms.stock-in-transit',
  intent:
    "Pavilion sends TRX 10 kg of beef slices (RM 305.00) and a carton of soya drink (RM 26.40) with no order. The owner sees it in transit with both lines and their value, the day it left giving its age, while Pavilion's stock on hand no longer holds it and TRX's does not hold it yet. TRX receives the carton and 9.5 kg of beef: the 0.5 kg short, worth RM 15.25, stays in transit as an open discrepancy. A second transfer received in full is no longer in transit, and neither is one sent back and cancelled. That stock in transit counts in the group's stock value is wms.stock-value's to prove, from these rows.",
  files,
  steps: [
    ...setUp,
    { line: 'wms send-transfer --from send-beef-and-soya.json', expect: 'accepted', events: ['transfer sent'], capture: { transferId: 'events.0.payload.transferId' } },
    {
      line: 'wms show stock-in-transit --from-stock-location-id {pavilionLocationId}',
      expect: 'rows',
      row: { transferId: '{transferId}', fromStockLocationId: '{pavilionLocationId}', toStockLocationId: '{trxId}', inTransit: true, lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnits: 10_000, valueSen: 30_500 }, { lineNumber: 2, stockItemId: '{soyaId}', baseUnits: 24, valueSen: 2_640 }] },
    },
    { line: 'wms show stock-on-hand --stock-location-id {pavilionLocationId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 70_000, valueSen: 213_500 } } } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 5_000, valueSen: 15_000 } } } },
    { line: 'wms receive-transfer --from receive-short-both.json', expect: 'accepted', events: ['transfer received'] },
    { line: 'wms show stock-in-transit --from-stock-location-id {pavilionLocationId}', expect: 'rows', row: { transferId: '{transferId}', inTransit: true, lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnits: 500, valueSen: 1_525 }] } },
    { line: 'wms send-transfer --from send-beef.json', expect: 'accepted', events: ['transfer sent'], capture: { fullId: 'events.0.payload.transferId' } },
    { line: 'wms receive-transfer --from receive-full.json', expect: 'accepted', events: ['transfer received'] },
    { line: 'wms send-transfer --from send-back.json', expect: 'accepted', events: ['transfer sent'], capture: { backId: 'events.0.payload.transferId' } },
    { line: 'wms withdraw-transfer --transfer-id {backId} --reason "Sent in error"', expect: 'accepted', events: ['transfer withdrawn'] },
    { line: 'wms show stock-in-transit --to-stock-location-id {trxId}', expect: 'rows', noRow: { transferId: '{fullId}', inTransit: true } },
    { line: 'wms show stock-in-transit --from-stock-location-id {trxId}', expect: 'rows', row: { transferId: '{backId}', inTransit: false } },
  ],
});

/**
 * The recipes that prove outlet orders and transfers (fnb-pos docs/spec/wms.md
 * 2.5, 3.5, 3.6, 4.1 to 4.3, 7.1). Each outlet trades under a legal entity, which
 * every movement is stamped with. Sample data from wms.md's own examples.
 * Warehouses join the stock locations in board task #368, so until then KM
 * Pavilion's stock location stands in for the warehouse, and `not an outlet's
 * stock location` waits for a warehouse to order from.
 */
export const transferRecipes = [outletOrder, sendTransfer, receiveTransfer, stockInTransit];
