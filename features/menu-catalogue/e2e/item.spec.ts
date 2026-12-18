import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';

async function signIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

test('the owner adds a menu item by name, puts it on sale as an add-on with an option group, and is stopped in words at a missing kind and at a group that needs a pick', async ({ page }) => {
  const name = `Chilli oil ${randomUUID().slice(0, 6)}`;
  await signIn(page);
  await page.goto(href(routes.menu, {}));
  const add = page.getByTestId('add-menu-item');
  await add.getByRole('textbox', { name: 'Name customers read' }).fill(name);
  await add.getByRole('button', { name: 'Add and set it up' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByTestId('item-basics')).toContainText('This item is not on sale yet.');

  await page.getByRole('button', { name: 'Save menu item' }).click();
  const summary = page.getByTestId('problem-summary');
  await expect(summary).toContainText('Choose what this item sells as.');
  await summary.getByRole('link', { name: 'Sells as' }).click();
  await expect(page.getByLabel('Sells as')).toBeFocused();
  await page.getByLabel('Sells as').selectOption('add-on');
  await page.getByTestId('item-price').getByRole('textbox', { name: 'Price', exact: true }).fill('2.50');

  await page.getByTestId('item-options').getByRole('button', { name: 'Make your own group' }).click();
  const group = page.getByTestId('option-group');
  await group.getByRole('textbox', { name: 'Group name' }).fill('Oil');
  await group.getByRole('textbox', { name: 'Option 1', exact: true }).fill('Extra oil');
  const fewest = group.getByRole('textbox', { name: 'Fewest picks', exact: true });
  await fewest.fill('1');
  await page.getByRole('button', { name: 'Save menu item' }).click();
  await expect(fewest).toHaveAccessibleDescription(/A group that needs a pick is not supported yet/);

  await fewest.fill('0');
  await page.getByRole('button', { name: 'Save menu item' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.getByTestId('item-basics')).toContainText('Kind of item: Add-on');

  await page.reload();
  await expect(page.getByTestId('option-group')).toHaveCount(1);
  await expect(page.getByTestId('item-options')).toContainText('Oil');
});
