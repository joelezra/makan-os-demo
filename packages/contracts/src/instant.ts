import { civilFromDays, daysFromCivil } from './client.ts';
import { Instant } from './ids.ts';

export { addDaysToDate } from './client.ts';

/**
 * Time arithmetic over RFC 3339 instants, pure. Domain code never reads a
 * clock: `now` arrives on the issued command (`issuedAt`), and these compare
 * or shift the strings it already holds. No `Date`, which the boundary lint
 * bans in domain and contracts, so the calendar math is done here on integers.
 */

const RFC_3339 = /^(\d{4})-(\d{2})-(\d{2})(T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))$/i;
const TIME = /^T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(?:Z|([+-])(\d{2}):(\d{2}))$/i;
const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;

/** Minutes from `from` to `to`; negative when `to` is earlier. Fractional below a minute. */
export function minutesBetween(from: Instant, to: Instant): number {
  return (epochMillis(to) - epochMillis(from)) / MS_PER_MINUTE;
}

/** `seconds` later (earlier when negative), written at the instant's own UTC offset (`Z` reads `+00:00`), to the millisecond. */
export function addSeconds(from: Instant, seconds: number): Instant {
  const { time } = split(from);
  const t = TIME.exec(time);
  if (!t) throw new Error(`not an instant: ${from}`);
  const [, , , , , sign, offH, offM] = t;
  const offsetMinutes = sign === undefined ? 0 : (sign === '-' ? -1 : 1) * (Number(offH) * 60 + Number(offM));
  const localMillis = epochMillis(from) + Math.round(seconds * 1000) + offsetMinutes * MS_PER_MINUTE;
  const days = Math.floor(localMillis / MS_PER_DAY);
  const local = civilFromDays(days);
  const inDay = localMillis - days * MS_PER_DAY;
  const hh = Math.floor(inDay / 3_600_000);
  const mm = Math.floor((inDay % 3_600_000) / MS_PER_MINUTE);
  const ss = Math.floor((inDay % MS_PER_MINUTE) / 1000);
  const ms = inDay % 1000;
  return Instant.parse(`${pad(local.year, 4)}-${pad(local.month, 2)}-${pad(local.day, 2)}T${pad(hh, 2)}:${pad(mm, 2)}:${pad(ss, 2)}.${pad(ms, 3)}${offsetText(offsetMinutes)}`);
}

/** The same wall time and offset `days` calendar days later (earlier when negative). */
export function addDays(from: Instant, days: number): Instant {
  const { year, month, day, time } = split(from);
  const shifted = civilFromDays(daysFromCivil(year, month, day) + days);
  return Instant.parse(`${pad(shifted.year, 4)}-${pad(shifted.month, 2)}-${pad(shifted.day, 2)}${time}`);
}

/**
 * The calendar date (`YYYY-MM-DD`) of `instant` at a fixed UTC offset in
 * minutes, whatever offset the instant itself is written in. A report that
 * counts by date reads the date where the group trades (Malaysia: +480).
 */
export function calendarDateAt(instant: Instant, utcOffsetMinutes: number): string {
  const local = civilFromDays(Math.floor((epochMillis(instant) + utcOffsetMinutes * MS_PER_MINUTE) / MS_PER_DAY));
  return `${pad(local.year, 4)}-${pad(local.month, 2)}-${pad(local.day, 2)}`;
}

export function businessDayAt(instant: Instant, place: { readonly utcOffsetMinutes: number; readonly timezone: string; readonly reportingHour: number }): { date: string; timezone: string; reportingHour: number } {
  return { date: calendarDateAt(instant, place.utcOffsetMinutes - place.reportingHour * 60), timezone: place.timezone, reportingHour: place.reportingHour };
}

export interface WallClock {
  readonly date: string;
  readonly weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  readonly minutes: number;
}

