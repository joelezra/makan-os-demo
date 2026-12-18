import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';

/**
 * They run on any target and change nothing: each names a stock location or
 * count the group does not have, or a count scope list with nothing on it,
 * so each is answered before any change lands.
 */
export const countChecks = defineChecks(feature, (check) => [
  check('a count at a stock location the group does not have, an empty list of count scopes, or a count the group does not have, is refused', { writes: true }, async (t) => {
    t.expect(await t.run('start count', { stockLocationId: nowhere, countScopeId: 'every-item' })).toBeRefused('unknown stock location');
    t.expect(await t.run('set count scopes', { scopes: [] })).toBeRefused('no count scopes');
    t.expect(await t.run('key counted quantities', { countId: nowhere, lines: [{ stockItemId: nowhere, baseUnits: 1_000 }] })).toBeRefused('unknown count');
    t.expect(await t.run('finish count', { countId: nowhere })).toBeRefused('unknown count');
    t.expect(await t.run('withdraw count', { countId: nowhere, reason: 'Started at the wrong place' })).toBeRefused('unknown count');
  }),
]);
