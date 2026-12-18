import type { CrewMemberId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import type { Measure } from '../domain/values.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const nothing = '0192a1b2-0000-7000-8000-00000000d0de';
const crew = { kind: 'crew', crewMemberId: '0192a1b2-0000-7000-8000-00000000c1e0' as CrewMemberId } as const;
const settler = { kind: 'system', process: 'settle-team-results' } as const;
const rule = (name: string, measure: Measure, targetPercent: number | null) => ({ ruleId: nothing, name, measure, targetPercent, amountSen: 500, outletIds: [] });

/**
 * They run on any target, so they touch no real outlet, rule or month: every
 * command names an outlet, an attendance or a month the group does not have,
 * or settings the decider refuses, and is refused, or settles a day no duty
 * worked and adds nothing; the lists show. A crew
 * member is never admitted to a manager's incentive command. The recipes
 * prove the journeys.
 */
export const incentivesChecks = defineChecks(feature, (check) => [
  check('incentive commands on what the group does not have are refused, and the lists show', { writes: true }, async (t) => {
    const refused = (refusal: string) => ({ outcome: 'refused', refusal });
    t.expect(await t.run('set incentive rules', { rules: [rule('No bad review', 'no bad review', 90)], monthlyCapSen: 30_000, badReviewStars: 3, payoutSignOff: false })).toMatchObject(refused('target does not fit the measure'));
    t.expect(await t.run('record google review', { reviewId: nothing, outletId: nowhere, reviewedOn: '2026-12-15', stars: 5 })).toMatchObject(refused('unknown outlet'));
    t.expect(await t.run('sign off incentive month', { month: '2099-12' })).toMatchObject(refused('incentive month not closed'));
    t.expect(await t.run('close incentive month', { month: '2099-12' })).toMatchObject(refused('month not over'));
    t.expect(await t.run('settle team results', { outletId: nowhere, businessDate: '2026-12-15' }, settler)).toMatchObject({ outcome: 'accepted', events: [] });
    for (const name of ['incentive-rules', 'department-bumps', 'google-reviews', 'incentive-days', 'incentive-wallets', 'incentive-months'] as const) t.expect(Array.isArray(await t.show(name))).toBe(true);
  }),
  check("a crew member is not allowed a manager's incentive commands", { writes: true }, async (t) => {
    t.expect((await t.run('set incentive rules', { rules: [], monthlyCapSen: 30_000, badReviewStars: 3, payoutSignOff: false }, crew)).outcome).toBe('not allowed');
    t.expect((await t.run('close incentive month', { month: '2099-12' }, crew)).outcome).toBe('not allowed');
    t.expect((await t.run('score duty', { attendanceId: nothing, outletId: nowhere, dutyId: null, businessDate: '2026-12-15' }, crew)).outcome).toBe('not allowed');
  }),
]);
