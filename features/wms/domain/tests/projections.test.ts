import { describe, expect, it } from 'vitest';
import { GROUP_ROW, rebuild } from '@makan/contracts';
import { fixtureStream, projectionContract } from '@makan/contracts/testing';
import { StockItemId, SupplierId, feature } from '../index.ts';
import { stockInStream } from './stock-in-fixture.ts';
import { transferStream } from './transfer-fixture.ts';
import { recipeAndMonthStream } from './recipe-and-month-fixture.ts';
import { wasteAndDifferenceStream, wasteAt } from './waste-and-difference-fixture.ts';
import { countAt, countStream } from './count-fixture.ts';
import { correctionAt, correctionStream } from './correction-fixture.ts';
import { ids } from './stock-in-fixture.ts';
import { at } from './transfer-fixture.ts';
import { openTransferDifferences } from '../transfer.ts';
import { wasteNights, wasteRecords } from '../waste.ts';
import { counts } from '../count.ts';
import { stockMovementFigures } from '../movement-figures.ts';
import { stockMovements, stockOnHand } from '../stock-in.ts';
import { salesStream } from './sales-fixture.ts';
import { PAVILION_POINT, locationCheckStream, mappedAt, readAt } from './location-check-fixture.ts';
import { gpsReadings, stockStationLocationCheck } from '../location-check.ts';
import { stockCategories, outletStockLocations, sourceIdsBySystem, stockItemCodes, stockItems, stockListImports, stockLocations, stockNames, supplierCodes, suppliers } from '../setup.ts';

/** Every projection rebuilds to what it maintained incrementally, over a stream that touches every kind it consumes. */
const pavilionLocation = '0192a1b2-0000-7000-8000-00000000c001';
const outletLocation = '0192a1b2-0000-7000-8000-00000000c002';
const outlet = '0192a1b2-0000-7000-8000-00000000c0d1';
const pavilion = '0192a1b2-0000-7000-8000-00000000c0d2';
const beef = StockItemId.parse('0192a1b2-0000-7000-8000-00000000c101');
const drink = StockItemId.parse('0192a1b2-0000-7000-8000-00000000c102');
const ahSeng = SupplierId.parse('0192a1b2-0000-7000-8000-00000000c201');
const fresh = SupplierId.parse('0192a1b2-0000-7000-8000-00000000c202');
const beefFacts = { name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 10_000 }], lotTracked: false, sourceIds: {} };

const signOffStream = [
  { kind: 'waste signed off', payload: { movementId: wasteAt.spoiled, stockLocationId: ids.trx, day: '2027-02-02', correctionId: null } },
  { kind: 'waste sign-off reopened', payload: { movementId: wasteAt.spoiled, stockLocationId: ids.trx, day: '2027-02-02', correctionId: correctionAt.waste } },
  { kind: 'waste signed off', payload: { movementId: wasteAt.spoiled, stockLocationId: ids.trx, day: '2027-02-02', correctionId: null } },
  { kind: 'waste filing recorded', payload: { movementId: wasteAt.spoiled, outcome: { status: 'filed', photos: 0 } } },
];

