import type { StationId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const kiosk = { kind: 'device', stationId: 'u1' as StationId } as const;
const bill = '0192a1b2-0000-7000-8000-00000000b001';
const receiptNumber = 'U1-20261119-0001';

/**
 * The receipt is printed and recorded at the kiosk that issued the bill: the
 * cloud refuses every receipt command as decided at the station. Only the
 * kiosk's receipt effect records a print; a person can only ask for a copy.
 * The staff here is the target's default actor, the group's owner, who is on
 * the staff list, so the gate admits them and the cloud's own answer shows.
 */
export const receiptChecks = defineChecks(feature, (check) => [
  check('a receipt command sent to the cloud is refused there: only the kiosk that issued the bill prints and records its receipt', { writes: true }, async (t) => {
    const decidedAtTheStation = { outcome: 'refused', refusal: 'decided at the station' };
    t.expect(await t.run('record receipt printed', { billId: bill, receiptNumber, copy: false, paperLow: false }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('record receipt not printed', { billId: bill, receiptNumber, copy: false, why: 'paper out' }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('reprint receipt', { billId: bill })).toEqual(decidedAtTheStation);
    t.expect(Array.isArray(await t.show('issued-receipts'))).toBe(true);
  }),

  check("only staff set when an outlet's kiosks print receipts: the kiosk may not, an outlet the group does not have is refused, and the setting shows", { writes: true }, async (t) => {
    const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
    t.expect((await t.run('set receipt printing', { outletId: nowhere, printing: 'when staff ask' }, kiosk)).outcome).toBe('not allowed');
    t.expect(await t.run('set receipt printing', { outletId: nowhere, printing: 'when staff ask' })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(Array.isArray(await t.show('receipt-printing'))).toBe(true);
  }),

  check('nobody records a print by hand: a staff member cannot mark a receipt printed or not printed', { writes: true }, async (t) => {
    t.expect((await t.run('record receipt printed', { billId: bill, receiptNumber, copy: false, paperLow: false })).outcome).toBe('not allowed');
    t.expect((await t.run('record receipt not printed', { billId: bill, receiptNumber, copy: false, why: 'gave up' })).outcome).toBe('not allowed');
  }),
]);
