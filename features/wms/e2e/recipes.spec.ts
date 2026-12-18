import { expect, test } from '@playwright/test';
import { E2E, journey } from '@makan/command-center/e2e';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import { fresh, openStockPage, rowOf, signInAsOwner } from './helpers.ts';

test("the owner sets a menu item's recipe, a stock item and its quantity per sale, from tomorrow, and sees it as the next change while today stays without one; a stock item on two lines is stopped in words; the recipe is ended and the next change says so", journey('wms.recipe'), async ({ page }) => {
  const run = fresh();
  const dish = `Mala bowl ${run}`;
  const beef = `Beef slices ${run}`;
  await signInAsOwner(page);
  const post = async (feature: string, command: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/${feature}/${command}`, { data })).json()) as { readonly result: { readonly outcome: string } }).result.outcome;
  expect(await post(MENU_ITEM_LIST.feature, MENU_ITEM_LIST.setMenuItem, { name: dish, category: `Bowls ${run}` })).toBe('accepted');
  expect(await post('wms', 'add-stock-item', { code: `B${run}`, name: beef, baseUnit: 'gram', category: 'other' })).toBe('accepted');

  await openStockPage(page, 'Recipes');
  const row = rowOf(page, dish);
  await expect(row).toContainText('No recipe');

  await page.getByRole('button', { name: `Open ${dish}` }).click();
  const sheet = page.getByRole('dialog', { name: dish });
  await sheet.getByLabel('Stock item').selectOption({ label: beef });
  await sheet.getByLabel(/Quantity in/).fill('120');
  await sheet.getByRole('button', { name: 'Add a stock item' }).click();
  await sheet.getByLabel('Stock item').nth(1).selectOption({ label: beef });
  await sheet.getByLabel(/Quantity in/).nth(1).fill('30');
  await sheet.getByRole('button', { name: 'Save recipe' }).click();
  await expect(sheet.getByText('Each stock item goes on one line only.')).toBeVisible();

  await sheet.getByRole('button', { name: 'Remove line 2' }).click();
  await sheet.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${dish}'s recipe is set from` })).toBeVisible();
  await expect(row).toContainText('No recipe');
  await expect(row).toContainText('New recipe from');

  await page.getByRole('button', { name: `Open ${dish}` }).click();
  await expect(sheet).toContainText(`1 stock item, per sale: ${beef} 120 g`);
  await sheet.getByRole('button', { name: 'End recipe', exact: true }).click();
  await sheet.getByRole('button', { name: 'End it from tomorrow' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${dish}'s recipe ends tomorrow.` })).toBeVisible();
  await expect(row).toContainText('No recipe from');
});
