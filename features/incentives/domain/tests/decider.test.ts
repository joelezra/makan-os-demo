import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { feature as organisation } from '../../../organisation/domain/index.ts';
import { AttendanceCorrected, ClockedIn, ClockedOut, feature as roster } from '../../../roster/domain/index.ts';
import { feature } from '../index.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const outletId = '0192a1b2-0000-7000-8000-0000000000b1';
const crewMemberId = '0192a1b2-0000-7000-8000-0000000000c1';
const attendanceId = '0192a1b2-0000-7000-8000-0000000000d1';
const ruleId = '0192a1b2-0000-7000-8000-0000000000e1';
const system = (process: string) => ({ actor: { kind: 'system', process }, at: '2026-12-15T23:30:00+08:00' });

const noBadReview = { ruleId, name: 'No bad review', measure: 'no bad review', targetPercent: null, amountSen: 100, outletIds: [] };
const rulesSet = { kind: 'incentive rules set', payload: { rules: [noBadReview], monthlyCapSen: 300, badReviewStars: 3, payoutSignOff: false, from: '2026-12-01' } };

const dutyScored = (earnedSen: number, extra: { correctedAt?: string | null; replacesSen?: number } = {}) => ({
  kind: 'duty scored',
  payload: { attendanceId, crewMemberId, outletId, businessDate: '2026-12-14', month: '2026-12', results: [], earnedSen, correctedAt: extra.correctedAt ?? null, replacesSen: extra.replacesSen ?? 0 },
});

const settle = { kind: 'settle team results', body: { outletId, businessDate: '2026-12-15' } };
const teamResult = (earnedSen: number, badReviews: number) => ({
  kind: 'team results scored',
  payload: { crewMemberId, outletId, businessDate: '2026-12-14', month: '2026-12', results: [{ ruleId, name: 'No bad review', measure: 'no bad review', ratePercent: null, badReviews, met: badReviews === 0, earnedSen }], earnedSen },
});

describe('incentive payout and the monthly cap', () => {
  it('pays a met team rule up to what is left under the cap', () => {
    const d = given(feature, groupId).events([rulesSet, dutyScored(250)]).when(settle, system('settle-team-results'));
    expect(d).toAccept([teamResult(50, 0)]);
  });

  it('pays the whole amount when the cap has room', () => {
    const d = given(feature, groupId).events([rulesSet, dutyScored(100)]).when(settle, system('settle-team-results'));
    expect(d).toAccept([teamResult(100, 0)]);
  });

  it('pays nothing once the cap is reached', () => {
    const d = given(feature, groupId).events([rulesSet, dutyScored(300)]).when(settle, system('settle-team-results'));
    expect(d).toAccept([teamResult(0, 0)]);
  });

  it('counts a review below the bad-review stars as missed', () => {
    const review = { kind: 'google review recorded', payload: { reviewId: '0192a1b2-0000-7000-8000-0000000000f1', outletId, reviewedOn: '2026-12-14', stars: 2 } };
    const d = given(feature, groupId).events([rulesSet, dutyScored(0), review]).when(settle, system('settle-team-results'));
    expect(d).toAccept([teamResult(0, 1)]);
  });

  it('settles a team rule once', () => {
    const d = given(feature, groupId).events([rulesSet, dutyScored(0), teamResult(100, 0)]).when(settle, system('settle-team-results'));
    expect(d).toAccept([]);
  });

  it('counts a rescored duty at its new amount, not both', () => {
    const d = given(feature, groupId)
      .events([rulesSet, dutyScored(250), dutyScored(0, { correctedAt: '2026-12-14T18:00:00+08:00', replacesSen: 250 })])
      .when(settle, system('settle-team-results'));
    expect(d).toAccept([teamResult(100, 0)]);
  });
});

describe('scoring a duty again after a correction', () => {
  const scoreDuty = { kind: 'score duty', body: { attendanceId, outletId, dutyId: null, businessDate: '2026-12-14' } };
  const shift = [
    { kind: ClockedIn.kind, payload: { attendanceId, crewMemberId, outletId, dutyId: null, lateMinutes: 0, place: 'here' }, at: '2026-12-14T09:00:00+08:00' },
    { kind: ClockedOut.kind, payload: { attendanceId, crewMemberId, outletId, place: 'here' }, at: '2026-12-14T17:00:00+08:00' },
  ];
  const corrected = { kind: AttendanceCorrected.kind, payload: { attendanceId, crewMemberId, outletId, clockedInAt: '2026-12-14T01:00:00.000Z', clockedOutAt: '2026-12-14T08:00:00.000Z', correctionId: '0192a1b2-0000-7000-8000-0000000000e1', reasonCode: 'forgot to clock out', explained: false }, at: '2026-12-14T18:00:00+08:00' };
  const run = system('score-duty');

  it('scores a closed shift once', () => {
    const d = given(feature, groupId, roster, organisation)
      .events([...shift, dutyScored(0)])
      .when(scoreDuty, run);
    expect(d).toRefuse('duty already scored');
  });

  it('scores it again after a correction, replacing what the earlier score paid', () => {
    const d = given(feature, groupId, roster, organisation)
      .events([rulesSet, ...shift, dutyScored(250), corrected])
      .when(scoreDuty, run);
    expect(d).toAccept([dutyScored(0, { correctedAt: '2026-12-14T18:00:00+08:00', replacesSen: 250 })]);
  });

  it('does not score the same correction twice', () => {
    const d = given(feature, groupId, roster, organisation)
      .events([rulesSet, ...shift, dutyScored(250), corrected, dutyScored(0, { correctedAt: '2026-12-14T18:00:00+08:00', replacesSen: 250 })])
      .when(scoreDuty, run);
    expect(d).toRefuse('duty already scored');
  });

  it('leaves the score as it is once the month has closed', () => {
    const closed = { kind: 'incentive month closed', payload: { month: '2026-12', totals: [{ crewMemberId, earnedSen: 250 }], awaitingSignOff: false } };
    const d = given(feature, groupId, roster, organisation)
      .events([rulesSet, ...shift, dutyScored(250), closed, corrected])
      .when(scoreDuty, run);
    expect(d).toRefuse('incentive month closed');
  });
});

