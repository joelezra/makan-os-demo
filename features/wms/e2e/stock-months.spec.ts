import { expect, test } from '@playwright/test';
import { E2E, fresh as freshName, journey } from '@makan/command-center/e2e';
import { fresh, openStockPage, rowOf, signInAsOwner, stockedWarehouse } from './helpers.ts';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function lastMonthInMalaysia(): { readonly firstDay: string; readonly name: string } {
  const today = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  return { firstDay: first.toISOString().slice(0, 10), name: `${MONTH_NAMES[first.getUTCMonth()] ?? ''} ${String(first.getUTCFullYear())}` };
}

test("an operations manager opens a warehouse's stock months, sees last month ready to close, closes it, and the page lists it closed", journey('wms.period-lock'), async ({ browser, page }) => {
  const run = fresh();
  const month = lastMonthInMalaysia();
  await signInAsOwner(page);
  const { warehouse } = await stockedWarehouse(page, run, 20_000, month.firstDay);

  const login = { email: `${freshName('operations-manager-')}@ngj.example`, password: 'demo password for e2e only' };
  const added = await page.request.post(`/api/g/${E2E.groupId}/staff-accounts`, { data: { ...login, role: 'operations-manager' } });
  expect(added.status(), 'the owner adds an operations manager').toBe(201);
  const operations = await (await browser.newContext()).newPage();
  await operations.goto('/sign-in');
  await operations.getByLabel('Email').fill(login.email);
  await operations.getByLabel('Password').fill(login.password);
  await operations.getByRole('button', { name: 'Sign in' }).click();
  await expect(operations.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();

  await openStockPage(operations, 'Stock months');
  await expect(rowOf(operations, warehouse)).toContainText('None closed yet');
  await operations.getByRole('button', { name: `Open ${warehouse}` }).click();
  const close = operations.getByRole('dialog', { name: warehouse }).getByRole('button', { name: `Close the ${month.name} stock month` });
  await expect(close).toBeVisible();
  await close.click();
  await expect(operations.getByRole('status').filter({ hasText: `The ${month.name} stock month is closed at ${warehouse}.` })).toBeVisible();
  await expect(rowOf(operations, warehouse)).toContainText(month.name);
  await expect(rowOf(operations, warehouse)).toContainText('RM60.00');
});
