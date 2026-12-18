import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { cliName, href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { SetMenuItem } from '../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import { MENU, STATION_SOURCES, routes } from '../domain/values.ts';

interface Answer {
  readonly result: {
    readonly outcome: string;
    readonly events?: readonly { readonly payload: Record<string, unknown> }[];
    readonly rows?: readonly { readonly itemId: string; readonly price: object | null }[];
  };
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

const post = async (as: Page, feature: string, command: string, data: object) => ((await (await as.request.post(`/api/g/${E2E.groupId}/${feature}/${command}`, { data })).json()) as Answer).result;
const menuItems = async (as: Page) => ((await (await as.request.get(`/api/g/${E2E.groupId}/${MENU.feature}/show/${MENU.menuItems}`)).json()) as Answer).result.rows ?? [];

test('the owner reads each soup priced per 50 g on the menu page and changes one; a price that is not a price is refused in words', async ({ page }) => {
  const soup = `Dry mala ${randomUUID().slice(0, 6)}`;
  await signIn(page);
  const listed = await post(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: soup });
  const itemId = String(listed.events?.[0]?.payload['itemId']);
  const price = { section: 'base', senPer100g: 700, fixedAmount: 300, spice: true };
  expect(await post(page, MENU.feature, 'set-listing', { itemId, price, position: 5, orderSources: STATION_SOURCES, optionGroups: [] })).toMatchObject({ outcome: 'accepted' });

  await page.goto(href(routes.menu, {}));
  await expect(page.getByRole('heading', { name: 'Soup prices', level: 2 })).toBeVisible();
  const row = page.getByTestId('price-row').filter({ hasText: soup });
  await expect(row).toContainText('RM3.50/50g, plus RM3 a bowl');

  await row.getByRole('button', { name: `Change the price of ${soup}` }).click();
  const form = page.getByRole('form', { name: `Change the price of ${soup}` });
  const field = form.getByLabel(/Price per 50 g/);
  await expect(field).toHaveValue('3.50');
  await field.fill('three');
  await form.getByRole('button', { name: 'Save price' }).click();
  await expect(form.getByText('Type a price above zero, like 3.50.')).toBeVisible();

  await field.fill('4.20');
  await form.getByRole('button', { name: 'Save price' }).click();
  await expect(row).toContainText('RM4.20/50g, plus RM3 a bowl');
  const stored = (await menuItems(page)).find((held) => held.itemId === itemId);
  expect(stored?.price).toEqual({ section: 'base', senPer100g: 840, fixedAmount: 300, spice: true });
});

test('the owner takes a base\'s charge per bowl off from the menu page, and a charge that is not money is refused in words', async ({ page }) => {
  const soup = `Stir-fry ${randomUUID().slice(0, 6)}`;
  await signIn(page);
  const listed = await post(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: soup });
  const itemId = String(listed.events?.[0]?.payload['itemId']);
  const price = { section: 'base', senPer100g: 700, fixedAmount: 300, spice: true };
  expect(await post(page, MENU.feature, 'set-listing', { itemId, price, position: 6, orderSources: STATION_SOURCES, optionGroups: [] })).toMatchObject({ outcome: 'accepted' });

  await page.goto(href(routes.menu, {}));
  const row = page.getByTestId('price-row').filter({ hasText: soup });
  await expect(row).toContainText('RM3.50/50g, plus RM3 a bowl');

  await row.getByRole('button', { name: `Change the price of ${soup}` }).click();
  const form = page.getByRole('form', { name: `Change the price of ${soup}` });
  const charge = form.getByLabel(/Charge per bowl/);
  await expect(charge).toHaveValue('3.00');
  await charge.fill('three');
  await form.getByRole('button', { name: 'Save price' }).click();
  await expect(form.getByText('Type a charge like 3.00, or 0 for none.')).toBeVisible();

  await charge.fill('0');
  await form.getByRole('button', { name: 'Save price' }).click();
  await expect(row).toContainText('RM3.50/50g');
  await expect(row).not.toContainText('a bowl');
  const stored = (await menuItems(page)).find((held) => held.itemId === itemId);
  expect(stored?.price).toEqual({ section: 'base', senPer100g: 700, fixedAmount: 0, spice: true });
});

test('the owner reads add-ons each and a weighed ingredient per 50 g, and changes both from the menu page', async ({ page }) => {
  const tag = randomUUID().slice(0, 6);
  const egg = `Egg ${tag}`;
  const lotus = `Lotus ${tag}`;
  await signIn(page);
  const listedEgg = await post(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: egg });
  const eggId = String(listedEgg.events?.[0]?.payload['itemId']);
  const listedLotus = await post(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: lotus });
  const lotusId = String(listedLotus.events?.[0]?.payload['itemId']);
  expect(await post(page, MENU.feature, 'set-listing', { itemId: eggId, price: { section: 'add-on', unitPrice: 200 }, position: 9, orderSources: STATION_SOURCES, optionGroups: [] })).toMatchObject({ outcome: 'accepted' });
  const lotusPrice = { section: 'ingredient', sold: { per: 'portion', grams: 100, price: 700, label: null } };
  expect(await post(page, MENU.feature, 'set-listing', { itemId: lotusId, price: lotusPrice, position: 9, orderSources: ['ordering site'], optionGroups: [] })).toMatchObject({ outcome: 'accepted' });

  await page.goto(href(routes.menu, {}));
  await expect(page.getByRole('heading', { name: 'Add-on, drink and ingredient prices', level: 2 })).toBeVisible();
  const eggRow = page.getByTestId('other-price-row').filter({ hasText: egg });
  const lotusRow = page.getByTestId('other-price-row').filter({ hasText: lotus });
  await expect(eggRow).toContainText('RM2 each');
  await expect(lotusRow).toContainText('RM3.50/50g, in 100 g portions');

  await eggRow.getByRole('button', { name: `Change the price of ${egg} (Add-on)` }).click();
  const eggForm = page.getByRole('form', { name: `Change the price of ${egg} (Add-on)` });
  await expect(eggForm.getByLabel(/Price each/)).toHaveValue('2.00');
  await eggForm.getByLabel(/Price each/).fill('2.50');
  await eggForm.getByRole('button', { name: 'Save price' }).click();
  await expect(eggRow).toContainText('RM2.50 each');

  await lotusRow.getByRole('button', { name: `Change the price of ${lotus} (Ingredient)` }).click();
  const lotusForm = page.getByRole('form', { name: `Change the price of ${lotus} (Ingredient)` });
  const field = lotusForm.getByLabel(/Price per 50 g/);
  await expect(field).toHaveValue('3.50');
  await field.fill('3.80');
  await lotusForm.getByRole('button', { name: 'Save price' }).click();
  await expect(lotusRow).toContainText('RM3.80/50g, in 100 g portions');

  const rows = await menuItems(page);
  expect(rows.find((held) => held.itemId === eggId)?.price).toEqual({ section: 'add-on', unitPrice: 250 });
  expect(rows.find((held) => held.itemId === lotusId)?.price).toEqual({ ...lotusPrice, sold: { ...lotusPrice.sold, price: 760 } });
});
