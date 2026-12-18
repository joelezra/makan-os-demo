import type { StationId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const kiosk = { kind: 'device', stationId: 'u1' as StationId } as const;
const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const order = '0192a1b2-0000-7000-8000-0000000000a1';
const staffId = '0192a1b2-0000-7000-8000-0000000ca5e2';

/**
 * The manager's orders are refused for an outlet the group does not have;
 * the day steps are a station's own, so the cloud refuses them as decided at
 * the station. The recipes prove close, reopen and the auto-close on the
 * demo shop's stations.
 */
export const dayChecks = defineChecks(feature, (check) => [
  check('a close or a reopen for an outlet the group does not have is refused, and the days show', { writes: true }, async (t) => {
    t.expect(await t.run('close business day', { outletId: nowhere, businessDay: '2026-11-12', reason: 'Ran out of soup base' })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(await t.run('reopen business day', { outletId: nowhere, businessDay: '2026-11-12', reason: 'Base delivered' })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(Array.isArray(await t.show('business-day-orders'))).toBe(true);
    t.expect(Array.isArray(await t.show('business-day-reporting-hours'))).toBe(true);
  }),

  check('a day step sent to the cloud is refused there: a station keeps its own day', { writes: true }, async (t) => {
    const decidedAtTheStation = { outcome: 'refused', refusal: 'decided at the station' };
    const orderBody = { order, outletId: nowhere, kind: 'close', businessDay: '2026-11-12', manager: staffId, reason: null, orderedAt: '2026-11-12T22:00:00+08:00', orderSequence: 1, seenOn: 'cloud' } as const;
    t.expect(await t.run('open business day', { lastSequence: null }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('close at reporting hour', { businessDay: '2026-11-12' }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('apply business day order', orderBody, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('ignore business day order', { order, outletId: nowhere, orderedAt: orderBody.orderedAt, orderSequence: 1, why: 'unreadable', seenOn: 'cloud' }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(Array.isArray(await t.show('open-business-day'))).toBe(true);
    t.expect(Array.isArray(await t.show('business-day-answers'))).toBe(true);
  }),
]);
