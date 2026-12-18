import { randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { chromium, expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';
import { CODE, awaitCodeSent, fillProfile, joinThrough, signIn } from './helpers.ts';

/**
 * A brand's logo, as Kampong Mala's wordmark is: a manager uploads it to
 * organisation's public brand-logo slot and sets the brand with its URL, and
 * the member page's header shows it to a customer with no sign-in. The URL
 * is on the group's own host (https, as `set brand` takes), which the phone
 * here reaches through this cloud, as the load balancer does on live. The
 * group's own logo, from the same slot, heads the pages that belong to no
 * one brand: a plain sign-up, the member page, the privacy notice. A logo is
 * the face's whole mark, its name included, so the header shows it alone.
 */

/** A 16 by 16 PNG of one colour, encoded here so the bytes are a picture the browser decodes. */
function aPng(): Buffer {
  const side = 16;
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: side }, () => [0x8b, 0x4a, 0x2b]).flat())]);
  const pixels = Buffer.concat(Array.from({ length: side }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const OWN_HOST = 'https://member.km.example';

/** Uploads a logo to organisation's brand-logo slot as the signed-in manager of `groupId`: its URL on the group's own host. */
async function uploadLogo(page: Page, groupId: string): Promise<string> {
  const uploaded = await page.request.post(`/api/g/${groupId}/${ORGANISATION.feature}/media/brand-logo`, { headers: { 'content-type': 'image/png' }, data: aPng() });
  expect(uploaded.status()).toBe(201);
  const { mediaId } = (await uploaded.json()) as { mediaId: string };
  return `${OWN_HOST}/api/g/${groupId}/${ORGANISATION.feature}/media/brand-logo/${mediaId}`;
}

/** A phone that reaches the group's own host through this cloud. */
async function aPhone(browser: import('@playwright/test').Browser): Promise<Page> {
  const phone = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  await phone.route(`${OWN_HOST}/**`, async (route) => route.fulfill({ response: await phone.request.fetch(new URL(route.request().url()).pathname) }));
  return phone;
}

test("a manager uploads the brand's logo and sets it on the brand; the member page's header shows it", async ({ page, browser, request }) => {
  const brand = `Kampong Mala ${randomUUID().slice(0, 4)}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const logoUrl = await uploadLogo(page, E2E.groupId);
  const set = await page.request.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/${ORGANISATION.setBrand}`, { data: { name: brand, mark: 'KM', logoUrl } });
  const { brandId } = ((await set.json()) as { result: { events: { payload: { brandId: string } }[] } }).result.events[0]?.payload ?? { brandId: '' };

  const phone = await aPhone(browser);
  const number = freshPhone();
  await joinThrough(phone, request, { brand: brandId }, number.typed, number.e164);
  await expect(phone.getByRole('status').filter({ hasText: `Welcome to ${brand} members` })).toBeVisible();
  await expectLogoHeads(phone, brand, logoUrl);
  await phone.screenshot({ path: test.info().outputPath('member-header.png') });
  await phone.context().close();
});

/** The header's logo, as a phone shows it: the picture decoded, standing for the name (no name in words beside it), at the band's height rather than a small tile. */
async function expectLogoHeads(phone: Page, name: string, logoUrl: string): Promise<void> {
  const banner = phone.getByRole('banner');
  const logo = banner.getByRole('img', { name });
  await expect(logo).toHaveAttribute('src', logoUrl);
  await expect.poll(() => logo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBe(16);
  await expect(banner.getByText(name, { exact: true })).toHaveCount(0);
  expect((await logo.boundingBox())?.height).toBeGreaterThanOrEqual(36);
}

test("a manager sets the group's own logo; a plain sign-up, the member page and the privacy notice carry it in place of the name", async ({ page, browser, request }) => {
  // A group of its own: no other journey sees its header. Its logo is group-wide, so one project names it (the phone has its own 360 px context either way).
  test.skip(test.info().project.name !== 'phone-360', 'group-wide setting, one project');
  const { groupId, email } = E2E.logoGroup;
  await signIn(page, E2E.staff.password, email);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const logoUrl = await uploadLogo(page, groupId);
  const named = await page.request.post(`/api/g/${groupId}/${ORGANISATION.feature}/${ORGANISATION.nameGroup}`, { data: { name: 'Kampong Mala', logoUrl } });
  expect(((await named.json()) as { result: { outcome: string } }).result.outcome).toBe('accepted');

  const phone = await aPhone(browser);
  await phone.goto(href(routes.join, { groupId }));
  await expect(phone.getByRole('heading', { level: 1 })).toHaveText('Become a KM Member! 🔥');
  await expect(phone).toHaveTitle('Join Kampong Mala members');
  await expectLogoHeads(phone, 'Kampong Mala', logoUrl);
  await phone.screenshot({ path: test.info().outputPath('plain-join-header.png') });

  const number = freshPhone();
  await phone.getByLabel('Phone number').fill(number.typed);
  await phone.getByRole('button', { name: 'Send code' }).click();
  await phone.getByLabel(CODE).fill((await awaitCodeSent(request, number.e164)).code);
  await fillProfile(phone);
  await phone.getByRole('button', { name: 'Join' }).click();
  await expect(phone.getByRole('status').filter({ hasText: 'Welcome to Kampong Mala members' })).toBeVisible();
  await expectLogoHeads(phone, 'Kampong Mala', logoUrl);
  await phone.screenshot({ path: test.info().outputPath('member-header.png') });

  await phone.goto(href(routes.privacy, { groupId }));
  await expectLogoHeads(phone, 'Kampong Mala', logoUrl);
  await phone.context().close();
});

test("a public logo loads on the group's own host from the cloud's host, two origins, as on live", async ({ page }) => {
  // On live the page is member.kampongmalamy.com (or admin.) and the logo's URL names the cloud's own host. Here the phone's browser resolves the group's own host to this cloud, unrouted, so it applies every header the cloud sends.
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const ownPath = new URL(await uploadLogo(page, E2E.groupId)).pathname;
  const cloud = new URL(test.info().project.use.baseURL ?? '');
  const ownHost = new URL(OWN_HOST).hostname;
  const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${ownHost} 127.0.0.1`] });
  const phone = await browser.newPage();
  await phone.goto(`http://${ownHost}:${cloud.port}${href(routes.join, { groupId: E2E.groupId })}`);
  const width = await phone.evaluate(
    async (src) =>
      new Promise<number>((resolve) => {
        const image = new Image();
        image.onload = () => {
          resolve(image.naturalWidth);
        };
        image.onerror = () => {
          resolve(0);
        };
        image.src = src;
      }),
    `${cloud.origin}${ownPath}`,
  );
  expect(width).toBe(16);
  await browser.close();
});
