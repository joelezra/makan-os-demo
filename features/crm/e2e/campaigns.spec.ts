import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, journey, openFromMenu, untilGivenUp } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';
import { joinThrough, passOf, redeemAtCounter, scanned, signIn } from './helpers.ts';

/**
 * The owner's campaigns: make an event QR with the one short form, print or
 * copy its QR, and read its results as customers scan it and join. The
 * customers are other browsers going through the QR's link, as a phone
 * camera would open it.
 */
const campaignsUrl = href(routes.campaigns, {});
const vouchersUrl = href(routes.vouchers, {});

async function openNewEventQr(page: Page): Promise<void> {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await openFromMenu(page, 'Campaigns');
  await expect(page).toHaveURL(new RegExp(`${campaignsUrl}$`));
  await page.getByRole('button', { name: 'New campaign' }).click();
}

test('the owner makes an event QR in one form; its QR opens the sign-up page; the card counts who took it and turns away scans past the cap', journey('crm.event-qr-campaign'), async ({ page, browser, request, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const name = `Tea time ${randomUUID().slice(0, 6)}`;
  await openNewEventQr(page);

  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('3');
  for (const day of ['Sat', 'Sun']) await page.getByRole('checkbox', { name: day }).uncheck();
  await page.getByText('More terms').click();
  await page.getByLabel('Usable from').fill('15:00');
  await page.getByLabel('Usable until').fill('17:00');
  await page.getByRole('textbox', { name: 'Most vouchers to give (optional)' }).fill('1');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();

  await expect(page.getByRole('heading', { name })).toBeVisible();
  const link = (await page.getByTestId('campaign-link').textContent()) ?? '';
  const tag = new URL(link).searchParams.get('s') ?? '';
  expect(tag).toMatch(/^tea-time-/);
  expect(Object.fromEntries([...new URL(link).searchParams].filter(([key]) => key.startsWith('utm_')))).toEqual({ utm_source: tag, utm_medium: 'link', utm_campaign: tag });
  expect(await scanned(page.getByTestId('campaign-qr'))).toBe(link.replace('utm_medium=link', 'utm_medium=qr'));
  await page.getByRole('button', { name: 'Copy link' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  await page.getByRole('button', { name: 'Back to campaigns' }).click();
  const card = page.getByTestId('campaign').filter({ hasText: name });
  await expect(card).toContainText('Event QR · RM3 off · Mon–Fri 15:00–17:00');
  await expect(card).toContainText('Open');
  await expect(card.getByTestId('campaign-taken')).toHaveText('0');

  for (const turn of [1, 2]) {
    const customer = await (await browser.newContext()).newPage();
    const phone = freshPhone();
    await joinThrough(customer, request, Object.fromEntries(new URL(link).searchParams), phone.typed, phone.e164);
    await expect(customer.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
    await expect(customer.getByTestId('voucher').filter({ hasText: name })).toHaveCount(turn === 1 ? 1 : 0);
    await customer.context().close();
  }

  await page.reload();
  await expect(card.getByTestId('campaign-taken')).toHaveText('1');
  await expect(card).toContainText('1 turned away: full, over budget or closed');
});

/** A customer on their own phone who joins through the link: their member page, which opens any voucher it gives. */
async function joinedThrough(browser: Browser, request: APIRequestContext, link: string): Promise<Page> {
  const customer = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const phone = freshPhone();
  await joinThrough(customer, request, Object.fromEntries(new URL(link).searchParams), phone.typed, phone.e164);
  await expect(customer.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  return customer;
}

test("the owner reads a campaign's results on its page: vouchers given, held back, opened, used, cancelled, their value given and used, and the time to use", journey('crm.campaign-results'), async ({ page, browser, request }) => {
  const name = `Results ${randomUUID().slice(0, 6)}`;
  await openNewEventQr(page);
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('3');
  await page.getByText('More terms').click();
  await page.getByRole('textbox', { name: 'Most vouchers to give (optional)' }).fill('2');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  const link = (await page.getByTestId('campaign-link').textContent()) ?? '';

  // Two customers take the two vouchers and open them on their page; a third is turned away, the campaign full.
  const [used, cancelled] = await Promise.all([joinedThrough(browser, request, link), joinedThrough(browser, request, link)]);
  for (const customer of [used, cancelled]) await expect(customer.getByTestId('voucher').filter({ hasText: name })).toHaveCount(1);
  const away = await joinedThrough(browser, request, link);
  await expect(away.getByTestId('voucher').filter({ hasText: name })).toHaveCount(0);
  // Staff redeem one at the counter. The other is revoked by command, as `pos crm revoke-voucher` does (revoke-voucher.spec.ts withdraws one on Members).
  await redeemAtCounter(browser, (await passOf(used)) ?? '', name);
  const usable = (await (await page.request.get(`/api/g/${E2E.groupId}/crm/show/vouchers?status=usable&limit=500`)).json()) as { result: { rows: { voucherId: string; campaignName: string }[] } };
  const taken = usable.result.rows.find((row) => row.campaignName === name);
  expect((await page.request.post(`/api/g/${E2E.groupId}/crm/revoke-voucher`, { data: { voucherId: taken?.voucherId, reason: 'issued in error' } })).status()).toBe(200);
  await Promise.all([used, cancelled, away].map((customer) => customer.context().close()));

  await page.goto(campaignsUrl);
  const card = page.getByTestId('campaign').filter({ hasText: name });
  await expect(card).toContainText('1 turned away: full, over budget or closed');
  await card.getByRole('button', { name: 'Details' }).click();
  const figure = (label: string) => page.getByText(label, { exact: true }).first().locator('xpath=..').locator('p');
  await expect(figure('Given')).toHaveText(['Given', '2', '1 held back · 2 opened']);
  await expect(figure('Used')).toHaveText(['Used', '1', '50% of given']);
  await expect(figure('Value given')).toHaveText(['Value given', 'RM6', 'at face value']);
  await expect(figure('Value used')).toHaveText(['Value used', 'RM3', 'at face value']);
  await expect(figure('Time to use')).toHaveText(['Time to use', '15 min', 'median, at most · 1 withdrawn · 0 expired']);
});

test('a free 100 g for an order of at least 200 g, usable from a later first day: the member holds it now and reads both terms', async ({ page, browser, request }) => {
  const name = `Opening 100 g ${randomUUID().slice(0, 6)}`;
  const first = new Date(Date.now() + 8 * 3_600_000 + 12 * 86_400_000).toISOString().slice(0, 10);
  await openNewEventQr(page);
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('radio', { name: 'Free grams' }).check();
  await page.getByRole('textbox', { name: 'Grams given free' }).fill('100');
  await page.getByText('More terms').click();
  await page.getByRole('textbox', { name: 'Minimum order (grams) (optional)' }).fill('200');
  await page.getByLabel('First day it can be used').fill(first);
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  const link = (await page.getByTestId('campaign-link').textContent()) ?? '';

  const customer = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const phone = freshPhone();
  await joinThrough(customer, request, Object.fromEntries(new URL(link).searchParams), phone.typed, phone.e164);
  const voucher = customer.getByTestId('voucher').filter({ hasText: name });
  await expect(voucher).toContainText('Order at least 200 g');
  await expect(voucher).toContainText(`From ${new Date(`${first}T00:00:00+08:00`).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' })}`);
  await customer.context().close();
});

test('an invite campaign set in the form pays on sign-up to both by default, up to 10 rewards a member; the choices change what it sets', journey('crm.referral-on-sign-up'), async ({ page }) => {
  // Intercepted: an open invite campaign would pay every other test's invited friends.
  const sent: unknown[] = [];
  await page.route('**/crm/set-campaign', async (route) => {
    sent.push(route.request().postDataJSON());
    // An answer the page understands: an aborted request would be sent again until the cloud answers (kit/api.ts).
    await route.fulfill({ json: { v: 1, ok: false, target: { kind: 'cloud' }, feature: 'crm', op: 'set-campaign', result: { outcome: 'refused', refusal: 'referral campaign open' }, warnings: [] } });
  });
  await openNewEventQr(page);
  await page.getByRole('textbox', { name: 'Name' }).fill('Bring a friend');
  await page.getByRole('radio', { name: 'Invite a friend' }).check();
  await expect(page.getByRole('radio', { name: 'The friend joins' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Both' })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Most rewards per member' })).toHaveValue('10');
  await expect(page.getByRole('button', { name: 'Add another voucher' })).toHaveCount(0);
  await page.getByRole('radio', { name: '% off' }).check();
  await page.getByRole('textbox', { name: 'Percent off' }).fill('10');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Start the invites' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ campaign: { distribution: { kind: 'referral', trigger: 'on sign-up', to: 'both', rewardsPerInviter: 10 } } });

  await page.getByRole('radio', { name: 'The friend uses a first voucher' }).check();
  await page.getByRole('radio', { name: 'The friend', exact: true }).check();
  await expect(page.getByRole('textbox', { name: 'Most rewards per member' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Start the invites' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ campaign: { distribution: { kind: 'referral', trigger: 'on first redemption', to: 'invitee' } } });
});

test("default terms, set on the Vouchers page for every brand and for one brand, fill in a new voucher's terms; the owner changes them for that voucher, and the member reads exactly its own", async ({ page, browser, request }) => {
  // One setting for the whole group: the phone run would overwrite it under the desktop one.
  test.skip(test.info().project.name !== 'desktop', 'group-wide setting, one project');
  // Two browsers, a sign-up by SMS code and two settings writes: past the default timeout on a loaded run.
  test.slow();
  const tag = randomUUID().slice(0, 6);
  const brand = `Brand ${tag}`;
  const groupTerm = `E2E group term ${tag}.`;
  const brandTerm = `E2E ${brand} term: dine-in only.`;
  const ownTerm = `E2E own term ${tag}: one per table.`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  for (const name of [brand, `${brand} two`]) await page.request.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/${ORGANISATION.setBrand}`, { data: { name } });
  await page.goto(vouchersUrl);
  await page.getByRole('button', { name: 'Default terms' }).click();
  const defaults = page.getByRole('dialog', { name: 'Default terms for new vouchers' });
  await expect(defaults.getByText('it never changes a voucher already made')).toBeVisible();
  const setDefault = async (scope: string, line: string | null) => {
    await defaults.getByRole('combobox', { name: 'Defaults for' }).selectOption({ label: scope });
    const remove = defaults.getByRole('button', { name: /^Remove term/ });
    while ((await remove.count()) > 0) await remove.first().click();
    if (line === null) return;
    await defaults.getByRole('button', { name: 'Add a term' }).click();
    await expect(defaults.getByRole('textbox', { name: 'Term 1' })).toBeFocused();
    await defaults.getByRole('textbox', { name: 'Term 1' }).fill(line);
  };
  const saveDefaults = async () => {
    await defaults.getByRole('button', { name: 'Save the defaults' }).click();
    await expect(defaults.getByText('Saved. New vouchers start with these terms.')).toBeVisible();
  };
  await setDefault('Every brand', groupTerm);
  await setDefault(brand, brandTerm);
  await saveDefaults();
  await page.keyboard.press('Escape');

  try {
    const voucherName = `Own terms ${tag}`;
    await page.getByRole('button', { name: 'New voucher' }).click();
    const form = page.getByRole('dialog', { name: 'New voucher' });
    await expect(form.getByRole('textbox', { name: 'Term 1' })).toHaveValue(groupTerm);
    await form.getByRole('textbox', { name: 'Name' }).fill(voucherName);
    await form.getByRole('textbox', { name: 'Amount off (RM)' }).fill('3');
    await form.getByRole('button', { name: 'Remove term 1' }).click();
    await form.getByRole('button', { name: 'Add a term' }).click();
    await form.getByRole('textbox', { name: 'Term 1' }).fill(ownTerm);
    await form.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
    await form.getByRole('button', { name: 'Save the voucher' }).click();
    await expect(form.getByText(`${voucherName} is in the catalogue.`)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('row').filter({ hasText: voucherName })).toContainText('1 term and condition');
    await page.getByRole('button', { name: `Edit ${voucherName}` }).click();
    await expect(page.getByRole('dialog', { name: 'Edit voucher' }).getByRole('textbox', { name: 'Term 1' })).toHaveValue(ownTerm);
    await page.keyboard.press('Escape');

    await page.goto(campaignsUrl);
    await page.getByRole('button', { name: 'New campaign' }).click();
    const name = `For ${brand}`;
    await page.getByRole('textbox', { name: 'Name' }).fill(name);
    await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('2');
    await expect(page.getByRole('textbox', { name: 'Term 1' })).toHaveValue(groupTerm);
    await page.getByText('More terms').click();
    await page.getByRole('checkbox', { name: brand, exact: true }).check();
    await expect(page.getByRole('textbox', { name: 'Term 1' })).toHaveValue(brandTerm);
    await page.getByRole('button', { name: 'Add a term' }).click();
    await page.getByRole('textbox', { name: 'Term 2' }).fill(ownTerm);
    await page.getByRole('button', { name: 'Remove term 1' }).click();
    await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
    await page.getByRole('button', { name: 'Make the QR' }).click();
    const link = (await page.getByTestId('campaign-link').textContent()) ?? '';
    const customer = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
    const phone = freshPhone();
    await joinThrough(customer, request, Object.fromEntries(new URL(link).searchParams), phone.typed, phone.e164);
    const voucher = customer.getByTestId('voucher').filter({ hasText: name });
    await expect(voucher).toContainText(`At ${brand} outlets only`);
    await expect(voucher.getByText(ownTerm)).toBeHidden();
    await voucher.getByText('Terms and conditions').click();
    await expect(voucher.getByText(ownTerm)).toBeVisible();
    await expect(voucher.getByText(brandTerm)).toHaveCount(0);
    await expect(voucher.getByText(groupTerm)).toHaveCount(0);
    await customer.context().close();
  } finally {
    await page.goto(vouchersUrl);
    await page.getByRole('button', { name: 'Default terms' }).click();
    await setDefault('Every brand', null);
    await setDefault(brand, null);
    await saveDefaults();
  }
});

test('a voucher for one outlet says so on the member page', async ({ page, browser, request }) => {
  const name = `TRX only ${randomUUID().slice(0, 6)}`;
  const outlet = `Kampong Mala ${randomUUID().slice(0, 4)}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const post = async (op: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/${op}`, { data })).json()) as { result: { events: { payload: Record<string, string> }[] } }).result.events[0]?.payload ?? {};
  const { brandId } = await post(ORGANISATION.setBrand, { name: 'KampongMala' });
  for (const each of [outlet, `${outlet} KLCC`]) await post(ORGANISATION.setOutlet, { brandId, name: each, reportingHour: 4 });
  await openFromMenu(page, 'Campaigns');
  await page.getByRole('button', { name: 'New campaign' }).click();

  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('4');
  await page.getByText('More terms').click();
  await page.getByRole('checkbox', { name: outlet, exact: true }).check();
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  const link = (await page.getByTestId('campaign-link').textContent()) ?? '';

  const customer = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const phone = freshPhone();
  await joinThrough(customer, request, Object.fromEntries(new URL(link).searchParams), phone.typed, phone.e164);
  await expect(customer.getByTestId('voucher').filter({ hasText: name })).toContainText(`At ${outlet} only`);
  await customer.context().close();
});

test('a link name another campaign uses is refused in the form; ending a campaign asks once and marks it ended', async ({ page }) => {
  const first = `Lunch rush ${randomUUID().slice(0, 6)}`;
  await openNewEventQr(page);
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(page.getByText('Give the campaign a name.')).toBeVisible();
  await expect(page.getByText('Enter the amount off in RM, like 5 or 2.50.')).toBeVisible();

  await page.getByRole('textbox', { name: 'Name' }).fill(first);
  await page.getByRole('radio', { name: 'Free grams' }).check();
  await page.getByRole('textbox', { name: 'Grams given free' }).fill('50');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(page.getByRole('heading', { name: first })).toBeVisible();
  const source = new URL((await page.getByTestId('campaign-link').textContent()) ?? '').searchParams.get('s') ?? '';
  await page.getByRole('button', { name: 'Back to campaigns' }).click();

  await page.getByRole('button', { name: 'New campaign' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(`Other ${randomUUID().slice(0, 6)}`);
  await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('2.50');
  await page.getByText('More terms').click();
  await page.getByRole('textbox', { name: 'Link name' }).fill(source);
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(page.getByText('Another campaign already uses this link name. Change it under More terms.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();

  const card = page.getByTestId('campaign').filter({ hasText: first });
  await expect(card).toContainText('Event QR · 50 g free');
  await card.getByRole('button', { name: 'End', exact: true }).click();
  await card.getByRole('button', { name: 'End now' }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByText(/ campaigns? open, .* used\. \d+ ended not shown\.$/)).toBeVisible();
  await page.getByRole('checkbox', { name: /^Show ended \(\d+\)$/ }).check();
  await expect(card).toContainText('Ended');
  await expect(card.getByRole('button', { name: 'QR and link' })).toHaveCount(0);
  await expect(page.getByText(/ campaigns? open and \d+ ended, /)).toBeVisible();
});

test('the catalogue hides archived vouchers until Show archived is ticked, and its summary says what it counts', async ({ page }) => {
  const id = randomUUID().slice(0, 6);
  const [kept, archived] = [`Kept ${id}`, `Old ${id}`];
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const post = async (op: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/crm/${op}`, { data })).json()) as { result: { events: { payload: Record<string, string> }[] } }).result.events[0]?.payload;
  const terms = { benefit: { kind: 'amount off', sen: 300 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  await post('publish-offer', { name: kept, terms });
  const old = (await post('publish-offer', { name: archived, terms }))?.['offerId'];
  await post('archive-offer', { offerId: old });

  await page.goto(vouchersUrl);
  await expect(page.getByRole('row').filter({ hasText: kept })).toContainText('In the catalogue');
  await expect(page.getByRole('row').filter({ hasText: archived })).toHaveCount(0);
  await expect(page.getByText(/ vouchers? in the catalogue, .* used\. \d+ archived not shown\.$/)).toBeVisible();

  const show = page.getByRole('checkbox', { name: /^Show archived \(\d+\)$/ });
  await show.check();
  await expect(page.getByRole('row').filter({ hasText: archived })).toContainText('Archived');
  await expect(page.getByText(/ vouchers? in the catalogue and \d+ archived, /)).toBeVisible();
  await show.uncheck();
  await expect(page.getByRole('row').filter({ hasText: archived })).toHaveCount(0);
});

test('a free item has no food-only rule to tick, and its card says only the item', async ({ page }) => {
  const name = `Drink on us ${randomUUID().slice(0, 6)}`;
  await openNewEventQr(page);
  await expect(page.getByRole('checkbox', { name: 'Food only, not drinks' })).toBeChecked();
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('radio', { name: 'Free item' }).check();
  await expect(page.getByRole('checkbox', { name: 'Food only, not drinks' })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Item given free' }).fill('Teh tarik');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await page.getByRole('button', { name: 'Back to campaigns' }).click();
  await expect(page.getByTestId('campaign').filter({ hasText: name })).toContainText('Event QR · Free Teh tarik · Any day, any time');
});

test('with no campaign giving on joining, the page warns that new members get nothing, and one tap opens the form set to give on joining', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.goto(campaignsUrl);
  const warning = page.getByRole('status').filter({ hasText: 'New members get no voucher: no open campaign gives one on joining.' });
  await expect(warning).toBeVisible();
  await warning.getByRole('button', { name: 'Make a joining voucher' }).click();
  await expect(page.getByRole('radio', { name: 'Everyone who joins' })).toBeChecked();
  for (const route of ['An event QR', 'A voucher station draw', 'A printed card', "A friend's invite"]) await expect(page.getByRole('checkbox', { name: route })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Start giving' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(warning).toBeVisible();
});

test('the campaigns page without a session goes to sign-in', async ({ page }) => {
  await page.goto(campaignsUrl);
  await expect(page).toHaveURL(/\/sign-in\?next=/);
});

/**
 * An event QR campaign giving one new voucher, made in the form: its name and its sign-up link. The voucher-edit tests
 * below each start from one; they were one test of three revisions and three sign-ups, which ran past the 30 s budget
 * on a loaded runner, so each now proves one thing.
 */
async function lunchDeal(page: Page): Promise<{ readonly name: string; readonly link: string }> {
  const name = `Lunch deal ${randomUUID().slice(0, 6)}`;
  await openNewEventQr(page);
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('4');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  return { name, link: (await page.getByTestId('campaign-link').textContent()) ?? '' };
}

/** A customer on a phone who joins through the campaign's link: their page and the campaign's voucher on it. */
async function joinOne(browser: Browser, request: APIRequestContext, deal: { readonly name: string; readonly link: string }) {
  const customer = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const phone = freshPhone();
  await joinThrough(customer, request, Object.fromEntries(new URL(deal.link).searchParams), phone.typed, phone.e164);
  const voucher = customer.getByTestId('voucher').filter({ hasText: deal.name });
  await expect(voucher).toHaveCount(1);
  return { customer, voucher };
}

/** Opens the voucher's edit sheet on the vouchers page. */
async function editVoucher(page: Page, name: string) {
  await page.goto(vouchersUrl);
  await page.getByRole('button', { name: `Edit ${name}` }).click();
  return page.getByRole('dialog', { name: 'Edit voucher' });
}

test('the owner edits a voucher: by default the unused voucher already given follows the new terms and says so, a used one keeps its own, and the campaign gives the new terms with their own terms and conditions', journey('crm.voucher-catalogue'), async ({ page, browser, request }) => {
  const deal = await lunchDeal(page);
  const [first, spent] = await Promise.all([joinOne(browser, request, deal), joinOne(browser, request, deal)]);
  await expect(first.voucher).toContainText('RM4');
  await expect(first.voucher).not.toContainText('Terms updated');
  await redeemAtCounter(browser, (await passOf(spent.customer)) ?? '', deal.name);

  const sheet = await editVoucher(page, deal.name);
  await expect(sheet.getByText('Saving makes revision 2 of this voucher. The campaigns that give it give the new terms from then on.')).toBeVisible();
  await sheet.getByRole('textbox', { name: 'Amount off (RM)' }).fill('6');
  const remove = sheet.getByRole('button', { name: /^Remove term/ });
  while ((await remove.count()) > 0) await remove.first().click();
  await sheet.getByRole('button', { name: 'Add a term' }).click();
  await sheet.getByRole('textbox', { name: 'Term 1' }).fill(`Dine-in only at ${deal.name}.`);
  const given = sheet.getByRole('checkbox', { name: 'Also update vouchers already given out' });
  await expect(given).toBeChecked();
  await given.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('edit-voucher-desktop.png') });
  await sheet.getByRole('button', { name: 'Save new revision' }).click();
  await expect(sheet.getByRole('status').filter({ hasText: deal.name })).toHaveText(`${deal.name} is now at revision 2. 1 voucher already given now holds the new terms.`);

  const second = await joinOne(browser, request, deal);
  await expect(second.voucher).toContainText('RM6');
  await expect(second.voucher).not.toContainText('Terms updated');
  await second.voucher.getByText('Terms and conditions').click();
  await expect(second.voucher.getByText(`Dine-in only at ${deal.name}.`)).toBeVisible();
  await first.customer.reload();
  const moved = first.customer.getByTestId('voucher').filter({ hasText: deal.name });
  await expect(moved).toContainText('RM6');
  await expect(moved).toContainText(/Terms updated \S/);
  await moved.getByText('Terms and conditions').click();
  await expect(moved.getByText(`Dine-in only at ${deal.name}.`)).toBeVisible();
  await first.customer.screenshot({ path: test.info().outputPath('member-terms-updated-390.png'), fullPage: true });
  const wide = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, storageState: await first.customer.context().storageState() })).newPage();
  await wide.goto(first.customer.url());
  await expect(wide.getByTestId('voucher').filter({ hasText: deal.name })).toContainText('Terms updated');
  await wide.screenshot({ path: test.info().outputPath('member-terms-updated-desktop.png'), fullPage: true });
  // The voucher used before the edit keeps the terms it was used under.
  await spent.customer.reload();
  const kept = spent.customer.getByTestId('voucher').filter({ hasText: deal.name });
  await expect(kept).toContainText('RM4');
  await expect(kept).toContainText('Used');
  await expect(kept).not.toContainText('Terms updated');
  await Promise.all([wide.context().close(), first.customer.context().close(), second.customer.context().close(), spent.customer.context().close()]);
});

test('the owner edits a voucher with "also update vouchers already given out" unticked: only new pick-ups get the new terms', journey('crm.voucher-catalogue'), async ({ page, browser, request }) => {
  const deal = await lunchDeal(page);
  const first = await joinOne(browser, request, deal);
  await expect(first.voucher).toContainText('RM4');

  const sheet = await editVoucher(page, deal.name);
  await sheet.getByRole('textbox', { name: 'Amount off (RM)' }).fill('8');
  await sheet.getByRole('checkbox', { name: 'Also update vouchers already given out' }).uncheck();
  await sheet.getByRole('button', { name: 'Save new revision' }).click();
  await expect(sheet.getByRole('status').filter({ hasText: deal.name })).toHaveText(`${deal.name} is now at revision 2.`);

  const later = await joinOne(browser, request, deal);
  await expect(later.voucher).toContainText('RM8');
  await first.customer.reload();
  await expect(first.customer.getByTestId('voucher').filter({ hasText: deal.name })).toContainText('RM4');
  await expect(first.customer.getByTestId('voucher').filter({ hasText: deal.name })).not.toContainText('Terms updated');
  await Promise.all([first.customer.context().close(), later.customer.context().close()]);
});

test("each voucher row of a campaign has its own QR beside the campaign's", async ({ page }) => {
  const deal = await lunchDeal(page);
  await page.goto(campaignsUrl);
  await page.getByTestId('campaign').filter({ hasText: deal.name }).getByRole('button', { name: 'Details' }).click();
  await page.getByRole('button', { name: 'QR', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `QR for ${deal.name}` });
  await expect(dialog.getByText('Scanning it opens the sign-up page and gives this voucher.')).toBeVisible();
  const own = new URL((await scanned(dialog.getByTestId('voucher-qr'))) ?? '');
  const campaignQr = new URL(deal.link.replace('utm_medium=link', 'utm_medium=qr'));
  expect(own.searchParams.get('v')).toMatch(/^[0-9a-f-]{36}$/);
  own.searchParams.delete('v');
  expect(Object.fromEntries(own.searchParams)).toEqual(Object.fromEntries(campaignQr.searchParams));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Campaign QR' }).click();
  const whole = page.getByRole('dialog', { name: 'Campaign QR' });
  await expect(whole.getByText("Scanning it opens the sign-up page and gives the campaign's voucher.")).toBeVisible();
  expect(await scanned(whole.getByTestId('campaign-qr'))).toBe(campaignQr.href);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'How they came' })).toBeVisible();
});

