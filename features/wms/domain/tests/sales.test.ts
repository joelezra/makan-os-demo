import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { StockItemId, rebuild, recordIdOf, type CommandId } from '@makan/contracts';
import { fixtureStream, given } from '@makan/contracts/testing';
import { ItemCreated, MenuItemSourceIdsSet, feature as menuItemList } from '../../../menu-item-list/domain/index.ts';
import { OutletSet, feature as org, outlets } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { use } from '../ledger.ts';
import { soldQuantities, unlinkedSourceIds } from '../sales.ts';
import { stockMovements, stockOnHand } from '../stock-in.ts';
import { stockMonths } from '../stock-month.ts';
import { menu, recipeAndMonthStream } from './recipe-and-month-fixture.ts';
import { ids, stockInStream } from './stock-in-fixture.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const commandId = '0192a1b2-0000-7000-8000-0000000c0801' as CommandId;
const laterId = '0192a1b2-0000-7000-8000-0000000c0802' as CommandId;
const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const brandId = '0192a1b2-0000-7000-8000-00000000b001';
const staffAt = (at: string) => ({ actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at });
const systemAt = (at: string) => ({ actor: { kind: 'system', process: 'sales bridge' }, at });
const outletLegalEntitySet = outlets.consumes.find((event) => event.kind !== OutletSet.kind)?.kind;

const opened = [
  { kind: OutletSet.kind, payload: { outletId: ids.trxOutlet, brandId, name: 'TRX', reportingHour: 4 } },
  { kind: outletLegalEntitySet, payload: { outletId: ids.trxOutlet, legalEntityId: ids.entity, from: '2027-01-01' } },
  { kind: 'stock location added', payload: { stockLocationId: ids.trx, place: { kind: 'outlet', outletId: ids.trxOutlet }, name: 'KM TRX', address: 'TRX, Kuala Lumpur' } },
  { kind: 'stock item added', payload: { stockItemId: ids.beef, code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [], lotTracked: true, sourceIds: {} } },
  { kind: 'stock item added', payload: { stockItemId: ids.drink, code: 'S1', name: 'Canned soya drink', baseUnit: 'piece', category: 'drinks-and-add-ons', packSizes: [], lotTracked: false, sourceIds: {} } },
  { kind: ItemCreated.kind, payload: { itemId: menu.mala, name: 'Mala bowl', code: null, category: null, pieceGrams: null } },
  { kind: ItemCreated.kind, payload: { itemId: menu.soyaCup, name: 'Soya cup', code: null, category: null, pieceGrams: null } },
  { kind: MenuItemSourceIdsSet.kind, payload: { itemId: menu.mala, system: 'feedme', sourceId: 'FM-MALA', was: null } },
  { kind: MenuItemSourceIdsSet.kind, payload: { itemId: menu.soyaCup, system: 'feedme', sourceId: 'FM-SOYA', was: null } },
  ...stockInStream,
  ...recipeAndMonthStream.slice(0, 3),
];

type Decided = { readonly kind: string; readonly payload: Record<string, unknown> };
type At = ReturnType<typeof staffAt> | ReturnType<typeof systemAt>;
const when = (events: readonly object[], kind: string, body: object, as: At = staffAt('2027-01-21T10:00:00+08:00'), id = commandId) => given(feature, groupId, org, menuItemList).events(events as never).when({ kind, body, commandId: id }, as);
const decided = (events: readonly object[], kind: string, body: object, as?: At, id?: CommandId): Decided[] => {
  const decision = when(events, kind, body, as, id).decision;
  if (decision.outcome !== 'accepted') throw new Error(`refused: ${decision.refusal}`);
  return decision.events.map((event) => ({ kind: event.kind, payload: event.payload as Record<string, unknown> }));
};
const refusal = (events: readonly object[], kind: string, body: object, as?: At) => {
  const decision = when(events, kind, body, as).decision;
  return decision.outcome === 'refused' ? decision.refusal : 'accepted';
};

const count = (n: number) => ({ kind: 'count', count: n });
const grams = (n: number) => ({ kind: 'grams', grams: n });
const imported = (day: string, lines: readonly object[]) => ({ stockLocationId: ids.trx, day, sourceSystem: 'feedme', lines });

