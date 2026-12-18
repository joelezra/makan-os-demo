import { describe, expect, it } from 'vitest';
import { MARKETS } from '@makan/contracts/client';
import { marketFormat } from '../market.ts';

const my = marketFormat(MARKETS.MY);
const sg = marketFormat(MARKETS.SG);

/** What the pages wrote before the formatter, spelled out once here: Malaysia must render byte for byte as it did. */
const before = {
  ringgit: (sen: number) => `RM${(sen / 100).toLocaleString('en-MY', { minimumFractionDigits: sen % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`,
  date: (instant: string) => new Date(instant).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' }),
  dateTime: (instant: string) => new Date(instant).toLocaleString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kuala_Lumpur' }),
  time: (instant: string) => new Date(instant).toLocaleTimeString('en-MY', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kuala_Lumpur' }),
  day: (date: string) => new Date(`${date}T00:00:00+08:00`).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' }),
  dayMonth: (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
  today: (now: Date) => now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }),
};

describe('marketFormat', () => {
  it('Malaysia formats exactly as the pages did before the formatter', () => {
    for (const sen of [0, 5, 250, 500, 1500, 123456]) expect(my.money(sen)).toBe(before.ringgit(sen));
    for (const n of [0, 1, 999, 1234, 1234567]) expect(my.count(n)).toBe(n.toLocaleString('en-MY'));
    for (const instant of ['2026-10-19T12:05:00+08:00', '2026-10-19T16:30:00Z', '2026-12-31T23:59:59.999+08:00']) {
      expect(my.date(instant)).toBe(before.date(instant));
      expect(my.dateTime(instant)).toBe(before.dateTime(instant));
      expect(my.time(instant)).toBe(before.time(instant));
      expect(my.today(new Date(instant))).toBe(before.today(new Date(instant)));
    }
    for (const date of ['2026-01-01', '2026-10-19', '2026-12-31']) {
      expect(my.day(date)).toBe(before.day(date));
      expect(my.dayMonth(date)).toBe(before.dayMonth(date));
    }
    expect(my.startOf('2026-10-19')).toBe('2026-10-19T00:00:00+08:00');
  });

  it("a short date drops the year when it is this year in the market's zone, and keeps any other year", () => {
    const now = new Date('2026-11-15T10:00:00+08:00');
    expect(my.dateShort('2026-11-15T09:00:00+08:00', now)).toBe('15 Nov');
    expect(my.dateShort('2026-01-01T00:00:00+08:00', now)).toBe('1 Jan');
    expect(my.dateShort('2025-12-31T23:59:59+08:00', now)).toBe('31 Dec 2025');
    // 31 Dec 2025 at 17:00 UTC is already 1 Jan 2026 in Kuala Lumpur.
    expect(my.dateShort('2025-12-31T17:00:00Z', now)).toBe('1 Jan');
    expect(my.dateShort('2027-01-01T00:00:00+08:00', now)).toBe('1 Jan 2027');
  });

  it('Singapore writes its own currency symbol and reads its own clock', () => {
    expect(sg.money(500)).toBe('S$5');
    expect(sg.money(250)).toBe('S$2.50');
    expect(sg.facts.currency.code).toBe('SGD');
    expect(sg.today(new Date('2026-10-19T16:30:00Z'))).toBe('2026-10-20');
    expect(sg.startOf('2026-10-19')).toBe('2026-10-19T00:00:00+08:00');
  });

  it('reads an amount as staff type it, in minor units; nothing, zero, a sign or a third decimal is none', () => {
    expect(my.parseMoney(' 5 ')).toBe(500);
    expect(my.parseMoney('2.5')).toBe(250);
    expect(my.parseMoney('2.50')).toBe(250);
    for (const typed of ['', '0', '-5', '2.505', 'RM5', '5,000']) expect(my.parseMoney(typed)).toBeNull();
  });

  it('is made once per market', () => {
    expect(marketFormat(MARKETS.MY)).toBe(my);
  });
});
