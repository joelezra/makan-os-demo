import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { cliName, href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { SetMenuItem } from '../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import { MENU, routes } from '../domain/values.ts';

interface Answer {
  readonly result: {
    readonly outcome: string;
    readonly events?: readonly { readonly payload: Record<string, unknown> }[];
    readonly rows?: readonly { readonly itemId: string; readonly look: object | null; readonly listings: readonly { readonly cabinetPlace: object | null }[] }[];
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

test('the owner gives an ingredient its look on the ordering site and puts its tray in a cabinet from the menu page; colours that are not colours are refused in words', async ({ page }) => {
  const lotus = `Lotus root ${randomUUID().slice(0, 6)}`;
  await signIn(page);
  const listed = await post(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: lotus });
  const itemId = String(listed.events?.[0]?.payload['itemId']);
  const price = { section: 'ingredient', sold: { per: 'portion', grams: 100, price: 700, label: null } };
  expect(await post(page, MENU.feature, 'set-listing', { itemId, price, position: 9, orderSources: ['ordering site'], optionGroups: [] })).toMatchObject({ outcome: 'accepted' });

  await page.goto(href(routes.menu, {}));
  await expect(page.getByRole('heading', { name: 'Looks on the ordering site', level: 2 })).toBeVisible();
  const lookRow = page.getByTestId('look-row').filter({ hasText: lotus });
  await expect(lookRow).toContainText('No look yet');

  await lookRow.getByRole('button', { name: `Set the look of ${lotus}` }).click();
  const lookForm = page.getByRole('form', { name: `Set the look of ${lotus}` });
  await lookForm.getByLabel(/Shape/).selectOption('ring');
  await lookForm.getByLabel(/Colours/).fill('pink');
  await lookForm.getByRole('button', { name: 'Save look' }).click();
  await expect(lookForm.getByText('Type one to three colours like #c8553d, with a space between them.')).toBeVisible();
  await lookForm.getByLabel(/Colours/).fill('#E8D5B7 #c8553d');
  await lookForm.getByRole('button', { name: 'Save look' }).click();
  await expect(lookRow).toContainText('Ring, #e8d5b7 #c8553d');

  const trayRow = page.getByTestId('tray-row').filter({ hasText: lotus });
  await expect(trayRow).toContainText('Not in a cabinet');
  await trayRow.getByRole('button', { name: `Place the tray of ${lotus}` }).click();
  const trayForm = page.getByRole('form', { name: `Place the tray of ${lotus}` });
  await trayForm.getByLabel(/Cabinet/).fill('3');
  await trayForm.getByLabel(/Tray position/).fill('5');
  await trayForm.getByRole('button', { name: 'Save place' }).click();
  await expect(trayRow).toContainText('Cabinet 3, tray 5');

  const stored = (await menuItems(page)).find((held) => held.itemId === itemId);
  expect(stored?.look).toEqual({ shape: 'ring', colours: ['#e8d5b7', '#c8553d'] });
  expect(stored?.listings[0]?.cabinetPlace).toEqual({ cabinet: 3, trayPosition: 5 });
});
