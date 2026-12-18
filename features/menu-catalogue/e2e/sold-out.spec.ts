import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { cliName, href } from '@makan/contracts/client';
import { E2E, journey, openFromMenu } from '@makan/command-center/e2e';
import { SetMenuItem } from '../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { MENU, STATION_SOURCES, routes } from '../domain/values.ts';

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

async function signIn(page: Page, login: { readonly email: string; readonly password: string }): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(login.email);
  await page.getByLabel('Password').fill(login.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

const send = async (as: Page, feature: string, op: string, data: object) => ((await (await as.request.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as Answer).result;
const created = (answer: Answer['result'], field: string) => String(answer.events?.[0]?.payload[field]);

test("a manager marks a drink sold out at their outlet, sees since when, marks it available again, and the list shows each", journey('menu-catalogue.sold-out'), async ({ browser, page }) => {
  // The owner adds this run's own outlet, drink and manager of that outlet: no other test reads or marks them.
  await signIn(page, E2E.staff);
  const brand = await send(page, ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' });
  expect(brand).toMatchObject({ outcome: 'accepted' });
  const outlet = await send(page, ORGANISATION.feature, ORGANISATION.setOutlet, { brandId: created(brand, 'brandId'), name: `Outlet ${randomUUID().slice(0, 6)}`, reportingHour: 4 });
  expect(outlet).toMatchObject({ outcome: 'accepted' });
  const drink = `Iced lemon tea ${randomUUID().slice(0, 6)}`;
  const listed = await send(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: drink });
  expect(listed).toMatchObject({ outcome: 'accepted' });
  expect(await send(page, MENU.feature, 'set-listing', { itemId: created(listed, 'itemId'), price: { section: 'drink', unitPrice: 350 }, position: 0, orderSources: STATION_SOURCES, optionGroups: [] })).toMatchObject({ outcome: 'accepted' });
  const login = { email: `sold-out-${randomUUID().slice(0, 8)}@ngj.example`, password: 'demo password for e2e only' };
  const added = await page.request.post(`/api/g/${E2E.groupId}/staff-accounts`, { data: { ...login, role: 'outlet-manager', outletIds: [created(outlet, 'outletId')] } });
  expect(added.status()).toBe(201);

  const manager = await (await browser.newContext()).newPage();
  await signIn(manager, login);
  await openFromMenu(manager, 'Sold out');
  await expect(manager).toHaveURL(new RegExp(`${href(routes.soldOut, {})}$`));
  await expect(manager.getByRole('heading', { name: 'Sold out', level: 1 })).toBeVisible();
  const row = manager.getByTestId('sold-out-row').filter({ hasText: drink });
  await expect(row).toContainText('Drink');
  await expect(row).toContainText('On sale');
  await expect(manager.getByText('Everything is on sale.')).toBeVisible();

  await row.getByRole('button', { name: `Mark ${drink} sold out` }).click();
  await expect(row).toContainText('Sold out');
  await expect(row).toContainText(/Since \d{1,2}[:.]\d{2}/);
  await expect(manager.getByText('1 item is sold out.')).toBeVisible();

  await row.getByRole('button', { name: `Mark ${drink} available` }).click();
  await expect(row).toContainText('On sale');
  await expect(row).not.toContainText('Since');
  await expect(manager.getByText('Everything is on sale.')).toBeVisible();
  await manager.context().close();
});

test('a signed-out visitor to the sold-out list is sent to sign in with the way back to the list, and the server shows them no item', async ({ page }) => {
  await page.goto(href(routes.soldOut, {}));
  await expect(page).toHaveURL(new RegExp(`/sign-in\\?next=${encodeURIComponent(href(routes.soldOut, {}))}$`));
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByTestId('sold-out-row')).toHaveCount(0);
  // The redirect is the page's courtesy; the protection is the server: a visitor with no session reads as a customer, and the list is staff's.
  const read = await page.request.get(`/api/g/${E2E.groupId}/${MENU.feature}/show/${MENU.soldOutItems}`);
  expect(read.status()).toBe(403);
  expect(await read.json()).toMatchObject({ result: { outcome: 'not allowed' } });
});
