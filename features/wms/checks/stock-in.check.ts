import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const line = { stockItemId: nowhere, baseUnits: 1_000, costSen: 3_000 };

/**
 * They run on any target and change nothing: each movement names a stock
 * location the group does not have, or carries a body its schema turns away,
 * so each is answered before any change lands.
 */
export const stockInChecks = defineChecks(feature, (check) => [
  check('a movement at a stock location the group does not have is refused; a supplier delivery that does not say where its quantities came from is turned away', { writes: true }, async (t) => {
    t.expect(await t.run('record opening balance', { stockLocationId: nowhere, lines: [line] })).toBeRefused('unknown stock location');
    const delivery = { stockLocationId: nowhere, supplierId: nowhere, documentKind: 'delivery order' as const, documentNumber: 'DO-4471', quantitiesFrom: 'counted' as const, lines: [line] };
    t.expect(await t.run('record supplier delivery', delivery)).toBeRefused('unknown stock location');
    t.expect((await t.run('record supplier delivery', { ...delivery, quantitiesFrom: undefined } as never)).outcome).toBe('invalid');
  }),
]);
