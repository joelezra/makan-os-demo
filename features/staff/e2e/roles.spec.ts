import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { cliName } from '@makan/contracts';
import { href } from '@makan/contracts/client';
import { E2E, openFromMenu, unfoldMenu } from '@makan/command-center/e2e';
import { routes as billRoutes } from '../../bill-and-receipt/domain/values.ts';
import { ChangeCrmSettings, crmSettings, feature as crm } from '../../crm/domain/index.ts';
import { DEFAULT_CRM_SETTINGS, routes as crmRoutes } from '../../crm/domain/values.ts';
import { ListingSet, feature as menuCatalogue } from '../../menu-catalogue/domain/index.ts';
import { MENU, STATION_SOURCES, routes as menuRoutes } from '../../menu-catalogue/domain/values.ts';
import { ItemCreated, feature as menuItemList } from '../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { TokensMade, feature as tokenPool } from '../../token-pool/domain/index.ts';
import { feature as staff } from '../domain/index.ts';

/**
 * The staff journeys as the owner and an outlet manager meet them in the
 * command center (fnb-pos docs/spec/staff-roles.md): each signs in on the
 * sign-in page and reads the menu and the pages it leads to.
 *
 * What a page cannot show yet is set up by the owner's own commands, as the
 * terminal would issue them: the group's outlets (no outlet page), and an
 * outlet manager's account and outlets (no staff page, features/staff has no
 * ui surface). The step each test proves is the signed-in person's.
 */

type Payload = Record<string, string>;

/** Another feature's command by the event it emits, its name read from that feature's manifest (F04). */
const commandEmitting = (feature: { readonly commands: Readonly<Record<string, { readonly command: { readonly kind: string }; readonly emits: readonly string[] }>> }, event: { readonly kind: string }): string =>
  cliName(Object.values(feature.commands).find((entry) => entry.emits.includes(event.kind))?.command.kind ?? '');
/** token-pool's command that makes an outlet's buzzers or clips. */
const makeTokens = commandEmitting(tokenPool, TokensMade);
const setMenuItem = commandEmitting(menuItemList, ItemCreated);
const setListing = commandEmitting(menuCatalogue, ListingSet);
const collagenPrice = { section: 'base', senPer100g: 700, fixedAmount: 0, spice: false };

/** A group's two outlets of this test, named so no other test's are taken for them. */
interface TwoOutlets {
  readonly a: { readonly outletId: string; readonly name: string };
  readonly b: { readonly outletId: string; readonly name: string };
}

async function soupOnSale(api: APIRequestContext, name: string): Promise<string> {
  const { itemId = '' } = await issue(api, MENU_ITEM_LIST.feature, setMenuItem, { name });
  await issue(api, MENU.feature, setListing, { itemId, position: 0, price: collagenPrice, orderSources: STATION_SOURCES, optionGroups: [] });
  return itemId;
}

/** Signs `api` in as the demo group's owner, to set up what no page sets up yet. */
async function ownerApi(api: APIRequestContext): Promise<APIRequestContext> {
  const answer = await api.post('/api/auth/sign-in', { data: { email: E2E.staff.email, password: E2E.staff.password } });
  expect(answer.ok(), await answer.text()).toBe(true);
  return api;
}

/** Issues one of a feature's commands as the owner; the first event's payload. */
async function issue(api: APIRequestContext, feature: string, op: string, data: object): Promise<Payload> {
  const answer = await api.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data });
  const body = (await answer.json()) as { result: { outcome: string; events?: { payload: Payload }[] } };
  expect(body.result.outcome, `${feature} ${op}`).toBe('accepted');
  return body.result.events?.[0]?.payload ?? {};
}

/** A brand with two outlets of this test's own, A and B. */
async function twoOutlets(api: APIRequestContext): Promise<TwoOutlets> {
  const tag = randomUUID().slice(0, 6);
  const { brandId = '' } = await issue(api, ORGANISATION.feature, ORGANISATION.setBrand, { name: `Brand ${tag}` });
  const outlet = async (name: string) => ({ outletId: (await issue(api, ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name, reportingHour: 4 }))['outletId'] ?? '', name });
  return { a: await outlet(`Outlet A ${tag}`), b: await outlet(`Outlet B ${tag}`) };
}

