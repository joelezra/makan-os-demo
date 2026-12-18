import { expect, test } from '@playwright/test';
import { journey } from '@makan/command-center/e2e';
import { fresh, openStockPage, rowOf, signInAsOwner } from './helpers.ts';

test('the owner adds a supplier with its AutoCount id and Store N Track id and sees it listed with both; a taken supplier code is refused in words; a supplier no longer used stays listed, marked no longer used', journey('wms.suppliers'), async ({ page }) => {
  const run = fresh();
  const code = `S${run}`;
  const name = `Ah Seng Meat Supply ${run}`;
  const creditor = `400-${run}`;
  const storeNTrack = `NG/S-${run}`;
  await signInAsOwner(page);
  await openStockPage(page, 'Suppliers');

  await page.getByRole('button', { name: 'Add supplier' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a supplier' });
  await sheet.getByLabel('Supplier code', { exact: true }).fill(code);
  await sheet.getByLabel('Name', { exact: true }).fill(name);
  await sheet.getByLabel(/AutoCount id/).fill(creditor);
  await sheet.getByLabel(/Store N Track id/).fill(storeNTrack);
  await sheet.getByRole('button', { name: 'Add supplier' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${name} is on the list.` })).toBeVisible();

  const row = rowOf(page, name);
  await expect(row).toContainText(code);
  await expect(row).toContainText(creditor);
  await expect(row).toContainText(storeNTrack);
  await expect(row).not.toContainText('No longer used');

  // The same supplier code, in another case, for another supplier: refused in plain words, by the code.
  await page.getByRole('button', { name: 'Add supplier' }).click();
  await sheet.getByLabel('Supplier code', { exact: true }).fill(code.toLowerCase());
  await sheet.getByLabel('Name', { exact: true }).fill(`Kedai Ikan ${run}`);
  await sheet.getByRole('button', { name: 'Add supplier' }).click();
  await expect(sheet.getByText(`Supplier code ${code.toLowerCase()} is taken by another supplier. A code is never given twice, even after its supplier is no longer used.`)).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(rowOf(page, `Kedai Ikan ${run}`)).toHaveCount(0);

  await page.getByRole('button', { name: `Open ${name}` }).click();
  const supplierSheet = page.getByRole('dialog', { name });
  await supplierSheet.getByRole('button', { name: 'Stop using', exact: true }).click();
  await supplierSheet.getByRole('button', { name: 'Stop using it' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${name} is no longer used.` })).toBeVisible();
  await expect(row).toContainText('No longer used');
  await expect(row).toContainText(code);
});
