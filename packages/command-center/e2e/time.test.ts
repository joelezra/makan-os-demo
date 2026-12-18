import { afterEach, describe, expect, it, vi } from 'vitest';
import { daysAround, PINNED_AT, realNow } from './time.ts';

const ZONES = ['UTC', 'Asia/Kuala_Lumpur'] as const;
const machineZone = process.env['TZ'];

/** The test's clock at `at`, and an action that takes it to `to`, as a click that ran that long would. */
function clockAt(at: string): void {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(at) });
}
const takesUntil = (to: string) => () => {
  vi.setSystemTime(Date.parse(to));
};

afterEach(() => {
  vi.useRealTimers();
  if (machineZone === undefined) delete process.env['TZ'];
  else process.env['TZ'] = machineZone;
});

describe.each(ZONES)('daysAround, the machine at TZ=%s', (zone) => {
  it('B3: an action spanning 00:00:00 market time gives daysAround matching "30 Nov 2026" and "1 Dec 2026"', async () => {
    process.env['TZ'] = zone;
    clockAt('2026-11-30T23:59:59.400+08:00');
    const days = await daysAround(takesUntil('2026-12-01T00:00:00.600+08:00'));
    expect('30 Nov 2026').toMatch(days);
    expect('1 Dec 2026').toMatch(days);
    expect(`Withdrawn on 1 Dec 2026`).toMatch(days);
    expect('29 Nov 2026').not.toMatch(days);
    expect('11 Dec 2026').not.toMatch(days);
    expect('1 Dec 20261').not.toMatch(days);
  });

  it('B3: an action within one market day matches that day only, whichever day it is in UTC', async () => {
    process.env['TZ'] = zone;
    clockAt('2026-12-01T00:00:01+08:00');
    const days = await daysAround(takesUntil('2026-12-01T00:00:03+08:00'));
    expect('1 Dec 2026').toMatch(days);
    expect('30 Nov 2026').not.toMatch(days);
  });

  it('B3: without its year, the same span matches "30 Nov" and "1 Dec"', async () => {
    process.env['TZ'] = zone;
    clockAt('2026-11-30T23:59:59.400+08:00');
    const days = await daysAround(takesUntil('2026-12-01T00:00:00.600+08:00'), { year: false });
    expect('Joined 30 Nov').toMatch(days);
    expect('Joined 1 Dec').toMatch(days);
    expect('Joined 2 Dec').not.toMatch(days);
  });


  it('waits for an action that answers later before it reads the clock again', async () => {
    process.env['TZ'] = zone;
    clockAt('2026-11-30T23:59:59+08:00');
    const days = await daysAround(async () => {
      await Promise.resolve();
      vi.setSystemTime(Date.parse('2026-12-01T00:00:01+08:00'));
    });
    expect('1 Dec 2026').toMatch(days);
  });
});

describe('realNow and PINNED_AT', () => {
  it("realNow is the test's own clock", () => {
    clockAt('2026-12-09T10:00:00+08:00');
    expect(realNow()).toBe(Date.parse('2026-12-09T10:00:00+08:00'));
  });

  it('PINNED_AT is noon of 4 Nov 2026 in Kuala Lumpur', () => {
    expect(new Date(PINNED_AT).toISOString()).toBe('2026-11-04T04:00:00.000Z');
  });
});
