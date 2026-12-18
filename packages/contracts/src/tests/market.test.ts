import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MARKET,
  MARKETS,
  MARKET_CODES,
  MarketCode,
  WESTMOST_UTC_OFFSET_MINUTES,
  addDaysToDate,
  addMilliseconds,
  calendarDateAt,
  endOfDateAt,
  marketAt,
  marketOf,
  marketOfTimezone,
  startOfDateAt,
  wallClockAt,
  writtenDateOf,
  type Instant,
  type MarketFacts,
} from '../index.ts';
import * as client from '../client.ts';

const i = (s: string) => s as Instant;

/**
 * A market at +420 (Asia/Jakarta), added to the table only here. MY and SG
 * are both +480, so no recipe can show a date moving with the offset; this row can.
 */
const JAKARTA: MarketFacts = { ...MARKETS.MY, name: 'Test +420', utcOffsetMinutes: 420, timezone: 'Asia/Jakarta' };

describe('the market table', () => {
  it('a group that never set a market reads as Malaysia, in marketOf alone', () => {
    expect(DEFAULT_MARKET).toBe('MY');
    expect(marketOf(undefined)).toBe(MARKETS.MY);
    expect(marketOf('SG')).toBe(MARKETS.SG);
  });

  it('every row is keyed by its own code, and the zod enum is the same union', () => {
    for (const code of MARKET_CODES) expect(MARKETS[code].market).toBe(code);
    expect(MarketCode.options).toEqual([...MARKET_CODES]);
    expect(MarketCode.safeParse('ID').success).toBe(false);
  });

  it("an outlet's market is the one it named, else its group's, else Malaysia", () => {
    expect(marketAt({ market: 'SG' }, 'MY')).toBe(MARKETS.SG);
    expect(marketAt({}, 'SG')).toBe(MARKETS.SG);
    expect(marketAt(undefined, 'SG')).toBe(MARKETS.SG);
    expect(marketAt({}, undefined)).toBe(MARKETS.MY);
  });

  it('marketOfTimezone round-trips every row; a zone no row names reads as the default', () => {
    for (const code of MARKET_CODES) expect(marketOfTimezone(MARKETS[code].timezone)).toBe(MARKETS[code]);
    expect(marketOfTimezone('Asia/Kuala_Lumpur').market).toBe('MY');
    expect(marketOfTimezone('Europe/London')).toBe(MARKETS.MY);
  });

  it('the westmost offset is the smallest offset of any row', () => {
    expect(WESTMOST_UTC_OFFSET_MINUTES).toBe(Math.min(...MARKET_CODES.map((code) => MARKETS[code].utcOffsetMinutes)));
    expect(WESTMOST_UTC_OFFSET_MINUTES).toBe(480);
  });

  it('Malaysia keeps the facts the pages spelled before the table', () => {
    expect(MARKETS.MY).toMatchObject({ utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', locale: 'en-MY', currency: { code: 'MYR', symbol: 'RM', minorUnits: 2 } });
    expect(MARKETS.MY.phone.example).toBe('012-345 6789');
    expect(MARKETS.MY.phone.abroadExample).toBe('+65 9123 4567');
  });

  it('the browser entry carries the same table', () => {
    expect(client.MARKETS).toBe(MARKETS);
    expect(client.marketOf(undefined)).toBe(MARKETS.MY);
  });
});

describe('addMilliseconds', () => {
  it('shifts an instant by a duration and writes it at the given offset, across midnight', () => {
    expect(addMilliseconds(i('2026-11-18T12:05:00+08:00'), 600_000, 480)).toBe('2026-11-18T12:15:00.000+08:00');
    expect(addMilliseconds(i('2026-11-18T23:55:00+08:00'), 600_000, 480)).toBe('2026-11-19T00:05:00.000+08:00');
    expect(addMilliseconds(i('2026-11-18T04:05:00Z'), 1_500, 480)).toBe('2026-11-18T12:05:01.500+08:00');
  });
});

describe('writtenDateOf', () => {
  it('reads the date as the instant is written, not at any offset', () => {
    expect(writtenDateOf(i('2026-10-29T23:59:59.999+08:00'))).toBe('2026-10-29');
    expect(writtenDateOf(i('2026-10-29T23:59:59.999+07:00'))).toBe('2026-10-29');
    expect(writtenDateOf(i('2026-10-29T16:00:00Z'))).toBe('2026-10-29');
    expect(calendarDateAt(i('2026-10-29T16:00:00Z'), 480)).toBe('2026-10-30');
  });

  it('round-trips the end of a date written at any market offset', () => {
    for (const facts of [MARKETS.MY, MARKETS.SG, JAKARTA]) {
      expect(writtenDateOf(endOfDateAt('2026-10-29', facts.utcOffsetMinutes))).toBe('2026-10-29');
    }
  });

  it('refuses a string that is not an instant', () => {
    expect(() => writtenDateOf(i('2026-10-29'))).toThrow(/not an instant/);
  });
});

describe('dates move with the offset (the +420 test row)', () => {
  // 16:30 UTC is 00:30 on the 20th at +480 and 23:30 on the 19th at +420.
  const at = i('2026-10-19T16:30:00Z');

  it('the local date and wall clock differ from Malaysia by the offset gap', () => {
    expect(wallClockAt(at, MARKETS.MY.utcOffsetMinutes)).toEqual({ date: '2026-10-20', weekday: 2, minutes: 30 });
    expect(wallClockAt(at, JAKARTA.utcOffsetMinutes)).toEqual({ date: '2026-10-19', weekday: 1, minutes: 1410 });
    expect(calendarDateAt(at, JAKARTA.utcOffsetMinutes)).toBe('2026-10-19');
  });

  it('a validity of 3 days issued at the same instant ends a day apart, and is written in its market', () => {
    const lastDay = (facts: MarketFacts) => endOfDateAt(addDaysToDate(wallClockAt(at, facts.utcOffsetMinutes).date, 2), facts.utcOffsetMinutes);
    expect(lastDay(MARKETS.MY)).toBe('2026-10-22T23:59:59.999+08:00');
    expect(lastDay(JAKARTA)).toBe('2026-10-21T23:59:59.999+07:00');
    expect(writtenDateOf(lastDay(JAKARTA))).toBe('2026-10-21');
    expect(startOfDateAt('2026-10-21', JAKARTA.utcOffsetMinutes)).toBe('2026-10-21T00:00:00.000+07:00');
  });
});
