import { randomUUID } from 'node:crypto';
import { expect, test, type Locator } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, openFromMenu } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';
import { joinThrough, signIn } from './helpers.ts';

/** A 1 by 1 red PNG: a logo as a manager uploads one. */
const LOGO_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

/**
 * A customer's pages carry the brand they came through: the brand of the
 * link they opened, else of most of their vouchers, else the group. The
 * brand's name and mark are data on its record; the command center shows
 * the group.
 */

test("a brand's QR opens pages in that brand, and the member page stays in it; a plain sign-up is the group's; the command center shows the group", async ({ page, browser, request }) => {
  const brand = `Kampong Mala ${randomUUID().slice(0, 4)}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const org = async (op: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/${op}`, { data })).json()) as { result: { events: { payload: Record<string, string> }[] } }).result.events[0]?.payload ?? {};
  await org(ORGANISATION.nameGroup, { name: 'NGJ' });
  await org(ORGANISATION.setBrand, { name: brand, mark: 'KM' });
  // The form offers a choice of brands only when the group has more than one.
  await org(ORGANISATION.setBrand, { name: `Other ${randomUUID().slice(0, 4)}` });

  await page.goto(href(routes.campaigns, {}));
  // The group's wordmark heads the sidebar on a desk, and sits in the top bar where the sidebar folds away.
  await expect(page.getByRole('img', { name: 'NGJ', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'New campaign' }).click();
  const name = `Hoarding ${randomUUID().slice(0, 4)}`;
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('textbox', { name: 'Amount off (RM)' }).fill('3');
  await page.getByText('More terms').click();
  await page.getByRole('checkbox', { name: brand, exact: true }).check();
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the QR' }).click();
  const link = new URL((await page.getByTestId('campaign-link').textContent()) ?? '');
  expect(link.searchParams.get('brand')).toMatch(/^[0-9a-f-]{36}$/);

  const phone = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  await phone.goto(link.href);
  await expect(phone.getByRole('heading', { level: 1 })).toHaveText('Become a KM Member! 🔥');
  await expect(phone).toHaveTitle(`Join ${brand} members`);
  await expect(phone.getByRole('banner').getByRole('img', { name: brand })).toHaveText('KM');
  const number = freshPhone();
  await joinThrough(phone, request, Object.fromEntries(link.searchParams), number.typed, number.e164);
  await expect(phone.getByRole('status').filter({ hasText: `Welcome to ${brand} members` })).toBeVisible();
  await expect(phone.getByRole('banner').getByRole('img', { name: brand })).toBeVisible();

  // Later, from the home screen with no link: the brand of most of their vouchers.
  await phone.goto(href(routes.member, { groupId: E2E.groupId }));
  await expect(phone.getByRole('banner').getByRole('img', { name: brand })).toBeVisible();
  await expect(phone.getByTestId('voucher').filter({ hasText: name })).toContainText(`At ${brand} outlets only`);
  await phone.context().close();

  // A plain sign-up, through no brand's link: the group's page.
  const plain = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  await plain.goto(href(routes.join, { groupId: E2E.groupId }));
  await expect(plain.getByRole('heading', { level: 1 })).toHaveText('Become a KM Member! 🔥');
  await expect(plain).toHaveTitle('Join NGJ members');
  await expect(plain.getByRole('banner').getByRole('img', { name: 'NGJ' })).toHaveText('N');
  await plain.context().close();
});

