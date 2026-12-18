import { expect } from '@playwright/test';
import { devTest as test } from './dev-process.ts';

/**
 * `pnpm dev`, and then only what its banner says: sign in with exactly the
 * address, email and password it prints, the owner's and the outlet manager's, and
 * open every public page it lists. A banner that prints a wrong port, a path the app does not serve or
 * a login that does not work fails here (P01). A feature whose page needs an
 * emulator's line (a code to type) proves that line in its own
 * `*.dev.spec.ts`.
 */
test('pnpm dev: sign in with exactly what its banner prints, as the outlet manager and the owner, and open every public page it lists', async ({ page, dev }) => {
  const { signIn, outletManager, publicPages } = dev;
  expect(publicPages.length).toBeGreaterThan(0);

  for (const login of [outletManager, signIn]) {
    await page.goto(login.url);
    await page.getByLabel('Email').fill(login.email);
    await page.getByLabel('Password').fill(login.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    const account = page.getByRole('button', { name: `Account: ${login.email}` });
    await expect(account).toBeVisible();
    expect(new URL(page.url()).pathname).not.toBe('/sign-in');
    if (login === outletManager) {
      await account.click();
      await page.getByRole('menuitem', { name: 'Sign out' }).click();
      await expect(page).toHaveURL(/\/sign-in$/);
    }
  }

  for (const { url } of publicPages) {
    const response = await page.goto(url);
    expect(response?.ok(), url).toBe(true);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.getByText('This page does not exist.')).toHaveCount(0);
  }
});
