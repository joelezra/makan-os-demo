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

test("a manager sets how many failed payments end an order at an outlet, and the outlet's row shows it", async ({ page }) => {
  await signIn(page);
  await page.goto(href(routes.paymentSettings, {}));
  await expect(page.getByRole('heading', { name: 'Payment settings' })).toBeVisible();
  const row = page.getByTestId('payment-setting').filter({ hasText: E2E.outletManager.outlet });
  await expect(row).toContainText(/\d+ failed payments?/);
  // The cloud keeps the setting between runs: pick a limit other than the one in force.
  const shown = Number(/(\d+) failed payment/.exec((await row.textContent()) ?? '')?.[1]);
  const next = shown === 2 ? 4 : 2;
  const limit = page.getByRole('region', { name: "Change an outlet's limit" });
  await limit.getByLabel('Outlet', { exact: true }).selectOption({ label: E2E.outletManager.outlet });
  await limit.getByLabel('Failed payments that end an order').selectOption(String(next));
  await limit.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved. The kiosks use it from the next payment.')).toBeVisible();
  await expect(row).toContainText(`${String(next)} failed payments`);
});
