import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { freshPhone, journey, untilGivenUp } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { joinThrough, scanned, signIn } from './helpers.ts';

/**
 * A campaign's placements: the owner lists the posters a campaign is shown
 * on, each gets its own QR, and the campaign page counts who came by each.
 * The customers are other browsers going through a placement's QR, as a
 * phone camera would open it.
 */
const campaignsUrl = href(routes.campaigns, {});

const COLUMNS = ['Sign-ups', 'Given', 'Used', 'Use rate'] as const;

/** A placement's figures in the campaign page's table, by column. Each cell names its column before its value (what a phone shows in place of the heading row), so the name is cut off its front. */
async function figuresOf(table: Locator, placement: string): Promise<Record<string, string>> {
  const cells = (await table.getByRole('row').filter({ hasText: placement }).getByRole('cell').allTextContents()).map((cell) => cell.trim());
  return Object.fromEntries(COLUMNS.flatMap((column) => cells.filter((cell) => cell.startsWith(column)).map((cell) => [column, cell.slice(column.length).trim()])));
}

async function qrOf(page: Page, placement: string): Promise<string> {
  await page.getByTestId('placements').getByRole('row').filter({ hasText: placement }).getByRole('button', { name: 'QR', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `QR for ${placement}` });
  await expect(dialog.getByText('Scanning it opens the sign-up page and counts under this placement.')).toBeVisible();
  const link = (await scanned(dialog.getByTestId('placement-qr'))) ?? '';
  await page.keyboard.press('Escape');
  return link;
}

