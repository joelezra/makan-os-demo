import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { GroupId, rebuild, type ProjectionsReader } from '@makan/contracts';
import { fixtureStream, given, storedEvent } from '@makan/contracts/testing';
import { AddStockItem, AddSupplier, AddWarehouse, SupplierDeliveryRecorded, SupplierEnded, feature as wms } from '../../../wms/domain/index.ts';
import { feature } from '../index.ts';
import { supplierContacts } from '../contacts.ts';
import { removeEndedSupplierContacts } from '../contacts-process.ts';
import { purchaseOrderArrivals } from '../order.ts';

const id = (tail: string) => `0192a1b2-0000-7000-8000-${tail.padStart(12, '0')}`;
const groupId = id('1');
const ids = {
  entity: id('e001'),
  warehouse: id('a001'),
  otherWarehouse: id('a002'),
  beef: id('c101'),
  ahSeng: id('b001'),
  bukitLima: id('b002'),
  order: id('0d01'),
  lineOne: id('0d11'),
  lineTwo: id('0d12'),
  neverRaised: id('0d99'),
  firstDelivery: id('d001'),
  secondDelivery: id('d002'),
} as const;

const owner = { actor: { kind: 'staff', staffId: id('ca5e1'), role: 'owner' }, at: '2026-12-15T10:00:00+08:00' };

const added = { warehouse: wms.commands[AddWarehouse.kind].emits[0], supplier: wms.commands[AddSupplier.kind].emits[0], stockItem: wms.commands[AddStockItem.kind].emits[0] };

const warehouseAdded = (stockLocationId: string, name: string) => ({
  kind: added.warehouse,
  payload: { stockLocationId, place: { kind: 'warehouse', legalEntityId: ids.entity }, name, address: 'Lot 12, Jalan Utas 15/7, Shah Alam' },
});
const supplierAdded = (supplierId: string, code: string, name: string) => ({ kind: added.supplier, payload: { supplierId, code, name, sourceIds: {} } });
const beefAdded = { kind: added.stockItem, payload: { stockItemId: ids.beef, code: 'BEEF01', name: 'Beef slices', baseUnit: 'gram', category: 'other', packSizes: [], lotTracked: false, sourceIds: {} } };
const supplierEnded = (supplierId: string) => ({ kind: SupplierEnded.kind, payload: { supplierId } });

const setUp = [warehouseAdded(ids.warehouse, 'KM warehouse'), warehouseAdded(ids.otherWarehouse, 'KM north warehouse'), supplierAdded(ids.ahSeng, 'AS01', 'Ah Seng Meat Supply'), supplierAdded(ids.bukitLima, 'BL01', 'Bukit Lima Foods'), beefAdded];

const orderLine = (lineNumber: number, purchaseOrderLineId: string, baseUnits: number, costSen: number) => ({
  lineNumber,
  purchaseOrderLineId,
  stockItemId: ids.beef,
  code: 'BEEF01',
  name: 'Beef slices',
  baseUnit: 'gram',
  baseUnits,
  keyed: null,
  costSen,
});
const orderRaised = {
  kind: 'purchase order raised',
  payload: {
    purchaseOrderId: ids.order,
    number: 1,
    trading: 'live',
    stockLocationId: ids.warehouse,
    deliverTo: { name: 'KM warehouse', address: 'Lot 12, Jalan Utas 15/7, Shah Alam' },
    supplierId: ids.ahSeng,
    wantedBy: '2026-12-20',
    lines: [orderLine(1, ids.lineOne, 20_000, 64_000), orderLine(2, ids.lineTwo, 10_000, 32_000)],
  },
};
const orderSent = { kind: 'purchase order sent', payload: { purchaseOrderId: ids.order, supplierId: ids.ahSeng, way: 'outside portal', pricesShown: true } };
const orderClosed = { kind: 'purchase order closed', payload: { purchaseOrderId: ids.order, reason: 'No more is coming' } };

const deliveryLine = (lineNumber: number, purchaseOrderLineId: string | null, baseUnits: number) => ({
  lineNumber,
  stockItemId: ids.beef,
  baseUnit: 'gram',
  baseUnits,
  costSen: baseUnits * 3,
  keyed: null,
  supplierItemCode: null,
  documentBaseUnits: null,
  lot: null,
  expiry: null,
  rejected: null,
  unitPrice: null,
  taxSen: null,
  taxType: null,
  classification: null,
  purchaseOrderLineId,
});
const delivered = (over: { movementId?: string; stockLocationId?: string; supplierId?: string; trading?: string; purchaseOrderId?: string | null; lines?: readonly object[] } = {}) => {
  const purchaseOrderId = over.purchaseOrderId === undefined ? ids.order : over.purchaseOrderId;
  return {
    kind: SupplierDeliveryRecorded.kind,
    payload: {
      movementId: over.movementId ?? ids.firstDelivery,
      stockLocationId: over.stockLocationId ?? ids.warehouse,
      outletId: null,
      trading: over.trading ?? 'live',
      legalEntityId: ids.entity,
      day: '2026-12-19',
      proof: [],
      suggestionId: null,
      receivedAt: null,
      supplierId: over.supplierId ?? ids.ahSeng,
      documentKind: null,
      documentNumber: null,
      documentDate: null,
      documentTotalSen: null,
      quantitiesFrom: 'counted',
      purchaseOrderId,
      supplierNoticeId: null,
      lines: over.lines ?? [deliveryLine(1, purchaseOrderId === null ? null : ids.lineOne, 12_000)],
    },
  };
};