/** An outlet manager of `outletIds`, added by the owner, with a sign-in of their own. */
async function outletManager(api: APIRequestContext, outletIds: readonly string[]): Promise<{ readonly email: string; readonly password: string; readonly staffId: string }> {
  const login = { email: `manager-${randomUUID().slice(0, 8)}@example.com`, password: 'a manager password, test data only' };
  const answer = await api.post(`/api/g/${E2E.groupId}/staff-accounts`, { data: { ...login, role: 'outlet-manager', outletIds } });
  const added = (await answer.json()) as { outcome: string; staffId?: string };
  expect(added.outcome, JSON.stringify(added)).toBe('added');
  return { ...login, staffId: added.staffId ?? '' };
}

/** Signs in on the sign-in page, as a person types it, and waits for the staff home. */
async function signIn(page: Page, login: { readonly email: string; readonly password: string }): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(login.email);
  await page.getByLabel('Password').fill(login.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

/** The names of the staff menu's entries, as a person reads them: the sidebar on a desk, More's sheet on a phone. */
async function menuEntries(page: Page): Promise<readonly string[]> {
  const desk = (page.viewportSize()?.width ?? 1280) >= 640;
  if (!desk) await page.getByRole('button', { name: 'More', exact: true }).click();
  const menu = desk ? page.getByRole('navigation', { name: 'Menu' }) : page.getByRole('dialog');
  await expect(menu.getByRole('link').first()).toBeVisible();
  await unfoldMenu(menu);
  // An entry may carry its count on a line under its name ("Campaigns", "0 live"): its first line is the name.
  const names = (await menu.getByRole('link').allInnerTexts()).map((text) => text.split('\n')[0]?.trim() ?? '');
  if (!desk) await page.keyboard.press('Escape');
  return names;
}

// Not tagged staff.owner-signs-in: that journey names the staff list, and the command center has no staff page yet (features/staff has no ui surface).
test('an owner signs in and sees the whole group: every outlet, the group settings and CRM', async ({ page, request }) => {
  const { a, b } = await twoOutlets(await ownerApi(request));

  await signIn(page, E2E.staff);
  await page.getByRole('button', { name: `Account: ${E2E.staff.email}` }).click();
  await expect(page.getByRole('menu').getByText(E2E.staff.email)).toBeVisible();
  await page.keyboard.press('Escape');

  // CRM and the group's settings, each an entry of the owner's menu; the staff list has no page yet (features/staff: no ui surface).
  const entries = await menuEntries(page);
  expect(entries).toEqual(expect.arrayContaining(['Members', 'Campaigns', 'Vouchers', 'Menu', 'Sign-up settings', 'Payment settings', 'Order settings', 'Pictures', 'Kiosk', 'Sold out', 'Kitchen']));

  // Every outlet: the Kiosk page offers each outlet the group has, these two among them.
  const outletsRead = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith(`/${ORGANISATION.feature}/show/${ORGANISATION.outlets}`));
  await openFromMenu(page, 'Kiosk');
  const outlets = ((await (await outletsRead).json()) as { result: { rows: readonly { name: string }[] } }).result.rows;
  const picker = page.getByRole('combobox', { name: 'Outlet' });
  await expect(picker.getByRole('option', { name: a.name, exact: true })).toHaveCount(1);
  await expect(picker.getByRole('option', { name: b.name, exact: true })).toHaveCount(1);
  await expect(picker.getByRole('option')).toHaveCount(outlets.length);

  // Each outlet's row on Payment settings, a group setting.
  await openFromMenu(page, 'Payment settings');
  await expect(page.getByTestId('payment-setting').filter({ hasText: a.name })).toHaveCount(1);
  await expect(page.getByTestId('payment-setting').filter({ hasText: b.name })).toHaveCount(1);

  // CRM's campaigns, the owner's alone: an outlet manager has no Campaigns entry and is offered no new one (the third test).
  await openFromMenu(page, 'Campaigns');
  await expect(page.getByRole('heading', { name: 'Campaigns', level: 1 })).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: 'New campaign' })).toBeVisible();
});

