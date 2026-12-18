import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { E2E, openFromMenu } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

const send = async (page: Page, op: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/${op}`, { data })).json()) as Answer).result;

async function signInAsOwner(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

test("the owner adds an outlet manager on the Staff page, sees their email, opens it from its row, moves them to another outlet, and ends the account", async ({ page }) => {
  await signInAsOwner(page);
  const tag = randomUUID().slice(0, 6);
  const brand = await send(page, ORGANISATION.setBrand, { name: `Brand ${tag}` });
  const brandId = String(brand.events?.[0]?.payload['brandId']);
  const outletA = `Staff outlet A ${tag}`;
  const outletB = `Staff outlet B ${tag}`;
  for (const name of [outletA, outletB]) expect(await send(page, ORGANISATION.setOutlet, { brandId, name, reportingHour: 4 })).toMatchObject({ outcome: 'accepted' });

  await openFromMenu(page, 'Staff');
  await expect(page.getByRole('heading', { name: 'Staff', level: 1 })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: `${E2E.staff.email} (you)` })).toContainText('Owner');

  const email = `staff-page-${tag}@example.com`;
  await page.getByRole('button', { name: 'Add account' }).click();
  const add = page.getByRole('dialog', { name: 'Add account' });
  await add.getByLabel('Email').fill(email);
  await add.getByLabel('Password', { exact: true }).fill('a staff page password, test data only');
  await add.getByLabel('Role').selectOption({ label: 'Outlet manager' });
  await add.getByRole('checkbox', { name: outletA }).check();
  await add.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Account added. They can sign in now.' })).toBeVisible();

  const row = page.getByRole('row').filter({ hasText: email });
  await expect(row).toContainText('Outlet manager');
  await expect(row).toContainText(outletA);
  await expect(row).toContainText('Active');

  await row.getByRole('button', { name: email, exact: true }).click();
  const sheet = page.getByRole('dialog', { name: email });
  await sheet.getByRole('checkbox', { name: outletA }).uncheck();
  await sheet.getByRole('checkbox', { name: outletB }).check();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved. It holds from their next request.' })).toBeVisible();
  await expect(row).toContainText(outletB);
  await expect(row).not.toContainText(outletA);

  await row.getByRole('button', { name: email, exact: true }).click();
  await sheet.getByRole('button', { name: 'End account' }).click();
  await sheet.getByRole('group', { name: /^End this account\?/ }).getByRole('button', { name: 'End account' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Account ended.' }).first()).toBeVisible();
  await expect(row).toContainText('Ended');
});
