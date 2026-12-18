import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { cliName, href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { SetMenuItem } from '../../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../../menu-item-list/domain/values.ts';
import { MENU, routes } from '../../domain/values.ts';

const ORDERING_SITE = 'ordering site';

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

const DESK = { width: 1280, height: 800 } as const;
const SAMPLE_PHOTO = new URL('../../station/sample-photos/kampong-mala-soup.webp', import.meta.url);

const post = async (as: Page, feature: string, command: string, data: object) => ((await (await as.request.post(`/api/g/${E2E.groupId}/${feature}/${command}`, { data })).json()) as Answer).result;

async function signIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

async function pngOf(page: Page, width: number, height: number): Promise<Buffer> {
  const photo = `data:image/webp;base64,${readFileSync(SAMPLE_PHOTO).toString('base64')}`;
  const drawn = await page.evaluate(
    async ({ photo, width, height }) => {
      const picture = new Image();
      picture.src = photo;
      await picture.decode();
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d')?.drawImage(picture, 0, 0, width, height);
      return canvas.toDataURL('image/png');
    },
    { photo, width, height },
  );
  return Buffer.from(drawn.slice(drawn.indexOf(',') + 1), 'base64');
}

test('the owner adds a soup by name, puts it on sale, gives it a photo, Add-ons with egg and cheese, up to two of each, and a lotus root group asked only when the bowl has lotus root, is stopped at a group that needs a pick and at a missing price, and saves', async ({ browser }) => {
  const out = join(test.info().project.outputDir, 'shots', MENU.feature);
  mkdirSync(out, { recursive: true });
  let taken = 0;
  const context = await browser.newContext({ baseURL: `http://localhost:${String(E2E.port)}`, viewport: DESK, recordVideo: { dir: join(out, 'video'), size: DESK } });
  const page = await context.newPage();
  const shoot = async (step: string, fullPage = true) => {
    taken += 1;
    await page.waitForTimeout(350);
    await page.screenshot({ path: join(out, `${String(taken).padStart(2, '0')}-${step}.png`), fullPage });
  };

  const tag = randomUUID().slice(0, 4);
  const soup = `Kampong mala soup ${tag}`;
  const lotus = `Lotus root ${tag}`;
  await signIn(page);
  const listed = await post(page, MENU_ITEM_LIST.feature, cliName(SetMenuItem.kind), { name: lotus });
  const lotusId = String(listed.events?.[0]?.payload['itemId']);
  const byPortion = { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 350, label: null } };
  expect(await post(page, MENU.feature, 'set-listing', { itemId: lotusId, price: byPortion, position: 940, orderSources: [ORDERING_SITE], optionGroups: [] })).toMatchObject({ outcome: 'accepted' });

  await page.goto(href(routes.menu, {}));
  const add = page.getByTestId('add-menu-item');
  await add.getByRole('textbox', { name: 'Name customers read' }).fill(soup);
  await shoot('menu-adds-an-item-by-name', false);
  await add.getByRole('button', { name: 'Add and set it up' }).click();
  await expect(page.getByRole('heading', { level: 1, name: soup })).toBeVisible();
  await expect(page.getByTestId('item-basics')).toContainText('This item is not on sale yet.');
  await shoot('new-item-not-on-sale-yet');
  await page.getByRole('button', { name: 'Save menu item' }).click();
  await page.getByTestId('problem-summary').getByRole('link', { name: 'Sells as' }).click();
  await expect(page.getByLabel('Sells as')).toBeFocused();
  await shoot('summary-link-moves-to-the-box', false);
  await page.getByLabel('Sells as').selectOption('base');
  await page.getByTestId('price-per50').getByRole('textbox').fill('3.50');
  await expect(page.getByTestId('item-price')).toContainText('Customers see: RM3.50/50g');
  await shoot('item-page-sections');

  const photo = page.getByTestId('photo-field');
  await photo.locator('input[type=file]').setInputFiles({ name: 'small.png', mimeType: 'image/png', buffer: await pngOf(page, 600, 400) });
  await expect(photo).toContainText('This photo is 600 × 400 px.');
  await photo.scrollIntoViewIfNeeded();
  await shoot('photo-too-small-is-refused-in-words', false);
  await photo.locator('input[type=file]').setInputFiles({ name: 'kampong-mala-soup.png', mimeType: 'image/png', buffer: await pngOf(page, 1800, 1200) });
  await expect(photo.getByRole('button', { name: 'Change photo' })).toBeVisible();
  await expect(photo.getByTestId('photo-main').locator('img')).toBeVisible();
  await photo.scrollIntoViewIfNeeded();
  await shoot('photo-cut-to-3-2-with-each-screens-crop', false);

  const options = page.getByTestId('item-options');
  await options.getByRole('button', { name: 'Add-ons', exact: true }).click();
  const made = page.getByTestId('option-group').first();
  await expect(made.getByRole('textbox', { name: 'Group name' })).toHaveValue('Add-ons');
  await made.scrollIntoViewIfNeeded();
  await shoot('add-ons-named-add-ons-and-empty', false);
  await made.getByRole('textbox', { name: 'Option 1', exact: true }).fill('Scrambled egg');
  await made.getByRole('textbox', { name: 'Option 1 extra' }).fill('3.00');
  await made.getByRole('button', { name: 'Add an option' }).click();
  await made.getByRole('textbox', { name: 'Option 2', exact: true }).fill('Cheese');
  await made.getByRole('textbox', { name: 'Option 2 extra' }).fill('3.00');
  await expect(made.getByRole('textbox', { name: 'Most of one option', exact: true })).toHaveValue('2');
  await expect(made).toContainText('Customers pick up to 4, or none.');
  await made.scrollIntoViewIfNeeded();
  await shoot('add-ons-egg-and-cheese-at-rm3-up-to-two-of-each', false);
  await options.getByRole('button', { name: 'Make your own group' }).click();
  const own = page.getByTestId('option-group').last();
  await own.scrollIntoViewIfNeeded();
  await shoot('a-new-group-from-scratch', false);
  await own.getByRole('textbox', { name: 'Group name' }).fill('Lotus root');
  await own.getByRole('textbox', { name: 'Option 1', exact: true }).fill('Boiled');
  await own.getByRole('button', { name: 'Add an option' }).click();
  await own.getByRole('textbox', { name: 'Option 2', exact: true }).fill('Fried');
  await own.getByLabel('Ask only when the bowl has').selectOption({ label: lotus });
  await expect(own).toContainText('Customers pick up to 1, or none.');
  await expect(page.getByTestId('option-group')).toHaveCount(2);
  await own.scrollIntoViewIfNeeded();
  await shoot('lotus-root-group-asked-only-with-lotus-root', false);

  const fewest = own.getByRole('textbox', { name: 'Fewest picks', exact: true });
  await fewest.fill('1');
  await page.getByRole('button', { name: 'Save menu item' }).click();
  await expect(fewest).toHaveAccessibleDescription(/A group that needs a pick is not supported yet/);
  await shoot('a-group-cannot-need-a-pick-yet', false);
  await fewest.fill('0');

  const perFifty = page.getByTestId('price-per50').getByRole('textbox');
  await perFifty.fill('');
  await page.getByRole('button', { name: 'Save menu item' }).click();
  await expect(page.getByTestId('problem-summary')).toBeVisible();
  await expect(perFifty).toHaveAccessibleDescription(/Type a price above zero/);
  await shoot('missing-price-stops-the-save', false);

  await perFifty.fill('3.60');
  await page.getByRole('button', { name: 'Save menu item' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.getByTestId('item-price')).toContainText('Customers see: RM3.60/50g');
  await expect(page.getByTestId('item-basics')).toContainText('Kind of item: Soup');
  await shoot('saved');

  await page.reload();
  await expect(page.getByTestId('option-group')).toHaveCount(2);
  await expect(page.getByTestId('option-group').last().getByLabel('Ask only when the bowl has')).toHaveValue(lotusId);
  await expect(page.getByTestId('option-group').first().getByRole('textbox', { name: 'Option 2', exact: true })).toHaveValue('Cheese');
  await expect(page.getByTestId('photo-main').locator('img')).toBeVisible();
  await shoot('still-there-after-a-reload');

  const video = page.video();
  await context.close();
  if (video !== null) await video.saveAs(join(out, `${String(taken + 1).padStart(2, '0')}-the-whole-walk.webm`));
});
