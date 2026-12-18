import { expect, test } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';

test("an owner opens the incentive rules, the Google reviews and the incentive months, each ready to change", async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();

  await page.goto(href(routes.incentiveRules, {}));
  await expect(page.getByRole('heading', { name: 'Incentive rules', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save rules' })).toBeVisible();

  await page.goto(href(routes.googleReviews, {}));
  await expect(page.getByRole('heading', { name: 'Google reviews', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record review' })).toBeVisible();

  await page.goto(href(routes.incentiveMonths, {}));
  await expect(page.getByRole('heading', { name: 'Incentive months', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Close a month' })).toBeVisible();
});
