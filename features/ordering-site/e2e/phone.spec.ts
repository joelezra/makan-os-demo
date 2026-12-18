import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { cliName, href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { SetMenuItem } from '../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import { ListingSet, feature as menuCatalogue } from '../../menu-catalogue/domain/index.ts';
import { MENU, ORDER_SOURCES, STATION_SOURCES } from '../../menu-catalogue/domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { ONLINE_PAYMENT_SEAM, ORDERING_SITE, routes } from '../domain/values.ts';

const PHONE = { width: 390, height: 844 };

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

const post = async (as: Page, feature: string, command: string, data: object) => ((await (await as.request.post(`/api/g/${E2E.groupId}/${feature}/${command}`, { data })).json()) as Answer).result;
const setListing = (() => {
  const entry = Object.values(menuCatalogue.commands).find((each) => (each.emits as readonly string[]).includes(ListingSet.kind));
  if (entry === undefined) throw new Error(`${MENU.feature} has no command that emits '${ListingSet.kind}'`);
  return entry.command;
})();
const ONLINE_ONLY = ORDER_SOURCES.filter((source) => !(STATION_SOURCES as readonly string[]).includes(source));
const firstPayload = (answer: Answer['result'], field: string) => String(answer.events?.[0]?.payload[field]);

async function anOpenOutletWithALongSoup(page: Page, soup: string, ingredient?: string): Promise<string> {
  const brandId = firstPayload(await post(page, ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' }), 'brandId');
  const outletId = firstPayload(await post(page, ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: `Phone outlet ${randomUUID().slice(0, 6)}`, reportingHour: 4 }), 'outletId');
  const settings = { open: true, pickup: true, delivery: false, groupOrders: false, payWindowMinutes: 10, lateShareMinutes: 5, cutOffMinutes: null, pickupSlots: null };
  expect(await post(page, ORDERING_SITE.feature, cliName('set ordering site settings'), { outletId, settings })).toMatchObject({ outcome: 'accepted' });
  const itemId = firstPayload(await post(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: soup }), 'itemId');
  const price = { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true };
  expect(await post(page, MENU.feature, cliName(setListing.kind), { itemId, price, position: 1, orderSources: [...ORDER_SOURCES], optionGroups: [] })).toMatchObject({ outcome: 'accepted' });
  if (ingredient !== undefined) {
    const scoopId = firstPayload(await post(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: ingredient }), 'itemId');
    const sold = { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 150, label: null } };
    expect(await post(page, MENU.feature, cliName(setListing.kind), { itemId: scoopId, price: sold, position: 2, orderSources: ONLINE_ONLY, optionGroups: [] })).toMatchObject({ outcome: 'accepted' });
  }
  return outletId;
}

test('on a 390 px phone the soups to choose from fit the screen: no sideways scroll, each name shown whole and its price per 50 g on one line', async ({ page, browser }) => {
  const soup = `Kampong Signature Mala ${randomUUID().slice(0, 4)}`;
  await signIn(page);
  const outletId = await anOpenOutletWithALongSoup(page, soup);

  const diner = await browser.newPage({ viewport: PHONE });
  await diner.goto(`${href(routes.order, { groupId: E2E.groupId })}?outlet=${outletId}`);
  await diner.getByLabel('Name for the order').fill('Aisha');
  await diner.getByRole('button', { name: 'Build my bowl' }).click();
  await expect(diner.getByRole('heading', { name: 'Choose your soup' })).toBeVisible();
  await expect(diner.locator('.site-pick').filter({ hasText: new RegExp(soup, 'i') })).toBeVisible();

  const fit = await diner.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    cards: Array.from(document.querySelectorAll('.site-pick'), (card) => {
      const title = card.querySelector('.site-pick-title');
      const note = card.querySelector('.site-pick-note');
      const box = card.getBoundingClientRect();
      const lineHeight = note === null ? 0 : Number.parseFloat(getComputedStyle(note).lineHeight) || Number.parseFloat(getComputedStyle(note).fontSize) * 1.4;
      return {
        inside: box.left >= 0 && box.right <= window.innerWidth,
        titleWidth: title?.getBoundingClientRect().width ?? 0,
        titleCut: title === null ? true : title.scrollWidth > title.clientWidth,
        noteOneLine: note === null || note.getBoundingClientRect().height <= lineHeight * 1.5,
      };
    }),
  }));
  expect(fit.documentWidth).toBeLessThanOrEqual(PHONE.width);
  expect(fit.cards.length).toBeGreaterThan(0);
  for (const card of fit.cards) expect(card).toMatchObject({ inside: true, titleCut: false, noteOneLine: true });
  expect(Math.min(...fit.cards.map((card) => card.titleWidth))).toBeGreaterThan(100);
  await diner.close();
});

test('on a 390 px phone with online payment off, Check and pay shows its title once and the payment-off note once, saying nothing was charged only after a tap', async ({ page, browser }) => {
  const tag = randomUUID().slice(0, 4);
  const soup = `Check soup ${tag}`;
  const scoop = `Check lotus ${tag}`;
  await signIn(page);
  const outletId = await anOpenOutletWithALongSoup(page, soup, scoop);

  const diner = await browser.newPage({ viewport: PHONE });
  await diner.route('**/api/seams-off', (route) => route.fulfill({ json: { seams: [ONLINE_PAYMENT_SEAM] } }));
  await diner.goto(`${href(routes.order, { groupId: E2E.groupId })}?outlet=${outletId}`);
  await diner.getByLabel('Name for the order').fill('Aisha');
  await diner.getByRole('button', { name: 'Build my bowl' }).click();
  await diner.locator('.site-pick').filter({ hasText: soup }).click();
  await diner.getByRole('button', { name: 'Fill my tray' }).click();
  await expect(diner.getByRole('tablist', { name: 'Fill your tray' })).toBeVisible();

  const add = diner.getByRole('button', { name: `Add ${scoop}`, exact: true });
  for (const tab of await diner.getByRole('tab').all()) {
    if (await add.isVisible()) break;
    await tab.click();
  }
  await add.click();
  const more = diner.getByRole('button', { name: `One more ${scoop}`, exact: true });
  for (let scoops = 1; scoops < 4; scoops += 1) await more.click();
  await diner.getByRole('button', { name: 'Checkout', exact: true }).click();

  await expect(diner.getByRole('heading', { name: 'Check and pay', level: 1 })).toBeVisible();
  await expect(diner.getByText('Check and pay', { exact: true })).toHaveCount(1);
  await expect(diner.getByText("Online payment isn't open yet.", { exact: true })).toHaveCount(1);
  await expect(diner.getByText(/Nothing was charged/)).toHaveCount(0);
  await diner.close();
});
