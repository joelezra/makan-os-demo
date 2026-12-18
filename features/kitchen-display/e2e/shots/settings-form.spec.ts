import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openKitchen, ownKitchen } from '../own-kitchen.ts';

test("the owner sets an outlet's kitchen times with steppers and units, is stopped at a red time before the yellow one, and saves", async ({ page }) => {
  const out = join(test.info().project.outputDir, 'shots', 'kitchen-display');
  mkdirSync(out, { recursive: true });
  let taken = 0;
  const shoot = async (step: string, fullPage = true) => {
    taken += 1;
    await page.waitForTimeout(350);
    await page.screenshot({ path: join(out, `${String(taken).padStart(2, '0')}-${step}.png`), fullPage });
  };

  const kitchen = await ownKitchen(page);
  await openKitchen(page, kitchen, 'Settings', 'Kitchen settings');
  const yellow = page.getByRole('textbox', { name: 'Yellow after, minutes', exact: true });
  await expect(yellow).toHaveValue('6');
  await shoot('settings-in-sections-with-units');

  await page.getByTestId('kitchen-warnMinutes').getByRole('button', { name: 'More: Yellow after, minutes' }).click();
  await expect(yellow).toHaveValue('7');
  await yellow.fill('12');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Red after, minutes', exact: true })).toHaveAccessibleDescription(/Overdue must come later than the warning\./);
  await shoot('red-before-yellow-is-stopped-at-its-field', false);

  await page.getByRole('textbox', { name: 'Red after, minutes', exact: true }).fill('15');
  await page.getByText('Show the fine-tune settings').click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved. Every kitchen screen of the outlet shows it now.')).toBeVisible();
  await shoot('saved-with-fine-tune-open');
});
