import { expect, test } from '@playwright/test';
import { journey } from '@makan/command-center/e2e';
import { fresh, openStockPage, rowOf, signInAsOwner } from './helpers.ts';

test('the owner adds a stock item with a pack size, lot and expiry kept, and its ids in AutoCount and Store N Track, and sees it listed with its unit, pack, lots and ids; a taken item code, and a Store N Track id another item has, are refused in words naming the holder; a stock category named in Chinese is added, renamed and dropped; an item taken off the list stays listed, marked off the list', journey('wms.stock-items'), async ({ page }) => {
  const run = fresh();
  const code = `T${run}`;
  const name = `Beef slices ${run}`;
  const autoCount = `BEEF-${run}`;
  const storeNTrack = `NG/FB-${run}`;
  await signInAsOwner(page);
  await openStockPage(page, 'Stock items');

  await page.getByRole('button', { name: 'Add stock item' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a stock item' });
  await sheet.getByLabel('Item code', { exact: true }).fill(code);
  await sheet.getByLabel('Name', { exact: true }).fill(name);
  await sheet.getByLabel('Held and counted in').selectOption({ label: 'Grams' });
  await sheet.getByLabel('Stock category').selectOption({ label: 'Self-serve counter' });
  await sheet.getByRole('button', { name: 'Add a pack size' }).click();
  await sheet.getByLabel('Pack name').fill('carton');
  await sheet.getByLabel('Grams in one pack').fill('10000');
  await sheet.getByLabel('Keep its lot and expiry when it is received').check();
  await sheet.getByLabel(/AutoCount id/).fill(autoCount);
  await sheet.getByLabel(/Store N Track id/).fill(storeNTrack);
  await sheet.getByRole('button', { name: 'Add stock item' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${name} is on the list.` })).toBeVisible();

  const row = rowOf(page, name);
  await expect(row).toContainText(code);
  await expect(row).toContainText('Grams');
  await expect(row).toContainText('Self-serve counter');
  await expect(row).toContainText('carton = 10,000 g');
  await expect(row).toContainText(autoCount);
  await expect(row).toContainText(storeNTrack);
  await expect(row).toContainText('Lot and expiry kept');
  await expect(row).not.toContainText('Off the list');

  // The same item code, in another case, for another item: refused in plain words, by the code.
  await page.getByRole('button', { name: 'Add stock item' }).click();
  await sheet.getByLabel('Item code', { exact: true }).fill(code.toLowerCase());
  await sheet.getByLabel('Name', { exact: true }).fill(`Lamb slices ${run}`);
  await sheet.getByLabel('Stock category').selectOption({ label: 'Self-serve counter' });
  await sheet.getByRole('button', { name: 'Add stock item' }).click();
  await expect(sheet.getByText(`Item code ${code.toLowerCase()} is taken by another stock item. A code is never given twice, even after its item is taken off the list.`)).toBeVisible();
  // A fresh item code, but the first item's Store N Track id: refused in plain words, naming the system.
  await sheet.getByLabel('Item code', { exact: true }).fill(`U${run}`);
  await sheet.getByLabel(/Store N Track id/).fill(storeNTrack.toLowerCase());
  await sheet.getByRole('button', { name: 'Add stock item' }).click();
  await expect(sheet.getByText(`${name} already has ${storeNTrack.toLowerCase()} as its id in Store N Track.`)).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(rowOf(page, `Lamb slices ${run}`)).toHaveCount(0);

  // A stock category named in Chinese, as a Chinese-speaking team names it: added, listed by its name, renamed, then dropped while it holds no item.
  const frozen = `冷冻食品 ${run}`;
  await page.getByRole('button', { name: 'Add category' }).click();
  const categorySheet = page.getByRole('dialog', { name: 'Add a stock category' });
  await categorySheet.getByLabel('New stock category').fill(frozen);
  await categorySheet.getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${frozen} is added.` })).toBeVisible();
  const categories = page.getByRole('region', { name: 'Stock categories' });
  await expect(rowOf(page, frozen)).toContainText('Not weighed');
  await categories.getByRole('button', { name: `Open ${frozen}` }).click();
  const renaming = page.getByRole('dialog', { name: frozen });
  const frozenFood = `冷冻食品类 ${run}`;
  await renaming.getByLabel('Name', { exact: true }).fill(frozenFood);
  await renaming.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${frozenFood} is the new name.` })).toBeVisible();
  await expect(rowOf(page, frozenFood)).toContainText('Not weighed');
  await expect(rowOf(page, frozen)).toHaveCount(0);
  await categories.getByRole('button', { name: `Open ${frozenFood}` }).click();
  const frozenSheet = page.getByRole('dialog', { name: frozenFood });
  await frozenSheet.getByRole('button', { name: `Drop ${frozenFood}` }).click();
  await frozenSheet.getByRole('button', { name: 'Drop it' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${frozenFood} is dropped.` })).toBeVisible();
  await expect(rowOf(page, frozenFood)).toHaveCount(0);

  await page.getByRole('button', { name: `Open ${name}` }).click();
  const itemSheet = page.getByRole('dialog', { name });
  await itemSheet.getByRole('button', { name: 'Take off the list' }).click();
  await itemSheet.getByRole('button', { name: 'Take it off the list' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${name} is off the list.` })).toBeVisible();
  await expect(row).toContainText('Off the list');
  await expect(row).toContainText(code);
  await expect(row).toContainText('carton = 10,000 g');
});