// Not tagged staff.outlet-manager-scope: that journey's closing and reopening the day, binding a kiosk, and another outlet's day, stations and tallies are not driven here.
test("an outlet manager reads only their outlet's buzzers and payment settings, and a make at an outlet taken from them is refused", async ({ page, request }) => {
  const api = await ownerApi(request);
  const { a, b } = await twoOutlets(api);
  // Buzzers at both: two at A, five at B, so the page shows whose they are.
  await issue(api, tokenPool.name, makeTokens, { outletId: a.outletId, kind: 'buzzer', count: 2 });
  await issue(api, tokenPool.name, makeTokens, { outletId: b.outletId, kind: 'buzzer', count: 5 });
  const manager = await outletManager(api, [a.outletId]);

  await signIn(page, manager);
  const entries = await menuEntries(page);
  for (const theirs of ['Kiosk', 'Payment settings']) expect(entries, `${theirs} is an outlet manager's`).toContain(theirs);
  for (const owners of ['Menu', 'Campaigns', 'Vouchers', 'Sign-up settings', 'Pictures', 'Feedback']) expect(entries, `${owners} is the owner's`).not.toContain(owners);

  // Payment settings: their outlet's row, none of B's.
  await openFromMenu(page, 'Payment settings');
  await expect(page.getByTestId('payment-setting').filter({ hasText: a.name })).toHaveCount(1);
  await expect(page.getByTestId('payment-setting').filter({ hasText: b.name })).toHaveCount(0);

  // Their outlet's buzzers and clips, with no outlet to pick and nothing of B's.
  await openFromMenu(page, 'Kiosk');
  const buzzers = page.getByRole('region', { name: 'Buzzers' });
  await expect(buzzers.getByRole('definition')).toHaveText(['2', '1 to 2']);
  await expect(page.getByRole('combobox', { name: 'Outlet' })).toHaveCount(0);
  await expect(page.getByText(b.name)).toHaveCount(0);

  // The owner moves them to B while their Kiosk page for A is open: making buzzers at A is now outside their outlets.
  await issue(api, staff.name, cliName(staff.commands['set staff outlets'].command.kind), { staffId: manager.staffId, outletIds: [b.outletId] });
  await buzzers.getByRole('textbox', { name: 'How many to make' }).fill('1');
  await buzzers.getByRole('button', { name: 'Make more' }).click();
  await expect(buzzers.getByText('This makes buzzer 3.')).toBeVisible();
  const made = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().includes(`/${tokenPool.name}/${makeTokens}`));
  await buzzers.getByRole('button', { name: 'Make them' }).click();
  expect(((await (await made).json()) as { result: unknown }).result).toEqual({ outcome: 'refused', refusal: 'outside your outlets' });
  // The page tells them it failed, and nothing is made. Which words it shows is task 417's (today's say to try again, which can never work).
  await expect(buzzers.getByRole('alert')).toBeVisible();
  await expect(buzzers.getByRole('definition')).toHaveText(['2', '1 to 2']);

  // At once, with no sign-out: the page read again is B's, the outlet they run now, and A's is gone.
  await page.reload();
  await expect(buzzers.getByRole('definition')).toHaveText(['5', '1 to 5']);
  await expect(page.getByRole('combobox', { name: 'Outlet' })).toHaveCount(0);
});

