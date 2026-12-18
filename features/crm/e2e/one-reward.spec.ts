import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, journey } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';
import { joinThrough, scanned, signIn } from './helpers.ts';

/**
 * One reward per campaign, as customers meet it on their own phones: the
 * test's page is the first customer's phone. Staff set up only what a
 * customer never sees, through the command routes as `pos` does: an outlet,
 * a draw of two vouchers, and a voucher station bound there. The customers
 * press the station's button, scan its QR and read what their page says.
 */

type Payload = Record<string, string>;

/** A lucky draw at a voucher station of its own outlet, set up by staff on their own browser, closed after: the station's device, ready for a press, and the draw's name. */
async function aDrawStation(browser: Browser): Promise<{ readonly station: Page; readonly draw: string }> {
  const draw = `One reward ${randomUUID().slice(0, 6)}`;
  const staff = await browser.newContext();
  const page = await staff.newPage();
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const post = async (feature: string, op: string, data: object): Promise<Payload> =>
    ((await (await page.request.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as { result: { events: { payload: Payload }[] } }).result.events[0]?.payload ?? {};
  const { brandId } = await post(ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' });
  const { outletId } = await post(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: `Outlet ${randomUUID().slice(0, 6)}`, reportingHour: 4 });
  const terms = { benefit: { kind: 'amount off', sen: 300 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const offers = [await post('crm', 'publish-offer', { name: 'RM3 off', terms }), await post('crm', 'publish-offer', { name: 'RM4 off', terms: { ...terms, benefit: { kind: 'amount off', sen: 400 } } })];
  const campaign = { name: draw, distribution: { kind: 'by draw' }, rule: 'random one', entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null };
  const { campaignId } = await post('crm', 'set-campaign', { offerIds: offers.map((offer) => offer['offerId']), campaign });
  const stationId = `e2e-${randomUUID().slice(0, 8)}`;
  const token = `e2e-voucher-${randomUUID()}`;
  await post(ORGANISATION.feature, ORGANISATION.bindStation, { stationId, outletId, name: 'Entrance', role: 'voucher', token });
  await post('crm', 'set-voucher-station', { stationId, campaignId });
  await staff.close();

  const station = await (await browser.newContext({ viewport: { width: 800, height: 1100 } })).newPage();
  await station.addInitScript(([key, value]) => {
    localStorage.setItem(key ?? '', value ?? '');
  }, [`makan.voucher-station.${E2E.groupId}`, JSON.stringify({ stationId, token })]);
  await station.goto(href(routes.voucherStation, { groupId: E2E.groupId }));
  return { station, draw };
}

/** A customer presses the station's button and reads its QR with their phone's camera: the address the QR holds. */
async function pressAndScan(station: Page): Promise<string> {
  await station.getByRole('button', { name: 'Press for your voucher' }).click();
  await expect(station.getByRole('heading', { name: 'Scan with your phone' })).toBeVisible();
  const qr = (await scanned(station.getByTestId('draw-qr'))) ?? '';
  await station.getByRole('button', { name: 'Done' }).click();
  return qr;
}

test("a customer who took a draw's reward on their phone is refused at another QR of the draw in plain words, and a second customer who scans the used QR joins with no reward", journey('crm.one-reward-per-campaign'), async ({ page, browser, request }) => {
  const { station, draw } = await aDrawStation(browser);

  const first = await pressAndScan(station);
  const aina = freshPhone();
  await joinThrough(page, request, Object.fromEntries(new URL(first).searchParams), aina.typed, aina.e164);
  await expect(page.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  await expect(page.getByTestId('voucher')).toHaveCount(1);
  await expect(page.getByTestId('voucher')).toContainText(draw);
  await expect(page.getByTestId('voucher')).toContainText(/RM[34]\s*off/);

  const second = await pressAndScan(station);
  expect(second).not.toBe(first);
  await page.goto(second);
  await expect(page.getByText('You already got your reward from this draw. One reward per person.')).toBeVisible();
  await expect(page.getByTestId('voucher')).toHaveCount(1);

  const other = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const ben = freshPhone();
  await joinThrough(other, request, Object.fromEntries(new URL(first).searchParams), ben.typed, ben.e164);
  await expect(other.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  await expect(other.getByText('This QR was already used, so it gave no reward. Press the button again for a new one.')).toBeVisible();
  await expect(other.getByText('No vouchers right now.')).toBeVisible();
  await expect(other.getByTestId('voucher')).toHaveCount(0);

  await other.context().close();
  await station.context().close();
});
