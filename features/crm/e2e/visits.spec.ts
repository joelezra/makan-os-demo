import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { WEEKDAYS, routes } from '../domain/values.ts';
import { CODE, awaitCodeSent, fillProfile, passOf, signIn } from './helpers.ts';

/**
 * The members list shows each member's visits: how many, the last one with
 * its outlet and how long ago, and the outlet they visit most, beside the
 * source and the consent per channel; the member's details add the join date,
 * the vouchers held and used, and the visits by outlet. A visit is the member
 * QR scanned at a cashier station, as a person does it at the counter; the
 * outlet is set up through the command route, as `pos organisation
 * set-outlet` does. Read on a desk (a table with every column) and on a
 * 390 px phone, whose row holds the name, phone and date joined: the rest is
 * read from the member's details.
 */

const today = (withYear = true) => new Date().toLocaleDateString('en-MY', { day: 'numeric', month: 'short', ...(withYear && { year: 'numeric' }), timeZone: 'Asia/Kuala_Lumpur' });

/** A customer joins on their own phone with this name, offers on WhatsApp only: the pass their page keeps. */
async function aMemberJoins(page: Page, name: string, source: string): Promise<string> {
  const phone = await (await page.context().browser()?.newContext({ viewport: { width: 390, height: 844 } }))?.newPage();
  if (phone === undefined) throw new Error('no browser');
  const number = freshPhone();
  await phone.goto(href(routes.join, { groupId: E2E.groupId }, { s: source }));
  await phone.getByLabel('Phone number').fill(number.typed);
  await phone.getByRole('button', { name: 'Send code' }).click();
  await expect(phone.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  await phone.getByLabel(CODE).fill((await awaitCodeSent(page.request, number.e164)).code);
  await fillProfile(phone, name, { whatsapp: 'Yes' });
  await phone.getByRole('button', { name: 'Join' }).click();
  await expect(phone.getByTestId('member-qr')).toBeVisible();
  const pass = (await passOf(phone)) ?? '';
  await phone.context().close();
  return pass;
}

const poster = (page: Page) => async (feature: string, op: string, data: object) =>
  ((await (await page.request.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as { result: { events: { payload: Record<string, string> }[] } }).result.events[0]?.payload ?? {};

/** A manager adds an outlet and a by-link campaign giving RM5 off any day: the outlet's name and the campaign's source tag. */
async function anOutletAndCampaign(page: Page): Promise<{ outlet: string; source: string }> {
  // A name as long as a real one, so the list shows how it wraps.
  const outlet = `Kampong Mala Sunway Pyramid ${randomUUID().slice(0, 4)}`;
  const source = `e2e-${randomUUID().slice(0, 8)}`;
  const post = poster(page);
  const { brandId } = await post(ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' });
  await post(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: outlet, reportingHour: 4 });
  const terms = { benefit: { kind: 'amount off', sen: 500 }, window: { weekdays: WEEKDAYS, hours: null }, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const { offerId } = await post('crm', 'publish-offer', { name: 'RM5 off', terms });
  await post('crm', 'set-campaign', { offerIds: [offerId], campaign: { name: 'Visit week', distribution: { kind: 'by link', source }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } });
  return { outlet, source };
}

/** This device becomes the outlet's cashier station; the member's QR is scanned there (a scanner types it) and their voucher used. */
async function visitAt(page: Page, outlet: string, pass: string): Promise<void> {
  await page.goto(href(routes.redeem, {}));
  await page.getByRole('combobox', { name: 'Outlet' }).selectOption({ label: outlet });
  await page.getByRole('textbox', { name: 'Station name' }).fill('Front cashier');
  await page.getByRole('button', { name: 'Use this device here' }).click();
  await page.getByRole('textbox', { name: 'Member QR' }).fill(pass);
  await page.getByRole('textbox', { name: 'Member QR' }).press('Enter');
  await expect(page.getByRole('heading', { name: /^Member: / })).toBeVisible();
  await page.getByTestId('voucher').filter({ hasText: 'Visit week' }).click();
  await page.getByRole('button', { name: 'Redeem · food only, one per bill' }).click();
  await expect(page.getByRole('heading', { name: 'Redeemed' })).toBeVisible();
}

for (const [device, viewport] of [
  ['a 390 px phone', { width: 390, height: 844 }],
  ['a desk', { width: 1280, height: 800 }],
  ['a wide desk', { width: 1440, height: 900 }],
] as const) {
  // The phone at 390 px with touch, the desks with a mouse: each once.
  test(`on ${device}, the members list (on a phone, the member's details) shows a member's source, consent per channel, visits, last visit with its outlet, days since and most-visited outlet; the details add the join date and vouchers held and used`, async ({ page }) => {
    test.skip(test.info().project.name !== (viewport.width < 760 ? 'phone-360' : 'desktop'), 'each width runs in its own project');
    await page.setViewportSize(viewport);
    const name = `Visit ${randomUUID().slice(0, 6)}`;
    await signIn(page);
    await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
    const { outlet, source } = await anOutletAndCampaign(page);
    const pass = await aMemberJoins(page, name, source);
    await visitAt(page, outlet, pass);

    await page.goto(href(routes.members, {}));
    const row = page.getByRole('row').filter({ hasText: name });
    const age = String(new Date().getFullYear() - 1996);
    if (viewport.width < 760) {
      // A phone's row: the name, the masked phone in the groups the full one has, and the date joined without this year. Nothing else.
      await expect(row.getByRole('cell')).toHaveText([new RegExp(`${name}$`), /^\+60 12 \*{3} \*\d{3}$/, today(false)], { useInnerText: true });
    } else {
      // Each cell is its value: the columns in order, the date joined as the market writes it, gender and age revealed for the manager.
      await expect(row.getByRole('cell')).toHaveText([new RegExp(name), /\+6012\*{4}\d{3}$/, new RegExp(`${source}$`), new RegExp(`${today()}$`), /Female$/, new RegExp(`${age}$`), /Yes$/, /No$/, /1$/, new RegExp(`${today()}\\s*${outlet}$`), /Today$/, new RegExp(`${outlet}$`)]);
      await expect(page.getByRole('columnheader')).toHaveText(['Member', 'Phone', 'Source', 'Date joined', 'Gender', 'Age', 'WhatsApp', 'SMS', 'Visits', 'Last visit', 'Since last visit', 'Most visited']);
    }
    // Nothing runs off the side of the page, and no text in the row is cut short.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    expect(await row.evaluate((tr) => Array.from(tr.querySelectorAll('span')).filter((span) => span.scrollWidth > span.clientWidth + 1).map((span) => span.textContent))).toEqual([]);
    if (viewport.width >= 760) {
      // A list wider than its frame scrolls sideways inside it, the member pinned at the left.
      const frame = page.locator('[data-slot="table-container"]').filter({ has: row });
      // When the list is wider than its frame, its right edge says so until scrolled to the end.
      const wider = await frame.evaluate((node) => node.scrollWidth > node.clientWidth + 1);
      await expect(page.getByTestId('more-columns')).toHaveCount(wider ? 1 : 0);
      await frame.evaluate((node) => {
        node.scrollLeft = node.scrollWidth;
      });
      await expect(page.getByTestId('more-columns')).toHaveCount(0);
      const [frameBox, memberBox] = await Promise.all([frame.boundingBox(), row.getByRole('cell').first().boundingBox()]);
      expect(Math.abs((memberBox?.x ?? -1) - (frameBox?.x ?? 0))).toBeLessThanOrEqual(1);
    }

    await page.getByRole('button', { name: `Open ${name}` }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText('Joined', { exact: true })).toBeVisible();
    await expect(sheet).toContainText(today());
    // What a phone's row leaves out is here: the source, the offers per channel, and the manager's gender and year of birth.
    const fact = (label: string) => sheet.getByText(label, { exact: true }).locator('..');
    await expect(fact('Source')).toContainText(source);
    await expect(fact('Offers by WhatsApp')).toHaveText(/Yes$/);
    await expect(fact('Offers by SMS')).toHaveText(/No$/);
    await expect(fact('Gender')).toHaveText(/Female$/);
    await expect(fact('Year of birth')).toHaveText(/1996$/);
    await expect(sheet.getByText('1 held · 1 used')).toBeVisible();
    const visits = sheet.getByTestId('member-visits');
    await expect(visits).toContainText('1 visit');
    await expect(visits).toContainText(`${outlet}1`);
  });
}

test('a member QR scanned at 00:30 reads that calendar date and "Today", though the outlet\'s business day (closing at 4 am) is the day before', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one width is enough for the date rule');
  const name = `Night ${randomUUID().slice(0, 6)}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const { outlet, source } = await anOutletAndCampaign(page);
  const pass = await aMemberJoins(page, name, source);
  await visitAt(page, outlet, pass);

  // The scan as the cloud would record it at 00:30 on 4 Nov, on the 3 Nov business day; the page opened at 02:00.
  await page.clock.setFixedTime(new Date('2026-11-04T02:00:00+08:00'));
  await page.route(/\/crm\/show\/members\?/, async (route) => {
    const answer = (await (await route.fetch()).json()) as { result: { rows: { identity?: { name: string | null }; lastVisit: { at: string; day: string } | null }[] } };
    for (const member of answer.result.rows) if (member.identity?.name === name && member.lastVisit !== null) member.lastVisit = { ...member.lastVisit, at: '2026-11-04T00:30:00+08:00', day: '2026-11-03' };
    await route.fulfill({ json: answer });
  });
  await page.goto(href(routes.members, {}));
  const row = page.getByRole('row').filter({ hasText: name });
  // The last visit and since, after the phone, the date joined and the manager's gender and age.
  await expect(row.getByRole('cell').nth(9)).toHaveText(new RegExp(`4 Nov 2026${outlet}$`));
  await expect(row.getByRole('cell').nth(10)).toHaveText(/Today$/);
});
