import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { cliName } from '@makan/contracts';
import { E2E, openFromMenu } from '@makan/command-center/e2e';
import { ListingSet, feature as menuCatalogue } from '../../menu-catalogue/domain/index.ts';
import { MENU, STATION_SOURCES } from '../../menu-catalogue/domain/values.ts';
import { SetMenuItem } from '../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';

/** A kitchen screen bound to the outlet: its station id, the name the Screens tab shows, and the token it uploads with. */
export interface KitchenScreen {
  readonly stationId: string;
  readonly name: string;
  readonly token: string;
}

/** An outlet of one test's own: no other test, nor this test's run on another project, writes its kitchen. */
export interface OwnKitchen {
  /** 32 hex characters, unique to this run of the test. */
  readonly run: string;
  readonly outletId: string;
  readonly outlet: string;
  readonly screens: readonly KitchenScreen[];
  /** Each menu item asked for, by the name asked, as the menu names it (the name and the run's mark) and its id. */
  readonly items: Readonly<Record<string, { readonly name: string; readonly itemId: string }>>;
}

const setListing = (() => {
  const entry = Object.values(menuCatalogue.commands).find((each) => (each.emits as readonly string[]).includes(ListingSet.kind));
  if (entry === undefined) throw new Error(`${MENU.feature} has no command that emits '${ListingSet.kind}'`);
  return entry.command;
})();

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

/**
 * The demo group's owner signs in, then sets up what the kitchen journey
 * starts from as the group settings and the menu page would: a new outlet,
 * the kitchen screens bound to it, and drinks named for this run, each on the menu item list and on sale. None of it
 * is the step a test proves; the owner then opens Kitchen from the menu and
 * does that step on screen. The owner, since an outlet manager can reach no
 * kitchen page yet: every kitchen command is owner only.
 */
export async function ownKitchen(page: Page, wants: { readonly screens?: number; readonly drinks?: readonly string[] } = {}): Promise<OwnKitchen> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();

  const send = async (feature: string, op: string, data: object) => {
    const answer = ((await (await page.request.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as Answer).result;
    expect(answer, `${feature} ${op}`).toMatchObject({ outcome: 'accepted' });
    return answer.events?.[0]?.payload ?? {};
  };
  const run = randomUUID().replaceAll('-', '');
  const outlet = `Kitchen ${run.slice(0, 6)}`;
  const { brandId } = await send(ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' });
  const outletId = String((await send(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: outlet, reportingHour: 4 })).outletId);

  const screens: KitchenScreen[] = [];
  for (let n = 1; n <= (wants.screens ?? 0); n++) {
    const screen = { stationId: `kds-${run.slice(0, 10)}-${String(n)}`, name: `Screen ${String(n)} ${run.slice(0, 4)}`, token: `${run}-kds-${String(n)}` };
    await send(ORGANISATION.feature, ORGANISATION.bindStation, { stationId: screen.stationId, name: screen.name, outletId, role: 'kds', token: screen.token });
    screens.push(screen);
  }

  const items: Record<string, { name: string; itemId: string }> = {};
  for (const [position, asked] of (wants.drinks ?? []).entries()) {
    const name = `${asked} ${run.slice(0, 4)}`;
    const itemId = String((await send(MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name })).itemId);
    await send(MENU.feature, cliName(setListing.kind), { itemId, position: position + 1, price: { section: 'drink', unitPrice: 350 }, orderSources: STATION_SOURCES, optionGroups: [] });
    items[asked] = { name, itemId };
  }

  return { run, outletId, outlet, screens, items };
}

/** Opens Kitchen from the staff menu, the outlet picked from the group's outlets, then one of the Kitchen tabs. */
export async function openKitchen(page: Page, kitchen: OwnKitchen, tab: string, title: string): Promise<void> {
  await openFromMenu(page, 'Kitchen');
  await expect(page.getByRole('heading', { level: 1, name: 'Kitchen orders' })).toBeVisible();
  await page.getByLabel('Outlet').selectOption({ label: kitchen.outlet });
  await goToTab(page, tab, title);
}

/** Another Kitchen tab, from the tabs above the page: the outlet picked stays picked. */
export async function goToTab(page: Page, tab: string, title: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Kitchen pages' }).getByRole('button', { name: tab, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
}
