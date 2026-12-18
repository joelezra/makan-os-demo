import { expect, test } from '@playwright/test';
import { journey } from '@makan/command-center/e2e';
import { fresh, openStockPage, rowOf, signInAsOwner, stockedWarehouse } from './helpers.ts';

test("the owner sees a warehouse's stock on hand at cost, opens an item for the movements behind it, and corrects an opening balance keyed wrong; the figure follows the correction and the original stays listed", journey('wms.stock-on-hand', 'wms.correct-entry'), async ({ page }) => {
  const run = fresh();
  await signInAsOwner(page);
  const { warehouse, item } = await stockedWarehouse(page, run, 20_000);
  await openStockPage(page, 'Stock on hand');
  await page.getByLabel('Stock location').selectOption({ label: warehouse });

  const row = rowOf(page, item);
  await expect(row).toContainText('20,000 g');
  await expect(row).toContainText('RM60.00');
  await expect(row).toContainText('Never');

  await page.getByRole('button', { name: `Open ${item}` }).click();
  const sheet = page.getByRole('dialog', { name: item });
  await expect(sheet).toContainText('Opening balance');
  await sheet.getByRole('button', { name: 'Correct', exact: true }).click();
  await sheet.getByLabel(/Quantity in/).fill('2000');
  await sheet.getByLabel('Why it was wrong').fill('Keyed in grams, counted in hundreds');
  await sheet.getByRole('button', { name: 'Save correction' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Corrected. The original stays on record' })).toBeVisible();
  await expect(row).toContainText('2,000 g');
  await expect(row).toContainText('RM6.00');

  await page.getByRole('button', { name: `Open ${item}` }).click();
  await expect(sheet).toContainText('Correction');
  await expect(sheet).toContainText('Why: Keyed in grams, counted in hundreds');
  await expect(sheet).toContainText('Opening balance');
});
