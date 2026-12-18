import { describe, expect, it } from 'vitest';
import { GROUP_ROW, rebuild } from '@makan/contracts';
import { fixtureStream } from '@makan/contracts/testing';
import { feature } from '../index.ts';
import { movedStockItems, stockMovements, stockOnHand, supplierDocumentKey, supplierDocuments } from '../stock-in.ts';
import { ids, stockInStream } from './stock-in-fixture.ts';

describe('wms stock-in projections', () => {
  const stream = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [...stockInStream]);

  it('stock-on-hand: the opening balance starts each item, a delivery adds its quantity and cost, a line turned away whole adds no item', () => {
    expect(rebuild(stockOnHand, stream).get(ids.trx)).toEqual({
      stockLocationId: ids.trx,
      outletId: ids.trxOutlet,
      trading: 'live',
      openingBalance: { movementId: ids.opening, day: '2027-01-11' },
      movements: 3,
      openCountId: null,
      countedOn: {},
      items: { [ids.beef]: { baseUnits: 80_000, valueSen: 244_000 }, [ids.drink]: { baseUnits: 480, valueSen: 52_800 }, [ids.chilli]: { baseUnits: 2_000, valueSen: 1_800 } },
      lastAverageFrom: { [ids.beef]: { baseUnits: 80_000, valueSen: 244_000 }, [ids.drink]: { baseUnits: 480, valueSen: 52_800 }, [ids.chilli]: { baseUnits: 2_000, valueSen: 1_800 } },
    });
  });

  it('stock-movements: one row per movement, with its kind, day, numbered lines and who keyed it', () => {
    const rows = rebuild(stockMovements, stream);
    expect(rows.get(ids.opening)).toMatchObject({ kind: 'opening balance', day: '2027-01-11', supplierId: null, documentNumber: null, quantitiesFrom: null, recordedBy: { kind: 'system', process: 'fixture' } });
    expect(rows.get(ids.delivery)).toMatchObject({
      kind: 'supplier delivery',
      supplierId: ids.ahSeng,
      documentKind: 'delivery order',
      documentNumber: 'DO-4471',
      quantitiesFrom: 'counted',
      lines: [
        { lineNumber: 1, stockItemId: ids.beef, baseUnits: 20_000, costSen: 64_000 },
        { lineNumber: 2, stockItemId: ids.chicken, baseUnits: 0, costSen: 0 },
      ],
    });
  });

  it("supplier-documents: a supplier's document is held by kind and folded number, apart for live and test locations; a delivery with no paper holds none", () => {
    const rows = rebuild(supplierDocuments, stream);
    expect(rows.get(supplierDocumentKey('live', ids.ahSeng, 'delivery order', 'do 4471'))).toMatchObject({ trading: 'live', documentNumber: 'DO-4471', movementId: ids.delivery });
    expect(rows.get(supplierDocumentKey('live', ids.ahSeng, 'invoice', 'DO-4471'))).toBeUndefined();
    expect(rows.get(supplierDocumentKey('test', ids.ahSeng, 'delivery order', 'DO-4471'))).toBeUndefined();
    expect([...rows.values()].map((row) => row.movementId)).toEqual([ids.delivery]);
  });

  it('moved-stock-items: every item a movement line names, a line turned away whole included', () => {
    expect(rebuild(movedStockItems, stream).get(GROUP_ROW)).toEqual({ items: { [ids.beef]: true, [ids.drink]: true, [ids.chicken]: true, [ids.chilli]: true } });
  });
});
