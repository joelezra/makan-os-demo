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

const addItem = async (page: Page, name: string): Promise<void> => {
  const answer = (await (await page.request.post(`/api/g/${E2E.groupId}/${MENU_ITEM_LIST.feature}/set-menu-item`, { data: { name } })).json()) as { readonly result: { readonly outcome: string } };
  expect(answer.result.outcome).toBe('accepted');
};

const rowOf = (page: Page, name: string) => page.getByTestId('menu-item-row').filter({ hasText: name });

async function giveFeedMeId(page: Page, name: string, id: string): Promise<void> {
  await page.getByRole('button', { name: `Give ${name} its FeedMe and StoreHub ids` }).click();
  const form = page.getByRole('form', { name: `Give ${name} its FeedMe and StoreHub ids` });
  await form.getByLabel(/FeedMe id/).fill(id);
  await form.getByRole('button', { name: 'Save ids' }).click();
}

test('the owner gives a menu item its FeedMe id on the menu items page; the same id for another item, in another case, is refused in words that name the item holding it', async ({ page }) => {
  const run = randomUUID().slice(0, 6).toUpperCase();
  const mala = `Signature mala ${run}`;
  const tea = `Iced lemon tea ${run}`;
  const feedMeId = `FM-${run}`;
  await signInAsOwner(page);
  await addItem(page, mala);
  await addItem(page, tea);

  await openFromMenu(page, 'Menu items');
  await expect(page.getByRole('heading', { name: 'Menu items', level: 1 })).toBeVisible();
  await giveFeedMeId(page, mala, feedMeId);
  await expect(rowOf(page, mala)).toContainText(feedMeId);

  await giveFeedMeId(page, tea, feedMeId.toLowerCase());
  await expect(page.getByText(`${mala} already has FeedMe id ${feedMeId.toLowerCase()}. Clear it there first.`)).toBeVisible();
  await expect(rowOf(page, tea)).not.toContainText(feedMeId);
});
