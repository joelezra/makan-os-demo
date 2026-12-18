import { crc32, deflateSync } from 'node:zlib';
import { expect, test, type Page, type Route } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, journey } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';
import { anEventQr, joinThrough, openMembers, passOf, scannedOnScreen, signIn, withProgramme } from './helpers.ts';


/** The member card, by its name. */
const CARD = 'My tier and cashback';

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: `http://localhost:${String(E2E.port)}` });
  await withProgramme(page);
  await page.close();
});

/** A 2 by 2 PNG in the brand's red: a picture as a manager picks one. */
const PICTURE = (() => {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(2, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.from([0, 0xd0, 0x2a, 0x1e, 0xd0, 0x2a, 0x1e]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat([row, row]))), chunk('IEND', Buffer.alloc(0))]);
})();

test("a new member's card shows Bronze and RM0.00 of cashback, with no points line and no way to the next tier; with no cashback terms set it has no info button", journey('crm.member-tier'), async ({ page, request }) => {
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);

  const card = page.getByRole('region', { name: CARD });
  await expect(card).toContainText('Bronze');
  await expect(page.getByTestId('tier-card').locator('img')).toHaveCount(0);
  await expect(page.getByTestId('tier-progress')).toHaveCount(0);
  await expect(card).not.toContainText('To Silver');

  const cashback = page.getByTestId('cashback-card');
  await expect(cashback).toContainText('Cashback');
  await expect(card).toContainText('RM0.00');
  await expect(card).not.toContainText('0 points');
  await expect(cashback.getByRole('button', { name: 'How cashback works' })).toHaveCount(0);
});

test('a member sees their member number under the member QR on their card, and staff find them by it at the counter', journey('crm.member-number'), async ({ page, request }) => {
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  const card = page.getByRole('region', { name: CARD });
  await expect(card.getByTestId('member-number')).toHaveText(/^\d{6,7}$/);
  const number = (await card.getByTestId('member-number').textContent()) ?? '';
  await expect(card).toContainText(`Member no.${number}`);
  await expect(card.getByTestId('member-qr')).toBeVisible();
  await page.evaluate(() => {
    localStorage.clear();
  });

  await signIn(page);
  await openMembers(page);
  const find = page.getByRole('region', { name: 'Find a member' });
  await find.getByRole('textbox', { name: 'Phone or member number' }).fill(number);
  await find.getByRole('button', { name: 'Find' }).click();
  const found = page.getByTestId('found-member');
  await expect(found).toContainText(`Member no. ${number}`);
  await expect(found).toContainText('Aina');
  await expect(found).toContainText(phone.e164.slice(-3));
  await expect(found).not.toContainText(phone.e164);
});

test("the owner puts a picture on an offer, and a voucher a member already holds shows it on their page", journey('crm.voucher-image'), async ({ page, request, browser }) => {
  const name = `Picture week ${String(Date.now()).slice(-6)}`;
  const source = await anEventQr(page, name, name);
  const member = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const phone = freshPhone();
  await joinThrough(member, request, { s: source }, phone.typed, phone.e164);
  const voucher = member.getByTestId('voucher').filter({ hasText: name });
  await expect(voucher).toBeVisible();
  await expect(voucher.getByTestId('voucher-image')).toHaveCount(0);

  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.goto(href(routes.vouchers, { groupId: E2E.groupId }));
  await page.getByRole('button', { name: `Edit ${name}` }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit voucher' });
  const picture = sheet.getByRole('group', { name: 'Picture' });
  await expect(picture).toContainText('those already given too');
  // The button opens the device's file picker; the test hands the picker its file.
  await picture.locator('input[type=file]').setInputFiles({ name: 'bowl.png', mimeType: 'image/png', buffer: PICTURE });
  await expect(picture.getByTestId('picture-preview')).toBeVisible();
  await expect(picture.getByRole('button', { name: 'Change picture' })).toBeVisible();

  await member.reload();
  const image = member.getByTestId('voucher').filter({ hasText: name }).getByTestId('voucher-image');
  await expect(image).toHaveAttribute('src', /\/crm\/media\/offer-image\/[0-9a-f-]{36}\.png$/);
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2);
});


