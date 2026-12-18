import { setTimeout as sleep } from 'node:timers/promises';
import { marketOf } from '@makan/contracts';
import type { Clock, Page, Route } from '@playwright/test';

/**
 * Time in a browser test, in one place: the page's clock pinned, the test's
 * own wall clock, the market's days an action may span, and a server answer
 * held back. A spec reads time only through these (R-032), so no test hangs on
 * a sleep or fails when it runs across midnight in Kuala Lumpur.
 */

/** The instant a pinned page lives at: 4 Nov 2026, noon in Kuala Lumpur (04:00 UTC), the same date in every zone from UTC-4 to UTC+12. */
export const PINNED_AT = Date.parse('2026-11-04T12:00:00+08:00');

/**
 * Pins the clock of a page (or of every page of a browser context) at
 * E2E.pinnedAt: the page's Date.now() and argless new Date() give that instant
 * whatever the machine's zone, and its timers still run (Playwright's
 * `clock.setFixedTime`). Call it before or after the page opens.
 */
export async function pinClock(target: { readonly clock: Clock }): Promise<void> {
  await target.clock.setFixedTime(PINNED_AT);
}

/** The test's own wall clock, in ms since the epoch: the real time, never a page's pinned one. */
export function realNow(): number {
  return Date.now();
}

/** One hour: the step daysAround walks an action's span by, shorter than any market's day. */
const HOUR_MS = 3_600_000;

/**
 * Runs `action` and gives what matches each day of the market (Malaysia, the
 * e2e groups' market) the action ran on, as a page writes a date: "30 Nov
 * 2026", or "30 Nov" with `year: false`. An action that crosses midnight in
 * the market matches both days' text, so a spec that asserts "today" passes
 * whichever side of midnight the page wrote it on. No digit may stand next to
 * the match, so "1 Dec 2026" does not match inside "11 Dec 2026".
 */
export async function daysAround(action: () => unknown, options: { readonly year?: boolean } = {}): Promise<RegExp> {
  const { locale, timezone: timeZone } = marketOf(undefined);
  const write = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...(options.year !== false && { year: 'numeric' }), timeZone });
  const from = realNow();
  await action();
  const to = realNow();
  const days = new Set<string>();
  for (let at = from; at < to; at += HOUR_MS) days.add(write.format(at));
  days.add(write.format(to));
  const either = [...days].map((day) => day.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`(?<!\\d)(?:${either})(?!\\d)`);
}

/** What a page or a browser context routes by: a glob, a regular expression or a test of the URL. */
type RoutedBy = Parameters<Page['route']>[0];

/**
 * Holds back every request to `url` by `late` ms (a number, or read at each
 * request), then lets it through to the server: a slow network or a slow
 * server as a person meets it. Gives the undo, which routes `url` as before.
 */
export async function answerLate(target: Pick<Page, 'route' | 'unroute'>, url: RoutedBy, late: number | (() => number)): Promise<() => Promise<void>> {
  const handler = async (route: Route): Promise<void> => {
    await sleep(typeof late === 'number' ? late : late());
    await route.fallback();
  };
  await target.route(url, handler);
  return () => target.unroute(url, handler);
}