test('the owner lists two placements in the campaign form; each has its own QR; a person who joins by one is refused at the other, and the campaign page counts each placement', journey('crm.campaign-placements'), async ({ page, browser, request }) => {
  const id = randomUUID().slice(0, 6);
  const name = `Hoarding ${id}`;
  const [lift, escalator] = [`Lift lobby ${id}`, `Escalator ${id}`];
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.goto(campaignsUrl);
  await page.getByRole('button', { name: 'New campaign' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('10');

  const form = page.getByTestId('placements');
  for (const [at, placement] of [lift, escalator].entries()) {
    await form.getByRole('button', { name: 'Add a placement' }).click();
    await form.getByRole('textbox', { name: 'Name' }).nth(at).fill(placement);
  }
  // The tag fills itself from the name, and the owner may change it.
  await expect(form.getByRole('textbox', { name: 'Tag' }).nth(0)).toHaveValue(`lift-lobby-${id}`);
  await form.getByRole('textbox', { name: 'Tag' }).nth(1).fill(`lift-lobby-${id}`);
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(form.getByText('Two placements here share this tag. Give each its own.')).toBeVisible();
  // The campaign's own link tag is this campaign's too, not another campaign's.
  await form.getByRole('textbox', { name: 'Tag' }).nth(1).fill(`hoarding-${id}`);
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(form.getByText('Two placements here share this tag. Give each its own.')).toBeVisible();
  await expect(form.getByText('Another campaign already uses this tag. Pick another one.')).toHaveCount(0);
  await form.getByRole('textbox', { name: 'Tag' }).nth(1).fill(`escalator-${id}`);
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();

  await page.getByRole('button', { name: 'Back to campaigns' }).click();
  await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Details' }).click();
  const table = page.getByTestId('placements');
  await expect(table.getByRole('row').filter({ hasText: lift })).toContainText(`lift-lobby-${id}`);
  const [atLift, atEscalator] = [await qrOf(page, lift), await qrOf(page, escalator)];
  expect(new URL(atLift).searchParams.get('s')).toBe(`lift-lobby-${id}`);
  expect(new URL(atEscalator).searchParams.get('s')).toBe(`escalator-${id}`);
  // A placement's link says where it sits (its own tag) and which campaign it is for (the campaign's tag).
  expect(Object.fromEntries([...new URL(atLift).searchParams].filter(([key]) => key.startsWith('utm_')))).toEqual({ utm_source: `lift-lobby-${id}`, utm_medium: 'qr', utm_campaign: `hoarding-${id}` });

  const first = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const phone = freshPhone();
  await joinThrough(first, request, Object.fromEntries(new URL(atLift).searchParams), phone.typed, phone.e164);
  await expect(first.getByTestId('voucher').filter({ hasText: 'RM10 off' })).toHaveCount(1);
  await first.goto(atEscalator);
  await expect(first.getByText('You already have the voucher from this QR.')).toBeVisible();
  await expect(first.getByTestId('voucher').filter({ hasText: 'RM10 off' })).toHaveCount(1);
  await first.context().close();

  const second = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const other = freshPhone();
  await joinThrough(second, request, Object.fromEntries(new URL(atEscalator).searchParams), other.typed, other.e164);
  await expect(second.getByTestId('voucher').filter({ hasText: 'RM10 off' })).toHaveCount(1);
  await second.context().close();

  // A third types the escalator's bare link, with no word of how it reached them: it counts for the placement all the same.
  const third = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const typed = freshPhone();
  await joinThrough(third, request, { s: `escalator-${id}` }, typed.typed, typed.e164);
  await expect(third.getByTestId('voucher').filter({ hasText: 'RM10 off' })).toHaveCount(1);
  await third.context().close();

  // The campaign's page is a view of the list, so a reload lands on the list.
  await page.reload();
  await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Details' }).click();
  await expect.poll(() => figuresOf(table, lift)).toMatchObject({ 'Sign-ups': '1', Given: '1', Used: '0' });
  expect(await figuresOf(table, escalator)).toMatchObject({ 'Sign-ups': '2', Given: '2', Used: '0' });
  expect(await figuresOf(table, "Campaign's own link")).toMatchObject({ 'Sign-ups': '0', Given: '0' });
  expect(await figuresOf(table, 'Total')).toMatchObject({ 'Sign-ups': '3', Given: '3' });
  // How they came adds up to what was given: two by a QR, one by a plain link.
  const came = page.locator('section').filter({ has: page.getByRole('heading', { name: 'How they came' }) });
  await expect(came).toContainText(/QR code\s*2/);
  await expect(came).toContainText(/Plain link\s*1/);

  // Dropping a placement people already came by warns before it is saved.
  await page.getByRole('button', { name: 'Edit placements' }).click();
  await page.getByTestId('placements').getByRole('button', { name: 'Remove Placement 1' }).click();
  await expect(page.getByText(`${lift}: people already came by this placement. Its printed QR will stop giving the voucher.`)).toBeVisible();
  await page.getByTestId('placements').getByRole('button', { name: 'Remove Placement 1' }).click();
  await expect(page.getByText(`${lift}, ${escalator}: people already came by these placements. Their printed QRs will stop giving the voucher.`)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Edit placements' }).click();
  await page.getByTestId('placements').getByRole('button', { name: 'Remove Placement 1' }).click();
  await page.getByRole('button', { name: 'Save placements' }).click();
  await expect(table.getByRole('row').filter({ hasText: escalator })).toBeVisible();
  await expect(table.getByRole('row').filter({ hasText: lift })).toHaveCount(0);
});

test("a voucher with a QR of its own takes a tag no open campaign's placement holds", async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const dish = `Nasi lemak ${id}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.goto(campaignsUrl);
  await page.getByRole('button', { name: 'New campaign' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(`Breakfast ${id}`);
  await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('4');
  const form = page.getByTestId('placements');
  await form.getByRole('button', { name: 'Add a placement' }).click();
  await form.getByRole('textbox', { name: 'Name' }).fill(dish);
  await expect(form.getByRole('textbox', { name: 'Tag' })).toHaveValue(`nasi-lemak-${id}`);
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(page.getByRole('heading', { name: `Breakfast ${id}` })).toBeVisible();

  await page.goto(href(routes.vouchers, {}));
  await page.getByRole('button', { name: 'New voucher' }).click();
  const sheet = page.getByRole('dialog', { name: 'New voucher' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill(dish);
  await sheet.getByRole('textbox', { name: 'Amount off (RM)' }).fill('3');
  await sheet.getByRole('checkbox', { name: 'Make a QR for it' }).check();
  await sheet.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await sheet.getByRole('button', { name: 'Save the voucher' }).click();
  await expect(sheet.getByText(`The QR for ${dish}`)).toBeVisible();
  expect(new URL((await scanned(sheet.getByTestId('campaign-qr'))) ?? '').searchParams.get('s')).toBe(`nasi-lemak-${id}-2`);
});

test('placements saved again after an answer that never came, renamed since, save the new name', async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const name = `Lost answer ${id}`;
  await page.clock.install();
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.goto(campaignsUrl);
  await page.getByRole('button', { name: 'New campaign' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('10');
  const form = page.getByTestId('placements');
  await form.getByRole('button', { name: 'Add a placement' }).click();
  await form.getByRole('textbox', { name: 'Name' }).fill(`Lift lobby ${id}`);
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await page.getByRole('button', { name: 'Back to campaigns' }).click();
  await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Details' }).click();

  // The cloud saves the first press, and every answer is lost until the page gives up.
  let dropping = true;
  await page.route('**/crm/set-campaign', async (route) => {
    if (!dropping) return route.continue();
    await route.fetch();
    return route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Edit placements' }).click();
  await page.getByTestId('placements').getByRole('textbox', { name: 'Name' }).fill(`Escalator ${id}`);
  await page.getByRole('button', { name: 'Save placements' }).click();
  await untilGivenUp(page, page.getByText('Could not connect. Check your connection and try again.', { exact: true }));

  dropping = false;
  await page.getByTestId('placements').getByRole('textbox', { name: 'Name' }).fill(`Hoarding ${id}`);
  await page.getByRole('button', { name: 'Save placements' }).click();
  const table = page.getByTestId('placements');
  await expect(table.getByRole('row').filter({ hasText: `Hoarding ${id}` })).toBeVisible();
  await expect(page.getByText('We could not save the placements. Please try again.')).toHaveCount(0);
});