test('the bear and the tier name open nothing', async ({ page, request }) => {
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await expect(page.getByTestId('tier-button')).toHaveCount(0);
  await expect(page.getByRole('region', { name: CARD }).getByRole('button', { name: /Tier details/ })).toHaveCount(0);
  await page.getByTestId('tier-name').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

/** A long cashback, RM1,234.50, at a phone's width: the amount reads whole and sits on the tier name's line, at its size. */
for (const width of [360, 390]) {
  test(`at ${String(width)} px a long cashback reads whole, at the tier name's size and on its line`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route('**/crm/show/membership*', async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { result: { rows: Record<string, unknown>[] } };
      for (const row of body.result.rows) row['cashbackSen'] = 123_450;
      await route.fulfill({ response, json: body });
    });
    const phone = freshPhone();
    await joinThrough(page, request, {}, phone.typed, phone.e164);
    const amount = page.getByTestId('cashback-amount');
    await expect(amount).toHaveText('RM1,234.50');
    const look = (element: HTMLElement | SVGElement) => ({ cut: element.scrollWidth > element.clientWidth, size: getComputedStyle(element).fontSize, bottom: element.getBoundingClientRect().bottom });
    const [drawn, name] = await Promise.all([amount.evaluate(look), page.getByTestId('tier-name').evaluate(look)]);
    expect(drawn.cut, 'the amount is cut off').toBe(false);
    expect(drawn.size).toBe(name.size);
    expect(Math.abs(drawn.bottom - name.bottom)).toBeLessThanOrEqual(1);
  });
}

/** A picture uploaded to crm's public tier-badge slot by a manager: its media id. */
async function aTierPicture(page: Page): Promise<string> {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const uploaded = await page.request.post(`/api/g/${E2E.groupId}/crm/media/tier-badge`, { headers: { 'content-type': 'image/png' }, data: PICTURE });
  expect(uploaded.status()).toBe(201);
  const { mediaId } = (await uploaded.json()) as { mediaId: string };
  await page.context().clearCookies();
  return mediaId;
}

async function withPictures(page: Page, picture: string, more: Record<string, string> = {}): Promise<void> {
  await page.route('**/crm/show/programme?*', (route) => badged(route, picture));
  await page.route('**/crm/show/programme', (route) => badged(route, picture));
  await page.route('**/crm/show/membership-pictures*', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { result: { rows: unknown[] } };
    body.result.rows = [{ pictures: { cashbackIcon: picture, infoIcon: picture, ...more } }];
    await route.fulfill({ response, json: body });
  });
}

async function badged(route: Route, picture: string): Promise<void> {
  const response = await route.fetch();
  const body = (await response.json()) as { result: { rows: { live: { tiers: readonly Record<string, unknown>[] } & Record<string, unknown> }[] } };
  body.result.rows = body.result.rows.map((row) => ({ ...row, live: { ...row.live, tiers: row.live.tiers.map((tier) => ({ ...tier, badge: picture })) } }));
  await route.fulfill({ response, json: body });
}

/** The group's cashback terms as the page reads them, so the card shows its info button. */
async function withCashbackTerms(page: Page): Promise<void> {
  await page.route('**/crm/show/cashback-terms*', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { result: { rows: unknown[] } };
    body.result.rows = [{ terms: { updatedOn: '2026-11-11', en: { title: 'Cashback terms', summary: ['0.5% back on what you spend.'], points: ['Cashback is valid for 365 days.'] } } }];
    await route.fulfill({ response, json: body });
  });
}

