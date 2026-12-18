import { menu } from './recipe-and-month-fixture.ts';
import { ids } from './stock-in-fixture.ts';

const id = (tail: string) => `0192a1b2-0000-7000-8000-${tail.padStart(12, '0')}`;
const sales = { first: id('d801'), again: id('d802') } as const;

const atTrx = (movementId: string) => ({ movementId, stockLocationId: ids.trx, outletId: ids.trxOutlet, trading: 'live', legalEntityId: ids.entity, day: '2027-02-02', proof: [], suggestionId: null, receivedAt: null }) as const;

/**
 * Outlet sales for the projection tests, after the recipe and stock month
 * streams: TRX's 2 February is imported from FeedMe with one item no menu
 * item holds, then imported again, replacing it and giving its stock back.
 */
export const salesStream = [
  {
    kind: 'outlet sales recorded',
    payload: {
      ...atTrx(sales.first),
      sourceSystem: 'feedme',
      replaces: null,
      givenBack: [],
      sold: [{ menuItemId: menu.soyaCup, sourceIds: ['FM-SOYA'], sold: { kind: 'count', count: 6 } }],
      unlinked: [{ sourceId: 'FM-TEA', name: 'Teh O', sold: { kind: 'count', count: 3 } }],
      lines: [{ lineNumber: 1, stockItemId: ids.drink, baseUnits: 6, baseUnit: 'piece', costSen: 660, shortBaseUnits: 0 }],
    },
  },
  {
    kind: 'outlet sales recorded',
    payload: {
      ...atTrx(sales.again),
      sourceSystem: 'feedme',
      replaces: sales.first,
      givenBack: [{ lineNumber: 1, stockItemId: ids.drink, baseUnits: 6, baseUnit: 'piece', costSen: 660 }],
      sold: [{ menuItemId: menu.soyaCup, sourceIds: ['FM-SOYA'], sold: { kind: 'count', count: 8 } }],
      unlinked: [],
      lines: [{ lineNumber: 1, stockItemId: ids.drink, baseUnits: 8, baseUnit: 'piece', costSen: 880, shortBaseUnits: 0 }],
    },
  },
] as const;
