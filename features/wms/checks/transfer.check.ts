import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const elsewhere = '0192a1b2-0000-7000-8000-00000000beef';
const line = { stockItemId: nowhere, baseUnits: 1_000 };

/**
 * They run on any target and change nothing: each names a stock location,
 * outlet order or transfer the group does not have, so each is answered
 * before any change lands.
 */
export const transferChecks = defineChecks(feature, (check) => [
  check('an outlet order or transfer at a stock location the group does not have, or of an order or transfer it does not have, is refused', { writes: true }, async (t) => {
    t.expect(await t.run('place outlet order', { stockLocationId: nowhere, fromStockLocationId: elsewhere, lines: [line] })).toBeRefused('unknown stock location');
    t.expect(await t.run('withdraw outlet order', { outletOrderId: nowhere, reason: 'Ordered twice' })).toBeRefused('unknown outlet order');
    t.expect(await t.run('send transfer', { stockLocationId: nowhere, toStockLocationId: elsewhere, lines: [line] })).toBeRefused('unknown stock location');
    t.expect(await t.run('withdraw transfer', { transferId: nowhere, reason: 'Sent in error' })).toBeRefused('unknown transfer');
    t.expect(await t.run('receive transfer', { stockLocationId: nowhere, transferId: nowhere, lines: [{ lineNumber: 1, baseUnits: 1_000 }] })).toBeRefused('unknown stock location');
  }),
]);
