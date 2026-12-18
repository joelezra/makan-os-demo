import type { Page } from '@playwright/test';
import { journey } from '@makan/command-center/e2e';
import { expect, fitProblems, hideDemoPanel, test } from '@makan/command-center/e2e/station';

/**
 * The demo kiosk (u1) pays in a real browser, driven through its demo panel
 * as a person on the laptop would: the emulated scale, scanner and card
 * terminal (fnb-pos payments.md section 1). The words are the kiosk's English
 * copy (station/copy.ts), as the diner reads them.
 */
const PAY_TRY_AGAIN = 'Payment could not start. Please try again or call staff.';

/** From Start to the order page, dine in: as a guest, or as the demo member who takes the named voucher. */
async function toOrderPage(page: Page, voucher?: string): Promise<void> {
  await page.getByTestId('start').click();
  await page.getByTestId('dining-dine-in').click();
  if (voucher === undefined) return;
  await page.getByText('Scan member QR', { exact: true }).click();
  await page.locator('[data-testid^="voucher-0"]').filter({ hasText: voucher }).click();
  await page.getByTestId('voucher-yes').click();
}

/** A soup and its spice on the scale at `bowl` grams, reviewed, then the buzzer and the clip scanned, then Pay. */
async function bowlToPay(page: Page, bowl: string): Promise<void> {
  await page.locator('[data-testid^="base-"]').first().click();
  await page.locator('[data-testid^="spice-"]').first().click();
  await page.getByText(bowl, { exact: true }).click();
  await page.getByTestId('bowl-add').click();
  if (await page.getByTestId('drink-offer').isVisible()) await page.getByTestId('offer-no').click();
  await page.getByTestId('review').click();
  await page.getByTestId('continue').click();
  await page.getByText('Scan buzzer 7', { exact: true }).click();
  await page.getByText('Scan clip 12', { exact: true }).click();
  await page.getByTestId('pay').click();
}

/**
 * The windows the pay screen is checked at: the kiosk itself (1080 px wide, upright), a landscape monitor, an 8in
 * tablet's 1280x800, and the laptop's 1280x800 with the demo panel beside the kiosk (its kiosk column is narrower, so the
 * cards' notes wrap).
 */
const PAY_SCREENS = [
  { name: 'laptop beside the demo panel', width: 1280, height: 800, demo: true },
  { name: 'kiosk', width: 1080, height: 1920, demo: false },
  { name: '1080p monitor', width: 1920, height: 1080, demo: false },
  { name: '8in tablet', width: 1280, height: 800, demo: false },
] as const;

test.beforeEach(async ({ page, stationWeb }) => {
  await stationWeb.open(page, 'u1', 'start');
});

test('an RM0.00 bill offers no card or QR: Confirm order issues the bill and shows the buzzer to take', async ({ page }) => {
  // The demo member's Free soup covers 200 g: a 150 g bowl, with the outlet's minimum bowl set to 150 g, costs nothing.
  await page.getByText('150 g', { exact: true }).click();
  await toOrderPage(page, 'Free soup');
  await bowlToPay(page, 'Bowl 150 g');
  await expect(page.getByTestId('pay-amount')).toHaveText(/^RM0\.00$/);
  await expect(page.getByTestId('pay-card')).toHaveCount(0);
  await expect(page.getByTestId('pay-qr')).toHaveCount(0);
  await page.getByTestId('confirm-order').click();
  await expect(page.getByTestId('done-buzzer')).toHaveText('7');
  await expect(page.getByTestId('new-order')).toBeVisible();
});

