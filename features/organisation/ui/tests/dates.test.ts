import { expect, it } from 'vitest';
import { Instant, addMilliseconds, businessDayAt, marketOf } from '@makan/contracts';
import { openDayAt } from '../dates.ts';

it("the page's open day is the decider's business day, at every reporting hour and time of day, in Malaysia and Singapore", () => {
  for (const market of ['MY', 'SG'] as const) {
    for (let reportingHour = 0; reportingHour < 24; reportingHour += 1) {
      for (let at = Instant.parse('2026-12-31T00:00:00.000+08:00'), n = 0; n < 2 * 24 * 4; n += 1, at = addMilliseconds(at, 15 * 60 * 1000, 480)) {
        const facts = marketOf(market);
        const expected = businessDayAt(at, { utcOffsetMinutes: facts.utcOffsetMinutes, timezone: facts.timezone, reportingHour }).date;
        expect(openDayAt({ reportingHour, market }, undefined, new Date(at)), `${market} ${String(reportingHour)} ${at}`).toBe(expected);
      }
    }
  }
  expect(openDayAt({ reportingHour: 5 }, 'SG', new Date('2026-12-08T04:59:00+08:00'))).toBe('2026-12-07');
});
