import { expect, test, type Browser, type Page } from '@playwright/test';
import { cliName } from '@makan/contracts';
import { E2E, fresh, freshId, openFromMenu } from '@makan/command-center/e2e';
import { MinimumWeightSet, feature as billAndReceipt } from '../../bill-and-receipt/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';

interface Answer {
  readonly result: { readonly outcome: string; readonly refusal?: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}
interface Login {
  readonly email: string;
  readonly password: string;
}

const SAVED = 'Saved. It takes effect on the kiosks within a minute.';
const PASSWORD = 'demo password for e2e only';

async function signIn(page: Page, login: Login = E2E.staff): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(login.email);
  await page.getByLabel('Password').fill(login.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

const commandEmitting = (event: { readonly kind: string }): string => cliName(Object.values(billAndReceipt.commands).find((entry) => entry.emits.some((emitted) => emitted === event.kind))?.command.kind ?? '');
const setMinimumWeight = commandEmitting(MinimumWeightSet);

const send = async (as: Page, feature: string, op: string, data: object) => ((await (await as.request.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as Answer).result;

async function anOutlet(page: Page): Promise<{ readonly outletId: string; readonly name: string }> {
  const brand = await send(page, ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' });
  const name = fresh('Outlet');
  const outlet = await send(page, ORGANISATION.feature, ORGANISATION.setOutlet, { brandId: String(brand.events?.[0]?.payload['brandId']), name, reportingHour: 4 });
  return { outletId: String(outlet.events?.[0]?.payload['outletId']), name };
}

async function account(browser: Browser, page: Page, role: 'operations-manager' | 'outlet-manager', outletIds: readonly string[]): Promise<Page> {
  const login = { email: `${fresh(`${role}-`)}@ngj.example`, password: PASSWORD };
  const added = await page.request.post(`/api/g/${E2E.groupId}/staff-accounts`, { data: { ...login, role, ...(outletIds.length > 0 && { outletIds }) } });
  expect([role, added.status()], `the owner adds an account of role ${role}`).toEqual([role, 201]);
  const theirs = await (await browser.newContext()).newPage();
  await signIn(theirs, login);
  return theirs;
}

test("B12: an operations manager sees every outlet's order settings and the stock locations, sets an outlet's minimum weight, adds an outlet manager and is refused adding an owner; an outlet manager reads their own outlet's settings and cannot change its minimum weight", async ({ browser, page }) => {
  await signIn(page);
  const first = await anOutlet(page);
  const second = await anOutlet(page);
  const operations = await account(browser, page, 'operations-manager', []);
  const manager = await account(browser, page, 'outlet-manager', [first.outletId]);

  await openFromMenu(operations, 'Order settings');
  await expect(operations.getByRole('heading', { name: 'Order settings', level: 1 })).toBeVisible();
  const rowOf = (as: Page, name: string) => as.getByTestId('order-setting').filter({ hasText: name });
  await expect(rowOf(operations, first.name).getByRole('cell')).toHaveText([first.name, '200 g', 'Not allowed', '45 s, then 20 s']);
  await expect(rowOf(operations, second.name).getByRole('cell')).toHaveText([second.name, '200 g', 'Not allowed', '45 s, then 20 s']);

  for (const outlet of [first, second]) {
    await operations.getByLabel('Outlet', { exact: true }).selectOption({ label: outlet.name });
    await operations.getByLabel('Minimum bowl (g)').fill('250');
    await operations.getByRole('button', { name: 'Save' }).click();
    await expect(operations.getByText(SAVED)).toBeVisible();
    await expect(rowOf(operations, outlet.name).getByRole('cell')).toHaveText([outlet.name, '250 g', 'Not allowed', '45 s, then 20 s']);
  }
  await operations.reload();
  await expect(rowOf(operations, second.name).getByRole('cell')).toHaveText([second.name, '250 g', 'Not allowed', '45 s, then 20 s']);

  await openFromMenu(operations, 'Stock locations');
  await expect(operations.getByRole('heading', { name: 'Stock locations', level: 1 })).toBeVisible();

  expect(await send(operations, 'staff', 'add-staff', { staffId: freshId(), role: 'owner' })).toMatchObject({ outcome: 'refused', refusal: 'owner only' });
  const hired = await operations.request.post(`/api/g/${E2E.groupId}/staff-accounts`, { data: { email: `${fresh('hired-')}@ngj.example`, password: PASSWORD, role: 'outlet-manager', outletIds: [second.outletId] } });
  expect(hired.status()).toBe(201);
  const refusedAccount = await operations.request.post(`/api/g/${E2E.groupId}/staff-accounts`, { data: { email: `${fresh('refused-')}@ngj.example`, password: PASSWORD, role: 'owner' } });
  expect([refusedAccount.status(), await refusedAccount.json()]).toEqual([409, { outcome: 'refused', refusal: 'owner only' }]);

  await openFromMenu(manager, 'Order settings');
  await expect(rowOf(manager, first.name).getByRole('cell')).toHaveText([first.name, '250 g', 'Not allowed', '45 s, then 20 s']);
  await expect(rowOf(manager, second.name)).toHaveCount(0);
  await manager.getByLabel('Outlet', { exact: true }).selectOption({ label: first.name });
  await expect(manager.getByLabel('Allow orders without a bowl')).toBeVisible();
  await expect(manager.getByLabel('Minimum bowl (g)')).toHaveCount(0);
  expect((await send(manager, billAndReceipt.name, setMinimumWeight, { outletId: first.outletId, grams: 300 })).outcome).toBe('not allowed');

  await operations.context().close();
  await manager.context().close();
});