/** The group's face as the page reads it: Kampong Mala, with `face` over it (a square logo at a URL, the square logo picture the organisation is to hold: brand-mark-keep). */
async function withGroupFace(page: Page, face: Record<string, string> = {}): Promise<void> {
  await page.unroute(`**/${ORGANISATION.feature}/show/${ORGANISATION.groupName}*`);
  await page.route(`**/${ORGANISATION.feature}/show/${ORGANISATION.groupName}*`, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { result: { rows: Record<string, unknown>[] } };
    body.result.rows = [{ ...body.result.rows[0], name: 'Kampong Mala', ...face }];
    await route.fulfill({ response, json: body });
  });
}

/** Every frame's top and height of the member card, for `ms` from now. */
const cardFrames = (page: Page, ms: number) =>
  page.evaluate(
    ([name, ms]) =>
      new Promise<string[]>((resolve) => {
        const seen: string[] = [];
        const started = performance.now();
        const frame = () => {
          const box = document.querySelector(`section[aria-label="${name}"]`)?.getBoundingClientRect();
          if (box !== undefined) seen.push(`${box.top.toFixed(1)} ${box.height.toFixed(1)}`);
          if (performance.now() - started < ms) requestAnimationFrame(frame);
          else resolve(seen);
        };
        requestAnimationFrame(frame);
      }),
    [CARD, ms] as const,
  );

