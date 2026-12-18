import { addDaysToDate, addMilliseconds, atHourOfDate, calendarDateAt, isBefore, minutesBetween, type Instant } from '@makan/contracts';

/**
 * When a business day is sent, and what each send carries (pure; the daily
 * decider reads these). A business day labelled D ends at the reporting hour
 * of D + 1; it is first sent at the landlord's send time after it ends, and
 * every daily send after carries it again while it is inside the window, so
 * a missed day catches up by itself. A revision rises only when what we would
 * send changed, never on a plain resend.
 */

/** Where an outlet trades: its offset from UTC (no daylight saving in any market) and the hour its business day closes. */
export interface Place {
  readonly utcOffsetMinutes: number;
  readonly reportingHour: number;
}

/** A landlord's timing terms. */
export interface Timing {
  /** `HH:MM`, outlet time. */
  readonly sendAt: string;
  readonly deadline: { readonly hoursAfterDayEnds: number };
  readonly windowDays: number;
  readonly correctionDays: number;
}

const MINUTE_MS = 60_000;

/** `HH:MM` on a calendar date, at the outlet's offset. */
function atTime(date: string, time: string, place: Place): Instant {
  const [hours, minutes] = time.split(':').map(Number);
  return addMilliseconds(atHourOfDate(date, hours ?? 0, place.utcOffsetMinutes), (minutes ?? 0) * MINUTE_MS, place.utcOffsetMinutes);
}

/** The instant business day `day` ends: its reporting hour on the next calendar day. */
export function dayEndsAt(day: string, place: Place): Instant {
  return atHourOfDate(addDaysToDate(day, 1), place.reportingHour, place.utcOffsetMinutes);
}

/** The first send time at or after the day ends: when the day is first due. */
export function firstSendAt(day: string, place: Place, sendAt: string): Instant {
  const ends = dayEndsAt(day, place);
  const sameDate = atTime(addDaysToDate(day, 1), sendAt, place);
  return isBefore(sameDate, ends) ? atTime(addDaysToDate(day, 2), sendAt, place) : sameDate;
}

/** The landlord's cut-off for the day, counted from the day's end (fnb-pos mvp landlord feed rule 4). */
export function deadlineOf(day: string, place: Place, deadline: Timing['deadline']): Instant {
  return addMilliseconds(dayEndsAt(day, place), deadline.hoursAfterDayEnds * 60 * MINUTE_MS, place.utcOffsetMinutes);
}

/** The newest business day whose first send time has passed at `now`, or null when none from `fromDay` on has. */
export function newestDueDay(now: Instant, place: Place, sendAt: string, fromDay: string): string | null {
  // A day's first send falls within two calendar days after its label, so the newest due day is one of the three before today.
  const today = calendarDateAt(now, place.utcOffsetMinutes);
  const day = [1, 2, 3].map((back) => addDaysToDate(today, -back)).find((candidate) => !isBefore(now, firstSendAt(candidate, place, sendAt)));
  return day === undefined || day < fromDay ? null : day;
}

/**
 * The business days a send on `newest` carries: the last `windowDays` up to
 * `newest`, none before the feed's first day nor after its last.
 */
export function windowOf(newest: string, timing: Pick<Timing, 'windowDays'>, feed: { readonly fromDay: string; readonly lastDay: string | null }): readonly string[] {
  const days: string[] = [];
  for (let back = timing.windowDays - 1; back >= 0; back -= 1) {
    const day = addDaysToDate(newest, -back);
    if (day < feed.fromDay || (feed.lastDay !== null && day > feed.lastDay)) continue;
    days.push(day);
  }
  return days;
}

/** Whether a day older than the window may still be revised at `newest`: inside the landlord's correction days. */
export function insideCorrection(day: string, newest: string, timing: Pick<Timing, 'correctionDays'>): boolean {
  return day >= addDaysToDate(newest, -(timing.correctionDays - 1)) && day <= newest;
}

/** What a day's submission was last sent as. */
export interface SentRevision {
  readonly revision: number;
  readonly figuresHash: string;
  readonly provisional: boolean;
}

/** The revision a day goes out as: 1 the first time, one more when its figures or its provisional mark changed, the same on a plain resend. */
export function revisionOf(last: SentRevision | undefined, now: { readonly figuresHash: string; readonly provisional: boolean }): number {
  if (last === undefined) return 1;
  return last.figuresHash === now.figuresHash && last.provisional === now.provisional ? last.revision : last.revision + 1;
}

/** Minutes after a failed send that the next try waits: 5, 15, 30, 60, then hourly. */
const LADDER_MINUTES = [5, 15, 30, 60] as const;

/** When a send that was not accepted is tried again, or null when that is past the day's deadline. `attempt` counts the tries made, from 1. */
export function retryAt(sentAt: Instant, attempt: number, deadline: Instant): Instant | null {
  const wait = LADDER_MINUTES[Math.min(attempt, LADDER_MINUTES.length) - 1] ?? 60;
  const next = addMilliseconds(sentAt, wait * MINUTE_MS, 0);
  return isBefore(deadline, next) ? null : next;
}

/** Whole minutes `now` is past `deadline` (0 when not yet past): a day past its deadline unaccepted reads overdue. */
export function minutesOverdue(now: Instant, deadline: Instant): number {
  return Math.max(0, Math.floor(minutesBetween(deadline, now)));
}
