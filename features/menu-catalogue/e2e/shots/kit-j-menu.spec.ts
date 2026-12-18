import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { cliName, href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { SetMenuItem } from '../../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../../menu-item-list/domain/values.ts';
import { MENU, STATION_SOURCES, routes } from '../../domain/values.ts';

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

const namesOn = async (as: Page) => {
  await as.goto(href(routes.menu, {}));
  await expect(as.getByTestId('spice-section')).toBeVisible();
  return new Set((await as.getByTestId('price-row').locator('td:first-child').allInnerTexts()).map((name) => name.split('\n')[0]?.trim() ?? ''));
};

const post = async (as: Page, feature: string, command: string, data: object) => ((await (await as.request.post(`/api/g/${E2E.groupId}/${feature}/${command}`, { data })).json()) as Answer).result;

const SIZES = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
] as const;

test('the Menu page in look J, on a desk and on a phone, with a price form and a mistake in it', async ({ page }) => {
  const out = join(test.info().project.outputDir, 'shots', 'kit-j');
  const view = async (size: string, step: string) => {
    await page.screenshot({ path: join(out, `${size}-${step}.png`) });
  };
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();

  const mala = { name: 'Mala Soup J', price: { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }, position: 21 };
  const soups = [
    mala,
    { name: 'Tomato Soup J', price: { section: 'base', senPer100g: 640, fixedAmount: 300, spice: false }, position: 22 },
    { name: 'Herbal Soup J', price: { section: 'base', senPer100g: 760, fixedAmount: 0, spice: true }, position: 23 },
  ];
  const already = await namesOn(page);
  for (const soup of soups.filter((each) => !already.has(each.name))) {
    const listed = await post(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: soup.name });
    const itemId = String(listed.events?.[0]?.payload['itemId']);
    expect(await post(page, MENU.feature, 'set-listing', { itemId, price: soup.price, position: soup.position, orderSources: STATION_SOURCES, optionGroups: [] })).toMatchObject({ outcome: 'accepted' });
  }

  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto(href(routes.menu, {}));
    const row = page.getByTestId('price-row').filter({ hasText: mala.name });
    await expect(row).toBeVisible();
    await view(size.name, '0-screen');
    for (const section of ['add-menu-item', 'items-section', 'spice-section', 'price-section', 'other-price-section', 'tray-section']) {
      await page.getByTestId(section).scrollIntoViewIfNeeded();
      await view(size.name, `1-${section}`);
    }

    await row.getByRole('button', { name: `Change the price of ${mala.name}` }).click();
    const form = page.getByRole('form', { name: `Change the price of ${mala.name}` });
    await form.scrollIntoViewIfNeeded();
    await view(size.name, '2-price-form');

    await form.getByLabel(/per 50 g/i).first().fill('abc');
    await form.getByRole('button', { name: 'Save price' }).click();
    await expect(form.getByText('Type a price above zero, like 3.50.')).toBeVisible();
    await form.scrollIntoViewIfNeeded();
    await view(size.name, '3-price-mistake');
  }
});