describe('wms projections', () => {
  const stream = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
    { kind: 'stock location added', payload: { stockLocationId: pavilionLocation, place: { kind: 'outlet', outletId: pavilion }, name: 'KM Pavilion', address: 'Pavilion, Kuala Lumpur' } },
    { kind: 'stock location added', payload: { stockLocationId: outletLocation, place: { kind: 'outlet', outletId: outlet }, name: 'KM TRX', address: 'TRX, Kuala Lumpur' } },
    { kind: 'stock location changed', payload: { stockLocationId: pavilionLocation, name: 'KM Pavilion store', address: 'Pavilion, Kuala Lumpur', was: { name: 'KM Pavilion', address: 'Pavilion, Kuala Lumpur' } } },
    { kind: 'stock location ended', payload: { stockLocationId: outletLocation } },
    { kind: 'stock categories set', payload: { categories: [{ category: 'self-serve-counter', name: 'Self-serve counter', weighed: true }, { category: 'drinks', name: 'Drinks', weighed: false }] } },
    { kind: 'stock item added', payload: { stockItemId: beef, code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [{ name: 'carton', baseUnits: 10_000 }], lotTracked: false, sourceIds: {} } },
    { kind: 'stock item added', payload: { stockItemId: drink, code: 'S1', name: 'Canned soya drink', baseUnit: 'piece', category: 'drinks', packSizes: [{ name: 'carton', baseUnits: 24 }], lotTracked: false, sourceIds: { autocount: 'SOYA-24', storentrack: 'NG/FB-P0014' } } },
    { kind: 'stock item changed', payload: { stockItemId: beef, ...beefFacts, packSizes: [{ name: 'carton', baseUnits: 10_000 }, { name: 'tray', baseUnits: 500 }], lotTracked: false, sourceIds: { autocount: 'BEEF-SL' }, was: beefFacts } },
    { kind: 'stock item changed', payload: { stockItemId: drink, name: 'Soya drink', baseUnit: 'millilitre', category: 'drinks', packSizes: [], lotTracked: false, sourceIds: { autocount: 'SOYA-24' }, was: { name: 'Canned soya drink', baseUnit: 'piece', category: 'drinks', packSizes: [{ name: 'carton', baseUnits: 24 }], lotTracked: false, sourceIds: { autocount: 'SOYA-24', storentrack: 'NG/FB-P0014' } } } },
    { kind: 'stock item ended', payload: { stockItemId: drink, category: 'drinks', baseUnit: 'millilitre' } },
    { kind: 'supplier added', payload: { supplierId: ahSeng, code: 'AS01', name: 'Ah Seng Meat Supply', sourceIds: { autocount: '400-A001' } } },
    { kind: 'supplier added', payload: { supplierId: fresh, code: 'FG01', name: 'Fresh Greens', sourceIds: {} } },
    { kind: 'supplier changed', payload: { supplierId: fresh, name: 'Fresh Greens Sdn Bhd', sourceIds: { autocount: '400-F001' }, was: { name: 'Fresh Greens', sourceIds: {} } } },
    { kind: 'supplier ended', payload: { supplierId: ahSeng } },
    { kind: 'stock lists imported', payload: { importHash: 'a'.repeat(64), sourceSystem: 'autocount', stockItemsAdded: [beef, drink], stockItemsChanged: [], suppliersAdded: [ahSeng], suppliersChanged: [], unchanged: 0 } },
    { kind: 'stock lists imported', payload: { importHash: 'a'.repeat(64), sourceSystem: 'autocount', stockItemsAdded: [], stockItemsChanged: [beef], suppliersAdded: [], suppliersChanged: [], unchanged: 2 } },
    ...stockInStream,
    ...transferStream,
    ...recipeAndMonthStream,
    ...countStream,
    { kind: 'costing method set', payload: { method: 'weighted average' } },
    { kind: 'ledger accounts set', payload: { legalEntityId: '0192a1b2-0000-7000-8000-00000000e001', accounts: { stock: '330-000', purchases: '610-000', waste: '615-000', lostInTransit: '616-000' } } },
    ...salesStream,
    ...locationCheckStream,
    ...wasteAndDifferenceStream,
    ...correctionStream,
    ...signOffStream,
  ]);
  for (const projection of feature.projections) {
    it(`${projection.name}: incremental equals rebuilt`, () => {
      projectionContract(projection, stream);
    });
  }

  it('open-transfer-differences: a named outcome awaits agreement on its line, and a resolved line leaves the list', () => {
    const named = rebuild(openTransferDifferences, stream.slice(0, -2 - correctionStream.length - signOffStream.length));
    expect(named.get(at.extra)).toMatchObject({ open: true, lines: [{ lineNumber: 1, differenceBaseUnits: 500, valueSen: null, awaitingAgreement: { outcome: 'sender sent more', reason: 'Packed one bag too many' } }] });
    const rows = rebuild(openTransferDifferences, stream);
    expect(rows.get(at.short)).toMatchObject({ open: false, lines: [] });
    expect(rows.get(at.extra)).toMatchObject({ open: false, lines: [] });
  });

  it('stock-locations, stock-station-location-check and gps-readings: a map point lands on its stock location, the check as last set, and each stock phone record with its distance and never a latitude or longitude', () => {
    const locations = rebuild(stockLocations, stream);
    expect(locations.get(mappedAt.pavilion)?.mapPoint).toEqual(PAVILION_POINT);
    expect(locations.get(mappedAt.trx)?.mapPoint).toBeNull();
    expect(rebuild(stockStationLocationCheck, stream).get(GROUP_ROW)).toMatchObject({ whenAway: 'refuse', withinMetres: 200 });
    const readings = rebuild(gpsReadings, stream);
    expect(readings.get(readAt.away)).toMatchObject({ stockLocationId: mappedAt.pavilion, distanceMetres: 900, accuracyMetres: 30, away: true });
    expect(readings.get(readAt.none)).toMatchObject({ distanceMetres: null, accuracyMetres: null, readAt: null, away: false });
    expect(Object.keys(readings.get(readAt.near) ?? {})).not.toContain('latitude');
  });

  it('counts: a finished count keeps its sheet with each difference and the movement it made; a withdrawn one keeps its reason and changes nothing', () => {
    const rows = rebuild(counts, stream);
    expect(rows.get(countAt.finished)).toMatchObject({ state: 'finished', movementId: countAt.movement, lines: [{ stockItemId: ids.beef, countedBaseUnits: 4_800, expectedBaseUnits: 5_000, differenceBaseUnits: -200, differenceSen: 610 }, { stockItemId: ids.drink, differenceBaseUnits: 0 }] });
    expect(rows.get(countAt.withdrawn)).toMatchObject({ state: 'withdrawn', reason: 'Started before the delivery was put away', movementId: null });
    expect(rebuild(stockOnHand, stream).get(ids.trx)).toMatchObject({ openCountId: null, countedOn: { [ids.beef]: '2027-02-02', [ids.drink]: '2027-02-02' } });
    expect(rebuild(stockMovements, stream).get(countAt.movement)).toMatchObject({ kind: 'count', lines: [{ stockItemId: ids.beef, baseUnits: 200, costSen: 610 }] });
  });

  it('waste-records: waste shows with its location, reason, quantity and cost, as corrected', () => {
    expect(rebuild(wasteRecords, stream.slice(0, -2 - signOffStream.length)).get(wasteAt.spoiled)).toMatchObject({ stockLocationId: ids.trx, reason: 'spoiled', stockItemId: ids.beef, baseUnits: 1_000, costSen: 3_050 });
    expect(rebuild(wasteRecords, stream).get(wasteAt.spoiled)).toMatchObject({ reason: 'spoiled', baseUnits: 500, costSen: 1_525, logged: { baseUnits: 1_000, costSen: 3_050 }, signedOff: { by: { kind: 'system' } }, earlierSignOffs: [{ by: { kind: 'system' }, reopenedBy: correctionAt.waste }], filing: { outcome: { status: 'filed', photos: 0 } } });
    expect(rebuild(wasteNights, stream).get(`2027-02-02 ${ids.trx}`)).toMatchObject({ stockLocationId: ids.trx, logged: 1, signedOff: 1 });
  });

  it('corrections: the original keeps its figures as recorded and now, stock on hand follows unless a count since stands, and the correction is a movement of its own', () => {
    const figures = rebuild(stockMovementFigures, stream);
    expect(figures.get(ids.market)).toMatchObject({ kind: 'supplier delivery', lines: [{ lineNumber: 1, recorded: { baseUnits: 2_000, costSen: 1_800 }, now: { baseUnits: 1_500, costSen: 1_350 } }], correctedBy: [correctionAt.market] });
    expect(figures.get(wasteAt.spoiled)).toMatchObject({ kind: 'waste', correctedBy: [correctionAt.waste] });
    const chilli = StockItemId.parse(ids.chilli);
    const before = rebuild(stockOnHand, stream.slice(0, -2 - signOffStream.length)).get(ids.trx);
    const after = rebuild(stockOnHand, stream).get(ids.trx);
    expect(after?.items[chilli]).toEqual({ baseUnits: (before?.items[chilli]?.baseUnits ?? 0) - 500, valueSen: (before?.items[chilli]?.valueSen ?? 0) - 450 });
    expect(after?.items[StockItemId.parse(ids.beef)]).toEqual(before?.items[StockItemId.parse(ids.beef)]);
    const movements = rebuild(stockMovements, stream);
    expect(movements.get(correctionAt.market)).toMatchObject({ kind: 'correction', correctsMovementId: ids.market, correctionReason: 'Keyed the whole sack, half was turned away', lines: [{ stockItemId: ids.chilli, baseUnits: 500, costSen: 450 }] });
    expect(movements.get(correctionAt.waste)).toBeUndefined();
    expect(movements.get(ids.market)).toMatchObject({ kind: 'supplier delivery', correctsMovementId: null, lines: [{ baseUnits: 2_000, costSen: 1_800 }] });
  });

  it('stock-locations: a change takes the new name, an outlet location keeps its outlet, an ended one keeps its row', () => {
    const rows = rebuild(stockLocations, stream);
    expect(rows.get(pavilionLocation)).toMatchObject({ name: 'KM Pavilion store', address: 'Pavilion, Kuala Lumpur', place: { kind: 'outlet', outletId: pavilion }, endedAt: null });
    expect(rows.get(outletLocation)).toMatchObject({ name: 'KM TRX', place: { kind: 'outlet', outletId: outlet } });
    expect(rows.get(outletLocation)?.endedAt).not.toBeNull();
  });

  it('stock-items: a change takes the new name, base unit, pack sizes and source ids, the code stays, an ended item keeps its row', () => {
    const rows = rebuild(stockItems, stream);
    expect(rows.get(beef)).toMatchObject({ code: '119', baseUnit: 'gram', sourceIds: { autocount: 'BEEF-SL' }, packSizes: [{ name: 'carton', baseUnits: 10_000 }, { name: 'tray', baseUnits: 500 }], endedAt: null });
    expect(rows.get(drink)).toMatchObject({ code: 'S1', name: 'Soya drink', baseUnit: 'millilitre', category: 'drinks' });
    // Added with an id in each system; its change gave only the AutoCount one, so the Store N Track one is cleared.
    expect(rows.get(drink)?.sourceIds).toEqual({ autocount: 'SOYA-24' });
    expect(rows.get(drink)?.endedAt).not.toBeNull();
  });

  it('suppliers: a change takes the new name and source id, an ended supplier keeps its row', () => {
    const rows = rebuild(suppliers, stream);
    expect(rows.get(fresh)).toMatchObject({ code: 'FG01', name: 'Fresh Greens Sdn Bhd', sourceIds: { autocount: '400-F001' }, endedAt: null });
    expect(rows.get(ahSeng)).toMatchObject({ code: 'AS01', name: 'Ah Seng Meat Supply', sourceIds: { autocount: '400-A001' } });
    expect(rows.get(ahSeng)?.endedAt).not.toBeNull();
  });

  it('stock-names: each name by its list and name key, with the one that last took it; a rename adds the new name', () => {
    const rows = rebuild(stockNames, stream);
    expect(rows.get('locations:km pavilion')).toEqual({ list: 'locations', nameKey: 'km pavilion', stockLocationId: pavilionLocation });
    expect(rows.get('locations:km pavilion store')).toEqual({ list: 'locations', nameKey: 'km pavilion store', stockLocationId: pavilionLocation });
    expect(rows.get('items:soya drink')).toEqual({ list: 'items', nameKey: 'soya drink', stockItemId: drink });
    expect(rows.get('suppliers:fresh greens sdn bhd')).toEqual({ list: 'suppliers', nameKey: 'fresh greens sdn bhd', supplierId: fresh });
  });

  it('stock-names: a name key ignores case and spacing', () => {
    const spaced = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
      { kind: 'supplier added', payload: { supplierId: ahSeng, code: 'AS01', name: '  Ah  SENG meat   Supply ', sourceIds: {} } },
    ]);
    expect([...rebuild(stockNames, spaced).keys()]).toEqual(['suppliers:ah seng meat supply']);
  });

  it('<system>-source-ids: each source id by its list and id key (case aside) in its own system, with the one that last took it; none in the system routes nowhere', () => {
    const autocount = rebuild(sourceIdsBySystem.autocount, stream);
    expect(autocount.get('items:beef-sl')).toEqual({ list: 'items', sourceIdKey: 'beef-sl', sourceId: 'BEEF-SL', stockItemId: beef });
    expect(autocount.get('items:soya-24')).toEqual({ list: 'items', sourceIdKey: 'soya-24', sourceId: 'SOYA-24', stockItemId: drink });
    expect(autocount.get('suppliers:400-f001')).toEqual({ list: 'suppliers', sourceIdKey: '400-f001', sourceId: '400-F001', supplierId: fresh });
    expect(autocount.size).toBe(4);
    // The soya drink's Store N Track id came with it; its change named only its AutoCount id, so the Store N Track one was cleared, and the row stays as the last that took it.
    const storentrack = rebuild(sourceIdsBySystem.storentrack, stream);
    expect(storentrack.get('items:ng/fb-p0014')).toEqual({ list: 'items', sourceIdKey: 'ng/fb-p0014', sourceId: 'NG/FB-P0014', stockItemId: drink });
    expect(storentrack.size).toBe(1);
  });

  it('stock-categories: the list as set, and how many items on the list each category holds', () => {
    expect(rebuild(stockCategories, stream).get(GROUP_ROW)).toEqual({
      categories: [{ category: 'self-serve-counter', name: 'Self-serve counter', weighed: true }, { category: 'drinks', name: 'Drinks', weighed: false }],
      inUse: [{ category: 'self-serve-counter', itemCount: 1, otherUnitCount: 0, endedCount: 0 }, { category: 'drinks', itemCount: 0, otherUnitCount: 0, endedCount: 1 }],
    });
  });

  it('stock-categories: counts the items held in another unit than grams, in and out as they are added, change unit or category, and end, and the items taken off the list that name each', () => {
    const cola = StockItemId.parse('0192a1b2-0000-7000-8000-00000000c103');
    const soup = StockItemId.parse('0192a1b2-0000-7000-8000-00000000c104');
    const facts = { packSizes: [], lotTracked: false, sourceIds: {} };
    const counts = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
      { kind: 'stock item added', payload: { stockItemId: cola, code: 'C1', name: 'Cola', baseUnit: 'piece', category: 'drinks', ...facts } },
      { kind: 'stock item added', payload: { stockItemId: soup, code: 'SB1', name: 'Soup base', baseUnit: 'millilitre', category: 'soup-base', ...facts } },
      { kind: 'stock item changed', payload: { stockItemId: soup, name: 'Soup base', baseUnit: 'gram', category: 'soup-base', ...facts, was: { name: 'Soup base', baseUnit: 'millilitre', category: 'soup-base', ...facts } } },
      { kind: 'stock item added', payload: { stockItemId: drink, code: 'S1', name: 'Soya drink', baseUnit: 'piece', category: 'drinks', ...facts } },
      { kind: 'stock item ended', payload: { stockItemId: drink, category: 'drinks', baseUnit: 'piece' } },
    ]);
    expect(rebuild(stockCategories, counts).get(GROUP_ROW)?.inUse).toEqual([
      { category: 'soup-base', itemCount: 1, otherUnitCount: 0, endedCount: 0 },
      { category: 'drinks', itemCount: 1, otherUnitCount: 1, endedCount: 1 },
    ]);
  });

  it('supplier-codes and outlet-stock-locations: each code or outlet with what holds it', () => {
    expect(rebuild(supplierCodes, stream).get('as01')).toEqual({ codeKey: 'as01', code: 'AS01', supplierId: ahSeng });
    const outlets = rebuild(outletStockLocations, stream);
    expect([...outlets.values()]).toEqual([{ outletId: pavilion, stockLocationId: pavilionLocation }, { outletId: outlet, stockLocationId: outletLocation }]);
  });

  it('outlet-stock-locations: an outlet whose location ended and was given a new one points at the new one (decision D-050)', () => {
    const again = '0192a1b2-0000-7000-8000-00000000c009';
    const readded = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
      { kind: 'stock location added', payload: { stockLocationId: outletLocation, place: { kind: 'outlet', outletId: outlet }, name: 'KM TRX', address: 'TRX, Kuala Lumpur' } },
      { kind: 'stock location ended', payload: { stockLocationId: outletLocation } },
      { kind: 'stock location added', payload: { stockLocationId: again, place: { kind: 'outlet', outletId: outlet }, name: 'KM TRX', address: 'TRX, Kuala Lumpur' } },
    ]);
    projectionContract(outletStockLocations, readded);
    expect([...rebuild(outletStockLocations, readded).values()]).toEqual([{ outletId: outlet, stockLocationId: again }]);
  });

  it('a warehouse is a stock location naming its legal entity and, for a test one, its test mark; it is no outlet\'s, so outlet-stock-locations has no row for it (board task #368)', () => {
    const warehouse = '0192a1b2-0000-7000-8000-00000000c00a';
    const testWarehouse = '0192a1b2-0000-7000-8000-00000000c00b';
    const legalEntity = '0192a1b2-0000-7000-8000-00000000e001';
    const withWarehouses = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
      { kind: 'stock location added', payload: { stockLocationId: warehouse, place: { kind: 'warehouse', legalEntityId: legalEntity }, name: 'KM warehouse', address: 'Lot 12, Jalan Utas 15/7, Shah Alam' } },
      { kind: 'stock location added', payload: { stockLocationId: testWarehouse, place: { kind: 'warehouse', legalEntityId: legalEntity, trading: 'test' }, name: 'KM test warehouse', address: 'Lot 14, Jalan Utas 15/7, Shah Alam' } },
      { kind: 'stock location added', payload: { stockLocationId: outletLocation, place: { kind: 'outlet', outletId: outlet }, name: 'KM TRX', address: 'TRX, Kuala Lumpur' } },
      { kind: 'stock location changed', payload: { stockLocationId: warehouse, name: 'KM central warehouse', address: 'Lot 12, Jalan Utas 15/7, Shah Alam', was: { name: 'KM warehouse', address: 'Lot 12, Jalan Utas 15/7, Shah Alam' } } },
      { kind: 'stock location ended', payload: { stockLocationId: warehouse } },
      { kind: 'stock location map point set', payload: { stockLocationId: testWarehouse, mapPoint: { latitude: 3.0738, longitude: 101.5183 }, was: null } },
    ]);
    projectionContract(stockLocations, withWarehouses);
    projectionContract(outletStockLocations, withWarehouses);
    const rows = rebuild(stockLocations, withWarehouses);
    expect(rows.get(warehouse)).toMatchObject({ name: 'KM central warehouse', place: { kind: 'warehouse', legalEntityId: legalEntity } });
    expect(rows.get(warehouse)?.endedAt).not.toBeNull();
    expect(rows.get(testWarehouse)).toMatchObject({ place: { kind: 'warehouse', legalEntityId: legalEntity, trading: 'test' }, endedAt: null });
    expect([...rebuild(outletStockLocations, withWarehouses).values()]).toEqual([{ outletId: outlet, stockLocationId: outletLocation }]);
    expect(rebuild(stockNames, withWarehouses).get('locations:km central warehouse')).toMatchObject({ list: 'locations', stockLocationId: warehouse });
  });

  it('stock-names and <system>-source-ids: keys are folded, so a decomposed e-acute, a final sigma and a capital land on one row (decision D-050)', () => {
    const folded = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
      { kind: 'supplier added', payload: { supplierId: ahSeng, code: 'AS01', name: 'Cafe\u0301 \u03c3\u03bf\u03c6\u03cc\u03c2', sourceIds: { storentrack: 'CAFE\u0301-1' } } },
    ]);
    expect([...rebuild(stockNames, folded).keys()]).toEqual(['suppliers:caf\u00e9 \u03c3\u03bf\u03c6\u03cc\u03c2']);
    expect([...rebuild(sourceIdsBySystem.storentrack, folded).keys()]).toEqual(['suppliers:caf\u00e9-1']);
  });

  it('stock-item-codes: each code by its code key (case aside), as typed, with the item that holds it', () => {
    const rows = rebuild(stockItemCodes, stream);
    expect(rows.get('119')).toEqual({ codeKey: '119', code: '119', stockItemId: beef });
    expect(rows.get('s1')).toEqual({ codeKey: 's1', code: 'S1', stockItemId: drink });
  });

  it('stock-list-imports: one row per import, the same file twice is two rows, counting what each added, changed and left', () => {
    const rows = [...rebuild(stockListImports, stream).values()];
    expect(rows).toMatchObject([
      { importHash: 'a'.repeat(64), stockItemsAdded: 2, stockItemsChanged: 0, suppliersAdded: 1, suppliersChanged: 0, unchanged: 0 },
      { importHash: 'a'.repeat(64), stockItemsAdded: 0, stockItemsChanged: 1, suppliersAdded: 0, suppliersChanged: 0, unchanged: 2 },
    ]);
  });
});