/** A link campaign of two vouchers set through the command routes, as `pos crm set-campaign` does, opened on its page: its vouchers' names. */
async function twoVouchers(page: Page) {
  const id = randomUUID().slice(0, 6);
  const name = `Two vouchers ${id}`;
  const names = [`Teh tarik ${id}`, `Kopi ${id}`] as const;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const post = async (op: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/crm/${op}`, { data })).json()) as { result: { events: { payload: Record<string, string> }[] } }).result.events[0]?.payload;
  const terms = (sen: number) => ({ benefit: { kind: 'amount off', sen }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] });
  const offerIds = [(await post('publish-offer', { name: names[0], terms: terms(300) }))?.['offerId'], (await post('publish-offer', { name: names[1], terms: terms(400) }))?.['offerId']];
  await post('set-campaign', { offerIds, campaign: { name, distribution: { kind: 'by link', source: `e2e-${id}` }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } });
  await page.goto(campaignsUrl);
  await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Details' }).click();
  return names;
}

test("each voucher's own QR gives that voucher alone: a person joins through the second's and holds it alone, then scans the first's and holds both; a scan again is refused", async ({ page, browser, request }) => {
  const names = await twoVouchers(page);
  const qrOf = async (voucher: string) => {
    await page.getByRole('row').filter({ hasText: voucher }).getByRole('button', { name: 'QR', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: `QR for ${voucher}` });
    await expect(dialog.getByText("Scanning it opens the sign-up page and gives this voucher alone, not the campaign's other vouchers.")).toBeVisible();
    const link = (await scanned(dialog.getByTestId('voucher-qr'))) ?? '';
    await page.keyboard.press('Escape');
    return link;
  };
  const [first, second] = [await qrOf(names[0]), await qrOf(names[1])];
  expect(first).not.toBe(second);

  const customer = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const phone = freshPhone();
  // The member page names a voucher by its benefit: the first gives RM3 off, the second RM4 off.
  const held = (benefit: string) => customer.getByTestId('voucher').filter({ hasText: benefit });
  await joinThrough(customer, request, Object.fromEntries(new URL(second).searchParams), phone.typed, phone.e164);
  await expect(held('RM4 off')).toHaveCount(1);
  await expect(held('RM3 off')).toHaveCount(0);

  await customer.goto(first);
  await expect(customer.getByText('The voucher from the QR you scanned is now yours.')).toBeVisible();
  await expect(held('RM3 off')).toHaveCount(1);
  await expect(held('RM4 off')).toHaveCount(1);
  await customer.goto(first);
  await expect(customer.getByText('You already have the voucher from this QR.')).toBeVisible();
  await expect(held('RM3 off')).toHaveCount(1);
  await customer.context().close();
});

test("the owner sets a campaign that gives one voucher at random by weight: the form asks each voucher's weight, and the page shows each one's chance beside what it gave, with a QR per voucher and the campaign's", async ({ page }) => {
  const name = `Table draw ${randomUUID().slice(0, 6)}`;
  await openNewEventQr(page);
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  const rewards = page.getByTestId('reward');
  await rewards.nth(0).getByRole('textbox', { name: 'Amount off (RM)' }).fill('3');
  await page.getByRole('button', { name: 'Add another voucher' }).click();
  await rewards.nth(1).getByRole('textbox', { name: 'Amount off (RM)' }).fill('8');
  await expect(page.getByText('To hand cards out at random by hand, choose Printed cards above.')).toBeVisible();
  await expect(rewards.getByRole('textbox', { name: 'Weight' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'One at random, by weight' }).check();
  await expect(rewards.nth(0).getByRole('textbox', { name: 'Weight' })).toHaveValue('1');
  await rewards.nth(0).getByRole('textbox', { name: 'Weight' }).fill('0');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(rewards.nth(0).getByText('Enter a whole number from 1 to 1000.')).toBeVisible();
  await rewards.nth(0).getByRole('textbox', { name: 'Weight' }).fill('3');
  await expect(rewards.nth(0).getByText('Its chance: 3 of 4, 75%.')).toBeVisible();
  await expect(rewards.nth(1).getByText('Its chance: 1 of 4, 25%.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(page.getByTestId('campaign-link')).toBeVisible();

  await page.goto(campaignsUrl);
  await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Details' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'RM3 off' })).toContainText('3 of 4, 75%');
  await expect(page.getByRole('row').filter({ hasText: 'RM8 off' })).toContainText('1 of 4, 25%');
  await expect(page.getByRole('button', { name: 'QR', exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Campaign QR' }).click();
  await expect(page.getByRole('dialog', { name: 'Campaign QR' }).getByText("gives one of the campaign's 2 vouchers at random, by their weights")).toBeVisible();
});

test('the owner sets how many of a voucher to issue: the form takes a whole number or nothing, and the page shows how many are left until a scan gives the last', async ({ page, browser, request }) => {
  const name = `Free meal ${randomUUID().slice(0, 6)}`;
  await openNewEventQr(page);
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  const rewards = page.getByTestId('reward');
  await rewards.nth(0).getByRole('textbox', { name: 'Amount off (RM)' }).fill('3');
  await page.getByRole('button', { name: 'Add another voucher' }).click();
  await rewards.nth(1).getByRole('textbox', { name: 'Amount off (RM)' }).fill('8');
  await expect(rewards.nth(0).getByText('Once this many are given, the campaign stops giving this voucher. Leave it empty for no limit.')).toBeVisible();
  await rewards.nth(0).getByRole('textbox', { name: 'How many to issue (optional)' }).fill('0');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(rewards.nth(0).getByText('Enter a whole number from 1 to 1,000,000, or leave it empty.')).toBeVisible();
  await rewards.nth(0).getByRole('textbox', { name: 'How many to issue (optional)' }).fill('1');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  const link = (await page.getByTestId('campaign-link').textContent()) ?? '';

  const details = async () => {
    await page.goto(campaignsUrl);
    await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Details' }).click();
  };
  const left = (voucher: string) => page.getByRole('row').filter({ hasText: voucher }).getByRole('cell').filter({ hasText: /^Left/ });
  await details();
  await expect(left('RM3 off')).toHaveText(/^Left\s*1$/);
  await expect(left('RM8 off')).toHaveText(/^Left\s*No limit$/);
  await expect(left('Total')).toHaveText(/^Left\s*No limit$/);

  for (let n = 0; n < 2; n++) {
    const customer = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
    const phone = freshPhone();
    await joinThrough(customer, request, Object.fromEntries(new URL(link).searchParams), phone.typed, phone.e164);
    await expect(customer.getByTestId('voucher').filter({ hasText: 'RM8 off' })).toHaveCount(1);
    await expect(customer.getByTestId('voucher').filter({ hasText: 'RM3 off' })).toHaveCount(n === 0 ? 1 : 0);
    await customer.context().close();
  }
  await details();
  await expect(left('RM3 off')).toHaveText(/^Left\s*0$/);
});

test('editing a voucher in the catalogue keeps how many of it its campaign issues', async ({ page }) => {
  const name = `Capped deal ${randomUUID().slice(0, 6)}`;
  await openNewEventQr(page);
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('4');
  await page.getByRole('textbox', { name: 'How many to issue (optional)' }).fill('2');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(page.getByTestId('campaign-link')).toBeVisible();

  await page.goto(vouchersUrl);
  await page.getByRole('button', { name: `Edit ${name}` }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit voucher' });
  await sheet.getByRole('textbox', { name: 'Amount off (RM)' }).fill('6');
  await sheet.getByRole('button', { name: 'Save new revision' }).click();
  await expect(sheet.getByText(`${name} is now at revision 2.`, { exact: true })).toBeVisible();

  await page.goto(campaignsUrl);
  await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Details' }).click();
  await expect(page.getByRole('row').filter({ hasText: name }).getByRole('cell').filter({ hasText: /^Left/ })).toHaveText(/^Left\s*2$/);
});

test("a campaign of vouchers with different terms: its card says no one voucher's minimum as the campaign's, its Given line splits what was given per voucher, and with none used its time to use says so", async ({ page, browser, request }) => {
  const id = randomUUID().slice(0, 6);
  const name = `Mixed terms ${id}`;
  const source = `e2e-mixed-${id}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const post = async (op: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/crm/${op}`, { data })).json()) as { result: { events: { payload: Record<string, string> }[] } }).result.events[0]?.payload;
  const base = { window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'], conditions: [] };
  const grams = (await post('publish-offer', { name: `100 g ${id}`, terms: { ...base, benefit: { kind: 'free grams', grams: 100 }, minSpendGrams: 300 } }))?.['offerId'];
  const drink = (await post('publish-offer', { name: `Tea ${id}`, terms: { ...base, benefit: { kind: 'free item', item: 'Iced lemon tea' } } }))?.['offerId'];
  await post('set-campaign', { offerIds: [grams, drink], campaign: { name, distribution: { kind: 'by link', source }, rule: 'all', entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } });
  const customer = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const phone = freshPhone();
  await joinThrough(customer, request, { s: source }, phone.typed, phone.e164);
  await expect(customer.getByTestId('voucher')).toHaveCount(2);
  await customer.context().close();

  await page.goto(campaignsUrl);
  const card = page.getByTestId('campaign').filter({ hasText: name });
  await expect(card.getByTestId('campaign-taken')).toHaveText('2');
  await expect(card).not.toContainText('Order at least 300');
  await expect(card.getByText('Given: 1 × 100 g free, 1 × Free Iced lemon tea')).toBeVisible();
  await expect(card).not.toContainText('Used:');
  await card.getByRole('button', { name: 'Details' }).click();
  await expect(page.getByText('None used yet · 0 withdrawn · 0 expired', { exact: true })).toBeVisible();
});

test('made again after an answer that never came, with the name changed since, the form says the campaign was already saved, and the list holds it once', async ({ page }) => {
  const first = `Lost answer ${randomUUID().slice(0, 6)}`;
  await page.clock.install();
  await openNewEventQr(page);
  await page.getByRole('textbox', { name: 'Name' }).fill(first);
  await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('2.50');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  // The cloud makes the campaign on the first press, and every answer is lost until the page gives up.
  let dropping = true;
  await page.route('**/crm/set-campaign', async (route) => {
    if (!dropping) return route.continue();
    await route.fetch();
    return route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await untilGivenUp(page, page.getByText('Could not connect. Check your connection and try again.', { exact: true }));

  dropping = false;
  await page.getByRole('textbox', { name: 'Name' }).fill(`${first} renamed`);
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(page.getByText('This was saved before your change. Close the form and find it in the list, then edit it there.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('campaign').filter({ hasText: first })).toHaveCount(1);
  await expect(page.getByTestId('campaign').filter({ hasText: `${first} renamed` })).toHaveCount(0);
});

test('made again after the voucher answer never came, with the name changed since, the form makes the campaign under the new name', async ({ page }) => {
  const first = `Lost voucher ${randomUUID().slice(0, 6)}`;
  await page.clock.install();
  await openNewEventQr(page);
  await page.getByRole('textbox', { name: 'Name' }).fill(first);
  await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('2.50');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  // The cloud publishes the voucher on the first press, and every answer is lost until the page gives up: no campaign is set.
  let dropping = true;
  await page.route('**/crm/publish-offer', async (route) => {
    if (!dropping) return route.continue();
    await route.fetch();
    return route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await untilGivenUp(page, page.getByText('Could not connect. Check your connection and try again.', { exact: true }));

  dropping = false;
  await page.getByRole('textbox', { name: 'Name' }).fill(`${first} renamed`);
  await page.getByRole('button', { name: 'Make the QR' }).click();
  await expect(page.getByRole('heading', { name: `${first} renamed` })).toBeVisible();
  await page.goto(campaignsUrl);
  await expect(page.getByTestId('campaign').filter({ hasText: `${first} renamed` })).toHaveCount(1);
});