/** The member card as an iPhone shows it, 390 px wide. */
test.describe('at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the group's store icon stands in the bag's place on the Rewards store row, in the same box; without one the row keeps the bag", async ({ page, request }) => {
    const medal = await aTierPicture(page);
    const phone = freshPhone();
    await joinThrough(page, request, {}, phone.typed, phone.e164);
    const row = page.getByText('Rewards store', { exact: true }).locator('xpath=ancestor::div[@aria-disabled][1]');
    await expect(page.getByRole('region', { name: CARD })).toContainText('RM0.00');
    await expect(row.locator('svg').first()).toBeVisible();
    await expect(row.getByTestId('row-picture')).toHaveCount(0);
    const bag = await row.locator('span[aria-hidden="true"]').first().boundingBox();
    const plain = await row.boundingBox();

    await withPictures(page, medal, { storeIcon: medal });
    await page.reload();
    const picture = row.getByTestId('row-picture');
    await expect(picture).toHaveAttribute('src', `/api/g/${E2E.groupId}/crm/media/tier-badge/${medal}`);
    await expect(picture).toHaveAttribute('alt', '');
    await expect(row.locator('svg')).toHaveCount(0);
    expect(await picture.boundingBox()).toEqual(bag);
    expect(await row.boundingBox()).toEqual(plain);
    await expect(row).toContainText('Soon');
  });

  test("the group's mascot stands in the tier badge's place on the card, the tier's name under it", async ({ page, request }) => {
    const badge = await aTierPicture(page);
    const mascot = await aTierPicture(page);
    await withPictures(page, badge, { mascot });
    const phone = freshPhone();
    await joinThrough(page, request, {}, phone.typed, phone.e164);
    const url = (id: string) => `/api/g/${E2E.groupId}/crm/media/tier-badge/${id}`;
    await expect(page.getByTestId('tier-card').locator('img')).toHaveAttribute('src', url(mascot));
    await expect(page.getByTestId('tier-name')).toContainText('Bronze');
  });

  test("the group's header photo covers the band under the dark tint, fades in over the red, and the band and the card keep their place; with none the band is plain red", async ({ page, request }) => {
    const photo = `/api/g/${E2E.groupId}/crm/media/tier-badge/${await aTierPicture(page)}`;
    const phone = freshPhone();
    await joinThrough(page, request, {}, phone.typed, phone.e164);
    const band = page.getByRole('banner');
    await expect(page.getByRole('region', { name: CARD })).toContainText('RM0.00');
    await expect(page.getByTestId('hero-photo')).toHaveCount(0);
    const plain = { band: await band.boundingBox(), card: await page.getByRole('region', { name: CARD }).boundingBox() };

    await withGroupFace(page, { headerPhotoUrl: photo });
    await page.route(photo, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.fallback();
    });
    await page.reload();
    await page.getByRole('region', { name: CARD }).waitFor();
    const frames = await cardFrames(page, 2500);
    expect(new Set(frames), "the card's top and height in every frame while the photo loads").toEqual(new Set([frames.at(-1)]));
    const picture = page.getByTestId('hero-photo').locator('img');
    await expect(picture).toHaveAttribute('src', photo);
    await expect(picture).toHaveAttribute('alt', '');
    await expect(picture).toHaveCSS('opacity', '1');
    await expect(picture).toHaveCSS('object-fit', 'cover');
    const tint = await page.getByTestId('hero-tint').evaluate((element) => ({ image: getComputedStyle(element).backgroundImage, token: getComputedStyle(element).getPropertyValue('--photo-tint').trim() }));
    expect(tint.token).toMatch(/^linear-gradient/);
    expect(tint.image).toMatch(/^linear-gradient/);
    expect(await band.boundingBox()).toEqual(plain.band);
    expect(await page.getByRole('region', { name: CARD }).boundingBox()).toEqual(plain.card);
    await expect(band.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test("the tier's badge, the cashback picture and the info icon come from the tier-badge slot, in place of the card icon", async ({ page, request }) => {
    const picture = await aTierPicture(page);
    await withPictures(page, picture);
    await withCashbackTerms(page);
    const phone = freshPhone();
    await joinThrough(page, request, {}, phone.typed, phone.e164);
    const src = `/api/g/${E2E.groupId}/crm/media/tier-badge/${picture}`;
    await expect(page.getByTestId('tier-card').locator('img')).toHaveAttribute('src', src);
    await expect(page.getByTestId('cashback-card').getByRole('img', { name: 'Cashback' })).toHaveAttribute('src', src);
    await expect(page.getByRole('button', { name: 'How cashback works' }).locator('img')).toHaveAttribute('src', src);
    await expect(page.getByTestId('cashback-card').locator('svg')).toHaveCount(0);
  });

  test('the card is as tall while it reads as once read, and never moves, on a first visit and a repeat visit', async ({ page, request }) => {
    const picture = await aTierPicture(page);
    await withPictures(page, picture);
    const phone = freshPhone();
    await joinThrough(page, request, {}, phone.typed, phone.e164);
    await expect(page.getByTestId('tier-card').locator('img')).toBeVisible();
    for (const visit of ['first', 'repeat'] as const) {
      if (visit === 'first') {
        await page.evaluate((groupId) => {
          localStorage.removeItem(`makan.member-standing.${groupId}`);
        }, E2E.groupId);
      }
      await page.route('**/crm/show/membership*', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.fallback();
      });
      await page.reload();
      await page.getByRole('region', { name: CARD }).waitFor();
      const frames = await cardFrames(page, 3000);
      await page.unroute('**/crm/show/membership*');
      await expect(page.getByRole('region', { name: CARD })).toContainText('RM0.00');
      expect(new Set(frames), `${visit} visit: the card's top and height in every frame`).toEqual(new Set([frames.at(-1)]));
    }
  });

  test('a repeat visit draws the tier name and the pictures at once, never the cashback amount; the phone keeps no amount and no label; signing out forgets it', async ({ page, request }) => {
    const picture = await aTierPicture(page);
    await withPictures(page, picture);
    await withCashbackTerms(page);
    const phone = freshPhone();
    await joinThrough(page, request, {}, phone.typed, phone.e164);
    const card = page.getByRole('region', { name: CARD });
    await expect(card).toContainText('Bronze');
    await expect(card).toContainText('RM0.00');
    const kept = await page.evaluate((groupId) => localStorage.getItem(`makan.member-standing.${groupId}`), E2E.groupId);
    const src = `/api/g/${E2E.groupId}/crm/media/tier-badge/${picture}`;
    expect(JSON.parse(kept ?? 'null')).toEqual({ tierName: 'Bronze', badgeUrl: src, cashbackIconUrl: src, infoIconUrl: src, infoShown: true });

    // The read never answers: the card is what this phone last drew, the amount not yet.
    await page.route('**/crm/show/membership*', () => {
      return;
    });
    await page.reload();
    await expect(card).toContainText('Bronze');
    await expect(page.getByTestId('tier-card').locator('img')).toHaveAttribute('src', src);
    await expect(page.getByTestId('cashback-pending')).toBeVisible();
    await expect(card).not.toContainText('RM');
    await expect(page.getByRole('button', { name: 'How cashback works' })).toBeDisabled();
    await page.unroute('**/crm/show/membership*');
    await page.reload();
    await expect(card).toContainText('RM0.00');
    await page.getByRole('button', { name: 'Sign out of this phone' }).click();
    expect(await page.evaluate((groupId) => localStorage.getItem(`makan.member-standing.${groupId}`), E2E.groupId)).toBeNull();
  });

  test("the member's own invite code is under the member number on the QR's red block, the one the invite card shares", async ({ page, request }) => {
    // The member's invite row, as the page reads it with the member's pass when the member page opens.
    const answer = page.waitForResponse((response) => response.url().includes('/crm/show/invites'));
    const phone = freshPhone();
    await joinThrough(page, request, {}, phone.typed, phone.e164);
    const invites = (await (await answer).json()) as { result: { rows: { inviteCode: string }[] } };
    const code = invites.result.rows[0]?.inviteCode ?? '';
    expect(code).not.toBe('');
    const card = page.getByRole('region', { name: CARD });
    await expect(card.getByTestId('member-code')).toHaveText(code);
    await expect(card).toContainText(`Referral code${code}`);
    expect(await page.evaluate(() => Object.entries(localStorage).flat().join('\n'))).not.toContain(code);
  });

  test('the card is as tall with no invite code as with one: only the code line goes blank', async ({ page, request }) => {
    const phone = freshPhone();
    await joinThrough(page, request, {}, phone.typed, phone.e164);
    const card = page.getByRole('region', { name: CARD });
    await expect(card.getByTestId('member-code')).toBeVisible();
    const withCode = await card.boundingBox();
    const qrWith = await page.getByTestId('member-qr').boundingBox();
    await page.route('**/crm/show/invites*', async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { result: { rows: unknown[] } };
      body.result.rows = [];
      await route.fulfill({ response, json: body });
    });
    await page.reload();
    await expect(card).toContainText('RM0.00');
    await expect(card.getByTestId('member-code')).toHaveCount(0);
    expect(await card.boundingBox()).toEqual(withCode);
    expect(await page.getByTestId('member-qr').boundingBox()).toEqual(qrWith);
  });

  test.describe('on a phone that draws at 3x', () => {
    test.use({ deviceScaleFactor: 3 });

    test("the member QR reads off the screen as the member's pass, with the group's mark and with a square logo over its middle", async ({ page, request }) => {
      await withGroupFace(page);
      const phone = freshPhone();
      await joinThrough(page, request, {}, phone.typed, phone.e164);
      const tile = page.getByTestId('member-qr').locator('..');
      await expect(tile.getByTestId('qr-mark')).toHaveText('KM');
      const pass = await passOf(page);
      expect(pass).toMatch(/^[A-Za-z0-9_-]{32,64}$/);
      expect(await scannedOnScreen(tile)).toBe(pass);

      const picture = await aTierPicture(page);
      await withGroupFace(page, { squareLogoUrl: `/api/g/${E2E.groupId}/crm/media/tier-badge/${picture}` });
      await page.goto(href(routes.member, { groupId: E2E.groupId }));
      const logo = tile.getByTestId('qr-logo');
      await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2);
      const [qr, drawn] = await Promise.all([page.getByTestId('member-qr').boundingBox(), logo.boundingBox()]);
      expect((drawn?.width ?? 1) / (qr?.width ?? 1)).toBeLessThanOrEqual(0.2);
      expect(await scannedOnScreen(tile)).toBe(pass);
    });

    test("tapping the member QR opens it big on a white screen, whole pixels to a module, and it reads off the screen as the member's pass", async ({ page, request }) => {
      const phone = freshPhone();
      await joinThrough(page, request, {}, phone.typed, phone.e164);
      const card = page.getByRole('region', { name: CARD });
      await expect(card).toContainText('Tap the code to make it bigger');
      const number = (await card.getByTestId('member-number').textContent()) ?? '';
      await card.getByRole('button', { name: 'Show my member code bigger' }).click();

      const view = page.getByRole('dialog', { name: 'Your member code' });
      await expect(view).toContainText('Turn your screen brightness up, then hold the code still under the scanner.');
      await expect(view).toContainText(`Member no.${number}`);
      // Measured where it rests, not part way through fading in.
      await view.evaluate((shown) => Promise.all(shown.getAnimations().map((fade) => fade.finished)));
      expect(await view.evaluate((shown) => getComputedStyle(shown).backgroundColor)).toBe('rgb(255, 255, 255)');

      const code = view.getByTestId('member-qr-scan');
      const drawn = await code.evaluate((svg) => ({ width: svg.getBoundingClientRect().width, modules: Number(svg.getAttribute('viewBox')?.split(' ')[2]) }));
      expect(Number.isInteger(drawn.width / drawn.modules), `${String(drawn.width)} px over ${String(drawn.modules)} modules`).toBe(true);
      expect(drawn.width / drawn.modules).toBeGreaterThanOrEqual(9);
      expect(await scannedOnScreen(code)).toBe(await passOf(page));

      await view.getByRole('button', { name: 'Close' }).click();
      await expect(view).toHaveCount(0);
    });
  });

  test("with the member code open big, the phone's back button closes it and the member stays on their page; after Close, Back leaves the page as it did before the code was opened", async ({ page, request }) => {
    const phone = freshPhone();
    await joinThrough(page, request, {}, phone.typed, phone.e164);
    const card = page.getByRole('region', { name: CARD });
    await expect(card).toContainText('RM0.00');
    const member = page.url();
    const open = card.getByRole('button', { name: 'Show my member code bigger' });
    const view = page.getByTestId('member-qr-scan-view');

    await open.click();
    await expect(view).toBeVisible();
    await page.goBack();
    await expect(view).toHaveCount(0);
    expect(page.url()).toBe(member);
    await expect(card).toBeVisible();

    await open.click();
    await expect(view).toBeVisible();
    await view.getByRole('button', { name: 'Close' }).click();
    await expect(view).toHaveCount(0);
    expect(page.url()).toBe(member);
    await page.goBack();
    await expect(page).not.toHaveURL(member);
  });
});

test("on a short phone, the member code opened before the member number has loaded makes room for the number when it comes: the view never scrolls and Close stays on screen", async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 520 });
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await expect(page.getByRole('region', { name: CARD })).toContainText('RM0.00');

  // The membership read waits until the code is open: the number arrives into an open view.
  const { promise: held, resolve: answer } = Promise.withResolvers<undefined>();
  await page.route('**/crm/show/membership*', async (route) => {
    await held;
    await route.fallback();
  });
  await page.reload();
  await page.getByRole('button', { name: 'Show my member code bigger' }).click();
  const view = page.getByTestId('member-qr-scan-view');
  await expect(view).toBeVisible();
  await expect(view).not.toContainText('Member no.');
  answer(undefined);
  await expect(view).toContainText('Member no.');

  await expect.poll(() => view.evaluate((shown) => shown.scrollHeight - shown.clientHeight), 'px the view scrolls').toBe(0);
  const close = await view.getByRole('button', { name: 'Close' }).boundingBox();
  expect((close?.y ?? 0) + (close?.height ?? 0)).toBeLessThanOrEqual(520);
});
