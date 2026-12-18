import { ids } from './stock-in-fixture.ts';

const id = (tail: string) => `0192a1b2-0000-7000-8000-${tail.padStart(12, '0')}`;

/** The counts and the movement the count projection tests look up. */
export const countAt = { finished: id('c301'), withdrawn: id('c302'), movement: id('c303') } as const;

const sheet = [
  { stockItemId: ids.beef, baseUnit: 'gram' },
  { stockItemId: ids.drink, baseUnit: 'piece' },
] as const;
const started = (countId: string) => ({ kind: 'count started', payload: { countId, stockLocationId: ids.trx, outletId: ids.trxOutlet, trading: 'live', day: '2027-02-02', countScopeId: 'every-item', items: sheet } }) as const;

/**
 * Count events for the projection tests, after the recipe and stock month
 * streams. The owner sets two count scopes. A count of every item at TRX
 * finds 200 g of beef short, worth RM 6.10, and the drink as expected; a
 * second count there is withdrawn with its reason.
 */
export const countStream = [
  { kind: 'count scopes set', payload: { scopes: [{ countScopeId: 'every-item', name: 'Every item', covers: { kind: 'every stock item' } }, { countScopeId: 'drinks', name: 'Drinks', covers: { kind: 'stock categories', categories: ['drinks-and-add-ons'] } }] } },
  started(countAt.finished),
  { kind: 'counted quantities keyed', payload: { countId: countAt.finished, stockLocationId: ids.trx, lines: [{ stockItemId: ids.beef, baseUnits: 4_800, keyed: null }, { stockItemId: ids.drink, baseUnits: 0, keyed: null }] } },
  {
    kind: 'count finished',
    payload: {
      movementId: countAt.movement,
      stockLocationId: ids.trx,
      outletId: ids.trxOutlet,
      trading: 'live',
      legalEntityId: ids.entity,
      day: '2027-02-02',
      proof: [],
      suggestionId: null,
      receivedAt: null,
      countId: countAt.finished,
      countScopeId: 'every-item',
      lines: [
        { lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram', expectedBaseUnits: 5_000, countedBaseUnits: 4_800, differenceBaseUnits: -200, differenceSen: 610, keyed: null },
        { lineNumber: 2, stockItemId: ids.drink, baseUnit: 'piece', expectedBaseUnits: 0, countedBaseUnits: 0, differenceBaseUnits: 0, differenceSen: 0, keyed: null },
      ],
    },
  },
  started(countAt.withdrawn),
  { kind: 'count withdrawn', payload: { countId: countAt.withdrawn, stockLocationId: ids.trx, reason: 'Started before the delivery was put away' } },
];
