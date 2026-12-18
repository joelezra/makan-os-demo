import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';

/**
 * They run on any target and change nothing: each names a transfer or stock
 * location the group does not have, or a waste reason list with nothing on
 * it, so each is answered before any change lands.
 */
export const wasteAndDifferenceChecks = defineChecks(feature, (check) => [
  check('waste at a stock location the group does not have, an empty list of waste reasons, or a difference on a transfer it does not have, is refused', { writes: true }, async (t) => {
    t.expect(await t.run('record waste', { stockLocationId: nowhere, stockItemId: nowhere, baseUnits: 1_000, reason: 'spoiled' })).toBeRefused('unknown stock location');
    t.expect(await t.run('set waste reasons', { reasons: [] })).toBeRefused('no waste reasons');
    t.expect(await t.run('resolve transfer difference', { transferId: nowhere, lineNumber: 1, outcome: 'lost in transit', reason: 'Bag torn on the lorry' })).toBeRefused('unknown transfer');
    t.expect(await t.run('agree transfer difference', { transferId: nowhere, lineNumber: 1 })).toBeRefused('unknown transfer');
  }),
]);
