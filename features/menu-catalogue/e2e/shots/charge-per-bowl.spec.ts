import { randomUUID } from 'node:crypto';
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

const post = async (as: Page, feature: string, command: string, data: object) => ((await (await as.request.post(`/api/g/${E2E.groupId}/${feature}/${command}`, { data })).json()) as Answer).result;

test("the owner sees a base's charge per bowl on the Menu page and takes it off, so the price is by weight alone", async ({ page }) => {
  const out = join(test.info().project.outputDir, 'shots', MENU.feature);
  let taken = 0;
  const shoot = async (step: string) => {
    taken += 1;
    await page.screenshot({ path: join(out, `${String(taken).padStart(2, '0')}-${step}.png`), fullPage: true });
  };

  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();

  const base = `Kampong Mala Stir-Fry ${randomUUID().slice(0, 4)}`;
  const listed = await post(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: base });
  const itemId = String(listed.events?.[0]?.payload['itemId']);
  const price = { section: 'base', senPer100g: 700, fixedAmount: 300, spice: true };
  expect(await post(page, MENU.feature, 'set-listing', { itemId, price, position: 7, orderSources: STATION_SOURCES, optionGroups: [] })).toMatchObject({ outcome: 'accepted' });

  await page.goto(href(routes.menu, {}));
  const row = page.getByTestId('price-row').filter({ hasText: base });
  await expect(row).toContainText('RM3.50/50g, plus RM3 a bowl');
  await row.scrollIntoViewIfNeeded();
  await shoot('soup-prices-with-a-charge-per-bowl');

  await row.getByRole('button', { name: `Change the price of ${base}` }).click();
  const form = page.getByRole('form', { name: `Change the price of ${base}` });
  await expect(form.getByLabel(/Charge per bowl/)).toHaveValue('3.00');
  await shoot('change-form-shows-the-charge');

  await form.getByLabel(/Charge per bowl/).fill('0');
  await shoot('charge-typed-as-zero');
  await form.getByRole('button', { name: 'Save price' }).click();
  await expect(row).not.toContainText('a bowl');
  await expect(row).toContainText('RM3.50/50g');
  await shoot('price-by-weight-alone');
});
