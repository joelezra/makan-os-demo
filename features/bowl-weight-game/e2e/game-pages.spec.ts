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

test('a player opens the game link with no sign-in and sees the game heading on its own page', async ({ page }) => {
  await page.goto(href(routes.play, { groupId: E2E.groupId }));
  await expect(page.getByRole('heading', { level: 1, name: /Guess your bowl/ })).toBeVisible();
  await expect(page).toHaveTitle('Kiap & Guess');
  await expect(page).not.toHaveURL(/sign-in/);
});

test('the operations manager opens the game settings and the game results from the office', async ({ page }) => {
  await signIn(page);
  await page.goto(href(routes.settings, {}));
  await expect(page.getByRole('heading', { level: 1, name: 'Bowl weight game' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Grams per kiap' })).toBeVisible();
  await page.goto(href(routes.results, {}));
  await expect(page.getByRole('heading', { level: 1, name: 'Game results' })).toBeVisible();
});