export function wallClockAt(instant: Instant, utcOffsetMinutes: number): WallClock {
  const localMillis = epochMillis(instant) + utcOffsetMinutes * MS_PER_MINUTE;
  const days = Math.floor(localMillis / MS_PER_DAY);
  const local = civilFromDays(days);
  return {
    date: `${pad(local.year, 4)}-${pad(local.month, 2)}-${pad(local.day, 2)}`,
    weekday: ((((days + 3) % 7) + 7) % 7 + 1) as WallClock['weekday'],
    minutes: Math.floor((localMillis - days * MS_PER_DAY) / MS_PER_MINUTE),
  };
}

export function startOfDateAt(date: string, utcOffsetMinutes: number): Instant {
  return Instant.parse(`${date}T00:00:00.000${offsetText(utcOffsetMinutes)}`);
}

/** The instant a whole hour (0 to 23) starts on a calendar date, at a fixed UTC offset: `2026-11-13` at 0 and +480 reads `2026-11-13T00:00:00.000+08:00`. */
export function atHourOfDate(date: string, hour: number, utcOffsetMinutes: number): Instant {
  return Instant.parse(`${date}T${pad(hour, 2)}:00:00.000${offsetText(utcOffsetMinutes)}`);
}

export function endOfDateAt(date: string, utcOffsetMinutes: number): Instant {
  return Instant.parse(`${date}T23:59:59.999${offsetText(utcOffsetMinutes)}`);
}

/**
 * The calendar date as the instant is written (`2026-10-29T23:59:59.999+08:00`
 * reads `2026-10-29`). An instant the decider wrote at the group's offset
 * (a voucher's expiresAt) carries its local date in its text, so a projection
 * keys it without knowing the market, and a replay keys it the same forever.
 */
export function writtenDateOf(instant: Instant): string {
  const { year, month, day } = split(instant);
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/**
 * `from` moved by `ms` milliseconds (earlier when negative), written at a
 * fixed UTC offset in minutes: a park window's end, a deadline. Always three
 * fraction digits, so the text compares the same however `from` was written.
 */
export function addMilliseconds(from: Instant, ms: number, utcOffsetMinutes: number): Instant {
  const localMillis = epochMillis(from) + ms + utcOffsetMinutes * MS_PER_MINUTE;
  const days = Math.floor(localMillis / MS_PER_DAY);
  const local = civilFromDays(days);
  const inDay = localMillis - days * MS_PER_DAY;
  const time = `${pad(Math.floor(inDay / 3_600_000), 2)}:${pad(Math.floor(inDay / MS_PER_MINUTE) % 60, 2)}:${pad(Math.floor(inDay / 1000) % 60, 2)}.${pad(inDay % 1000, 3)}`;
  return Instant.parse(`${pad(local.year, 4)}-${pad(local.month, 2)}-${pad(local.day, 2)}T${time}${offsetText(utcOffsetMinutes)}`);
}

export function isBefore(a: Instant, b: Instant): boolean {
  return epochMillis(a) < epochMillis(b);
}

function offsetText(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${pad(Math.floor(abs / 60), 2)}:${pad(abs % 60, 2)}`;
}

function epochMillis(instant: Instant): number {
  const { year, month, day, time } = split(instant);
  const t = TIME.exec(time);
  if (!t) throw new Error(`not an instant: ${instant}`);
  const [, hh, mm, ss, fraction, sign, offH, offM] = t;
  // `sign` is absent for `Z`, so the offset is zero.
  const offsetMinutes = sign === undefined ? 0 : (sign === '-' ? -1 : 1) * (Number(offH) * 60 + Number(offM));
  const millis = fraction === undefined ? 0 : Math.round(Number(`0${fraction}`) * 1000);
  return daysFromCivil(year, month, day) * MS_PER_DAY + ((Number(hh) * 60 + Number(mm) - offsetMinutes) * 60 + Number(ss)) * 1000 + millis;
}

function split(instant: string): { year: number; month: number; day: number; time: string } {
  const m = RFC_3339.exec(instant);
  if (!m) throw new Error(`not an instant: ${instant}`);
  const [, year, month, day, time = ''] = m;
  return { year: Number(year), month: Number(month), day: Number(day), time };
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}
