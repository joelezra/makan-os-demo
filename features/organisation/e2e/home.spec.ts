import { expect, test } from '@playwright/test';
import { E2E } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';

/**
 * Signing in lands on the staff home: its title, the needs-attention section,
 * and, while no feature fills that slot, the line that says nothing needs
 * the staff member. Home is the first menu entry, marked as the page shown.
 */
test('the owner signs in and lands on the home, where nothing needs them yet', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(routes.home.path);
  const needs = page.getByRole('region', { name: 'Needs attention' });
  await expect(needs.getByRole('heading', { name: 'Needs attention', level: 2 })).toBeVisible();
  await expect(needs.getByText('Nothing needs you right now.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Home', exact: true }).locator('visible=true').first()).toHaveAttribute('aria-current', 'page');
});
