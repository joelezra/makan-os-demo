import { ids } from './stock-in-fixture.ts';
import { at } from './transfer-fixture.ts';

const id = (tail: string) => `0192a1b2-0000-7000-8000-${tail.padStart(12, '0')}`;
export const menu = { mala: id('a301'), soyaCup: id('a302') } as const;

/**
 * Recipe and stock month events for the projection tests, after the stock-in
 * and transfer streams. The mala bowl uses 120 g of beef a sale from 12
 * January, then 30 g per 100 g sold from 20 January, and its recipe ends on
 * 1 February; the soya cup uses one can a sale. TRX closes January holding
 * beef 60 kg (RM 1,830), soya 456 cans (RM 501.60) and chilli 2 kg (RM 18),
 * with 0.5 kg of beef (RM 15.25) still in transit to Pavilion.
 */
export const recipeAndMonthStream = [
  { kind: 'recipe set', payload: { menuItemId: menu.mala, startsOn: '2027-01-12', perGramsSold: null, lines: [{ stockItemId: ids.beef, baseUnits: 120, baseUnit: 'gram' }] } },
  { kind: 'recipe set', payload: { menuItemId: menu.soyaCup, startsOn: '2027-01-12', perGramsSold: null, lines: [{ stockItemId: ids.drink, baseUnits: 1, baseUnit: 'piece' }] } },
  { kind: 'recipe set', payload: { menuItemId: menu.mala, startsOn: '2027-01-20', perGramsSold: 100, lines: [{ stockItemId: ids.beef, baseUnits: 30, baseUnit: 'gram' }] } },
  { kind: 'recipe ended', payload: { menuItemId: menu.mala, stopsOn: '2027-02-01' } },
  {
    kind: 'stock month closed',
    payload: {
      stockLocationId: ids.trx,
      outletId: ids.trxOutlet,
      trading: 'live',
      legalEntityId: ids.entity,
      month: '2027-01',
      closingStock: [
        { stockItemId: ids.beef, baseUnits: 60_000, valueSen: 183_000 },
        { stockItemId: ids.drink, baseUnits: 456, valueSen: 50_160 },
        { stockItemId: ids.chilli, baseUnits: 2_000, valueSen: 1_800 },
      ],
      valueSen: 234_960,
      inTransit: [{ transferId: at.short, toStockLocationId: at.pavilion, sentDay: '2027-01-13', lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnits: 500, valueSen: 1_525 }] }],
      inTransitValueSen: 1_525,
    },
  },
] as const;
