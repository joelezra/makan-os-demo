import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, journey, unfoldMenu } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { joinThrough, passOf, signIn } from './helpers.ts';

/**
 * An outlet manager runs their outlet's counter: the command center shows
 * them one member at a time and no campaigns, and the cloud refuses the
 * rest; a station at their own outlet serves them for the shift, and one at
 * another outlet does not (fnb-pos docs/spec/staff-roles.md R6, Q3).
 */

async function asOutletManager(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.outletManager.email);
  await page.getByLabel('Password').fill(E2E.outletManager.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

test('an outlet manager sees only the counter: one member found by phone, no member list, no campaigns or results; the cloud refuses the rest', journey('crm.cashier-counter'), async ({ page }) => {
  await asOutletManager(page);
  await page.goto(href(routes.members, {}));
  await expect(page.getByRole('heading', { name: 'Find a member' })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Refresh' })).toHaveCount(0);
  // The menu links the built pages an outlet manager may open (the counter is reached by its address): Kiosk for their outlet's buzzers and clips, Sold out (fnb-pos mvp.md Menu rule 16), Payment alerts for their own outlet's card payments that need a manager, Payment settings for their own outlet's failed payment limit and Order settings for whether it takes orders without a bowl (staff-roles.md); the modules not built yet are shown, not linked.
  const nav = page.getByRole('navigation', { name: 'Menu' });
  const permitted = [/^Home/, /^Kiosk/, /^Sold out/, /^Order settings/, /^Online orders/, /^Ordering site/, /^Waste sign-off/, /^Crew/, /^Roster/, /^Attendance/, /^Leave and swaps/, /^Members/, /^Google reviews/, /^Membership$/, /^Payment alerts/, /^Payment settings/, /^Refunds/, /^Stations/];
  if (test.info().project.name === 'phone-360') {
    // A phone's tab bar links Home, Kiosk and Members; More holds the whole menu, the same links and no other.
    await expect(nav.getByRole('link')).toHaveText([/^Home/, /^Kiosk/, /^Members/]);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const more = page.getByRole('dialog');
    await unfoldMenu(more);
    await expect(more.getByRole('link')).toHaveText(permitted);
    await page.keyboard.press('Escape');
    await expect(more).toHaveCount(0);
  } else {
    await unfoldMenu(nav);
    await expect(nav.getByRole('link')).toHaveText(permitted);
  }

  const api = (path: string) => page.request.get(`/api/g/${E2E.groupId}/crm/show/${path}`);
  expect((await api('members?limit=10')).status()).toBe(403);
  expect((await api('members?phone=%2B60123456789')).status()).toBe(200);
  // Member numbers run one after another, so a manager finds by phone only: the cloud refuses a read by number (G06).
  expect((await api('members?memberNumber=100001')).status()).toBe(403);
  const find = page.getByRole('region', { name: 'Find a member' });
  await find.getByRole('textbox', { name: 'Phone number' }).fill('100001');
  await find.getByRole('button', { name: 'Find' }).click();
  await expect(find.getByText('Find a member by their phone here. At the counter, scan their member QR.')).toBeVisible();
  expect((await api('campaign-results')).status()).toBe(403);
  expect((await api('sign-ups')).status()).toBe(403);
  expect((await api('print-runs')).status()).toBe(403);
  expect((await api('vouchers?limit=10')).status()).toBe(403);
  const refused = await page.request.post(`/api/g/${E2E.groupId}/crm/end-campaign`, { data: { campaignId: '0192a1b2-0000-7000-8000-00000000c0c0' } });
  expect(refused.status()).toBe(403);

  const publish = await page.request.post(`/api/g/${E2E.groupId}/crm/publish-programme`, { data: { expected: 0, programme: { rounding: 'up', collectHours: 24, capPerBillSen: null, tiers: [{ tierId: '0192a1b2-0000-7000-8000-00000000c0c1', name: { en: 'One' }, fromSpendSen: 0, gives: [] }] }, moves: [] } });
  expect(publish.status()).toBe(403);
  await page.goto(href(routes.membership, {}));
  await expect(page.getByRole('heading', { name: 'Membership', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rules', exact: true }).or(page.getByText('Membership is not published yet, so orders earn no cashback.'))).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);

  await page.goto(href(routes.campaigns, {}));
  await expect(page.getByText('Campaigns and their results are for managers.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New campaign' })).toHaveCount(0);
});

test("an outlet manager sets a device up as their own outlet's counter, the only outlet they may pick, and redeems there", async ({ page, browser, request }) => {
  await asOutletManager(page);
  await page.goto(href(routes.redeem, {}));
  const outlet = E2E.outletManager.outlet;
  // Their own outlet is the one they may set a device up at: the list holds no other (R7).
  await expect(page.getByRole('combobox', { name: 'Outlet' }).getByRole('option')).toHaveText([outlet]);

  const owner = await (await browser.newContext()).newPage();
  await signIn(owner);
  await expect(owner.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const post = async (feature: string, op: string, data: object) =>
    ((await (await owner.request.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as { result: { events: { payload: Record<string, string> }[] } }).result.events[0]?.payload ?? {};
  const source = `e2e-${randomUUID().slice(0, 8)}`;
  const terms = { benefit: { kind: 'amount off', sen: 300 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const { offerId } = await post('crm', 'publish-offer', { name: 'RM3 off', terms });
  await post('crm', 'set-campaign', { offerIds: [offerId], campaign: { name: 'Counter week', distribution: { kind: 'by link', source }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } });
  await owner.context().close();

  const member = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const phone = freshPhone();
  await joinThrough(member, request, { s: source }, phone.typed, phone.e164);
  await expect(member.getByTestId('member-qr')).toBeVisible();
  const pass = (await passOf(member)) ?? '';
  await member.context().close();

  const stationName = `Counter ${randomUUID().slice(0, 6)}`;
  await page.getByRole('combobox', { name: 'Outlet' }).selectOption({ label: outlet });
  await page.getByRole('textbox', { name: 'Station name' }).fill(stationName);
  await page.getByRole('button', { name: 'Use this device here' }).click();
  await expect(page.getByTestId('cashier-station')).toHaveText(`${outlet} · ${stationName}`);
  await page.getByRole('textbox', { name: 'Member QR' }).fill(pass);
  await page.getByRole('textbox', { name: 'Member QR' }).press('Enter');
  await page.getByTestId('voucher').filter({ hasText: 'Counter week' }).click();
  await page.getByRole('button', { name: /^Redeem/ }).click();
  await expect(page.getByRole('heading', { name: 'Redeemed' })).toBeVisible();
});
