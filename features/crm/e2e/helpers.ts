import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { expect, type APIRequestContext, type Browser, type Download, type Locator, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import jsqr from 'jsqr';
import { href } from '@makan/contracts/client';
import { E2E, openFromMenu } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';

/**
 * Waits until the one-time code emulator has "sent" a code to the phone, a
 * send newer than `previous` (sends are told apart by their idempotency key,
 * since the emulator may send the same code each time), and answers the code
 * and that send's key. A person would wait for the SMS and type its code.
 */
export async function awaitCodeSent(request: APIRequestContext, e164: string, previous?: string): Promise<{ readonly code: string; readonly key: string }> {
  let sent: { code: string; idempotencyKey: string } | undefined;
  await expect
    .poll(
      async () => {
        // A poll ~6 s after the last one can reuse a keep-alive socket the server is idle-closing (ECONNRESET); retry it on a new one.
        const response = await request.get(`/__emulator/one-time-code/${encodeURIComponent(e164)}`, { maxRetries: 1 });
        sent = response.ok() ? ((await response.json()) as { code: string; idempotencyKey: string }) : undefined;
        return sent !== undefined && sent.idempotencyKey !== previous;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  return { code: sent?.code ?? '', key: sent?.idempotencyKey ?? '' };
}

export async function signIn(page: Page, password: string = E2E.staff.password, email: string = E2E.staff.email): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Signed in, opens the members page (sign-in lands on the staff home) and waits for it. */
export async function openMembers(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.goto(href(routes.members, {}));
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
}

/**
 * A group's membership programme as these journeys share it, published once for the run by whichever asks first: Bronze
 * 1%, Silver 1.5% from RM200 and Gold 2% from RM500, rounded up. Ends with the page signed out, as a diner's phone is.
 */
export async function withProgramme(page: Page): Promise<void> {
  const tier = (n: number, en: string, fromSpendSen: number, rateBp: number) => ({ tierId: `0192a1b2-0000-7000-8000-00000000ea0${String(n)}`, name: { en }, fromSpendSen, gives: [{ kind: 'cashback', rateBp }] });
  const programme = { rounding: 'up', collectHours: 24, capPerBillSen: null, tiers: [tier(1, 'Bronze', 0, 100), tier(2, 'Silver', 20_000, 150), tier(3, 'Gold', 50_000, 200)] };
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const answer = await page.request.post(`/api/g/${E2E.groupId}/crm/publish-programme`, { data: { expected: 0, programme } });
  expect(['accepted', 'refused']).toContain(((await answer.json()) as { result: { outcome: string } }).result.outcome);
  await page.context().clearCookies();
}

/** What the QR code on screen says, read by a QR decoder from its pixels, as a phone camera would. */
export async function scanned(qr: Locator): Promise<string | undefined> {
  const image = await qr.evaluate(async (svg) => {
    const side = 400;
    const picture = new Image();
    picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = side;
    canvas.height = side;
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('no 2d canvas');
    context.drawImage(picture, 0, 0, side, side);
    // The pixels cross to Node as one base64 string: as an array of 640,000 numbers the crossing took seconds (12 s on a loaded run), past the test's timeout.
    const bytes = context.getImageData(0, 0, side, side).data;
    let binary = '';
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return { side, pixels: btoa(binary) };
  });
  // jsqr is CommonJS: its default import is module.exports, and the decoder is its `default`.
  return jsqr.default(new Uint8ClampedArray(Buffer.from(image.pixels, 'base64')), image.side, image.side)?.data;
}

/**
 * What a scanner reads off the screen at `area`: its pixels as drawn, a mark
 * or logo over the QR's middle included (scanned reads the QR's SVG alone).
 * Null when no QR reads from them.
 */
export async function scannedOnScreen(area: Locator): Promise<string | null> {
  return (await scannedPng(area.page(), await area.screenshot())).text;
}

/**
 * What a scanner reads off a PNG file, and the picture's size: the browser
 * decodes the file, as a printer's software would, and a QR decoder reads
 * its pixels. `text` is null when no QR reads from them.
 */
export async function scannedPng(page: Page, png: Uint8Array): Promise<{ readonly text: string | null; readonly width: number; readonly height: number }> {
  const { pixels, width, height } = await pixelsOf(page, png);
  return { text: jsqr.default(pixels, width, height)?.data ?? null, width, height };
}

/** A PNG's pixels as the browser decodes it: red, green, blue and alpha, row by row from the top left. */
export async function pixelsOf(page: Page, png: Uint8Array): Promise<{ readonly pixels: Uint8ClampedArray; readonly width: number; readonly height: number }> {
  const image = await page.evaluate(async (base64) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${base64}`;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = picture.naturalWidth;
    canvas.height = picture.naturalHeight;
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('no 2d canvas');
    context.drawImage(picture, 0, 0);
    const bytes = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let binary = '';
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return { width: canvas.width, height: canvas.height, pixels: btoa(binary) };
  }, Buffer.from(png).toString('base64'));
  return { pixels: new Uint8ClampedArray(Buffer.from(image.pixels, 'base64')), width: image.width, height: image.height };
}

/** A downloaded ZIP's files by name, in the ZIP's order, and its text files read. */
export async function unzipped(download: Download): Promise<{ readonly names: readonly string[]; readonly bytes: (name: string) => Uint8Array; readonly text: (name: string) => string }> {
  const files = unzipSync(new Uint8Array(await readFile(await download.path())));
  const bytes = (name: string) => {
    const file = files[name];
    if (file === undefined) throw new Error(`the ZIP holds no ${name}`);
    return file;
  };
  return { names: Object.keys(files), bytes, text: (name) => strFromU8(bytes(name)) };
}

/** The one-time code's boxes, by their label. */
export const CODE = /^6-digit code$/;

/** Answers one marketing channel's question, Yes or No: neither is picked until the person picks one. */
export async function answerMarketing(page: Page, channel: 'Offers on WhatsApp' | 'Offers by SMS', answer: 'Yes' | 'No'): Promise<void> {
  await page.getByRole('group', { name: channel }).getByLabel(answer, { exact: true }).check();
}

/** The details a join asks for, as a person gives them: a name, Female for gender, a birthday with its year, and no to offers on either channel unless said. */
export async function fillProfile(page: Page, name = 'Aina', offers: { readonly whatsapp?: 'Yes' | 'No'; readonly sms?: 'Yes' | 'No' } = {}): Promise<void> {
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Female', { exact: true }).check();
  await page.getByLabel('Day', { exact: true }).selectOption('3');
  await page.getByLabel('Month', { exact: true }).selectOption('9');
  await page.getByLabel('Year', { exact: true }).selectOption('1996');
  await answerMarketing(page, 'Offers on WhatsApp', offers.whatsapp ?? 'No');
  await answerMarketing(page, 'Offers by SMS', offers.sms ?? 'No');
}

/** Joins on the public page through a link with this query, as a person does: phone, the code the emulator sent, the offers answered (No unless said), Join. */
export async function joinThrough(page: Page, request: APIRequestContext, query: Readonly<Record<string, string>>, typed: string, e164: string, previous?: string, offers: Parameters<typeof fillProfile>[2] = {}) {
  await page.goto(href(routes.join, { groupId: E2E.groupId }, query));
  await page.getByLabel('Phone number').fill(typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  const sent = await awaitCodeSent(request, e164, previous);
  await page.getByLabel(CODE).fill(sent.code);
  await fillProfile(page, 'Aina', offers);
  await page.getByRole('button', { name: 'Join' }).click();
  return sent;
}

/**
 * Staff redeem a member's voucher at the counter, as its own user does: the outlet manager of the demo group's counter
 * outlet, on a device of their own set up there as a cashier station named for this run (a run beside it binds its
 * own), types the member QR a scanner reads and redeems the voucher whose card holds `voucher`.
 */
export async function redeemAtCounter(browser: Browser, pass: string, voucher: string): Promise<void> {
  const counter = await atCounter(browser, pass, voucher);
  await counter.getByRole('button', { name: /^Redeem/ }).click();
  await expect(counter.getByRole('heading', { name: 'Redeemed' })).toBeVisible();
  await counter.context().close();
}

/** The counter of `redeemAtCounter` with the member's voucher picked, before Redeem: its page, to redeem on later. */
export async function atCounter(browser: Browser, pass: string, voucher: string): Promise<Page> {
  const counter = await (await browser.newContext()).newPage();
  await signIn(counter, E2E.outletManager.password, E2E.outletManager.email);
  await expect(counter.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await counter.goto(href(routes.redeem, {}));
  const station = `Counter ${randomUUID().slice(0, 6)}`;
  await counter.getByRole('combobox', { name: 'Outlet' }).selectOption({ label: E2E.outletManager.outlet });
  await counter.getByRole('textbox', { name: 'Station name' }).fill(station);
  await counter.getByRole('button', { name: 'Use this device here' }).click();
  await expect(counter.getByTestId('cashier-station')).toHaveText(`${E2E.outletManager.outlet} · ${station}`);
  await counter.getByRole('textbox', { name: 'Member QR' }).fill(pass);
  await counter.getByRole('textbox', { name: 'Member QR' }).press('Enter');
  await counter.getByTestId('voucher').filter({ hasText: voucher }).click();
  return counter;
}

/** A member's masked phone as the Members list writes it: as the cloud does at a desk (+6012****789), in the groups of the full phone on a phone (+60 12 *** *789). */
export const maskedOn = (isMobile: boolean, last3: string) => (isMobile ? `+60 12 *** *${last3}` : `+6012****${last3}`);

/** The member pass the browser keeps for the group. */
export const passOf = (page: Page) => page.evaluate((groupId) => localStorage.getItem(`makan.member-pass.${groupId}`), E2E.groupId);

export const lunch = { benefit: { kind: 'amount off', sen: 500 }, window: { weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: { from: '12:00', until: '14:00' } }, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };

/** An event QR campaign the staff set up through the command routes, as `pos crm set-campaign` does, giving one offer (RM5 off weekday lunch unless named): its source tag. */
export async function anEventQr(page: Page, name: string, offerName = 'RM5 off weekday lunch'): Promise<string> {
  const source = `e2e-${randomUUID().slice(0, 8)}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const post = async (op: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/crm/${op}`, { data })).json()) as { result: { events: { payload: Record<string, string> }[] } }).result;
  const offer = await post('publish-offer', { name: offerName, terms: lunch });
  await post('set-campaign', { offerIds: [offer.events[0]?.payload['offerId']], campaign: { name, distribution: { kind: 'by link', source }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } });
  await page.context().clearCookies();
  return source;
}

/**
 * Every part of an .xlsx file (a zip of XML) as one text, to find a cell's
 * words in: read from the zip's central directory, each part stored or
 * deflated. Enough for a sheet the page wrote; not a spreadsheet reader.
 */
export function xlsxText(bytes: Buffer): string {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('not a zip');
  const parts: string[] = [];
  let at = bytes.readUInt32LE(end + 16);
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left -= 1) {
    const method = bytes.readUInt16LE(at + 10);
    const size = bytes.readUInt32LE(at + 20);
    const local = bytes.readUInt32LE(at + 42);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + size);
    parts.push((method === 0 ? data : inflateRawSync(data)).toString('utf8'));
    at += 46 + bytes.readUInt16LE(at + 28) + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return parts.join('\n');
}

/** A campaign by card that gives one RM50 voucher, made through the cloud; the page opens on its cards view. `send` issues a crm command as the staff signed in. */
export async function openCashCards(page: Page): Promise<{ readonly name: string; readonly campaignId: string; readonly offerId: string; readonly send: (op: string, data: object) => Promise<unknown> }> {
  const name = `Cash page ${randomUUID().slice(0, 6)}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const send = async (op: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/crm/${op}`, { data })).json()) as { result: { events?: { payload: Record<string, unknown> }[] } }).result;
  const terms = { benefit: { kind: 'amount off', sen: 5000 }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const offerId = String((await send('publish-offer', { name: `RM50 ${name}`, terms })).events?.[0]?.payload['offerId']);
  const campaign = { name, distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null };
  const campaignId = String((await send('set-campaign', { offerIds: [offerId], campaign })).events?.[0]?.payload['campaignId']);
  await openFromMenu(page, 'Campaigns');
  await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Cards and results' }).click();
  return { name, campaignId, offerId, send };
}

/** Opens the form of a new run of cash voucher cards and fills it: `count` cards from `prefix`0001, working until `lastDay`, for the order types ticked. */
export async function fillCashRun(page: Page, lastDay: string, orderTypes: readonly ('Dine in' | 'Takeaway')[] = ['Dine in'], { prefix = 'KM-CV-', count = 3 }: { readonly prefix?: string; readonly count?: number } = {}): Promise<void> {
  await page.getByRole('button', { name: 'New cash voucher cards' }).click();
  await page.getByLabel('How many cards').fill(String(count));
  await page.getByLabel('Starts with').fill(prefix);
  await page.getByLabel('Last day the cards work').fill(lastDay);
  for (const type of orderTypes) await page.getByLabel(type, { exact: true }).check();
}