describe('wms outlet sales', () => {
  it('imports a day by outside id: recipes in force that day take stock at the weighted average, unknown ids stay unlinked', () => {
    const [event] = decided(opened, 'import outlet sales', imported('2027-01-13', [{ sourceId: 'fm-mala', sold: count(10) }, { sourceId: 'FM-TEA', name: 'Teh O', sold: count(3) }, { sourceId: 'FM-SOYA', sold: count(24) }, { sourceId: 'FM-MALA', sold: count(2) }]));
    expect(event?.kind).toBe('outlet sales recorded');
    expect(event?.payload).toMatchObject({
      movementId: recordIdOf(commandId),
      stockLocationId: ids.trx,
      outletId: ids.trxOutlet,
      day: '2027-01-13',
      sourceSystem: 'feedme',
      replaces: null,
      givenBack: [],
      sold: [
        { menuItemId: menu.mala, sourceIds: ['fm-mala', 'FM-MALA'], sold: count(12) },
        { menuItemId: menu.soyaCup, sourceIds: ['FM-SOYA'], sold: count(24) },
      ],
      unlinked: [{ sourceId: 'FM-TEA', name: 'Teh O', sold: count(3) }],
      lines: [
        { lineNumber: 1, stockItemId: ids.beef, baseUnits: 1_440, baseUnit: 'gram', costSen: 4_392, shortBaseUnits: 0 },
        { lineNumber: 2, stockItemId: ids.drink, baseUnits: 24, baseUnit: 'piece', costSen: 2_640, shortBaseUnits: 0 },
      ],
    });
  });

  it('a recipe per grams sold takes grams over its basis, rounded half up; a day before the opening balance takes no stock', () => {
    const [perGrams] = decided(opened, 'import outlet sales', imported('2027-01-20', [{ sourceId: 'FM-MALA', sold: grams(1_005) }, { sourceId: 'FM-SOYA', sold: grams(300) }]));
    expect(perGrams?.payload['lines']).toEqual([{ lineNumber: 1, stockItemId: ids.beef, baseUnits: 302, baseUnit: 'gram', costSen: 921, shortBaseUnits: 0 }]);
    const [early] = decided(opened, 'import outlet sales', imported('2027-01-10', [{ sourceId: 'FM-SOYA', sold: count(5) }]));
    expect(early?.payload['lines']).toEqual([]);
    expect(early?.payload['sold']).toEqual([{ menuItemId: menu.soyaCup, sourceIds: ['FM-SOYA'], sold: count(5) }]);
  });

  it('the same day again replaces the last record and gives its stock back; the same figures again change nothing; one day takes one source', () => {
    const first = decided(opened, 'import outlet sales', imported('2027-01-13', [{ sourceId: 'FM-MALA', sold: count(10) }]));
    const after = [...opened, ...first];
    expect(refusal(after, 'import outlet sales', imported('2027-01-13', [{ sourceId: 'FM-MALA', sold: count(10) }]))).toBe('outlet sales unchanged');
    const [again] = decided(after, 'import outlet sales', imported('2027-01-13', [{ sourceId: 'FM-MALA', sold: count(20) }]), undefined, laterId);
    expect(again?.payload).toMatchObject({
      replaces: recordIdOf(commandId),
      givenBack: [{ lineNumber: 1, stockItemId: ids.beef, baseUnits: 1_200, baseUnit: 'gram', costSen: 3_660 }],
      lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnits: 2_400, baseUnit: 'gram', costSen: 7_320, shortBaseUnits: 0 }],
    });
    expect(when(after, 'record outlet sales', { outletId: ids.trxOutlet, day: '2027-01-13', lines: [{ menuItemId: menu.mala, sold: count(10) }] }, systemAt('2027-01-21T10:00:00+08:00'))).toRefuse('outlet sales from another source', { stockLocationId: ids.trx, day: '2027-01-13', sourceSystem: 'feedme' });
  });

  it('sales past stock on hand are never refused: they take it all, the rest at the last known average, and the item goes below zero', () => {
    const first = decided(opened, 'import outlet sales', imported('2027-01-13', [{ sourceId: 'FM-SOYA', sold: count(500) }]));
    expect(first[0]?.payload['lines']).toEqual([{ lineNumber: 1, stockItemId: ids.drink, baseUnits: 500, baseUnit: 'piece', costSen: 55_000, shortBaseUnits: 20 }]);
    const after = [...opened, ...first];
    const [next] = decided(after, 'import outlet sales', imported('2027-01-14', [{ sourceId: 'FM-SOYA', sold: count(5) }]), undefined, laterId);
    expect(next?.payload['lines']).toEqual([{ lineNumber: 1, stockItemId: ids.drink, baseUnits: 5, baseUnit: 'piece', costSen: 550, shortBaseUnits: 5 }]);
    const stream = fixtureStream(feature, groupId, [...stockInStream, ...first, ...(next === undefined ? [] : [next])] as never);
    expect(rebuild(stockOnHand, stream).get(ids.trx)).toMatchObject({ items: { [ids.drink]: { baseUnits: -25, valueSen: -2_750 } }, lastAverageFrom: { [ids.drink]: { baseUnits: 480, valueSen: 52_800 } } });
    expect(rebuild(stockMonths, stream).get(ids.trx)?.months.find((end) => end.month === '2027-01')?.items[StockItemId.parse(ids.drink)]).toEqual({ baseUnits: -25, valueSen: -2_750 });
  });

  it('stock coming in against a position below zero adds to it as stated: what is left holds the sum of both values', () => {
    expect(use({ baseUnits: 0, valueSen: 0 }, 10, { baseUnits: 4, valueSen: 1_000 })).toEqual({ left: { baseUnits: -10, valueSen: -2_500 }, baseUnits: 10, costSen: 2_500, shortBaseUnits: 10 });
    expect(use({ baseUnits: 0, valueSen: 0 }, 10, undefined)).toEqual({ left: { baseUnits: -10, valueSen: 0 }, baseUnits: 10, costSen: 0, shortBaseUnits: 10 });
    expect(use({ baseUnits: 3, valueSen: 30 }, 5, { baseUnits: 3, valueSen: 30 })).toEqual({ left: { baseUnits: -2, valueSen: -20 }, baseUnits: 5, costSen: 50, shortBaseUnits: 2 });
  });

  it('records our own POS by menu item, and refuses each rule in the order declared', () => {
    const system = systemAt('2027-01-21T10:00:00+08:00');
    const [event] = decided(opened, 'record outlet sales', { outletId: ids.trxOutlet, day: '2027-01-13', lines: [{ menuItemId: menu.soyaCup, sold: count(2) }] }, system);
    expect(event?.payload).toMatchObject({ sourceSystem: null, unlinked: [], sold: [{ menuItemId: menu.soyaCup, sourceIds: [], sold: count(2) }], lines: [{ lineNumber: 1, stockItemId: ids.drink, baseUnits: 2, costSen: 220 }] });
    expect(refusal(opened, 'record outlet sales', { outletId: nowhere, day: '2027-01-13', lines: [] }, system)).toBe('unknown outlet');
    expect(refusal(opened, 'record outlet sales', { outletId: ids.trxOutlet, day: '2027-01-30', lines: [] }, system)).toBe('day in the future');
    expect(refusal(opened, 'record outlet sales', { outletId: ids.trxOutlet, day: '2027-01-13', lines: [{ menuItemId: nowhere, sold: count(1) }] }, system)).toBe('unknown menu item');
    expect(refusal(opened, 'import outlet sales', { ...imported('2027-01-13', [{ sourceId: 'FM-SOYA', sold: count(1) }]), stockLocationId: nowhere })).toBe('unknown stock location');
    expect(refusal(opened, 'import outlet sales', imported('2027-01-30', [{ sourceId: 'FM-SOYA', sold: count(1) }]))).toBe('day in the future');
    expect(refusal(opened, 'import outlet sales', imported('2027-01-13', []))).toBe('nothing to import');
  });

  it('sold-quantities keeps one row per location and day, unlinked-source-ids each outside id no menu item holds, stock-movements an outlet sales movement', () => {
    const first = decided(opened, 'import outlet sales', imported('2027-01-13', [{ sourceId: 'FM-MALA', sold: count(10) }, { sourceId: 'FM-TEA', name: 'Teh O', sold: count(3) }]));
    const again = decided([...opened, ...first], 'import outlet sales', imported('2027-01-13', [{ sourceId: 'FM-MALA', sold: count(20) }, { sourceId: 'FM-TEA', name: 'Teh O', sold: count(4) }]), undefined, laterId);
    const stream = fixtureStream(feature, groupId, [...stockInStream, ...first, ...again] as never);
    const day = rebuild(soldQuantities, stream);
    expect([...day.keys()]).toEqual([`${ids.trx}:2027-01-13`]);
    expect(day.get(`${ids.trx}:2027-01-13`)).toMatchObject({ movementId: recordIdOf(laterId), lines: [{ stockItemId: ids.beef, baseUnits: 2_400 }] });
    expect(rebuild(unlinkedSourceIds, stream).get('group')?.ids['feedme:fm-tea']).toMatchObject({ sourceSystem: 'feedme', sourceId: 'FM-TEA', name: 'Teh O', lastDay: '2027-01-13' });
    expect(rebuild(stockOnHand, stream).get(ids.trx)?.items[StockItemId.parse(ids.beef)]).toEqual({ baseUnits: 77_600, valueSen: 236_680 });
    expect(rebuild(stockMovements, stream).get(recordIdOf(laterId))).toMatchObject({ kind: 'outlet sales', lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnits: 2_400, costSen: 7_320 }] });
  });
});
