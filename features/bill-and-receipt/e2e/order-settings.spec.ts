import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, openFromMenu } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';

interface Answer {
  readonly result: { readonly outcome: string; readonly refusal?: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

const SAVED = 'Saved. It takes effect on the kiosks within a minute.';

async function signIn(page: Page, login: { readonly email: string; readonly password: string } = E2E.staff): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(login.email);
  await page.getByLabel('Password').fill(login.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

const send = async (as: Page, feature: string, op: string, data: object) => ((await (await as.request.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as Answer).result;

/** An outlet of the demo group that is this run's own, added by the owner signed in on `page`: no other test reads or turns its setting. */
async function anOutlet(page: Page): Promise<{ readonly outletId: string; readonly name: string }> {
  const brand = await send(page, ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' });
  const name = `Outlet ${randomUUID().slice(0, 6)}`;
  const outlet = await send(page, ORGANISATION.feature, ORGANISATION.setOutlet, { brandId: String(brand.events?.[0]?.payload['brandId']), name, reportingHour: 4 });
  return { outletId: String(outlet.events?.[0]?.payload['outletId']), name };
}

async function aManager(browser: Browser, page: Page) {
  await signIn(page);
  const mine = await anOutlet(page);
  const other = await anOutlet(page);
  const login = { email: `orders-${randomUUID().slice(0, 8)}@ngj.example`, password: 'demo password for e2e only' };
  const added = await page.request.post(`/api/g/${E2E.groupId}/staff-accounts`, { data: { ...login, role: 'outlet-manager', outletIds: [mine.outletId] } });
  expect(added.status()).toBe(201);
  const manager = await (await browser.newContext()).newPage();
  await signIn(manager, login);
  return { mine, other, manager };
}

const rowsOf = async (as: Page, projection: string) => ((await (await as.request.get(`/api/g/${E2E.groupId}/bill-and-receipt/show/${projection}?limit=500`)).json()) as { readonly result: { readonly rows: readonly { readonly outletId: string; readonly grams: number }[] } }).result.rows;

test("the owner allows orders without a bowl at an outlet, stops them again, and the outlet's row shows each", async ({ page }) => {
  await signIn(page);
  const { name } = await anOutlet(page);
  await page.goto(href(routes.orderSettings, {}));
  await expect(page.getByRole('heading', { name: 'Order settings' })).toBeVisible();
  const row = page.getByTestId('order-setting').filter({ hasText: name });
  await expect(row).toContainText('Not allowed');
  const allow = page.getByLabel('Allow orders without a bowl');
  await page.getByLabel('Outlet', { exact: true }).selectOption({ label: name });
  for (const to of [true, false]) {
    await allow.setChecked(to);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(SAVED)).toBeVisible();
    await expect(row).toContainText(to ? 'Allowed' : 'Not allowed');
  }
});

test("an outlet manager allows orders without a bowl at the outlet they manage, off until then, and reads that the kiosks take it within a minute; the cloud refuses them another outlet's", async ({ browser, page }) => {
  const { mine, other, manager } = await aManager(browser, page);
  await openFromMenu(manager, 'Order settings');
  await expect(manager.getByRole('heading', { name: 'Order settings', level: 1 })).toBeVisible();
  await expect(manager.getByText("What each outlet's kiosks take in an order. A change takes effect on the kiosks within a minute.")).toBeVisible();
  const row = manager.getByTestId('order-setting').filter({ hasText: mine.name });
  await expect(row.getByRole('cell')).toHaveText([mine.name, '200 g', 'Not allowed', '45 s, then 20 s']);
  await expect(manager.getByTestId('order-setting').filter({ hasText: other.name })).toHaveCount(0);
  await expect(manager.getByText('When allowed, a customer can order only drinks or snacks. When not allowed, the kiosk asks for a bowl first.')).toBeVisible();

  await manager.getByLabel('Outlet', { exact: true }).selectOption({ label: mine.name });
  const allow = manager.getByLabel('Allow orders without a bowl');
  await expect(allow).not.toBeChecked();
  await allow.check();
  await manager.getByRole('button', { name: 'Save' }).click();
  await expect(manager.getByText(SAVED)).toBeVisible();
  await expect(row.getByRole('cell')).toHaveText([mine.name, '200 g', 'Allowed', '45 s, then 20 s']);
  await manager.reload();
  await expect(row.getByRole('cell')).toHaveText([mine.name, '200 g', 'Allowed', '45 s, then 20 s']);
  await expect(manager.getByLabel('Minimum bowl (g)')).toHaveCount(0);

  expect(await send(manager, 'bill-and-receipt', 'set-orders-without-a-bowl', { outletId: other.outletId, allowed: true })).toMatchObject({ outcome: 'refused', refusal: 'outside your outlets' });
  await manager.context().close();
});

test("the owner sets a 250 g minimum bowl at each outlet, and a minimum out of range is refused in words", async ({ page }) => {
  await signIn(page);
  const first = await anOutlet(page);
  const second = await anOutlet(page);
  await openFromMenu(page, 'Order settings');
  await expect(page.getByRole('heading', { name: 'Order settings', level: 1 })).toBeVisible();
  if (test.info().project.name === 'desktop') await expect(page.getByRole('columnheader')).toHaveText(['Outlet', 'Minimum bowl', 'Orders without a bowl', 'Kiosk idle times']);
  const rowOf = (name: string) => page.getByTestId('order-setting').filter({ hasText: name });
  await expect(rowOf(first.name).getByRole('cell')).toHaveText([first.name, '200 g', 'Not allowed', '45 s, then 20 s']);

  await page.getByLabel('Outlet', { exact: true }).selectOption({ label: first.name });
  const minimum = page.getByLabel('Minimum bowl (g)');
  await expect(minimum).toHaveValue('200');
  await expect(page.getByText('The kiosk asks the customer to add more below this weight, and never charges a minimum. From 1 to 2,000 g.')).toBeVisible();

  for (const typed of ['0', '2001', '250.5']) {
    await minimum.fill(typed);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Enter a whole number of grams from 1 to 2,000.')).toBeVisible();
    await expect(rowOf(first.name).getByRole('cell')).toHaveText([first.name, '200 g', 'Not allowed', '45 s, then 20 s']);
  }

  for (const outlet of [first, second]) {
    await page.getByLabel('Outlet', { exact: true }).selectOption({ label: outlet.name });
    await page.getByLabel('Minimum bowl (g)').fill('250');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(SAVED)).toBeVisible();
    await expect(rowOf(outlet.name).getByRole('cell')).toHaveText([outlet.name, '250 g', 'Not allowed', '45 s, then 20 s']);
  }
  await page.reload();
  for (const outlet of [first, second]) await expect(rowOf(outlet.name).getByRole('cell')).toHaveText([outlet.name, '250 g', 'Not allowed', '45 s, then 20 s']);
  await page.getByLabel('Outlet', { exact: true }).selectOption({ label: second.name });
  await expect(page.getByLabel('Minimum bowl (g)')).toHaveValue('250');
});

test("an outlet manager sees their own outlet's minimum bowl as a figure with no control to change it, and the cloud refuses their change and shows them no other outlet's", async ({ browser, page }) => {
  const { mine, other, manager } = await aManager(browser, page);
  for (const [outlet, grams] of [[mine, 250], [other, 300]] as const) {
    expect(await send(page, 'bill-and-receipt', 'set-minimum-weight', { outletId: outlet.outletId, grams })).toMatchObject({ outcome: 'accepted' });
  }

  await openFromMenu(manager, 'Order settings');
  await expect(manager.getByRole('heading', { name: 'Order settings', level: 1 })).toBeVisible();
  if (test.info().project.name === 'desktop') await expect(manager.getByRole('columnheader')).toHaveText(['Outlet', 'Minimum bowl', 'Orders without a bowl', 'Kiosk idle times']);
  const row = manager.getByTestId('order-setting').filter({ hasText: mine.name });
  await expect(row.getByRole('cell')).toHaveText([mine.name, '250 g', 'Not allowed', '45 s, then 20 s']);
  await expect(manager.getByTestId('order-setting').filter({ hasText: other.name })).toHaveCount(0);

  await manager.getByLabel('Outlet', { exact: true }).selectOption({ label: mine.name });
  await expect(manager.getByLabel('Allow orders without a bowl')).toBeVisible();
  await expect(manager.getByLabel('Minimum bowl (g)')).toHaveCount(0);

  expect(await send(manager, 'bill-and-receipt', 'set-minimum-weight', { outletId: mine.outletId, grams: 300 })).toMatchObject({ outcome: 'not allowed' });
  await manager.reload();
  await expect(row.getByRole('cell')).toHaveText([mine.name, '250 g', 'Not allowed', '45 s, then 20 s']);
  expect((await rowsOf(manager, 'minimum-weights')).map((shown) => shown.outletId)).toEqual([mine.outletId]);
  expect((await rowsOf(page, 'minimum-weights')).map((shown) => shown.outletId)).toEqual(expect.arrayContaining([mine.outletId, other.outletId]));
  await manager.context().close();
});

test("an outlet manager sets how long their outlet's kiosks wait before they ask a diner to continue, and how long they count down; a time out of range is refused in words", async ({ browser, page }) => {
  const { mine, other, manager } = await aManager(browser, page);
  await openFromMenu(manager, 'Order settings');
  const row = manager.getByTestId('order-setting').filter({ hasText: mine.name });
  await expect(row.getByRole('cell')).toHaveText([mine.name, '200 g', 'Not allowed', '45 s, then 20 s']);
  await manager.getByLabel('Outlet', { exact: true }).selectOption({ label: mine.name });
  const askAfter = manager.getByLabel('Ask to continue after (seconds)');
  const countdown = manager.getByLabel('Countdown before the order ends (seconds)');
  await expect(askAfter).toHaveValue('45');
  await expect(countdown).toHaveValue('20');
  await expect(manager.getByText('When an order sits this long with no touch, scan or new weight, the kiosk asks "Would you like to continue?". From 10 to 600 seconds.')).toBeVisible();

  await askAfter.fill('5');
  await manager.getByRole('button', { name: 'Save' }).click();
  await expect(manager.getByText('Enter a whole number of seconds from 10 to 600.')).toBeVisible();
  await expect(row.getByRole('cell')).toHaveText([mine.name, '200 g', 'Not allowed', '45 s, then 20 s']);

  await askAfter.fill('30');
  await countdown.fill('10');
  await manager.getByRole('button', { name: 'Save' }).click();
  await expect(manager.getByText(SAVED)).toBeVisible();
  await expect(row.getByRole('cell')).toHaveText([mine.name, '200 g', 'Not allowed', '30 s, then 10 s']);
  await manager.reload();
  await expect(row.getByRole('cell')).toHaveText([mine.name, '200 g', 'Not allowed', '30 s, then 10 s']);
  expect(await send(manager, 'bill-and-receipt', 'set-station-idle-times', { outletId: other.outletId, askAfterSeconds: 30, countdownSeconds: 10 })).toMatchObject({ outcome: 'refused', refusal: 'outside your outlets' });
  await manager.context().close();
});
