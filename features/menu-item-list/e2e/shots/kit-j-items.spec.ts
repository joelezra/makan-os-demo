import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { MENU_ITEM_LIST, routes } from '../../domain/values.ts';

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

const post = async (as: Page, command: string, data: object) => ((await (await as.request.post(`/api/g/${E2E.groupId}/${MENU_ITEM_LIST.feature}/${command}`, { data })).json()) as Answer).result;

const namesOn = async (as: Page) => {
  await as.goto(href(routes.items, {}));
  await expect(as.getByTestId('item-section').or(as.getByText('No menu items yet.'))).toBeVisible();
  return new Set((await as.getByTestId('menu-item-row').locator('td:first-child').allInnerTexts()).map((name) => name.split('\n')[0]?.trim() ?? ''));
};

const SIZES = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
] as const;

test('the Menu items page in look J, on a desk and on a phone, with the ids form open', async ({ page }) => {
  const out = join(test.info().project.outputDir, 'shots', 'kit-j-items');
  const view = async (size: string, step: string) => {
    await page.screenshot({ path: join(out, `${size}-${step}.png`) });
  };
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();

  const items: readonly { readonly name: string; readonly code: string; readonly category: string; readonly feedme: string | null; readonly storehub: string | null }[] = [
    { name: 'Signature mala soup J', code: 'SJ1', category: 'Soups', feedme: 'FM-J1', storehub: 'SH-J1' },
    { name: 'Kiap fishball J', code: 'KJ2', category: 'Ingredients', feedme: 'FM-J2', storehub: null },
    { name: 'Iced lemon tea J', code: 'DJ3', category: 'Drinks', feedme: null, storehub: null },
  ];
  const fishball = items[1];
  if (fishball === undefined) throw new Error('no fishball');
  const already = await namesOn(page);
  for (const item of items.filter((each) => !already.has(each.name))) {
    const added = await post(page, MENU_ITEM_LIST.setMenuItem, { name: item.name, code: item.code, category: item.category });
    expect(added.outcome).toBe('accepted');
    const itemId = String(added.events?.[0]?.payload['itemId']);
    if (item.feedme !== null || item.storehub !== null) expect((await post(page, 'set-menu-item-source-ids', { itemId, feedme: item.feedme, storehub: item.storehub })).outcome).toBe('accepted');
  }

  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto(href(routes.items, {}));
    const row = page.getByTestId('menu-item-row').filter({ hasText: fishball.name });
    await expect(row).toBeVisible();
    await view(size.name, '0-screen');
    await row.scrollIntoViewIfNeeded();
    await view(size.name, '1-item-row');
    await page.getByTestId('category-section').scrollIntoViewIfNeeded();
    await view(size.name, '2-category-section');

    await page.goto(href(routes.items, {}));
    await page.getByRole('button', { name: `Give ${fishball.name} its FeedMe and StoreHub ids` }).click();
    const form = page.getByRole('form', { name: `Give ${fishball.name} its FeedMe and StoreHub ids` });
    await form.scrollIntoViewIfNeeded();
    await view(size.name, '3-ids-form');
  }
});
