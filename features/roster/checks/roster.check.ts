import type { CrewMemberId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const nothing = '0192a1b2-0000-7000-8000-00000000d0de';
const crew = { kind: 'crew', crewMemberId: '0192a1b2-0000-7000-8000-00000000c1e0' as CrewMemberId } as const;
const uncoverer = { kind: 'system', process: 'uncover-ended-crew-member' } as const;
const dutyAt = { dutyId: nothing, outletId: nowhere, crewMemberId: crew.crewMemberId, businessDate: '2026-12-15', startsAt: '10:00', endsAt: '18:00', roleLabel: null };

/**
 * They run on any target, so they touch no real outlet or person: every
 * command names an outlet, a duty, an attendance, a leave request or an
 * offer the group does not have, or a crew member it has not approved or
 * ended, and is refused; the lists show. A crew member is never admitted to a
 * manager's roster command. The recipes prove the journeys.
 */
export const rosterChecks = defineChecks(feature, (check) => [
  check("roster commands on what the group does not have are refused, and the lists show", { writes: true }, async (t) => {
    const refused = (refusal: string) => ({ outcome: 'refused', refusal });
    t.expect(await t.run('set roster settings', { graceMinutes: 5, roleLabels: [], leaveKinds: ['annual', 'annual'], mostLeaveDays: 31, correctionReasons: ['other'] })).toMatchObject(refused('leave kind named twice'));
    t.expect(await t.run('set roster settings', { graceMinutes: 5, roleLabels: [], leaveKinds: ['annual'], mostLeaveDays: 31, correctionReasons: ['other', 'other'] })).toMatchObject(refused('correction reason named twice'));
    t.expect(await t.run('set clock-in place', { outletId: nowhere, point: { latitude: 3.142, longitude: 101.719 }, radiusMetres: 150 })).toMatchObject(refused('unknown outlet'));
    t.expect(await t.run('add duty', dutyAt)).toMatchObject(refused('unknown outlet'));
    t.expect(await t.run('change duty', dutyAt)).toMatchObject(refused('unknown duty'));
    t.expect(await t.run('end duty', { dutyId: nothing, outletId: nowhere })).toMatchObject(refused('unknown duty'));
    t.expect(await t.run('publish roster', { outletId: nowhere, firstDate: '2026-12-15', lastDate: '2026-12-21' })).toMatchObject(refused('no draft duties'));
    t.expect(await t.run('clock in', { attendanceId: nothing, outletId: nowhere, dutyId: null, reading: null }, crew)).toMatchObject(refused('crew member not admitted'));
    t.expect(await t.run('clock out', { attendanceId: nothing, outletId: nowhere, reading: null }, crew)).toMatchObject(refused('unknown attendance'));
    t.expect(await t.run('correct attendance', { attendanceId: nothing, outletId: nowhere, clockedInAt: '2026-12-15T10:00:00+08:00', clockedOutAt: null, reasonCode: 'other', explanation: null })).toMatchObject(refused('unknown attendance'));
    for (const kind of ['reveal attendance explanation', 'erase attendance explanation'] as const) t.expect(await t.run(kind, { attendanceId: nothing, outletId: nowhere })).toMatchObject(refused('unknown attendance'));
    t.expect(await t.run('ask for leave', { leaveId: nothing, outletId: nowhere, firstDate: '2026-12-20', lastDate: '2026-12-21', kind: 'annual', note: null }, crew)).toMatchObject(refused('crew member not admitted'));
    t.expect(await t.run('grant leave', { leaveId: nothing, outletId: nowhere })).toMatchObject(refused('unknown leave'));
    t.expect(await t.run('decline leave', { leaveId: nothing, outletId: nowhere })).toMatchObject(refused('unknown leave'));
    for (const kind of ['reveal leave reason', 'erase leave reason'] as const) t.expect(await t.run(kind, { leaveId: nothing, outletId: nowhere })).toMatchObject(refused('unknown leave'));
    t.expect(await t.run('uncover ended crew member', { crewMemberId: crew.crewMemberId, outletId: nowhere }, uncoverer)).toMatchObject(refused('unknown crew member'));
    t.expect(await t.run('offer duty', { offerId: nothing, dutyId: nothing, toCrewMemberId: crew.crewMemberId }, crew)).toMatchObject(refused('unknown duty'));
    for (const kind of ['take duty offer', 'decline duty offer', 'withdraw duty offer'] as const) t.expect(await t.run(kind, { offerId: nothing }, crew)).toMatchObject(refused('unknown duty offer'));
    for (const kind of ['approve duty swap', 'decline duty swap'] as const) t.expect(await t.run(kind, { offerId: nothing, outletId: nowhere })).toMatchObject(refused('unknown duty offer'));
    for (const name of ['roster-settings', 'clock-in-places', 'duties', 'crew-duties', 'roster-drafts', 'attendance', 'crew-on-duty', 'leave-requests', 'duty-offers', 'duty-offers-received', 'offered-duties', 'open-rosters'] as const) t.expect(Array.isArray(await t.show(name))).toBe(true);
  }),
  check("a crew member is not allowed a manager's roster commands", { writes: true }, async (t) => {
    t.expect((await t.run('add duty', dutyAt, crew)).outcome).toBe('not allowed');
    t.expect((await t.run('publish roster', { outletId: nowhere, firstDate: '2026-12-15', lastDate: '2026-12-21' }, crew)).outcome).toBe('not allowed');
    t.expect((await t.run('grant leave', { leaveId: nothing, outletId: nowhere }, crew)).outcome).toBe('not allowed');
    t.expect((await t.run('reveal leave reason', { leaveId: nothing, outletId: nowhere }, crew)).outcome).toBe('not allowed');
    t.expect((await t.run('reveal attendance explanation', { attendanceId: nothing, outletId: nowhere }, crew)).outcome).toBe('not allowed');
    t.expect((await t.run('uncover ended crew member', { crewMemberId: crew.crewMemberId, outletId: nowhere }, crew)).outcome).toBe('not allowed');
    t.expect((await t.run('approve duty swap', { offerId: nothing, outletId: nowhere }, crew)).outcome).toBe('not allowed');
  }),
]);
