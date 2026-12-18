import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { CODE, anEventQr, awaitCodeSent, joinThrough } from './helpers.ts';

/**
 * The public pages as an iPhone shows them. iPhone browsers zoom into a field
 * whose text is under 16 px when it is tapped, and leave the page zoomed after
 * (Joel's Safari recording, 30 October), so every field is 16 px or more. The
 * welcome after a join is a small note at the bottom, centred, that goes away,
 * not a card that pushes the member's page down. Nothing reaches past the right
 * edge, so the page never scrolls sideways (Joel's iPhone, 31 October).
 */
/** Every text field, select and text area on the page with its font size. */
const fieldSizes = (page: Page) =>
  page
    .locator('input:not([type=radio]):not([type=checkbox]):not([type=file]), select, textarea')
    .evaluateAll((all) => all.map((field) => ({ field: field.id, px: parseFloat(getComputedStyle(field).fontSize) })));

test('every field of the join pages is at least 16 px, so an iPhone does not zoom in when one is tapped', async ({ page, request }) => {
  const phone = freshPhone();
  await page.goto(href(routes.join, { groupId: E2E.groupId }));
  await page.getByLabel('Phone number').fill(phone.typed);
  expect((await fieldSizes(page)).filter((field) => field.px < 16)).toEqual([]);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  const onCodePage = await fieldSizes(page);
  expect(onCodePage).toHaveLength(1);
  expect(onCodePage.filter((field) => field.px < 16)).toEqual([]);
  await page.getByLabel(CODE).fill((await awaitCodeSent(request, phone.e164)).code);
  await expect(page.getByRole('heading', { name: 'Almost there' })).toBeVisible();
  const onDetailsPage = await fieldSizes(page);
  expect(onDetailsPage.length).toBeGreaterThan(4);
  expect(onDetailsPage.filter((field) => field.px < 16)).toEqual([]);
});

test('the welcome after a join is a small note at the bottom, centred, that goes away on its own', async ({ page, request }) => {
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  const toast = page.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ });
  await expect(toast).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Welcome/ })).toHaveCount(0);
  // Measured where it rests, not part way through rising in.
  await toast.evaluate((note) => Promise.all(note.getAnimations().map((rise) => rise.finished)));
  const box = await toast.boundingBox();
  const viewport = page.viewportSize();
  expect(box).not.toBeNull();
  expect(viewport).not.toBeNull();
  if (box !== null && viewport !== null) {
    expect(box.height, 'one line, not a card').toBeLessThanOrEqual(56);
    expect(Math.abs(box.x + box.width / 2 - viewport.width / 2), 'centred').toBeLessThanOrEqual(1);
    expect(viewport.height - (box.y + box.height), 'at the bottom, clear of the home indicator').toBeGreaterThanOrEqual(16);
    expect(viewport.height - (box.y + box.height), 'at the bottom').toBeLessThanOrEqual(48);
  }
  await expect(toast).toHaveCount(0, { timeout: 8_000 });
  await expect(page.getByTestId('member-qr')).toBeVisible();
});

/** How far the page reaches past the right edge of the screen: 0 when it fits, so the page never scrolls sideways. */
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** The join and member pages at this width: before the join, right after it and on /m in each language, nothing past the right edge. */
async function fitsAt(width: number, { browser, page, request }: { browser: Browser; page: Page; request: APIRequestContext }) {
  // Through an event QR, so the member page holds a voucher, as the members the cards bring in will; the staff set it up at a desk.
  const desk = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const source = await anEventQr(desk, 'Opening week at TRX');
  await desk.close();
  await page.setViewportSize({ width, height: 780 });
  await page.goto(href(routes.join, { groupId: E2E.groupId }, { s: source }));
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
  expect(await sideways(page), '/join').toBe(0);
  const phone = freshPhone();
  await joinThrough(page, request, { s: source }, phone.typed, phone.e164);
  await expect(page.getByTestId('member-qr')).toBeVisible();
  expect(await sideways(page), 'after the join').toBe(0);
  await page.goto(href(routes.member, { groupId: E2E.groupId }));
  await expect(page.getByTestId('member-qr')).toBeVisible();
  expect(await sideways(page), '/m').toBe(0);
  for (const [lang, tag] of [['ms', 'ms'], ['zh', 'zh-Hans']] as const) {
    await page.goto(href(routes.member, { groupId: E2E.groupId }, { lang }));
    await expect(page.locator('html')).toHaveAttribute('lang', tag);
    await expect(page.getByRole('heading', { name: 'Aina' })).toBeVisible();
    await expect(page.getByTestId('voucher').first()).toBeVisible();
    expect(await sideways(page), `/m in ${lang}`).toBe(0);
  }
}

test('at 390 px wide the join and member pages fit the screen, with nothing past the right edge', async ({ browser, page, request }) => {
  await fitsAt(390, { browser, page, request });
});

test('at 360 px wide the join and member pages fit the screen, with nothing past the right edge', async ({ browser, page, request }) => {
  await fitsAt(360, { browser, page, request });
});