/** The WCAG contrast of a text's colour on the bar's red, as the page computes both (any CSS colour, read back as sRGB through a canvas). */
async function contrastOnBar(text: Locator): Promise<number> {
  return text.evaluate((element) => {
    const bar = element.closest('header');
    if (bar === null) throw new Error('no header around the text');
    const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (paint === null) throw new Error('no canvas');
    const luminance = (colour: string) => {
      paint.clearRect(0, 0, 1, 1);
      paint.fillStyle = colour;
      paint.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0, a = 0] = paint.getImageData(0, 0, 1, 1).data;
      if (a !== 255) throw new Error(`not opaque: ${colour}`);
      const linear = (channel: number) => (channel / 255 <= 0.04045 ? channel / 255 / 12.92 : ((channel / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    };
    const style = getComputedStyle(element);
    if (Number(style.opacity) !== 1) throw new Error(`faded text: opacity ${style.opacity}`);
    const [fore, back] = [luminance(style.color), luminance(getComputedStyle(bar).backgroundColor)];
    return (Math.max(fore, back) + 0.05) / (Math.min(fore, back) + 0.05);
  });
}

test("with the group's logo the sidebar head shows the logo alone, named for the group, and never writes the name a second time", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const uploaded = await page.request.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/media/brand-logo`, { headers: { 'content-type': 'image/png' }, data: Buffer.from(LOGO_PNG, 'base64') });
  expect(uploaded.status()).toBe(201);
  const logoUrl = `/api/g/${E2E.groupId}/${ORGANISATION.feature}/media/brand-logo/${((await uploaded.json()) as { mediaId: string }).mediaId}`;
  await page.route(`**/${ORGANISATION.feature}/show/${ORGANISATION.groupName}*`, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { result: { rows: Record<string, unknown>[] } };
    body.result.rows = [{ ...body.result.rows[0], name: 'Kampong Mala', logoUrl }];
    await route.fulfill({ response, json: body });
  });
  await page.reload();
  const logo = page.getByRole('img', { name: 'Kampong Mala', exact: true });
  await expect(logo).toBeVisible();
  await expect(logo).toHaveAttribute('src', logoUrl);
  await expect(page.getByText('Kampong Mala', { exact: true })).toHaveCount(0);
  await expect(logo).toHaveCount(1);
});

test("a customer page's header names the group, the page's label under it; a group with no name shows the label alone", async ({ page, browser }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.request.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/${ORGANISATION.nameGroup}`, { data: { name: 'NGJ' } });

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  for (const [path, label] of [
    [href(routes.join, { groupId: E2E.groupId }), 'Members'],
    [href(routes.join, { groupId: E2E.groupId }, { lang: 'ms' }), 'Ahli'],
    [href(routes.member, { groupId: E2E.groupId }), 'Members'],
  ] as const) {
    await phone.goto(path);
    const bar = phone.getByRole('banner');
    await expect(bar.getByRole('img', { name: 'NGJ' })).toBeVisible();
    const name = bar.getByText('NGJ', { exact: true });
    const sub = bar.getByText(label, { exact: true });
    await expect(name).toBeVisible();
    await expect(sub).toBeVisible();
    const [nameBox, subBox] = [await name.boundingBox(), await sub.boundingBox()];
    expect(nameBox !== null && subBox !== null && nameBox.y + nameBox.height <= subBox.y).toBe(true);
    for (const colorScheme of ['light', 'dark'] as const) {
      await phone.emulateMedia({ colorScheme });
      expect(await contrastOnBar(sub), `${label} on the bar, ${colorScheme}`).toBeGreaterThanOrEqual(4.5);
    }
    await phone.emulateMedia({ colorScheme: null });
  }

  // The other group never set a name: its page's label alone, with no mark.
  await phone.goto(href(routes.join, { groupId: E2E.otherGroup.groupId }));
  await expect(phone.getByRole('heading', { level: 1 })).toHaveText('Become a KM Member! 🔥');
  await expect(phone).toHaveTitle('Join as a member');
  await expect(phone.getByRole('banner').getByRole('img')).toHaveCount(0);
  await expect(phone.getByRole('banner')).toContainText(/^Members/);

  // A long name: two initials on the tile, the name cut short before the language switch.
  const long = 'Kampong Mala Restoran Masakan Tradisional';
  await signIn(page, E2E.staff.password, E2E.longNameGroup.email);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.request.post(`/api/g/${E2E.longNameGroup.groupId}/${ORGANISATION.feature}/${ORGANISATION.nameGroup}`, { data: { name: long } });
  await phone.goto(href(routes.join, { groupId: E2E.longNameGroup.groupId }));
  const bar = phone.getByRole('banner');
  await expect(bar.getByRole('img', { name: long })).toHaveText('KT');
  const name = bar.getByText(long, { exact: true });
  const [nameBox, switchBox] = [await name.boundingBox(), await bar.getByRole('button').boundingBox()];
  expect(nameBox !== null && switchBox !== null && nameBox.x + nameBox.width <= switchBox.x).toBe(true);
  await phone.context().close();

  // The staff page of a group with a long name still fits a phone: its menu answers a tap.
  await page.reload();
  await openFromMenu(page, 'Campaigns');
  await expect(page.getByRole('heading', { name: 'Campaigns', exact: true })).toBeVisible();
});
