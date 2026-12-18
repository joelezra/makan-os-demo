import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, hideDemoPanel, test } from '@makan/command-center/e2e/station';

const SAMPLE_MALA_SOUP = '0192a1b2-0000-7000-8000-000000001701';
const SAMPLE_MILD = '0192a1b2-0000-7000-8000-000000001705';
const KIOSK = { width: 1080, height: 1920 } as const;
const LAPTOP = { width: 1280, height: 800 } as const;

function shooter(page: Page, out: string) {
  let taken = 0;
  return async (step: string) => {
    taken += 1;
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(out, `${String(taken).padStart(2, '0')}-${step}.png`) });
  };
}

test('at the kiosk a diner takes two scrambled eggs and a cheese on a Kampong Mala Soup with +/-, each paid add-on is its own bill line with its count, and the kitchen ticket names them with no weight', async ({ page, stationWeb }) => {
  const out = join(test.info().project.outputDir, 'shots', 'bill-and-receipt');
  mkdirSync(out, { recursive: true });
  const shoot = shooter(page, out);

  await page.setViewportSize(LAPTOP);
  await stationWeb.open(page, 'u1', 'start');
  await page.getByTestId('start').click();
  await page.getByTestId('dining-dine-in').click();
  await page.getByTestId(`base-${SAMPLE_MALA_SOUP}`).click();
  await page.getByTestId(`spice-${SAMPLE_MILD}`).click();
  await expect(page.getByText('Add-ons', { exact: true })).toBeVisible();
  await shoot('soup-sheet-with-add-ons-up-to-two-each');

  await page.getByRole('button', { name: 'Add one: Scrambled egg', exact: true }).click();
  await page.getByRole('button', { name: 'Add one: Scrambled egg', exact: true }).click();
  await page.getByRole('button', { name: 'Add one: Cheese', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add one: Scrambled egg', exact: true })).toBeDisabled();
  await shoot('two-eggs-and-a-cheese-a-third-egg-not-offered');

  await page.getByText('Lotus root', { exact: true }).scrollIntoViewIfNeeded();
  await shoot('lotus-root-boiled-or-fried-asked-of-everyone-only-if-the-bowl-has-it');

  await page.getByText('Bowl 486 g', { exact: true }).click();
  await page.getByTestId('bowl-add').click();
  if (await page.getByTestId('drink-offer').isVisible()) await page.getByTestId('offer-no').click();
  await expect(page.getByText('RM43.02', { exact: true })).toBeVisible();
  await shoot('order-subtotal-holds-the-add-ons');
  await page.getByTestId('review').click();
  await expect(page.getByText('Scrambled egg x2', { exact: true })).toBeVisible();
  await shoot('review-each-paid-add-on-its-own-line-with-its-count');

  await hideDemoPanel(page);
  await page.setViewportSize(KIOSK);
  await page.waitForTimeout(500);
  await shoot('review-on-the-upright-kiosk');

  await page.setViewportSize(LAPTOP);
  await stationWeb.open(page, 'kds-1', 'kds-screen');
  await page.getByText('Dine in: Mala Soup with two eggs and cheese', { exact: true }).click();
  await expect(page.getByText(/Scrambled egg/).first()).toBeVisible();
  await hideDemoPanel(page);
  await shoot('kitchen-ticket-names-each-add-on-with-its-count-no-weight');
});