test('a double tap on Card shows only the wait on the terminal, then the paid screen, never a try again', async ({ page }) => {
  await toOrderPage(page);
  await bowlToPay(page, 'Bowl 486 g');
  // Whether the try again line shows at any moment from the taps to the paid screen.
  const tryAgainShown = await page.evaluateHandle((line) => {
    const seen = { shown: false };
    new MutationObserver(() => {
      if (document.body.textContent.includes(line)) seen.shown = true;
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
    return seen;
  }, PAY_TRY_AGAIN);
  // Both taps land before the screen redraws, as on a touch screen that reads one tap twice. A Playwright dblclick lands its second
  // click after the laptop's emulated store has already answered the first, on the wait screen, so it never meets the refusal.
  await page.getByTestId('pay-card').evaluate((card: HTMLElement) => {
    card.click();
    card.click();
  });
  await expect(page.getByTestId('pay-waiting')).toBeVisible();
  // The emulated terminal answers after a few seconds: approved.
  await expect(page.getByTestId('done-buzzer')).toHaveText('7', { timeout: 15_000 });
  expect(await tryAgainShown.evaluate((seen) => seen.shown)).toBe(false);
});

test('the ways to pay fit their cards at every kiosk size: nothing drawn past a card border, and the cards line up', async ({ page }, info) => {
  await toOrderPage(page);
  await bowlToPay(page, 'Bowl 486 g');
  for (const screen of PAY_SCREENS) {
    await test.step(`${screen.name}, ${String(screen.width)}x${String(screen.height)}`, async () => {
      if (!screen.demo) await hideDemoPanel(page);
      await page.setViewportSize({ width: screen.width, height: screen.height });
      // Without the demo panel the kiosk takes the whole window; the cards measure their room a frame after a resize.
      if (!screen.demo) await expect(page.getByTestId('kiosk')).toHaveJSProperty('offsetWidth', screen.width);
      await page.waitForTimeout(300);
      await info.attach(`pay ${screen.name} ${String(screen.width)}x${String(screen.height)}`, { body: await page.screenshot(), contentType: 'image/png' });
      expect.soft(await fitProblems(page, { root: 'kiosk', contained: '^pay-(qr|card)$' }), screen.name).toEqual([]);
      // Side by side, the cards' names line up, whichever card's note wraps: the top of each card's first line of words.
      const [qr, card] = await page.evaluate(() => ['pay-qr', 'pay-card'].map((id) => document.querySelector(`[data-testid="${id}"] div[dir="auto"]`)?.getBoundingClientRect().top ?? Number.NaN));
      expect.soft(Math.abs((qr ?? 0) - (card ?? 0)), `${screen.name}: name tops ${String(qr)} and ${String(card)}`).toBeLessThanOrEqual(1);
    });
  }
});

test('a declined card shows the tries left and when the order ends; Choose another way pays by QR', async ({ page }) => {
  await toOrderPage(page);
  await bowlToPay(page, 'Bowl 486 g');
  await page.getByTestId('demo-decline').click();
  await page.getByTestId('pay-card').click();
  await expect(page.getByTestId('pay-declined')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('pay-declined')).toContainText('Your card was not accepted.');
  await expect(page.getByTestId('pay-declined-warning')).toHaveText('This order will end after 3 failed payments.');
  await expect(page.getByTestId('pay-again')).toHaveText('Try again (2 of 3 left)');
  await page.getByTestId('pay-other').click();
  await page.getByTestId('demo-wallet-approve').click();
  await page.getByTestId('pay-qr').click();
  await expect(page.getByText("Tap Show QR on the terminal, then scan it with your banking or e-wallet app")).toBeVisible();
  await expect(page.getByTestId('done-buzzer')).toHaveText('7', { timeout: 15_000 });
});

test('the third failed payment ends the order with no bill, and Start again opens Start for the next diner, whose paid order is the only one the kitchen gets', journey('bill-and-receipt.failed-payments-end-order'), async ({ page, stationWeb }) => {
  await stationWeb.open(page, 'u1', 'start', { lan: true });
  const kitchen = await page.context().newPage();
  await stationWeb.open(kitchen, 'kds-1', 'kds-screen', { lan: true });
  const waiting = kitchen.getByTestId('kds-waiting');
  await expect(waiting).toHaveText('0 waiting');
  await page.bringToFront();
  await toOrderPage(page);
  await bowlToPay(page, 'Bowl 486 g');
  await page.getByTestId('demo-decline').click();
  await page.getByTestId('pay-card').click();
  await expect(page.getByTestId('pay-again')).toHaveText('Try again (2 of 3 left)', { timeout: 15_000 });
  await page.getByTestId('pay-again').click();
  await expect(page.getByTestId('pay-again')).toHaveText('Try again (1 of 3 left)', { timeout: 15_000 });
  await page.getByTestId('pay-again').click();
  await expect(page.getByTestId('pay-order-ended')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('pay-order-ended')).toContainText('This order has ended after 3 failed payments. Nothing was charged.');
  await expect(page.getByTestId('done-buzzer')).toHaveCount(0);
  await page.getByTestId('start-again').click();
  await expect(page.getByTestId('start')).toBeVisible();
  await page.waitForTimeout(3_000);
  await expect(waiting).toHaveText('0 waiting');
  await toOrderPage(page);
  await bowlToPay(page, 'Bowl 486 g');
  await page.getByTestId('demo-approve').click();
  await page.getByTestId('pay-card').click();
  await expect(page.getByTestId('done-buzzer')).toHaveText('7', { timeout: 15_000 });
  await expect(waiting).toHaveText('1 waiting', { timeout: 15_000 });
});
