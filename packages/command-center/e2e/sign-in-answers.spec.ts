import { expect, test, type Page } from '@playwright/test';
import { E2E } from './fixture.ts';

/**
 * What staff sign-in says when the cloud does not let them in.
 *
 * Held back (cloud/src/auth/staff-accounts.ts): an account that has spent
 * its tries is told so, with the minutes left, and a busy cloud says to try
 * again in a moment. Both are a 429; a busy one says Retry-After 1.
 *
 * No answer: sign-in is asked once, never retried (src/kit/api.ts `signIn`):
 * a 5xx says the fault is on our side, and only a call that never reached
 * the cloud says to check the connection.
 */
const SIGN_IN = '**/api/auth/sign-in';
const heldFor = (seconds: number) => ({ status: 429, headers: { 'retry-after': String(seconds) }, contentType: 'application/json', body: JSON.stringify({ v: 1, ok: false, target: { kind: 'cloud' }, feature: 'auth', op: 'sign-in', result: { outcome: 'rate limited', retryAfterSeconds: seconds }, warnings: [] }) });

async function submit(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('an account that has spent its tries is told so, with the minutes left', async ({ page }) => {
  await page.route(SIGN_IN, (route) => route.fulfill(heldFor(540)));
  await submit(page);
  await expect(page.getByText('Too many sign-in tries. Try again in 9 minutes.', { exact: true })).toBeVisible();
});

test('a busy cloud at sign-in says to try again in a moment, never a number of minutes', async ({ page }) => {
  await page.route(SIGN_IN, (route) => route.fulfill(heldFor(1)));
  await submit(page);
  await expect(page.getByText('Busy right now. Try again in a moment.', { exact: true })).toBeVisible();
  await expect(page.getByText(/minute/)).toHaveCount(0);
});

test('a 500 at sign-in says the fault is on our side, never to check the connection', async ({ page }, testInfo) => {
  await page.route(SIGN_IN, (route) => route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' }));
  await submit(page);
  await expect(page.getByText('Something went wrong on our side. Please try again in a minute.', { exact: true })).toBeVisible();
  await expect(page.getByText(/connection/i)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('sign-in-our-side.png') });
});

test('no connection at sign-in says to check the connection', async ({ page }) => {
  await page.route(SIGN_IN, (route) => route.abort('internetdisconnected'));
  await submit(page);
  await expect(page.getByText('Could not connect. Check your connection and try again.', { exact: true })).toBeVisible();
});
