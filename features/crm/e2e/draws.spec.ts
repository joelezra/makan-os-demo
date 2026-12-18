import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, journey, openFromMenu, untilGivenUp } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';
import { joinThrough, scanned, signIn } from './helpers.ts';

/**
 * The opening lucky draw, as the owner sets it up: five vouchers, one at
 * random, from the campaigns page; a voucher station set up on the device at
 * the outlet, by a manager who is then signed out. Customers press its
 * button and scan its QR with their own phone (another browser). Staff
 * create only the outlet through the command routes, as `pos organisation
 * set-outlet` does.
 */

type Payload = Record<string, string>;
const post = async (page: Page, feature: string, op: string, data: object): Promise<Payload> =>
  ((await (await page.request.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as { result: { events: { payload: Payload }[] } }).result.events[0]?.payload ?? {};

async function anOutlet(page: Page): Promise<{ readonly outletId: string; readonly name: string }> {
  const name = `Outlet ${randomUUID().slice(0, 6)}`;
  const { brandId } = await post(page, ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' });
  const { outletId = '' } = await post(page, ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name, reportingHour: 4 });
  return { outletId, name };
}

test('a manager makes a five-voucher lucky draw on the campaigns page and sets up a voucher station at the outlet; a customer presses, scans and gets exactly one; another QR of the draw is refused; the claim is recorded at the outlet with no staff input', journey('crm.lucky-draw'), async ({ page, browser, request }) => {
  const draw = `Lucky draw ${randomUUID().slice(0, 6)}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const outlet = await anOutlet(page);

  await openFromMenu(page, 'Campaigns');
  await page.getByRole('button', { name: 'New campaign' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(draw);
  await page.getByRole('radio', { name: 'Press at a voucher station' }).check();
  for (const n of [1, 2, 3, 4, 5]) {
    if (n > 1) await page.getByRole('button', { name: 'Add another voucher' }).click();
    await page.getByTestId('reward').nth(n - 1).getByRole('textbox', { name: 'Amount off (RM)' }).fill(String(n));
  }
  await expect(page.getByRole('radio', { name: 'One at random, by weight' })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the draw' }).click();
  await expect(page.getByRole('heading', { name: draw })).toBeVisible();
  const stationLink = (await page.getByTestId('station-link').textContent()) ?? '';
  expect(new URL(stationLink).pathname).toBe(href(routes.voucherStation, { groupId: E2E.groupId }));

  // The voucher station is a device at the outlet: a manager opens the link on it, signs in there, and sets it up.
  const station = await (await browser.newContext({ viewport: { width: 800, height: 1100 } })).newPage();
  await station.goto(stationLink);
  await station.getByRole('button', { name: 'Sign in to set up' }).click();
  await station.getByLabel('Email').fill(E2E.staff.email);
  await station.getByLabel('Password').fill(E2E.staff.password);
  await station.getByRole('button', { name: 'Sign in' }).click();
  await expect(station.getByRole('heading', { name: 'Set up this voucher station' })).toBeVisible();
  await station.getByRole('combobox', { name: 'Outlet' }).selectOption({ label: outlet.name });
  await station.getByRole('combobox', { name: 'Draw' }).selectOption({ label: draw });
  await station.getByRole('textbox', { name: 'Station name' }).fill('Entrance');
  await station.getByRole('button', { name: 'Make this a voucher station' }).click();
  await expect(station.getByRole('button', { name: 'Press for your voucher' })).toBeVisible();
  expect((await station.request.get('/api/auth/session')).status()).toBe(401);

  await station.getByRole('button', { name: 'Press for your voucher' }).click();
  await expect(station.getByRole('heading', { name: 'Scan with your phone' })).toBeVisible();
  const first = (await scanned(station.getByTestId('draw-qr'))) ?? '';
  expect(new URL(first).searchParams.get('d')).toMatch(/^[0-9a-f-]{36}$/);
  expect(new URL(first).searchParams.get('utm_medium')).toBe('station');

  const customer = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const phone = freshPhone();
  await joinThrough(customer, request, Object.fromEntries(new URL(first).searchParams), phone.typed, phone.e164);
  await expect(customer.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  const reward = customer.getByTestId('voucher');
  await expect(reward).toHaveCount(1);
  await expect(reward).toContainText(draw);
  await expect(reward).toContainText(/RM[1-5]\s*off/);

  await station.getByRole('button', { name: 'Done' }).click();
  await station.getByRole('button', { name: 'Press for your voucher' }).click();
  const second = (await scanned(station.getByTestId('draw-qr'))) ?? '';
  expect(second).not.toBe(first);
  await customer.goto(second);
  await expect(customer.getByText('You already got your reward from this draw. One reward per person.')).toBeVisible();
  await expect(customer.getByTestId('voucher')).toHaveCount(1);

  const drawn = (await (await page.request.get(`/api/g/${E2E.groupId}/crm/show/draws?drawId=${new URL(first).searchParams.get('d') ?? ''}`)).json()) as { result: { rows: { outletId: string; claimedBy: string | null; stationId: string }[] } };
  expect(drawn.result.rows[0]).toMatchObject({ outletId: outlet.outletId, claimedBy: expect.any(String) });
  await customer.context().close();
  await station.context().close();
});

test('a voucher station that cannot reach the system asks the customer to ask staff, and shows no QR', async ({ page, browser }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const { outletId } = await anOutlet(page);
  const terms = { benefit: { kind: 'amount off', sen: 300 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const offers = [await post(page, 'crm', 'publish-offer', { name: 'RM3 off', terms }), await post(page, 'crm', 'publish-offer', { name: 'RM4 off', terms: { ...terms, benefit: { kind: 'amount off', sen: 400 } } })];
  const campaign = { name: 'Offline draw', distribution: { kind: 'by draw' }, rule: 'random one', entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null };
  const { campaignId } = await post(page, 'crm', 'set-campaign', { offerIds: offers.map((offer) => offer['offerId']), campaign });
  const stationId = `e2e-${randomUUID().slice(0, 8)}`;
  const token = `e2e-voucher-${randomUUID()}`;
  await post(page, ORGANISATION.feature, ORGANISATION.bindStation, { stationId, outletId, name: 'Entrance', role: 'voucher', token });
  await post(page, 'crm', 'set-voucher-station', { stationId, campaignId });

  // The device as set up: it holds its station's token.
  const station = await (await browser.newContext({ viewport: { width: 800, height: 1100 } })).newPage();
  await station.addInitScript(([key, value]) => {
    localStorage.setItem(key ?? '', value ?? '');
  }, [`makan.voucher-station.${E2E.groupId}`, JSON.stringify({ stationId, token })]);
  await station.goto(href(routes.voucherStation, { groupId: E2E.groupId }));
  await expect(station.getByRole('button', { name: 'Press for your voucher' })).toBeVisible();

  // The station tries again for a minute (kit/api.ts RETRY_FOR_MS), saying it is reconnecting; the clock runs that minute.
  await station.clock.install();
  await station.context().setOffline(true);
  await station.getByRole('button', { name: 'Press for your voucher' }).click();
  await expect(station.getByTestId('reconnecting')).toHaveText('Reconnecting…');
  const askStaff = station.getByRole('heading', { name: 'Please ask staff' });
  await untilGivenUp(station, askStaff);
  await expect(station.getByTestId('reconnecting')).toHaveCount(0);
  await expect(station.getByRole('alert')).toHaveText('This machine cannot reach the system right now. A staff member can help you.');
  await expect(station.getByTestId('draw-qr')).toHaveCount(0);

  await station.context().setOffline(false);
  await station.getByRole('button', { name: 'Try again' }).click();
  await station.getByRole('button', { name: 'Press for your voucher' }).click();
  await expect(station.getByTestId('draw-qr')).toBeVisible();
  await station.context().close();
});
