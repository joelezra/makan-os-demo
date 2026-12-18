import { addDaysToDate, atHourOfDate, calendarDateAt, isBefore, type Instant } from '@makan/contracts';

/** An outlet's auto-close time as it changed: the hour given at creation first, then each edit, with when it was made. */
export type HourChanges = readonly { readonly hour: number; readonly at: Instant }[];

/**
 * The business days of an outlet whose auto-close time changed over time
 * (business-day-close.md B3). The hour given at creation is in force from the
 * first day; an edit takes effect from the business day after the one it was
 * made in. A day's window runs from the previous day's end to its own end, the
 * first instant at its hour on the calendar date after its label, so moving
 * 00:00 to 04:00 makes one 28-hour day and no label repeats or is skipped.
 */
export function outletDays(changes: HourChanges, utcOffsetMinutes: number) {
  const [first, ...edits] = changes;
  if (first === undefined) throw new Error('an outlet has an auto-close time from its creation');
  /** The first label each hour is in force for, null for the hour given at creation. */
  const inForce: { readonly from: string | null; readonly hour: number }[] = [{ from: null, hour: first.hour }];
  const hourOf = (label: string): number => {
    let hour = first.hour;
    for (const entry of inForce) if (entry.from === null || entry.from <= label) hour = entry.hour;
    return hour;
  };
  const endOf = (label: string): Instant => atHourOfDate(addDaysToDate(label, 1), hourOf(label), utcOffsetMinutes);
  /** The label whose window contains `at`: the calendar date of `at` or the day before (an hour is 0 to 23). */
  const dayAt = (at: Instant): string => {
    const date = calendarDateAt(at, utcOffsetMinutes);
    const before = addDaysToDate(date, -1);
    return isBefore(at, endOf(before)) ? before : date;
  };
  for (const edit of edits) inForce.push({ from: addDaysToDate(dayAt(edit.at), 1), hour: edit.hour });
  return { hourOf, endOf, dayAt };
}
