const id = (tail: string) => `0192a1b2-0000-7000-8000-${tail.padStart(12, '0')}`;

export const ids = { trx: id('c002'), trxOutlet: id('c0d1'), entity: id('e001'), beef: id('c101'), drink: id('c102'), chicken: id('c103'), chilli: id('c104'), ahSeng: id('c201'), pasar: id('c202'), opening: id('d001'), delivery: id('d002'), market: id('d003') } as const;

const stamp = { stockLocationId: ids.trx, outletId: ids.trxOutlet, trading: 'live', legalEntityId: ids.entity, proof: [], suggestionId: null, receivedAt: null } as const;
const noDocumentFacts = { supplierItemCode: null, documentBaseUnits: null, lot: null, expiry: null, rejected: null, unitPrice: null, taxSen: null, taxType: null, classification: null, purchaseOrderLineId: null } as const;

export const stockInStream = [
  {
    kind: 'opening balance recorded',
    payload: {
      ...stamp,
      movementId: ids.opening,
      day: '2027-01-11',
      lines: [
        { lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram', baseUnits: 60_000, costSen: 180_000, keyed: null, lot: 'L2312', expiry: '2027-02-01' },
        { lineNumber: 2, stockItemId: ids.drink, baseUnit: 'piece', baseUnits: 480, costSen: 52_800, keyed: { pack: 'carton', perPack: 24, count: 20 }, lot: null, expiry: null },
      ],
    },
  },
  {
    kind: 'supplier delivery recorded',
    payload: {
      ...stamp,
      movementId: ids.delivery,
      day: '2027-01-12',
      supplierId: ids.ahSeng,
      documentKind: 'delivery order',
      documentNumber: 'DO-4471',
      documentDate: null,
      documentTotalSen: null,
      quantitiesFrom: 'counted',
      purchaseOrderId: null,
      supplierNoticeId: null,
      lines: [
        { lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram', baseUnits: 20_000, costSen: 64_000, keyed: { pack: 'carton', perPack: 10_000, count: 2 }, ...noDocumentFacts, lot: 'L2401', expiry: '2027-02-10' },
        { lineNumber: 2, stockItemId: ids.chicken, baseUnit: 'gram', baseUnits: 0, costSen: 0, keyed: null, ...noDocumentFacts, rejected: { baseUnits: 5_000, reason: 'not cold enough' } },
      ],
    },
  },
  {
    kind: 'supplier delivery recorded',
    payload: {
      ...stamp,
      movementId: ids.market,
      day: '2027-01-12',
      supplierId: ids.pasar,
      documentKind: null,
      documentNumber: null,
      documentDate: null,
      documentTotalSen: null,
      quantitiesFrom: 'counted',
      purchaseOrderId: null,
      supplierNoticeId: null,
      lines: [{ lineNumber: 1, stockItemId: ids.chilli, baseUnit: 'gram', baseUnits: 2_000, costSen: 1_800, keyed: null, ...noDocumentFacts }],
    },
  },
] as const;
