import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { cliName, href } from '@makan/contracts/client';
import { uuidV7 } from '@makan/contracts';
import { E2E, openFromMenu, storeAsBefore } from '@makan/command-center/e2e';
import { ItemCreated, SetMenuItem } from '../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import { ListingSet } from '../domain/index.ts';
import { MENU, STATION_SOURCES, routes } from '../domain/values.ts';

interface Answer {
  readonly result: {
    readonly outcome: string;
    readonly events?: readonly { readonly payload: Record<string, unknown> }[];
    readonly rows?: readonly { readonly itemId: string; readonly name: string; readonly position: number | null; readonly active: boolean; readonly price: { readonly section: string; readonly spice?: boolean } | null }[];
  };
}

async function signIn(page: Page, login: { readonly email: string; readonly password: string }): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(login.email);
  await page.getByLabel('Password').fill(login.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

const post = async (as: Page, groupId: string, feature: string, command: string, data: object) => ((await (await as.request.post(`/api/g/${groupId}/${feature}/${command}`, { data })).json()) as Answer).result;
type Tariff = { readonly section: 'base'; readonly senPer100g: number; readonly fixedAmount: number; readonly spice?: boolean };
const listing = (itemId: string, position: number, price: Tariff) => ({ itemId, price, position, orderSources: STATION_SOURCES, optionGroups: [] });
const setListing = (as: Page, groupId: string, itemId: string, position: number, price: Tariff) => post(as, groupId, MENU.feature, 'set-listing', listing(itemId, position, price));
async function addSoup(as: Page, groupId: string, name: string, position: number, price: Tariff): Promise<{ readonly outcome: string; readonly itemId?: string }> {
  const listed = await post(as, groupId, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name });
  const itemId = listed.events?.[0]?.payload['itemId'];
  if (listed.outcome !== 'accepted' || typeof itemId !== 'string') return listed;
  return { outcome: (await setListing(as, groupId, itemId, position, price)).outcome, itemId };
}
/** The page's count line for `n` bases that do not say yet, as an owner reads it. */
const countLine = (n: number) => (n === 0 ? 'Every soup has its spice level set.' : n === 1 ? '1 soup still needs its spice level set.' : `${String(n)} soups still need their spice level set.`);
/**
 * The count line names as many bases as the page flags. Counted from the page's own rows, not the group: this test runs on
 * the phone and on the desk against one server, so the other copy may add or answer a base of its own at any moment.
 */
async function expectCounted(page: Page): Promise<void> {
  const flagged = await page.getByTestId('spice-row').filter({ hasText: 'Spice not set' }).count();
  await expect(page.getByText(countLine(flagged))).toBeVisible();
}
const menuItems = async (as: Page, groupId: string) => ((await (await as.request.get(`/api/g/${groupId}/${MENU.feature}/show/${MENU.menuItems}`)).json()) as Answer).result.rows ?? [];

