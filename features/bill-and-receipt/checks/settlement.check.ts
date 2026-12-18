import type { StaffId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const runtime = { kind: 'system', process: 'tender runtime' } as const;
const manager = { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2' as StaffId, role: 'owner' } as const;
const closed = { outcome: 'closed' as const, terminalId: null, merchantId: null, batch: '000001' };

/** The settlement is the kiosk's own, with its terminal: the cloud refuses it as decided at the station, and nobody types one. */
export const settlementChecks = defineChecks(feature, (check) => [
  check('a settlement sent to the cloud is refused there, a manager cannot send or answer one, and the settlements show', { writes: true }, async (t) => {
    const decidedAtTheStation = { outcome: 'refused', refusal: 'decided at the station' };
    t.expect(await t.run('send settlement', { businessDay: '2026-11-18' }, runtime)).toEqual(decidedAtTheStation);
    t.expect(await t.run('record settlement answer', { businessDay: '2026-11-18', answer: closed }, runtime)).toEqual(decidedAtTheStation);
    t.expect((await t.run('send settlement', { businessDay: '2026-11-18' }, manager)).outcome).toBe('not allowed');
    t.expect((await t.run('record settlement answer', { businessDay: '2026-11-18', answer: closed }, manager)).outcome).toBe('not allowed');
    t.expect(Array.isArray(await t.show('settlements'))).toBe(true);
  }),
]);
