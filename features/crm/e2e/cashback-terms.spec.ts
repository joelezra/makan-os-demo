import { expect, test, type Locator, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, journey } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { joinThrough } from './helpers.ts';

/**
 * The cashback (i) on the member card: with the group's cashback terms set
 * (`set cashback terms`), it opens a short summary in a bubble hanging
 * from the (i) and a link to the full numbered terms on a public page of their own,
 * with the date they were last updated; with none set there is no (i). The
 * terms are read from the public `cashback-terms` projection, answered here
 * as the group would hold them so other tests on the shared group are untouched.
 */

const TERMS = {
  updatedOn: '2026-11-11',
  en: {
    title: 'Cashback Programme - Terms & Conditions',
    summary: ['**0.5%** back on what you spend.', 'Added once you have paid.', 'Use it on your next visit.', 'Lasts **365 days**.'],
    points: ['Members will receive cashback equivalent to **0.5% of the eligible spending amount** on qualifying purchases.', 'Cashback will be credited to the member\'s account upon completion of the qualifying transaction.', 'Cashback is valid for **365 days from the date of issuance**.'],
    closing: 'By participating in the Cashback Programme, members agree to the **above Terms & Conditions**.',
  },
};

/** The group's cashback terms as the page reads them: `terms`, or none set. */
async function withTerms(page: Page, terms: object | null): Promise<void> {
  await page.route('**/crm/show/cashback-terms*', async (route) => {
    // A page that has moved on (to the full terms, or back) drops the read it had in flight: nobody waits for that answer.
    try {
      const response = await route.fetch();
      const body = (await response.json()) as { result: { rows: unknown[] } };
      body.result.rows = terms === null ? [] : [{ terms }];
      await route.fulfill({ response, json: body });
    } catch (error) {
      if (!page.isClosed() && !/disposed|closed|aborted/i.test(String(error))) throw error;
    }
  });
}

/** Where a part sits on the screen. */
async function boxOf(part: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await part.boundingBox();
  if (box === null) throw new Error('not on screen');
  return box;
}

/** Waits until the bubble has grown to its full size. */
async function grown(popover: Locator): Promise<void> {
  await expect(popover).toBeVisible();
  await popover.evaluate((bubble) => Promise.all(bubble.getAnimations().map((animation) => animation.finished)));
}

test("the cashback's (i) opens a short summary with the terms' bold runs, and its Read the full terms link opens the full numbered terms on their own page, with the date they were last updated", journey('crm.cashback-terms'), async ({ page, request }) => {
  await withTerms(page, TERMS);
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);

  const button = page.getByTestId('cashback-card').getByRole('button', { name: 'How cashback works' });
  await button.click();
  const member = page.url();
  const popover = page.getByRole('dialog', { name: 'Cashback' });
  await expect(popover).toBeVisible();
  await expect(popover).toHaveAttribute('data-testid', 'terms-popover');
  await expect(popover.getByTestId('terms-summary-line')).toHaveText(['0.5% back on what you spend.', 'Added once you have paid.', 'Use it on your next visit.', 'Lasts 365 days.']);
  await expect(popover.locator('strong')).toHaveText(['0.5%', '365 days']);
  await expect(page.getByTestId('tier-sheet')).toHaveCount(0);
  await expect(popover.getByRole('button', { name: 'Close' })).toBeFocused();

  // A bubble hanging from the (i): its tip touches the icon's bottom edge at the icon's middle, and it never runs off the screen.
  await grown(popover);
  const icon = await boxOf(page.getByTestId('cashback-info-icon'));
  const tip = await boxOf(page.getByTestId('terms-popover-tip'));
  const bubble = await boxOf(popover);
  expect(Math.abs(tip.y - (icon.y + icon.height))).toBeLessThanOrEqual(1);
  expect(Math.abs(tip.x + tip.width / 2 - (icon.x + icon.width / 2))).toBeLessThanOrEqual(1);
  expect(Math.abs(tip.y + tip.height - bubble.y)).toBeLessThanOrEqual(1);
  const screen = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  expect(bubble.x).toBeGreaterThanOrEqual(12);
  expect(bubble.x + bubble.width).toBeLessThanOrEqual(screen.width - 12);
  expect(bubble.width).toBeLessThanOrEqual(300);
  // The (i) gets no disc of its own and dims with the rest of the page: the dim is drawn over it.
  // Open, the bubble is the only part of the page with a role, so the button is reached from its icon.
  await expect(page.getByTestId('cashback-info-icon').locator('xpath=..')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.getByTestId('terms-popover-dim')).toHaveCSS('opacity', '1');
  const onIcon = await page.getByTestId('cashback-info-icon').evaluate((drawn, { dim, at }) => {
    // The dim lets taps through and the open bubble takes them from the page, so the dim, the icon and its button are asked to take them for the one look.
    const asked = [dim, drawn, drawn.parentElement].filter((element) => element !== null);
    const before = asked.map((element) => element.style.pointerEvents);
    for (const element of asked) element.style.pointerEvents = 'auto';
    const top = document.elementFromPoint(at.x, at.y);
    asked.forEach((element, index) => { element.style.pointerEvents = before[index] ?? ''; });
    return top === dim;
  }, { dim: await page.getByTestId('terms-popover-dim').elementHandle(), at: { x: icon.x + icon.width / 2, y: icon.y + icon.height / 2 } });
  expect(onIcon).toBe(true);
  await page.screenshot({ path: test.info().outputPath('summary-en.png') });

  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await expect(button).toBeFocused();

  // A tap outside closes it.
  await button.click();
  await grown(popover);
  await page.mouse.click(8, screen.height - 8);
  await expect(popover).toHaveCount(0);

  // So does the phone's back button, and the member stays on their page.
  await button.click();
  await expect(popover).toBeVisible();
  await page.goBack();
  await expect(popover).toHaveCount(0);
  expect(page.url()).toBe(member);
  await expect(button).toBeVisible();

  await button.click();
  await popover.getByRole('link', { name: 'Read the full terms' }).click();
  await expect(page).toHaveURL((url) => url.pathname === href(routes.cashbackTerms, { groupId: E2E.groupId }) && url.searchParams.get('lang') === 'en');
  await expect(page.getByRole('heading', { name: TERMS.en.title })).toBeVisible();
  const points = page.getByRole('listitem');
  await expect(points).toHaveText([/^Members will receive cashback equivalent to 0\.5% of the eligible spending amount on qualifying purchases\.$/, /^Cashback will be credited/, /^Cashback is valid for 365 days from the date of issuance\.$/]);
  await expect(page.getByRole('list').locator('strong')).toHaveText(['0.5% of the eligible spending amount', '365 days from the date of issuance']);
  const closing = page.getByText('By participating in the Cashback Programme, members agree to the above Terms & Conditions.', { exact: true });
  await expect(closing).toBeVisible();
  await expect(closing.locator('strong')).toHaveText('above Terms & Conditions');
  await expect(page.getByText('Last updated 11 Nov 2026')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // One Back from the terms is the member's page again, the bubble closed.
  await page.goBack();
  await expect(page).toHaveURL(member);
  await expect(button).toBeVisible();
  await expect(popover).toHaveCount(0);
});