// Not tagged staff.owner-only: that journey names six owner-only settings; this covers the menu and CRM set-up only.
test('the menu and CRM set-up pages offer an outlet manager no change', async ({ page, browser, request }) => {
  // A soup on the group's menu, so the menu page has a row to change.
  const soup = `Collagen soup ${randomUUID().slice(0, 6)}`;
  await soupOnSale(await ownerApi(request), soup);

  // The owner changes the menu from its page, and has the sign-up limit to change.
  await signIn(page, E2E.staff);
  await openFromMenu(page, 'Menu');
  const ownersRow = page.getByTestId('spice-row').filter({ hasText: soup });
  await expect(ownersRow).toContainText('No spice level');
  await ownersRow.getByRole('button', { name: `Offer a spice level on ${soup}` }).click();
  await expect(ownersRow).toContainText('Offers a spice level');
  await openFromMenu(page, 'Sign-up settings');
  await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(1);

  // An outlet manager: each page by its address offers no change, and none of it is in their menu (at the end).
  const manager = await (await browser.newContext()).newPage();
  await signIn(manager, E2E.outletManager);
  await manager.goto(href(menuRoutes.menu, {}));
  await expect(manager.getByRole('heading', { name: 'Menu', level: 1 })).toBeVisible();
  const row = manager.getByTestId('spice-row').filter({ hasText: soup });
  await expect(row).toContainText('Offers a spice level');
  await expect(row.getByRole('button')).toHaveCount(0);
  await expect(manager.getByText('Only an owner or an operations manager changes the menu.')).toBeVisible();

  await manager.goto(href(crmRoutes.signUpSettings, {}));
  await expect(manager.getByText("Only an owner or an operations manager changes the daily limit.")).toBeVisible();
  await expect(manager.getByRole('main').getByRole('textbox')).toHaveCount(0);
  // Campaigns and Vouchers by their address: no control to add one. The words these pages show an outlet manager are wrong (they say "for managers"), left to task 417.
  await manager.goto(href(crmRoutes.campaigns, {}));
  await expect(manager.getByRole('heading', { name: 'Campaigns', level: 1 })).toBeVisible();
  await expect(manager.getByRole('main').getByRole('button', { name: 'New campaign' })).toHaveCount(0);
  await manager.goto(href(crmRoutes.vouchers, {}));
  await expect(manager.getByRole('heading', { name: 'Vouchers', level: 1 })).toBeVisible();
  await expect(manager.getByRole('main').getByRole('button', { name: /^New/ })).toHaveCount(0);

  // Payment settings stay theirs: the counter outlet's row.
  await manager.goto(href(billRoutes.paymentSettings, {}));
  await expect(manager.getByTestId('payment-setting').filter({ hasText: E2E.outletManager.outlet })).toHaveCount(1);

  const entries = await menuEntries(manager);
  for (const owners of ['Menu', 'Campaigns', 'Vouchers', 'Sign-up settings', 'Pictures', 'Feedback']) expect(entries, `${owners} is the owner's`).not.toContain(owners);
  await manager.context().close();
});

test("an outlet manager's change to the menu or the sign-up limit, sent straight to the cloud, is refused and records nothing", async ({ browser, request }) => {
  const owner = await ownerApi(request);
  const soup = `Collagen soup ${randomUUID().slice(0, 6)}`;
  const itemId = await soupOnSale(owner, soup);
  // A daily limit no other test sets, so seeing it in force could only be this change.
  const limit = 900_000 + Number.parseInt(randomUUID().slice(0, 4), 16);

  const context = await browser.newContext();
  const manager = context.request;
  const signedIn = await manager.post('/api/auth/sign-in', { data: { email: E2E.outletManager.email, password: E2E.outletManager.password } });
  expect(signedIn.ok(), await signedIn.text()).toBe(true);
  const send = async (feature: string, op: string, data: object): Promise<unknown> => ((await (await manager.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as { result: unknown }).result;

  expect(await send(MENU_ITEM_LIST.feature, setMenuItem, { itemId, name: `${soup} renamed` })).toMatchObject({ outcome: 'not allowed' });
  expect(await send(MENU.feature, setListing, { itemId, position: 0, price: { ...collagenPrice, senPer100g: 1, spice: true }, orderSources: STATION_SOURCES, optionGroups: [] })).toMatchObject({ outcome: 'not allowed' });
  expect(await send(crm.name, cliName(ChangeCrmSettings.kind), { settings: { ...DEFAULT_CRM_SETTINGS, maxCodesPerDay: limit } })).toMatchObject({ outcome: 'not allowed' });
  await context.close();

  // The rows, read by the owner after: the soup as the owner set it, and the limit in force is not the manager's.
  const rows = async (feature: string, projection: string): Promise<readonly Record<string, unknown>[]> => ((await (await owner.get(`/api/g/${E2E.groupId}/${feature}/show/${projection}`)).json()) as { result: { rows: readonly Record<string, unknown>[] } }).result.rows;
  const item = (await rows(MENU.feature, MENU.menuItems)).find((row) => row['itemId'] === itemId);
  expect(item).toMatchObject({ name: soup, price: { senPer100g: 700, spice: false } });
  const [settings] = await rows(crm.name, crmSettings.name);
  expect((settings?.['settings'] as { maxCodesPerDay?: number } | undefined)?.maxCodesPerDay ?? DEFAULT_CRM_SETTINGS.maxCodesPerDay).not.toBe(limit);
});
