import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { cliName, href } from '@makan/contracts/client';
import { E2E, journey, pinClock } from '@makan/command-center/e2e';
import { SetMenuItem } from '../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import { ListingSet, feature as menuCatalogue } from '../../menu-catalogue/domain/index.ts';
import { MENU, ORDER_SOURCES, STATION_SOURCES } from '../../menu-catalogue/domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { OnlineOrderSentToKitchen } from '../domain/index.ts';
import { ORDERING_SITE, routes } from '../domain/values.ts';

const PHONE = { width: 390, height: 844 };

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

interface Pulled {
  readonly events: readonly { readonly kind: string; readonly outletId: string | null; readonly payload: Record<string, unknown> }[];
  readonly through: number;
  readonly more: boolean;
}

const setListing = (() => {
  const entry = Object.values(menuCatalogue.commands).find((each) => (each.emits as readonly string[]).includes(ListingSet.kind));
  if (entry === undefined) throw new Error(`${MENU.feature} has no command that emits '${ListingSet.kind}'`);
  return entry.command;
})();
const ONLINE_ONLY = ORDER_SOURCES.filter((source) => !(STATION_SOURCES as readonly string[]).includes(source));

interface KitchenOutlet {
  readonly outletId: string;
  readonly kdsToken: string;
  readonly soup: { readonly name: string; readonly itemId: string };
  readonly scoop: { readonly name: string; readonly itemId: string };
}

async function anOutletWithAKitchen(page: Page, tag: string): Promise<KitchenOutlet> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();

  const send = async (feature: string, command: string, data: object) => {
    const answer = ((await (await page.request.post(`/api/g/${E2E.groupId}/${feature}/${command}`, { data })).json()) as Answer).result;
    expect(answer, `${feature} ${command}`).toMatchObject({ outcome: 'accepted' });
    return answer.events?.[0]?.payload ?? {};
  };
  const brandId = String((await send(ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' })).brandId);
  const outletId = String((await send(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: `Lunch ${tag}`, reportingHour: 4 })).outletId);
  const ssm = String(randomBytes(4).readUInt32BE() % 1_000_000).padStart(6, '0');
  const legal = {
    registeredName: `Lunch ${tag} Sdn. Bhd.`,
    ssmNumber: `202603${ssm}`,
    oldSsmNumber: null,
    tin: 'C1000000000',
    sst: null,
    msicCode: '56101',
    businessActivity: 'Restaurant',
    address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' },
    contactNumber: '+60123450100',
  };
  const legalEntityId = String((await send(ORGANISATION.feature, ORGANISATION.setLegalEntity, legal)).legalEntityId);
  await send(ORGANISATION.feature, ORGANISATION.setOutletLegalEntity, { outletId, legalEntityId });

  const kdsToken = randomBytes(32).toString('base64url');
  await send(ORGANISATION.feature, ORGANISATION.bindStation, { stationId: `kds-${tag}`, name: `Pass ${tag}`, outletId, role: 'kds', token: kdsToken });

  const settings = { open: true, pickup: true, delivery: false, groupOrders: false, payWindowMinutes: 10, lateShareMinutes: 5, cutOffMinutes: null, pickupSlots: null };
  await send(ORDERING_SITE.feature, cliName('set ordering site settings'), { outletId, settings });

  const soupName = `Lunch soup ${tag}`;
  const soupId = String((await send(MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: soupName })).itemId);
  await send(MENU.feature, cliName(setListing.kind), { itemId: soupId, price: { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }, position: 1, orderSources: [...ORDER_SOURCES], optionGroups: [] });
  const scoopName = `Lunch lotus ${tag}`;
  const scoopId = String((await send(MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: scoopName })).itemId);
  await send(MENU.feature, cliName(setListing.kind), { itemId: scoopId, price: { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 150, label: null } }, position: 2, orderSources: ONLINE_ONLY, optionGroups: [] });

  return { outletId, kdsToken, soup: { name: soupName, itemId: soupId }, scoop: { name: scoopName, itemId: scoopId } };
}

