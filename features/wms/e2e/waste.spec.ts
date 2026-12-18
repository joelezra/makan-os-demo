import { expect, test } from '@playwright/test';
import { journey, untilGivenUp } from '@makan/command-center/e2e';
import { fresh, openStockPage, rowOf, signInAsOwner, stockedWarehouse } from './helpers.ts';

test("the owner records waste at a warehouse from the group's reasons and sees it listed at its cost; more than is on hand is refused in plain words; the waste keyed wrong is corrected from its record, and the list shows the corrected quantity", journey('wms.record-waste', 'wms.correct-entry'), async ({ page }) => {
  const run = fresh();
  await signInAsOwner(page);
  const { warehouse, item } = await stockedWarehouse(page, run, 10_000);
  await openStockPage(page, 'Waste');

  const record = async (grams: string) => {
    await page.getByRole('button', { name: 'Record waste' }).click();
    const sheet = page.getByRole('dialog', { name: 'Record waste' });
    await sheet.getByLabel('Stock location').selectOption({ label: warehouse });
    await sheet.getByLabel('Stock item').selectOption({ label: item });
    await expect(sheet.getByText('On hand there: 10,000 g')).toBeVisible();
    await sheet.getByLabel(/Quantity in/).fill(grams);
    await sheet.getByLabel('Reason').selectOption({ label: 'Spoiled' });
    await sheet.getByRole('button', { name: 'Record waste' }).click();
    return sheet;
  };

  const sheet = await record('20000');
  await expect(sheet.getByText(/Only 10000 of this item, in its base unit, is on hand here/)).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();

  await record('1000');
  await expect(page.getByRole('status').filter({ hasText: `Waste of ${item} recorded.` })).toBeVisible();
  const row = rowOf(page, item);
  await expect(row).toContainText('1,000 g');
  await expect(row).toContainText('RM3.00');
  await expect(row).toContainText('Spoiled');

  await page.getByRole('button', { name: `Open the waste of ${item}` }).click();
  const opened = page.getByRole('dialog', { name: item });
  await opened.getByLabel(/Quantity in/).fill('500');
  await opened.getByLabel('Why it was wrong').fill('Weighed with the tray');
  await opened.getByRole('button', { name: 'Save correction' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Corrected. The original stays on record' })).toBeVisible();
  await expect(row).toContainText('500 g');
  await expect(row).toContainText('RM1.50');
});

test('waste pressed again after an answer that never came is recorded once', async ({ page }) => {
  const run = fresh();
  await page.clock.install();
  await signInAsOwner(page);
  const { warehouse, item } = await stockedWarehouse(page, run, 10_000);
  await openStockPage(page, 'Waste');

  let dropping = true;
  await page.route('**/wms/record-waste', async (route) => {
    if (!dropping) return route.continue();
    await route.fetch();
    return route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Record waste' }).click();
  const sheet = page.getByRole('dialog', { name: 'Record waste' });
  await sheet.getByLabel('Stock location').selectOption({ label: warehouse });
  await sheet.getByLabel('Stock item').selectOption({ label: item });
  await sheet.getByLabel(/Quantity in/).fill('1000');
  await sheet.getByLabel('Reason').selectOption({ label: 'Spoiled' });
  await sheet.getByRole('button', { name: 'Record waste' }).click();
  await untilGivenUp(page, sheet.getByText('Could not connect. Check your connection and try again.', { exact: true }));

  dropping = false;
  await sheet.getByRole('button', { name: 'Record waste' }).click();
  await expect(page.getByRole('status').filter({ hasText: `Waste of ${item} recorded.` })).toBeVisible();
  await expect(rowOf(page, item)).toHaveCount(1);
  await expect(rowOf(page, item)).toContainText('1,000 g');
});
