import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { feature } from '../index.ts';
import * as records from '../records.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const outletId = '0192a1b2-0000-7000-8000-0000000000b1';
const aina = '0192a1b2-0000-7000-8000-0000000000c1';
const ben = '0192a1b2-0000-7000-8000-0000000000c2';
const cara = '0192a1b2-0000-7000-8000-0000000000c3';
const dutyId = '0192a1b2-0000-7000-8000-0000000000d1';
const offerId = '0192a1b2-0000-7000-8000-0000000000f1';
const at = '2026-12-14T09:00:00+08:00';
const manager = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at };
const crew = (crewMemberId: string) => ({ actor: { kind: 'crew', crewMemberId }, at });

const duty = { dutyId, outletId, crewMemberId: aina, businessDate: '2026-12-15', startsAt: '10:00', endsAt: '18:00', roleLabel: null };
const offer = { offerId, dutyId, outletId, fromCrewMemberId: aina, toCrewMemberId: ben };
const offered = [
  { kind: 'duty added', payload: duty },
  { kind: 'duty published', payload: { ...duty, uncovered: false } },
  { kind: 'duty offered', payload: offer },
];
const movedWithoutLapse = { kind: 'duty changed', payload: { ...duty, crewMemberId: cara, published: true } };
const uncoveredWithoutLapse = { kind: 'duty uncovered', payload: { dutyId, outletId, crewMemberId: aina, published: true, leaveId: null } };

describe('a duty swap re-checks the duty it moves', () => {
  it('lets the colleague take an offer of a duty still as offered', () => {
    expect(given(feature, groupId).events(offered).when({ kind: 'take duty offer', body: { offerId } }, crew(ben))).toAccept([{ kind: 'duty offer taken', payload: offer }]);
  });

  it('refuses taking an offer whose duty moved to someone else', () => {
    expect(given(feature, groupId).events([...offered, movedWithoutLapse]).when({ kind: 'take duty offer', body: { offerId } }, crew(ben))).toRefuse('offered duty changed');
  });

  it('refuses approving a taken offer whose duty was uncovered', () => {
    const taken = [...offered, { kind: 'duty offer taken', payload: offer }, uncoveredWithoutLapse];
    expect(given(feature, groupId).events(taken).when({ kind: 'approve duty swap', body: { offerId, outletId } }, manager)).toRefuse('offered duty changed');
  });

  it('refuses approving a taken offer whose duty moved to someone else', () => {
    const taken = [...offered, { kind: 'duty offer taken', payload: offer }, movedWithoutLapse];
    expect(given(feature, groupId).events(taken).when({ kind: 'approve duty swap', body: { offerId, outletId } }, manager)).toRefuse('offered duty changed');
  });
});

describe('an attendance correction keeps its explanation out of the log', () => {
  const attendanceId = '0192a1b2-0000-7000-8000-0000000000a1';
  const first = '0192a1b2-0000-7000-8000-0000000000e1';
  const second = '0192a1b2-0000-7000-8000-0000000000e2';
  const settings = { kind: 'roster settings set', payload: { graceMinutes: 5, roleLabels: [], leaveKinds: ['annual'], mostLeaveDays: 31, correctionReasons: ['phone problem', 'other'] } };
  const shift = [settings, { kind: 'clocked in', payload: { attendanceId, crewMemberId: aina, outletId, dutyId: null, lateMinutes: 0, place: 'here' } }];
  const times = { clockedInAt: '2026-12-14T10:00:00+08:00', clockedOutAt: null };
  const correct = (reasonCode: string, explanation: string | null, commandId: string) => ({ kind: 'correct attendance', body: { attendanceId, outletId, ...times, reasonCode, explanation }, commandId });
  const corrected = (correctionId: string, explained: boolean) => ({ kind: 'attendance corrected', payload: { attendanceId, crewMemberId: aina, outletId, ...times, correctionId, reasonCode: 'phone problem', explained } });
  const erased = (correctionId: string) => ({ kind: 'attendance explanation erased', payload: { attendanceId, correctionId, crewMemberId: aina, outletId } });

  it('records the reason code and that an explanation was given, and writes the explanation to its record only', () => {
    const d = given(feature, groupId).events(shift).when(correct('phone problem', 'Phone flat at the door', first), manager);
    expect(d).toAccept([corrected(first, true)]);
    expect(d).toWriteRecord(records.attendanceExplanation, first, { explanation: 'Phone flat at the door' });
  });

  it('refuses a reason the group did not set', () => {
    expect(given(feature, groupId).events(shift).when(correct('flat tyre', null, first), manager)).toRefuse('unknown correction reason');
  });

  it("erases the earlier correction's explanation when the attendance is corrected again", () => {
    const d = given(feature, groupId)
      .events([...shift, corrected(first, true)])
      .when(correct('phone problem', null, second), manager);
    expect(d).toAccept([erased(first), corrected(second, false)]);
    expect(d).toEraseRecord(records.attendanceExplanation, { id: first });
  });

  it('refuses reading or erasing an explanation once it is erased', () => {
    const erasedAlready = given(feature, groupId).events([...shift, corrected(first, true), erased(first)]);
    expect(erasedAlready.when({ kind: 'reveal attendance explanation', body: { attendanceId, outletId } }, manager)).toRefuse('no attendance explanation');
    expect(erasedAlready.when({ kind: 'erase attendance explanation', body: { attendanceId, outletId } }, manager)).toRefuse('no attendance explanation');
  });
});
