import type { StationId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const kiosk = { kind: 'device', stationId: 'u1' as StationId } as const;

/**
 * They run on any target, so they touch no real outlet: every command is
 * refused for an outlet the group does not have, and the pool shows. The
 * recipes prove making and deleting on an outlet of their own.
 */
export const poolChecks = defineChecks(feature, (check) => [
  check('making or deleting at an outlet the group does not have is refused, and the pools show', { writes: true }, async (t) => {
    const unknown = { outcome: 'refused', refusal: 'unknown outlet' };
    t.expect(await t.run('make tokens', { outletId: nowhere, kind: 'clip', count: 1 })).toMatchObject(unknown);
    t.expect(await t.run('delete token', { outletId: nowhere, kind: 'buzzer', number: 1 })).toMatchObject(unknown);
    t.expect(Array.isArray(await t.show('token-pool'))).toBe(true);
    t.expect(Array.isArray(await t.show('sticker-prints'))).toBe(true);
  }),
  check('a kiosk is not allowed to make, delete or print buzzers and clips', { writes: true }, async (t) => {
    t.expect((await t.run('make tokens', { outletId: nowhere, kind: 'clip', count: 1 }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('delete token', { outletId: nowhere, kind: 'buzzer', number: 1 }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('print stickers', { outletId: nowhere, kind: 'buzzer', numbers: ['1-3'], sideMm: 40, output: 'sheet' }, kiosk)).outcome).toBe('not allowed');
  }),
]);