// Untagged: the journey's user is the outlet manager, whom set menu item refuses (OWNER_ONLY), so this owner's test does not prove it (D-002).
test("the owner sees a base stored before the spice setting flagged, says for each base whether it offers a spice level, and the flag clears", async ({ page }) => {
  const groupId = E2E.spiceGroup.groupId;
  const tag = randomUUID().slice(0, 6);
  const old = `House soup ${tag}`;
  const mala = `Mala soup ${tag}`;
  await signIn(page, { email: E2E.spiceGroup.email, password: E2E.staff.password });

  // A base saved before `set menu item` asked about spice: no command makes one now.
  const oldId = uuidV7(randomBytes(16), Date.now());
  await storeAsBefore(page, ItemCreated.emit(ItemCreated.payload.parse({ itemId: oldId, name: old, code: null, category: null, pieceGrams: null }), {}));
  await storeAsBefore(page, ListingSet.emit(ListingSet.payload.parse({ ...listing(oldId, 99, { section: 'base', senPer100g: 600, fixedAmount: 0 }), listingId: oldId }), {}));
  expect(await addSoup(page, groupId, mala, 1, { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true })).toMatchObject({ outcome: 'accepted' });

  await openFromMenu(page, 'Menu');
  await expect(page).toHaveURL(new RegExp(`${href(routes.menu, {})}$`));
  await expect(page.getByRole('heading', { name: 'Menu', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Spice level', level: 2 })).toBeVisible();
  const oldRow = page.getByTestId('spice-row').filter({ hasText: old });
  const malaRow = page.getByTestId('spice-row').filter({ hasText: mala });
  await expect(oldRow).toContainText('Spice not set');
  // Last by place on the menu, first on the page: a base with no answer sorts first.
  await expect(page.getByTestId('spice-row').first()).toContainText('Spice not set');
  await expect(malaRow).toContainText('Offers a spice level');
  await expectCounted(page);

  await malaRow.getByRole('button', { name: `No spice level on ${mala}` }).click();
  await expect(malaRow).toContainText('No spice level');
  await page.reload();
  await expect(malaRow).toContainText('No spice level');
  await expect(malaRow.getByRole('button', { name: `Offer a spice level on ${mala}` })).toBeVisible();

  await oldRow.getByRole('button', { name: `Offer a spice level on ${old}` }).click();
  await expect(oldRow).toContainText('Offers a spice level');
  await expect(oldRow).not.toContainText('Spice not set');
  await expectCounted(page);
});

test('a spice change keeps the price the base has now, not the one the page read when it loaded', async ({ page }) => {
  const groupId = E2E.spiceGroup.groupId;
  const soup = `Tom yum soup ${randomUUID().slice(0, 6)}`;
  await signIn(page, { email: E2E.spiceGroup.email, password: E2E.staff.password });
  const added = await addSoup(page, groupId, soup, 2, { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true });
  expect(added).toMatchObject({ outcome: 'accepted' });
  const item = (await menuItems(page, groupId)).find((row) => row.itemId === added.itemId);
  expect(item).toBeDefined();

  await page.goto(href(routes.menu, {}));
  const row = page.getByTestId('spice-row').filter({ hasText: soup });
  await expect(row).toContainText('Offers a spice level');
  // The price changes elsewhere (the CLI today, the menu import later) while the page stays open.
  expect(await setListing(page, groupId, String(added.itemId), 2, { section: 'base', senPer100g: 900, fixedAmount: 50, spice: true })).toMatchObject({ outcome: 'accepted' });

  await row.getByRole('button', { name: `No spice level on ${soup}` }).click();
  await expect(row).toContainText('No spice level');
  const stored = (await menuItems(page, groupId)).find((held) => held.itemId === item?.itemId);
  expect(stored?.price).toEqual({ section: 'base', senPer100g: 900, fixedAmount: 50, spice: false });
});

test('two bases tapped one after the other each stay busy until their own save answers', async ({ page }) => {
  const groupId = E2E.spiceGroup.groupId;
  const tag = randomUUID().slice(0, 6);
  const first = `Laksa soup ${tag}`;
  const second = `Herbal soup ${tag}`;
  await signIn(page, { email: E2E.spiceGroup.email, password: E2E.staff.password });
  const names = new Map<string, string>();
  for (const name of [first, second]) {
    const added = await addSoup(page, groupId, name, 3, { section: 'base', senPer100g: 700, fixedAmount: 0, spice: false });
    expect(added).toMatchObject({ outcome: 'accepted' });
    names.set(String(added.itemId), name);
  }

  await page.goto(href(routes.menu, {}));
  const heldAtNetworkUntilReleased = new Map<string, () => void>();
  await page.route(`**/api/g/${groupId}/${MENU.feature}/set-listing`, async (route) => {
    const name = names.get((route.request().postDataJSON() as { readonly itemId: string }).itemId) ?? '';
    await new Promise<void>((release) => heldAtNetworkUntilReleased.set(name, release));
    await route.continue();
  });
  const firstRow = page.getByTestId('spice-row').filter({ hasText: first });
  const secondRow = page.getByTestId('spice-row').filter({ hasText: second });
  const offer = (name: string) => page.getByRole('button', { name: `Offer a spice level on ${name}` });
  await offer(first).click();
  await expect.poll(() => heldAtNetworkUntilReleased.has(first)).toBe(true);
  await offer(second).click();
  await expect.poll(() => heldAtNetworkUntilReleased.has(second)).toBe(true);
  await expect(offer(first)).toHaveAttribute('aria-busy', 'true');
  await expect(offer(second)).toHaveAttribute('aria-busy', 'true');

  heldAtNetworkUntilReleased.get(second)?.();
  await expect(secondRow).toContainText('Offers a spice level');
  await expect(offer(first)).toHaveAttribute('aria-busy', 'true');
  await expect(offer(first)).toBeDisabled();

  heldAtNetworkUntilReleased.get(first)?.();
  await expect(firstRow).toContainText('Offers a spice level');
  const stored = await menuItems(page, groupId);
  expect(stored.filter((row) => row.name === first || row.name === second).map((row) => row.price?.spice)).toEqual([true, true]);
});

test('an outlet manager sees each base\'s spice level read only, and the cloud refuses them a change', async ({ browser, page }) => {
  const soup = `Collagen soup ${randomUUID().slice(0, 6)}`;
  await signIn(page, E2E.staff);
  const added = await addSoup(page, E2E.groupId, soup, 0, { section: 'base', senPer100g: 700, fixedAmount: 0, spice: false });
  expect(added).toMatchObject({ outcome: 'accepted' });

  const manager = await (await browser.newContext()).newPage();
  await signIn(manager, E2E.outletManager);
  // Not in their sidebar (they change nothing on it), but theirs to open.
  await manager.goto(href(routes.menu, {}));
  const row = manager.getByTestId('spice-row').filter({ hasText: soup });
  await expect(row).toContainText('No spice level');
  await expect(row.getByRole('button')).toHaveCount(0);
  await expect(manager.getByText('Only an owner or an operations manager changes the menu.')).toBeVisible();
  expect(await setListing(manager, E2E.groupId, String(added.itemId), 0, { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true })).toMatchObject({ outcome: 'not allowed' });
  await manager.context().close();
});

test('a signed-out visitor to the menu is sent to sign in with the way back to it', async ({ page }) => {
  await page.goto(href(routes.menu, {}));
  await expect(page).toHaveURL(new RegExp(`/sign-in\\?next=${encodeURIComponent(href(routes.menu, {}))}$`));
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByTestId('spice-row')).toHaveCount(0);
});