const arrivalsAfter = (events: readonly object[]) => rebuild(purchaseOrderArrivals, fixtureStream(feature, groupId, events as never, wms));

describe(`${wms.name} '${SupplierDeliveryRecorded.kind}' counts against the purchase order it names in purchase-order-arrivals`, () => {
  it("adds each line's base units to the order line it names, over every delivery, and counts the deliveries", () => {
    const second = delivered({ movementId: ids.secondDelivery, lines: [deliveryLine(1, ids.lineOne, 8_000), deliveryLine(2, ids.lineTwo, 10_000), deliveryLine(3, null, 500)] });
    expect(arrivalsAfter([...setUp, orderRaised, orderSent, delivered(), second]).get(ids.order)).toEqual({
      purchaseOrderId: ids.order,
      stockLocationId: ids.warehouse,
      supplierId: ids.ahSeng,
      trading: 'live',
      open: true,
      deliveries: 2,
      lines: [
        { purchaseOrderLineId: ids.lineOne, baseUnitsArrived: 20_000 },
        { purchaseOrderLineId: ids.lineTwo, baseUnitsArrived: 10_000 },
      ],
      notMatched: 0,
    });
  });

  it("counts a delivery from another supplier, at another warehouse or in the test series as not matched, and moves nothing of the order's", () => {
    const strays = [
      delivered({ supplierId: ids.bukitLima }),
      delivered({ movementId: ids.secondDelivery, stockLocationId: ids.otherWarehouse }),
      delivered({ movementId: id('d003'), trading: 'test' }),
    ];
    expect(arrivalsAfter([...setUp, orderRaised, orderSent, ...strays]).get(ids.order)).toMatchObject({ supplierId: ids.ahSeng, stockLocationId: ids.warehouse, open: true, deliveries: 0, lines: [], notMatched: 3 });
  });

  it('counts a delivery after the order was closed as not matched, and the order takes no more', () => {
    expect(arrivalsAfter([...setUp, orderRaised, orderSent, delivered(), orderClosed, delivered({ movementId: ids.secondDelivery })]).get(ids.order)).toMatchObject({
      open: false,
      deliveries: 1,
      lines: [{ purchaseOrderLineId: ids.lineOne, baseUnitsArrived: 12_000 }],
      notMatched: 1,
    });
  });

  it('keeps a delivery naming an order the group never raised apart, closed and unmatched, under the id it named', () => {
    expect(arrivalsAfter([...setUp, delivered({ purchaseOrderId: ids.neverRaised, lines: [deliveryLine(1, null, 12_000)] })]).get(ids.neverRaised)).toEqual({
      purchaseOrderId: ids.neverRaised,
      stockLocationId: ids.warehouse,
      supplierId: ids.ahSeng,
      trading: 'live',
      open: false,
      deliveries: 0,
      lines: [],
      notMatched: 1,
    });
  });

  it('touches no order with a delivery that names none', () => {
    expect([...arrivalsAfter([...setUp, orderRaised, orderSent, delivered({ purchaseOrderId: null })]).values()]).toEqual([
      { purchaseOrderId: ids.order, stockLocationId: ids.warehouse, supplierId: ids.ahSeng, trading: 'live', open: true, deliveries: 0, lines: [], notMatched: 0 },
    ]);
  });
});

describe(`${wms.name} '${SupplierDeliveryRecorded.kind}' stops a purchase order being changed or withdrawn`, () => {
  const withdraw = (events: readonly object[]) => given(feature, groupId, wms).events(events as never).when({ kind: 'withdraw purchase order', body: { purchaseOrderId: ids.order, reason: 'Ordered twice' } }, owner);
  const change = (events: readonly object[]) =>
    given(feature, groupId, wms)
      .events(events as never)
      .when({ kind: 'change purchase order', body: { purchaseOrderId: ids.order, wantedBy: '2026-12-21', lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnits: 25_000, pack: null, costSen: 80_000 }] } }, owner);

  it('refuses to withdraw or change an order with a matched delivery recorded against it', () => {
    const arrived = [...setUp, orderRaised, orderSent, delivered()];
    expect(withdraw(arrived)).toRefuse('delivery already recorded', { purchaseOrderId: ids.order });
    expect(change(arrived)).toRefuse('delivery already recorded', { purchaseOrderId: ids.order });
  });

  it('still withdraws an order whose only delivery came from another supplier', () => {
    expect(withdraw([...setUp, orderRaised, orderSent, delivered({ supplierId: ids.bukitLima })])).toAccept([{ kind: 'purchase order withdrawn', payload: { purchaseOrderId: ids.order, reason: 'Ordered twice' } }]);
  });
});

