import { describe, expect, it } from 'vitest';
import { Instant } from '@makan/contracts';
import { dayEndsAt, deadlineOf, firstSendAt, insideCorrection, minutesOverdue, newestDueDay, retryAt, revisionOf, windowOf } from '../due.ts';

const KL = 480;
const at = (text: string) => Instant.parse(text);
const midnight = { utcOffsetMinutes: KL, reportingHour: 0 };
const fourAm = { utcOffsetMinutes: KL, reportingHour: 4 };
const TRX = { sendAt: '01:00', deadline: { hoursAfterDayEnds: 24 }, windowDays: 7, correctionDays: 30 };

describe('when a business day is due', () => {
  it('ends at its reporting hour the next calendar day, and is first sent at the send time after', () => {
    expect(dayEndsAt('2026-12-02', midnight)).toBe('2026-12-03T00:00:00.000+08:00');
    expect(firstSendAt('2026-12-02', midnight, '01:00')).toBe('2026-12-03T01:00:00.000+08:00');
    // A day that closes at 04:00 has passed 01:00 that morning: it goes the next.
    expect(firstSendAt('2026-12-02', fourAm, '01:00')).toBe('2026-12-04T01:00:00.000+08:00');
    expect(firstSendAt('2026-12-02', fourAm, '05:30')).toBe('2026-12-03T05:30:00.000+08:00');
  });

  it('the newest day due is the one whose send time has passed, never before the feed began', () => {
    expect(newestDueDay(at('2026-12-03T00:59:00+08:00'), midnight, '01:00', '2026-11-01')).toBe('2026-12-01');
    expect(newestDueDay(at('2026-12-03T01:00:00+08:00'), midnight, '01:00', '2026-11-01')).toBe('2026-12-02');
    expect(newestDueDay(at('2026-12-03T01:00:00+08:00'), midnight, '01:00', '2026-12-03')).toBeNull();
    expect(newestDueDay(at('2026-12-03T17:00:00Z'), midnight, '01:00', '2026-11-01')).toBe('2026-12-03');
  });

  it("the landlord's deadline counts from the day's end: 24 hours after it unless the landlord says otherwise", () => {
    expect(deadlineOf('2026-12-02', midnight, TRX.deadline)).toBe('2026-12-04T00:00:00.000+08:00');
  });

  it("fnb-pos rule 4's own case: reporting hour 03:00 and send time 01:00, the first post goes at 01:00 the following night, two hours before the deadline", () => {
    const threeAm = { utcOffsetMinutes: KL, reportingHour: 3 };
    expect(dayEndsAt('2026-12-02', threeAm)).toBe('2026-12-03T03:00:00.000+08:00');
    expect(firstSendAt('2026-12-02', threeAm, '01:00')).toBe('2026-12-04T01:00:00.000+08:00');
    expect(deadlineOf('2026-12-02', threeAm, TRX.deadline)).toBe('2026-12-04T03:00:00.000+08:00');
  });
});

describe('what a send carries', () => {
  it('the last window days up to the newest, none before the feed began nor after it ended', () => {
    expect(windowOf('2026-12-02', TRX, { fromDay: '2026-11-01', lastDay: null })).toEqual(['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
    expect(windowOf('2026-12-02', TRX, { fromDay: '2026-12-01', lastDay: null })).toEqual(['2026-12-01', '2026-12-02']);
    expect(windowOf('2026-12-02', TRX, { fromDay: '2026-11-01', lastDay: '2026-11-28' })).toEqual(['2026-11-26', '2026-11-27', '2026-11-28']);
  });

  it('an older day only while inside the correction days', () => {
    expect(insideCorrection('2026-11-03', '2026-12-02', TRX)).toBe(true);
    expect(insideCorrection('2026-11-02', '2026-12-02', TRX)).toBe(false);
  });

  it('a revision rises only when the figures or the provisional mark changed, never on a plain resend', () => {
    expect(revisionOf(undefined, { figuresHash: 'a', provisional: true })).toBe(1);
    expect(revisionOf({ revision: 1, figuresHash: 'a', provisional: true }, { figuresHash: 'a', provisional: true })).toBe(1);
    expect(revisionOf({ revision: 1, figuresHash: 'a', provisional: true }, { figuresHash: 'b', provisional: true })).toBe(2);
    expect(revisionOf({ revision: 2, figuresHash: 'b', provisional: true }, { figuresHash: 'b', provisional: false })).toBe(3);
  });
});

describe('retries', () => {
  const sent = at('2026-12-03T01:00:00.000+08:00');
  const deadline = at('2026-12-03T23:59:00.000+08:00');
  it('wait 5, 15, 30, 60 minutes, then hourly, until the deadline', () => {
    expect([1, 2, 3, 4, 5, 9].map((attempt) => retryAt(sent, attempt, deadline))).toEqual([
      '2026-12-02T17:05:00.000+00:00',
      '2026-12-02T17:15:00.000+00:00',
      '2026-12-02T17:30:00.000+00:00',
      '2026-12-02T18:00:00.000+00:00',
      '2026-12-02T18:00:00.000+00:00',
      '2026-12-02T18:00:00.000+00:00',
    ]);
    expect(retryAt(at('2026-12-03T23:30:00.000+08:00'), 4, deadline)).toBeNull();
  });

  it('a day past its deadline reads overdue by the minutes past it', () => {
    expect(minutesOverdue(at('2026-12-04T00:29:00+08:00'), deadline)).toBe(30);
    expect(minutesOverdue(at('2026-12-03T22:00:00+08:00'), deadline)).toBe(0);
  });
});