async function kitchenPull(request: APIRequestContext, token: string): Promise<Pulled['events']> {
  const pulled: Pulled['events'][number][] = [];
  let after = 0;
  for (let page = 0; page < 50; page += 1) {
    const answer = await request.post(`/api/g/${E2E.groupId}/station/sync`, {
      headers: { station: token },
      data: { after, copy: '', reads: { [OnlineOrderSentToKitchen.kind]: OnlineOrderSentToKitchen.kindVersion } },
    });
    expect(answer.status(), 'the kitchen screen pulls').toBe(200);
    const body = (await answer.json()) as Pulled;
    pulled.push(...body.events);
    if (!body.more) return pulled;
    after = body.through;
  }
  throw new Error('the kitchen screen was still behind after 50 pulls');
}

test('a guest on a phone orders a bowl for pickup, pays at the checkout and gets a W number, and the outlet kitchen screen pulls that order as its ticket', journey('ordering-site.personal-pickup'), async ({ page, browser, request }) => {
  const tag = randomUUID().slice(0, 6);
  const outlet = await anOutletWithAKitchen(page, tag);

  const diner = await browser.newPage({ viewport: PHONE });
  await pinClock(diner);
  await diner.goto(`${href(routes.order, { groupId: E2E.groupId })}?outlet=${outlet.outletId}`);
  await diner.getByLabel('Name for the order').fill('Aisha');
  await diner.getByRole('button', { name: 'Build my bowl' }).click();
  await diner.locator('.site-pick').filter({ hasText: outlet.soup.name }).click();
  await diner.getByRole('button', { name: 'Fill my tray' }).click();
  await expect(diner.getByRole('tablist', { name: 'Fill your tray' })).toBeVisible();

  const add = diner.getByRole('button', { name: `Add ${outlet.scoop.name}`, exact: true });
  for (const tab of await diner.getByRole('tab').all()) {
    if (await add.isVisible()) break;
    await tab.click();
  }
  await add.click();
  const more = diner.getByRole('button', { name: `One more ${outlet.scoop.name}`, exact: true });
  for (let scoops = 1; scoops < 4; scoops += 1) await more.click();
  await diner.getByRole('button', { name: 'Checkout', exact: true }).click();

  await expect(diner.getByRole('heading', { name: 'Check and pay', level: 1 })).toBeVisible();
  await diner.getByRole('button', { name: /^Pay RM/ }).click();

  const code = diner.getByText(/^W \d+$/);
  const checkout = diner.getByRole('heading', { name: 'Emulated checkout' });
  await expect(code.or(checkout)).toBeVisible();
  if (await checkout.isVisible()) {
    const payByCard = diner.getByRole('button', { name: 'Pay by card' });
    if (await payByCard.isVisible()) await payByCard.click();
    else await diner.getByRole('link', { name: 'Back to the order' }).click();
  }
  await expect(code).toBeVisible();
  const callNumber = Number((await code.innerText()).replace(/^W\s+/, ''));
  expect(callNumber).toBeGreaterThan(0);
  await diner.close();

  await expect(async () => {
    const tickets = (await kitchenPull(request, outlet.kdsToken)).filter((event) => event.kind === OnlineOrderSentToKitchen.kind);
    expect(tickets, "only the outlet's own online order reaches its kitchen screen").toHaveLength(1);
    const [ticket] = tickets;
    expect(ticket?.outletId).toBe(outlet.outletId);
    expect(ticket?.payload).toMatchObject({
      callNumber: { number: callNumber },
      fulfilment: 'pickup',
      bowls: [{ base: { itemId: outlet.soup.itemId }, fill: [{ itemId: outlet.scoop.itemId, portions: 4 }] }],
    });
  }).toPass();
});