test('with reduced motion the bubble fades in and out and does not grow', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withTerms(page, TERMS);
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await page.getByTestId('cashback-card').getByRole('button', { name: 'How cashback works' }).click();
  const popover = page.getByRole('dialog', { name: 'Cashback' });
  await expect(popover).toBeVisible();
  expect(await popover.evaluate((bubble) => getComputedStyle(bubble).animationName)).toBe('fade-in');
});

test('with no cashback terms set the card shows no (i), and the terms page says there are none', async ({ page, request }) => {
  await withTerms(page, null);
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await expect(page.getByTestId('cashback-card')).toContainText('Cashback');
  await expect(page.getByTestId('cashback-card').getByRole('button', { name: 'How cashback works' })).toHaveCount(0);

  await page.goto(href(routes.cashbackTerms, { groupId: E2E.groupId }));
  await expect(page.getByText('There are no cashback terms yet.')).toBeVisible();
});

test('when the terms cannot be read the page says so and offers a reload, never that there are none', async ({ page }) => {
  // An answer that is not rows: a bare 503 would be retried for a minute behind the kit's Reconnecting line (kit/api.ts RETRY_FOR_MS) before the page gives up.
  await page.route('**/crm/show/cashback-terms*', (route) => route.fulfill({ status: 429, json: { result: { outcome: 'rate limited', retryAfterSeconds: 60 } } }));
  await page.goto(href(routes.cashbackTerms, { groupId: E2E.groupId }));
  await expect(page.getByText('We could not load the cashback terms. Please try again.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload page' })).toBeVisible();
  await expect(page.getByText('There are no cashback terms yet.')).toHaveCount(0);
});

test('a page in Malay or Chinese shows the English terms until the group sets its own, under its own words', async ({ page }) => {
  await withTerms(page, TERMS);
  await page.goto(href(routes.cashbackTerms, { groupId: E2E.groupId }, { lang: 'ms' }));
  await expect(page.getByRole('heading', { name: TERMS.en.title })).toBeVisible();
  await expect(page.getByText('Kemas kini terakhir 11 Nov 2026')).toBeVisible();

  await withTerms(page, { ...TERMS, zh: { ...TERMS.en, title: '回馈金计划条款' } });
  await page.goto(href(routes.cashbackTerms, { groupId: E2E.groupId }, { lang: 'zh' }));
  await expect(page.getByRole('heading', { name: '回馈金计划条款' })).toBeVisible();
});
