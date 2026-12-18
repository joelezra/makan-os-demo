import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, journey } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { WEEKDAYS, routes } from '../domain/values.ts';
import { joinThrough, passOf, signIn } from './helpers.ts';

/**
 * The cashier station: a manager sets the device up once at its outlet, then
 * staff scan the member QR the member shows on their own page, pick a
 * voucher and redeem it, never picking the outlet. The camera is the browser's
 * camera fed with the pixels of the QR the member page draws, as a phone
 * held up to the counter would show it; the decoding is the page's own.
 * Staff set the outlet and the campaign up through the command routes, as
 * `pos organisation set-outlet` and `pos crm set-campaign` do.
 */
const redeemUrl = href(routes.redeem, {});

type Post = (feature: string, op: string, data: object) => Promise<Record<string, string>>;

const poster = (page: Page): Post => async (feature, op, data) =>
  ((await (await page.request.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as { result: { events: { payload: Record<string, string> }[] } }).result.events[0]?.payload ?? {};

/** A new outlet and a by-link campaign whose voucher is usable only on these weekdays; answers the outlet's name, the campaign's source tag and ids, and its offer's id. */
async function anOutletAndCampaign(page: Page, name: string, weekdays: readonly string[], offered: object = { benefit: { kind: 'amount off', sen: 500 }, foodOnly: true }): Promise<{ outlet: string; source: string; offerId: string; campaignId: string }> {
  const outlet = `Outlet ${randomUUID().slice(0, 6)}`;
  const source = `e2e-${randomUUID().slice(0, 8)}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const post = poster(page);
  const { brandId } = await post(ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' });
  await post(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: outlet, reportingHour: 4 });
  const terms = { window: { weekdays, hours: null }, minSpendSen: null, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'], ...offered };
  const { offerId } = await post('crm', 'publish-offer', { name: 'RM5 off', terms });
  const { campaignId } = await post('crm', 'set-campaign', { offerIds: [offerId], campaign: { name, distribution: { kind: 'by link', source }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } });
  return { outlet, source, offerId: offerId ?? '', campaignId: campaignId ?? '' };
}

/** A member who joined through the campaign's link, on their own phone: the page that shows their member QR. */
async function aMember(browser: Browser, request: Page['request'], source: string): Promise<Page> {
  const phone = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const number = freshPhone();
  await joinThrough(phone, request, { s: source }, number.typed, number.e164);
  await expect(phone.getByTestId('member-qr')).toBeVisible();
  return phone;
}

/** The staff page's camera sees what the member's screen shows: the member QR, drawn from its own SVG. */
async function cameraSees(staff: Page, member: Page): Promise<void> {
  const svg = await member.getByTestId('member-qr').evaluate((node) => new XMLSerializer().serializeToString(node));
  await staff.addInitScript((markup) => {
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 480;
      const context = canvas.getContext('2d');
      const picture = new Image();
      picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
      await picture.decode();
      const paint = () => {
        if (context === null) return;
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(picture, 170, 90, 300, 300);
        requestAnimationFrame(paint);
      };
      paint();
      return canvas.captureStream(15);
    };
  }, svg);
}

/** A manager sets this device up as the cashier station of `outlet`, from the redeem page. */
async function setUpStation(page: Page, outlet: string, name = 'Front cashier'): Promise<void> {
  await page.goto(redeemUrl);
  await page.getByRole('combobox', { name: 'Outlet' }).selectOption({ label: outlet });
  await page.getByRole('textbox', { name: 'Station name' }).fill(name);
  await page.getByRole('button', { name: 'Use this device here' }).click();
  await expect(page.getByTestId('cashier-station')).toHaveText(`${outlet} · ${name}`);
}

const malaysianWeekday = () => WEEKDAYS[(new Date(Date.now() + 8 * 3_600_000).getUTCDay() + 6) % 7] ?? 'mon';

test('a manager sets the device up once at its outlet; staff scan the member QR with the camera and redeem a voucher once, the station, outlet and staff recorded with nothing picked; the next scan no longer lists it', journey('crm.identify-at-station', 'crm.redeem-voucher'), async ({ page, browser }) => {
  const { outlet, source } = await anOutletAndCampaign(page, 'Counter week', WEEKDAYS);
  const member = await aMember(browser, page.request, source);
  await cameraSees(page, member);

  await setUpStation(page, outlet);
  await page.reload();
  await expect(page.getByTestId('cashier-station')).toHaveText(`${outlet} · Front cashier`);
  await expect(page.getByRole('combobox', { name: 'Outlet' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Scan with camera' }).click();
  await expect(page.getByRole('heading', { name: /^Member: / })).toBeVisible();
  await expect(page.getByTestId('voucher')).toHaveCount(1);
  await page.getByTestId('voucher').filter({ hasText: 'Counter week' }).click();
  await page.getByRole('button', { name: 'Redeem · food only, one per bill' }).click();
  await expect(page.getByRole('heading', { name: 'Redeemed' })).toBeVisible();
  await expect(page.getByTestId('redeemed')).toHaveText('RM5 off · Counter week');
  await expect(page.getByText(new RegExp(`^At ${outlet}, \\d{2}:\\d{2}$`))).toBeVisible();

  await page.getByRole('button', { name: 'Next customer' }).click();
  await expect(page.getByRole('heading', { name: /^Member: / })).toBeVisible();
  await expect(page.getByText('This member has no vouchers to use.')).toBeVisible();

  await member.reload();
  await expect(member.getByTestId('voucher').filter({ hasText: 'Counter week' })).toContainText('Used');
  await member.context().close();

  const used = (await (await page.request.get(`/api/g/${E2E.groupId}/crm/show/vouchers?status=redeemed&limit=500`)).json()) as { result: { rows: { campaignName: string; redeemed: { stationId: string | null; staffId: string | null } }[] } };
  expect(used.result.rows.find((row) => row.campaignName === 'Counter week')?.redeemed).toMatchObject({ stationId: expect.stringMatching(/^outlet-[a-z0-9]+-front-cashier$/), staffId: expect.any(String) });
});

test('a QR scanner types the pass; a QR that is not a member QR is refused, and a voucher outside its days is refused saying so, the member still on screen', async ({ page, browser }) => {
  const today = malaysianWeekday();
  const { outlet, source } = await anOutletAndCampaign(
    page,
    'Not today',
    WEEKDAYS.filter((day) => day !== today),
  );
  const member = await aMember(browser, page.request, source);
  const pass = (await passOf(member)) ?? '';
  await member.context().close();

  await setUpStation(page, outlet);
  await page.getByRole('textbox', { name: 'Member QR' }).fill('x'.repeat(43));
  await page.getByRole('textbox', { name: 'Member QR' }).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('This is not a member QR, or it moved to another phone. Ask the member to open their member page again.');

  await page.getByRole('textbox', { name: 'Member QR' }).fill(pass);
  await page.getByRole('textbox', { name: 'Member QR' }).press('Enter');
  await expect(page.getByRole('heading', { name: /^Member: / })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByTestId('voucher').filter({ hasText: 'Not today' }).click();
  await page.getByRole('button', { name: 'Redeem · food only, one per bill' }).click();
  // A voucher's terms, not a fault: a warning, not an alert.
  await expect(page.getByRole('status').filter({ hasText: 'This voucher cannot be used now. See its days and hours.' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('voucher').filter({ hasText: 'Not today' })).toBeVisible();
});

test('a voucher given before its offer was archived and its campaign ended still shows on the member page and redeems at the counter', async ({ page, browser }) => {
  const { outlet, source, offerId, campaignId } = await anOutletAndCampaign(page, 'Archived week', WEEKDAYS);
  const member = await aMember(browser, page.request, source);
  const post = poster(page);
  expect(await post('crm', 'archive-offer', { offerId })).toEqual({ offerId });
  expect(await post('crm', 'end-campaign', { campaignId })).toEqual({ campaignId });

  await member.reload();
  await expect(member.getByTestId('voucher').filter({ hasText: 'Archived week' })).toBeVisible();
  await expect(member.getByTestId('voucher').filter({ hasText: 'Archived week' })).not.toContainText('Used');
  const pass = (await passOf(member)) ?? '';

  await setUpStation(page, outlet);
  await page.getByRole('textbox', { name: 'Member QR' }).fill(pass);
  await page.getByRole('textbox', { name: 'Member QR' }).press('Enter');
  await expect(page.getByRole('heading', { name: /^Member: / })).toBeVisible();
  await page.getByTestId('voucher').filter({ hasText: 'Archived week' }).click();
  await page.getByRole('button', { name: 'Redeem · food only, one per bill' }).click();
  await expect(page.getByRole('heading', { name: 'Redeemed' })).toBeVisible();
  await expect(page.getByTestId('redeemed')).toHaveText('RM5 off · Archived week');

  await member.reload();
  await expect(member.getByTestId('voucher').filter({ hasText: 'Archived week' })).toContainText('Used');
  await member.context().close();
});

test('two cashiers have the same member up: the second is told the voucher was already used, it leaves the list, and picking another clears the warning', async ({ page, browser }) => {
  const { outlet, source } = await anOutletAndCampaign(page, 'Pair week', WEEKDAYS);
  const post = poster(page);
  const terms = { benefit: { kind: 'free item', item: 'Iced tea' }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const { offerId } = await post('crm', 'publish-offer', { name: 'Free iced tea', terms });
  const tea = `e2e-${randomUUID().slice(0, 8)}`;
  await post('crm', 'set-campaign', { offerIds: [offerId], campaign: { name: 'Tea week', distribution: { kind: 'by link', source: tea }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } });
  const member = await aMember(browser, page.request, source);
  await member.goto(href(routes.member, { groupId: E2E.groupId }, { s: tea }));
  await expect(member.getByTestId('voucher').filter({ hasText: 'Tea week' })).toBeVisible();
  const pass = (await passOf(member)) ?? '';
  await member.context().close();

  await setUpStation(page, outlet);
  const other = await page.context().newPage();
  await other.goto(redeemUrl);
  for (const cashier of [page, other]) {
    await cashier.getByRole('textbox', { name: 'Member QR' }).fill(pass);
    await cashier.getByRole('textbox', { name: 'Member QR' }).press('Enter');
    await expect(cashier.getByRole('heading', { name: /^Member: / })).toBeVisible();
  }
  await page.getByTestId('voucher').filter({ hasText: 'Pair week' }).click();
  await page.getByRole('button', { name: 'Redeem · food only, one per bill' }).click();
  await expect(page.getByRole('heading', { name: 'Redeemed' })).toBeVisible();

  await other.getByTestId('voucher').filter({ hasText: 'Pair week' }).click();
  await other.getByRole('button', { name: 'Redeem · food only, one per bill' }).click();
  await expect(other.getByRole('status').filter({ hasText: 'This voucher was already used.' })).toBeVisible();
  await expect(other.getByTestId('voucher').filter({ hasText: 'Pair week' })).toHaveCount(0);
  await other.getByTestId('voucher').filter({ hasText: 'Tea week' }).click();
  await expect(other.getByRole('status').filter({ hasText: 'This voucher was already used.' })).toHaveCount(0);
  await other.close();
});

test('a free drink voucher shows its own terms at the counter: the item, no food-only rule, and the button says only one per bill', async ({ page, browser }) => {
  const { outlet, source } = await anOutletAndCampaign(page, 'Teh tarik treat', WEEKDAYS, { benefit: { kind: 'free item', item: 'Teh tarik' }, foodOnly: false });
  const member = await aMember(browser, page.request, source);
  const pass = (await passOf(member)) ?? '';
  await member.context().close();

  await setUpStation(page, outlet);
  await page.getByRole('textbox', { name: 'Member QR' }).fill(pass);
  await page.getByRole('textbox', { name: 'Member QR' }).press('Enter');
  const drink = page.getByTestId('voucher').filter({ hasText: 'Teh tarik treat' });
  await expect(drink).toContainText('Teh tarik');
  await expect(drink).not.toContainText('Food only');
  await drink.click();
  await expect(page.getByRole('button', { name: 'Redeem · one per bill', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Redeem · one per bill', exact: true }).click();
  await expect(page.getByTestId('redeemed')).toHaveText('Free Teh tarik · Teh tarik treat');
});

test('a cashier station with nobody signed in asks for sign-in, and signing in for the shift comes back to it, still bound', async ({ page }) => {
  await page.goto(redeemUrl);
  await expect(page).toHaveURL(new RegExp(`/sign-in\\?next=${encodeURIComponent(redeemUrl)}$`));

  const { outlet } = await anOutletAndCampaign(page, 'Shift week', WEEKDAYS);
  await setUpStation(page, outlet, 'Back cashier');
  await page.getByRole('button', { name: /^Account: / }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.goto(redeemUrl);
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`${redeemUrl}$`));
  await expect(page.getByTestId('cashier-station')).toHaveText(`${outlet} · Back cashier`);
  await expect(page.getByRole('textbox', { name: 'Member QR' })).toBeVisible();
});

test('a manager moves a cashier station to another outlet with Change: the device is set up there as a new station, and the old one stays at its outlet', async ({ page }) => {
  const { outlet } = await anOutletAndCampaign(page, 'Move week', WEEKDAYS);
  const post = poster(page);
  const { brandId } = await post(ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' });
  const other = `Outlet ${randomUUID().slice(0, 6)}`;
  await post(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: other, reportingHour: 4 });

  await setUpStation(page, outlet);
  await page.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('combobox', { name: 'Outlet' }).selectOption({ label: other });
  await page.getByRole('button', { name: 'Use this device here' }).click();
  await expect(page.getByTestId('cashier-station')).toHaveText(`${other} · Front cashier`);

  // A station's id is its outlet's and its own name, made a slug: "Outlet 1a2b3c" and "Front cashier" give outlet-1a2b3c-front-cashier.
  const station = async (outletName: string) => {
    const stationId = `${outletName.toLowerCase().replace(' ', '-')}-front-cashier`;
    const shown = (await (await page.request.get(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/show/${ORGANISATION.stations}?stationId=${stationId}`)).json()) as { result: { rows: { outletId: string; role: string }[] } };
    return shown.result.rows;
  };
  const outlets = (await (await page.request.get(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/show/${ORGANISATION.outlets}?limit=500`)).json()) as { result: { rows: { outletId: string; name: string }[] } };
  const idOf = (name: string) => outlets.result.rows.find((row) => row.name === name)?.outletId;
  expect(await station(other)).toEqual([expect.objectContaining({ outletId: idOf(other), role: 'cashier' })]);
  expect(await station(outlet)).toEqual([expect.objectContaining({ outletId: idOf(outlet), role: 'cashier' })]);
});
