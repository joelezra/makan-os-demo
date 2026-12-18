import { expect, test, type Page } from '@playwright/test';
import { answerLate, E2E, pinClock, realNow } from './fixture.ts';

/** The page's own clock, read in the page: a string, so it is the page's Date that answers, never this test's. */
const pageNow = (page: Page) => page.evaluate<number>('Date.now()');
const pageNewDate = (page: Page) => page.evaluate<number>('new Date().getTime()');
const pageOffset = (page: Page) => page.evaluate<number>('new Date().getTimezoneOffset()');

/** Minutes the zone is behind UTC on E2E.pinnedAt, as Date#getTimezoneOffset writes it. */
const OFFSETS = { UTC: 0, 'Asia/Kuala_Lumpur': -480 } as const;

for (const [zone, offset] of Object.entries(OFFSETS)) {
  test.describe(`a page at TZ=${zone}`, () => {
    test.use({ timezoneId: zone });

    test(`B2: after pinClock(page), the page's Date.now() is E2E.pinnedAt under TZ=${zone}`, async ({ page }) => {
      await pinClock(page);
      await page.goto('/');
      expect(await pageOffset(page), `the page runs at ${zone}`).toBe(offset);
      expect(await pageNow(page)).toBe(E2E.pinnedAt);
      expect(await pageNewDate(page)).toBe(E2E.pinnedAt);
    });

    test(`B2: pinned after the page opened, the page's clock is E2E.pinnedAt, and stays there over a reload, under TZ=${zone}`, async ({ page }) => {
      await page.goto('/');
      await pinClock(page);
      expect(await pageNow(page)).toBe(E2E.pinnedAt);
      await page.reload();
      expect(await pageNow(page)).toBe(E2E.pinnedAt);
      expect(realNow(), "the test's own clock is not pinned").not.toBe(E2E.pinnedAt);
    });
  });
}

test('answerLate holds the page back by its delay, and its undo lets the page through at once', async ({ page }) => {
  let late = 1_500;
  const undo = await answerLate(page, (url) => url.pathname === '/', () => late);
  const from = realNow();
  await page.goto('/');
  expect(realNow() - from).toBeGreaterThanOrEqual(1_500);
  await undo();
  late = 60_000;
  // Still held, this goto would wait the 60 s past its own 15 s timeout and fail.
  await page.goto('/', { timeout: 15_000 });
});
