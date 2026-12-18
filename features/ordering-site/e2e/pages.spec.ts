import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';

async function signIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

const send = async (as: Page, op: string, data: object) =>
  ((await (await as.request.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/${op}`, { data })).json()) as { readonly result: { readonly events?: readonly { readonly payload: Record<string, unknown> }[] } }).result;

async function addAnOutletSoThePageShowsOne(page: Page): Promise<void> {
  const brand = await send(page, ORGANISATION.setBrand, { name: 'KampongMala' });
  await send(page, ORGANISATION.setOutlet, { brandId: String(brand.events?.[0]?.payload['brandId']), name: `Outlet ${String(Date.now()).slice(-6)}`, reportingHour: 4 });
}

test("the owner opens an outlet's ordering site settings: taking orders, paying and pickup slots, and the owner's delivery and minimum share", async ({ page }) => {
  await signIn(page);
  await addAnOutletSoThePageShowsOne(page);
  await page.goto(href(routes.orderingSiteSettings, {}));
  await expect(page.getByRole('heading', { name: 'Ordering site', level: 1 })).toBeVisible();
  for (const section of ['Taking orders', 'Paying', 'Pickup slots', 'Delivery and minimum share']) await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible();
});

test("the owner opens an outlet's online orders", async ({ page }) => {
  await signIn(page);
  await addAnOutletSoThePageShowsOne(page);
  await page.goto(href(routes.onlineOrders, {}));
  await expect(page.getByRole('heading', { name: 'Online orders', level: 1 })).toBeVisible();
});
