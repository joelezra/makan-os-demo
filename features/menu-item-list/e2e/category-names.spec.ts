import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { E2E, openFromMenu } from '@makan/command-center/e2e';
import { MENU_ITEM_LIST } from '../domain/values.ts';

async function signInAsOwner(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

test('the owner names a category in Malay and Chinese on the menu items page, and clears the Chinese name again', async ({ page }) => {
  const run = randomUUID().slice(0, 6);
  const category = `Vegetables ${run}`;
  await signInAsOwner(page);
  const answer = (await (await page.request.post(`/api/g/${E2E.groupId}/${MENU_ITEM_LIST.feature}/set-menu-item`, { data: { name: `Lotus root ${run}`, category } })).json()) as { readonly result: { readonly outcome: string } };
  expect(answer.result.outcome).toBe('accepted');

  await openFromMenu(page, 'Menu items');
  await expect(page.getByRole('heading', { name: 'Category names', level: 2 })).toBeVisible();
  const row = page.getByTestId('category-row').filter({ hasText: category });
  await expect(row).toContainText('1');

  await row.getByRole('button', { name: `Name ${category} in Malay and Chinese` }).click();
  const form = page.getByRole('form', { name: `Name ${category} in Malay and Chinese` });
  await form.getByLabel(/Malay name/).fill(`Sayur ${run}`);
  await form.getByLabel(/Chinese name/).fill('蔬菜');
  await form.getByRole('button', { name: 'Save names' }).click();
  await expect(row).toContainText(`Sayur ${run}`);
  await expect(row).toContainText('蔬菜');

  await row.getByRole('button', { name: `Name ${category} in Malay and Chinese` }).click();
  await form.getByLabel(/Chinese name/).fill('');
  await form.getByRole('button', { name: 'Save names' }).click();
  await expect(row).not.toContainText('蔬菜');
  await expect(row).toContainText(`Sayur ${run}`);
});
