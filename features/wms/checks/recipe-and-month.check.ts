import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';

/**
 * They run on any target and change nothing: each names a menu item,
 * stock location or outlet the group does not have, so each is answered before any
 * change lands.
 */
export const recipeAndMonthChecks = defineChecks(feature, (check) => [
  check('a recipe for a menu item the group does not have, or a stock month at a stock location it does not have, is refused', { writes: true }, async (t) => {
    t.expect(await t.run('set recipe', { menuItemId: nowhere, lines: [{ stockItemId: nowhere, baseUnits: 1 }] })).toBeRefused('unknown menu item');
    t.expect(await t.run('end recipe', { menuItemId: nowhere })).toBeRefused('unknown menu item');
    t.expect(await t.run('close stock month', { stockLocationId: nowhere, month: '2026-01' })).toBeRefused('unknown stock location');
  }),
  check("an import of outlet sales at a stock location the group does not have is refused; recording sales from our own POS is the bridge's alone, not staff's", { writes: true }, async (t) => {
    t.expect(await t.run('import outlet sales', { stockLocationId: nowhere, sourceSystem: 'feedme', lines: [{ sourceId: 'FM-SOYA', sold: { kind: 'count', count: 1 } }] })).toBeRefused('unknown stock location');
    t.expect((await t.run('record outlet sales', { outletId: nowhere, day: '2026-01-01', lines: [] })).outcome).toBe('not allowed');
  }),
]);
