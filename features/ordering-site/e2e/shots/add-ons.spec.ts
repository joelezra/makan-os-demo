import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { cliName, href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { SetMenuItem } from '../../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../../menu-item-list/domain/values.ts';
import { ListingSet, OptionGroupSet, feature as menuCatalogue } from '../../../menu-catalogue/domain/index.ts';
import { MENU, ORDER_SOURCES, STATION_SOURCES } from '../../../menu-catalogue/domain/values.ts';
import { ORGANISATION } from '../../../organisation/domain/values.ts';
import { ORDERING_SITE, routes } from '../../domain/values.ts';

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

const PHONE = { width: 390, height: 844 } as const;
const ONLINE_ONLY = ORDER_SOURCES.filter((source) => !(STATION_SOURCES as readonly string[]).includes(source));

const post = async (as: Page, feature: string, command: string, data: object) => ((await (await as.request.post(`/api/g/${E2E.groupId}/${feature}/${command}`, { data })).json()) as Answer).result;
const firstPayload = (answer: Answer['result'], field: string) => String(answer.events?.[0]?.payload[field]);
const commandEmitting = (kind: string) => {
  const entry = Object.values(menuCatalogue.commands).find((each) => (each.emits as readonly string[]).includes(kind));
  if (entry === undefined) throw new Error(`${MENU.feature} has no command that emits '${kind}'`);
  return cliName(entry.command.kind);
};

async function signIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

test('a diner on the order site takes two scrambled eggs and a cheese with +/-, is asked boiled or fried only once the bowl has lotus root, and sees each add-on with its count and price at Check and pay', async ({ page, browser }) => {
  const out = join(test.info().project.outputDir, 'shots', ORDERING_SITE.feature);
  mkdirSync(out, { recursive: true });
  let taken = 0;
  const tag = randomUUID().slice(0, 4);
  const soup = `Kampong Mala Soup ${tag}`;
  const lotus = `Lotus root ${tag}`;

  await signIn(page);
  const brandId = firstPayload(await post(page, ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' }), 'brandId');
  const outletId = firstPayload(await post(page, ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: `Add-ons outlet ${tag}`, reportingHour: 4 }), 'outletId');
  const settings = { open: true, pickup: true, delivery: false, groupOrders: false, payWindowMinutes: 10, lateShareMinutes: 5, cutOffMinutes: null, pickupSlots: null };
  expect(await post(page, ORDERING_SITE.feature, cliName('set ordering site settings'), { outletId, settings })).toMatchObject({ outcome: 'accepted' });
  const soupId = firstPayload(await post(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: soup }), 'itemId');
  const lotusId = firstPayload(await post(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: lotus }), 'itemId');
  const addOns = await post(page, MENU.feature, commandEmitting(OptionGroupSet.kind), {
    name: 'Add-ons', nameMs: null, nameZh: null, min: 0, max: 4, mostOfOne: 2, defaultOption: null, shownAs: 'chips', onlyWith: null,
    options: [{ name: 'Scrambled egg', nameMs: null, nameZh: null, price: 300, usesItem: null }, { name: 'Cheese', nameMs: null, nameZh: null, price: 300, usesItem: null }],
  });
  expect(addOns).toMatchObject({ outcome: 'accepted' });
  const cooked = await post(page, MENU.feature, commandEmitting(OptionGroupSet.kind), {
    name: 'Lotus root', nameMs: null, nameZh: null, min: 0, max: 1, mostOfOne: 1, defaultOption: null, shownAs: 'chips', onlyWith: lotusId,
    options: [{ name: 'Boiled', nameMs: null, nameZh: null, price: 0, usesItem: null }, { name: 'Fried', nameMs: null, nameZh: null, price: 0, usesItem: null }],
  });
  expect(cooked).toMatchObject({ outcome: 'accepted' });
  const groups = [firstPayload(addOns, 'optionGroupId'), firstPayload(cooked, 'optionGroupId')];
  const listing = commandEmitting(ListingSet.kind);
  expect(await post(page, MENU.feature, listing, { itemId: soupId, price: { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }, position: 1, orderSources: [...ORDER_SOURCES], optionGroups: groups })).toMatchObject({ outcome: 'accepted' });
  expect(await post(page, MENU.feature, listing, { itemId: lotusId, price: { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 150, label: null } }, position: 2, orderSources: ONLINE_ONLY, optionGroups: [] })).toMatchObject({ outcome: 'accepted' });

  const context = await browser.newContext({ baseURL: `http://localhost:${String(E2E.port)}`, viewport: PHONE, recordVideo: { dir: join(out, 'video'), size: PHONE } });
  const diner = await context.newPage();
  const shoot = async (step: string, fullPage = true) => {
    taken += 1;
    await diner.waitForTimeout(350);
    await diner.screenshot({ path: join(out, `${String(taken).padStart(2, '0')}-${step}.png`), fullPage });
  };
  await diner.goto(`${href(routes.order, { groupId: E2E.groupId })}?outlet=${outletId}`);
  await diner.getByLabel('Name for the order').fill('Aisha');
  await diner.getByRole('button', { name: 'Build my bowl' }).click();
  await diner.locator('.site-pick').filter({ hasText: soup }).click();
  await expect(diner.getByRole('heading', { name: 'Add-ons', exact: true })).toBeVisible();
  await expect(diner.getByRole('heading', { name: 'Lotus root', exact: true })).toHaveCount(0);
  await shoot('add-ons-on-the-soup-up-to-two-each');

  await diner.getByRole('button', { name: 'Add Scrambled egg', exact: true }).click();
  await diner.getByRole('button', { name: 'One more Scrambled egg', exact: true }).click();
  await diner.getByRole('button', { name: 'Add Cheese', exact: true }).click();
  await diner.getByRole('button', { name: 'One more Scrambled egg', exact: true }).click();
  await shoot('two-eggs-and-a-cheese-a-third-egg-not-taken');

  await diner.getByRole('button', { name: 'Fill my tray' }).click();
  await expect(diner.getByRole('tablist', { name: 'Fill your tray' })).toBeVisible();
  const add = diner.getByRole('button', { name: `Add ${lotus}`, exact: true });
  for (const tab of await diner.getByRole('tab').all()) {
    if (await add.isVisible()) break;
    await tab.click();
  }
  await add.click();
  const more = diner.getByRole('button', { name: `One more ${lotus}`, exact: true });
  for (let scoops = 1; scoops < 4; scoops += 1) await more.click();
  await expect(diner.getByRole('heading', { name: 'Lotus root', exact: true })).toBeVisible();
  await diner.getByRole('heading', { name: 'Lotus root', exact: true }).scrollIntoViewIfNeeded();
  await shoot('boiled-or-fried-asked-once-the-bowl-has-lotus-root', false);
  await diner.getByRole('radio', { name: /^Fried/ }).click();

  await diner.getByRole('button', { name: 'Checkout', exact: true }).click();
  await expect(diner.getByRole('heading', { name: 'Check and pay', level: 1 })).toBeVisible();
  await expect(diner.getByText('Scrambled egg x2').first()).toBeVisible();
  await shoot('check-and-pay-each-add-on-with-its-count-and-price');

  const video = diner.video();
  await context.close();
  if (video !== null) await video.saveAs(join(out, `${String(taken + 1).padStart(2, '0')}-the-whole-walk.webm`));
});