describe(`${wms.name} '${SupplierEnded.kind}' stops new business with the supplier`, () => {
  const raise = (events: readonly object[]) =>
    given(feature, groupId, wms)
      .events(events as never)
      .when({ kind: 'raise purchase order', body: { stockLocationId: ids.warehouse, supplierId: ids.ahSeng, wantedBy: '2026-12-20', lines: [{ stockItemId: ids.beef, baseUnits: 20_000, pack: null, costSen: 64_000 }] } }, owner);
  const addContact = (events: readonly object[]) =>
    given(feature, groupId, wms)
      .events(events as never)
      .when({ kind: 'add supplier contact', body: { supplierId: ids.ahSeng, name: 'Mei Ling', email: 'orders@ahseng.example.com', whatsapp: '+60123450101' } }, owner);

  it('refuses a purchase order to an ended supplier, and raises one while the supplier is in use', () => {
    expect(raise([...setUp, supplierEnded(ids.ahSeng)])).toRefuse(SupplierEnded.kind, { supplierId: ids.ahSeng });
    expect(raise([...setUp, supplierEnded(ids.bukitLima)])).toAccept([{ kind: 'purchase order raised', payload: expect.objectContaining({ supplierId: ids.ahSeng, stockLocationId: ids.warehouse }) }]);
  });

  it('refuses a portal contact for an ended supplier, and adds one while the supplier is in use', () => {
    expect(addContact([...setUp, supplierEnded(ids.ahSeng)])).toRefuse(SupplierEnded.kind, { supplierId: ids.ahSeng });
    expect(addContact(setUp)).toAccept([{ kind: 'supplier contact added', payload: expect.objectContaining({ supplierId: ids.ahSeng }) }]);
  });
});

describe(`remove-ended-supplier-contacts reacts to ${wms.name} '${SupplierEnded.kind}'`, () => {
  const contactAdded = (supplierContactId: string, supplierId: string) => ({ kind: 'supplier contact added', payload: { supplierContactId, supplierId } });
  const contactRemoved = (supplierContactId: string, supplierId: string) => ({ kind: 'supplier contact removed', payload: { supplierContactId, supplierId } });
  const readerOver = (events: readonly object[]) => {
    const rows = [...rebuild(supplierContacts, fixtureStream(feature, groupId, events as never, wms)).values()].sort((a, b) => a.supplierContactId.localeCompare(b.supplierContactId));
    return {
      get: () => Promise.resolve(undefined),
      list: (_projection: unknown, _group: unknown, page: { readonly after?: string; readonly limit: number }) => {
        const after = page.after;
        return Promise.resolve(rows.filter((row) => after === undefined || row.supplierContactId > after).slice(0, page.limit));
      },
    } as unknown as ProjectionsReader;
  };
  const ended = storedEvent(SupplierEnded, { supplierId: ids.ahSeng }, { groupId: GroupId.parse(groupId) });
  const removeCommand = (supplierContactId: string): unknown => expect.objectContaining({ kind: 'remove supplier contact', body: { supplierContactId } });

  it("removes each of the ended supplier's contacts not yet removed, and no other supplier's", async () => {
    const contacts = [contactAdded(id('f0a1'), ids.ahSeng), contactAdded(id('f0a2'), ids.ahSeng), contactAdded(id('f0a3'), ids.ahSeng), contactRemoved(id('f0a3'), ids.ahSeng), contactAdded(id('f0b1'), ids.bukitLima)];
    expect(await removeEndedSupplierContacts.react(ended, { projections: readerOver(contacts) } as never)).toEqual([removeCommand(id('f0a1')), removeCommand(id('f0a2'))]);
  });

  it('reads every page of contacts, so a supplier with more than a page of them loses them all', async () => {
    const many = Array.from({ length: 101 }, (_, n) => contactAdded(id(`f${(n + 1).toString(16).padStart(4, '0')}`), ids.ahSeng));
    const commands = await removeEndedSupplierContacts.react(ended, { projections: readerOver([...many, contactAdded(id('fff0'), ids.bukitLima)]) } as never);
    expect(commands).toHaveLength(101);
    expect(commands.at(-1)).toEqual(removeCommand(id('f0065')));
  });

  it('asks nothing when the supplier has no contact left', async () => {
    expect(await removeEndedSupplierContacts.react(ended, { projections: readerOver([contactAdded(id('f0a1'), ids.ahSeng), contactRemoved(id('f0a1'), ids.ahSeng)]) } as never)).toEqual([]);
  });
});
