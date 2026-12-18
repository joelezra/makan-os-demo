import { describe, expect, it } from 'vitest';
import { rebuild } from '@makan/contracts';
import { fixtureStream } from '@makan/contracts/testing';
import { feature } from '../index.ts';
import { recipes } from '../recipe.ts';
import { stockMonths } from '../stock-month.ts';
import { ids, stockInStream } from './stock-in-fixture.ts';
import { at, transferStream } from './transfer-fixture.ts';
import { menu, recipeAndMonthStream } from './recipe-and-month-fixture.ts';

describe('wms recipe and stock month projections', () => {
  const stream = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [...stockInStream, ...transferStream, ...recipeAndMonthStream]);

  it('menu-item-recipes: each version runs from the day it starts on; a later one replaces those starting on or after its day; an end is a version with no lines', () => {
    const rows = rebuild(recipes, stream);
    expect(rows.get(menu.mala)?.versions).toEqual([
      { startsOn: '2027-01-12', perGramsSold: null, lines: [{ stockItemId: ids.beef, baseUnits: 120, baseUnit: 'gram' }] },
      { startsOn: '2027-01-20', perGramsSold: 100, lines: [{ stockItemId: ids.beef, baseUnits: 30, baseUnit: 'gram' }] },
      { startsOn: '2027-02-01', perGramsSold: null, lines: null },
    ]);
    expect(rows.get(menu.soyaCup)?.versions).toHaveLength(1);
  });

  it('stock-months: each month end holds what the location held on its last day; a close sets the month closed through and keeps only transfers still to settle', () => {
    const rows = rebuild(stockMonths, stream);
    const trx = rows.get(ids.trx);
    expect(trx?.closedThrough).toBe('2027-01');
    expect(trx?.months.find((end) => end.month === '2027-01')?.items).toMatchObject({
      [ids.beef]: { baseUnits: 60_000, valueSen: 183_000 },
      [ids.drink]: { baseUnits: 456, valueSen: 50_160 },
      [ids.chilli]: { baseUnits: 2_000, valueSen: 1_800 },
    });
    expect(trx?.sent.map((sent) => sent.transferId)).toEqual([at.short]);
    expect(rows.get(at.pavilion)?.months.find((end) => end.month === '2027-01')?.items).toMatchObject({ [ids.beef]: { baseUnits: 19_500, valueSen: 59_475 } });
  });
});
