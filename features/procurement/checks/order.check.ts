import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const elsewhere = '0192a1b2-0000-7000-8000-00000000beef';
const line = { stockItemId: nowhere, baseUnits: 1_000, pack: null, costSen: 100 };

/** They run on any target and change nothing: each names a stock location or purchase order the group does not have, or breaks a setting's range, so each is answered before any change lands; every list shows. */
export const orderChecks = defineChecks(feature, (check) => [
  check('an order at a stock location the group does not have, or about an order it does not have, is refused; a setting out of range is turned away; every list shows', { writes: true }, async (t) => {
    t.expect(await t.run('raise purchase order', { stockLocationId: nowhere, supplierId: elsewhere, wantedBy: '2099-02-01', lines: [line] })).toBeRefused('unknown stock location');
    t.expect(await t.run('change purchase order', { purchaseOrderId: nowhere, wantedBy: '2099-02-01', lines: [{ ...line, lineNumber: null }] })).toBeRefused('unknown purchase order');
    t.expect(await t.run('sign off purchase order', { purchaseOrderId: nowhere })).toBeRefused('unknown purchase order');
    t.expect(await t.run('send purchase order', { purchaseOrderId: nowhere, way: 'outside portal' })).toBeRefused('unknown purchase order');
    t.expect(await t.run('confirm purchase order', { purchaseOrderId: nowhere })).toBeRefused('unknown purchase order');
    t.expect(await t.run('propose purchase order change', { purchaseOrderId: nowhere, wantedBy: '2099-02-01', lines: [] })).toBeRefused('unknown purchase order');
    t.expect(await t.run('agree proposed change', { purchaseOrderId: nowhere })).toBeRefused('unknown purchase order');
    t.expect(await t.run('turn down proposed change', { purchaseOrderId: nowhere, reason: 'Too late' })).toBeRefused('unknown purchase order');
    t.expect(await t.run('withdraw purchase order', { purchaseOrderId: nowhere, reason: 'Ordered twice' })).toBeRefused('unknown purchase order');
    t.expect(await t.run('close purchase order', { purchaseOrderId: nowhere, reason: 'Not coming' })).toBeRefused('unknown purchase order');
    t.expect((await t.run('set purchase order settings', { signOffAboveSen: null, pricesShownToSupplier: true, answerReminderHours: 0 })).outcome).toBe('invalid');
    for (const projection of feature.projections) t.expect(Array.isArray(await t.show(projection.name, {}))).toBe(true);
  }),
]);
