import { deflateSync } from 'node:zlib';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, journey } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { CODE, anEventQr, awaitCodeSent, fillProfile, joinThrough, passOf, scanned, signIn } from './helpers.ts';

/**
 * A member's journeys on their own page: the event QR gives a stranger the
 * opening and the event voucher in one sign-up; the member QR on the page is
 * the browser's member pass; a member whose phone holds it takes another
 * event's voucher with no code; a sign-in on another phone moves the QR there;
 * the invite link brings a friend in. Staff set the campaigns up through the
 * command routes, as `pos crm publish-offer` and `set-campaign` do.
 */
/** A small wide PNG of the brand red, encoded here: the test's stand-in for the group's invite art (the real art lives in the slot, never in the repo). */
function anArt(): Buffer {
  const [width, height] = [8, 4];
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => [0xd3, 0x27, 0x1a]).flat())]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function freshPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 360, height: 780 } });
  return context.newPage();
}

test('a stranger who scans an event QR joins and holds its voucher only, with terms in plain words, and a member QR that scans to their pass', async ({ page, request }) => {
  const source = await anEventQr(page, 'Opening week at TRX');
  const phone = freshPhone();
  await joinThrough(page, request, { s: source }, phone.typed, phone.e164);

  await expect(page.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  const event = page.getByTestId('voucher').filter({ hasText: 'Opening week at TRX' });
  await expect(event).toContainText('RM5');
  await expect(event).toContainText('Mon–Fri 12:00–14:00');
  await expect(event).toContainText('Food only, not drinks');
  await expect(event).toContainText('One voucher per bill');
  await expect(page.getByTestId('voucher')).toHaveCount(1);
  expect(await scanned(page.getByTestId('member-qr'))).toBe(await passOf(page));
  await expect(page.getByText(phone.typed)).toHaveCount(0);
});

test('a member whose phone holds their pass scans another event QR and takes its voucher with no code, once', journey('crm.member-enters-campaign'), async ({ page, request }) => {
  const source = await anEventQr(page, 'Lunch club');
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await expect(page.getByTestId('member-qr')).toBeVisible();
  await expect(page.getByTestId('voucher')).toHaveCount(0);

  await page.goto(href(routes.join, { groupId: E2E.groupId }, { s: source }));
  await expect(page.getByText('The voucher from the QR you scanned is now yours.')).toBeVisible();
  await expect(page.getByTestId('voucher').filter({ hasText: 'Lunch club' })).toBeVisible();
  await expect(page.getByLabel('Phone number')).toHaveCount(0);

  await page.goto(href(routes.join, { groupId: E2E.groupId }, { s: source }));
  await expect(page.getByText('You already have the voucher from this QR.')).toBeVisible();
  await expect(page.getByTestId('voucher').filter({ hasText: 'Lunch club' })).toHaveCount(1);
});

test('signing in on another phone moves the member QR there; the old phone is asked to sign in again', journey('crm.member-pass'), async ({ page, request, browser }) => {
  const phone = freshPhone();
  const first = await joinThrough(page, request, {}, phone.typed, phone.e164);
  await expect(page.getByTestId('member-qr')).toBeVisible();
  const before = await passOf(page);

  const other = await freshPage(browser);
  await other.goto(href(routes.member, { groupId: E2E.groupId }));
  await other.getByLabel('Phone number').fill(phone.typed);
  await other.getByRole('button', { name: 'Send code' }).click();
  const sent = await awaitCodeSent(request, phone.e164, first.key);
  await other.getByLabel(CODE).fill(sent.code);
  await other.getByRole('button', { name: 'Sign in' }).click();
  await expect(other.getByTestId('member-qr')).toBeVisible();
  const after = await passOf(other);
  expect(after).not.toBe(before);
  expect(await scanned(other.getByTestId('member-qr'))).toBe(after);

  await page.reload();
  await expect(page.getByText('Your member QR moved to another phone. Sign in again to use it here.')).toBeVisible();
  await expect(page.getByTestId('member-qr')).toHaveCount(0);
  await other.context().close();
});

test("a friend who joins through a member's invite link is counted on the member's page", journey('crm.invite-a-friend'), async ({ page, request, browser, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(stubShareSheet);
  await openReferral(page, { to: 'inviter', trigger: 'on first redemption' });
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await expect(page.getByTestId('invite-count')).toHaveText('0 friends joined · 0 rewards');
  await page.getByRole('button', { name: /^Invite a friend/ }).click();
  const code = (await page.getByTestId('invite-code').textContent()) ?? '';
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  // The phone's share sheet opens with a message holding the member's own link, and their code for a friend who joins another way.
  const message = await sharedText(page);
  expect(message).toContain(`invite code ${code}`);
  // The message promises no voucher: the welcome campaign can end while members still share their link.
  expect(message).toMatch(/^Join (as a member|.+ members) with my link: https?:\/\/\S+\n\nOr type my invite code [0-9A-Z]{8} as you join\.$/);
  expect(message).not.toMatch(/voucher/i);
  // The link is short: the join page and the invite code, nothing else to read or break in a chat.
  const link = new URL(/https?:\/\/\S+/.exec(message)?.[0] ?? '');
  expect(link.pathname).toBe(href(routes.join, { groupId: E2E.groupId }));
  expect([...link.searchParams]).toEqual([['r', code]]);
  await page.getByRole('button', { name: 'Copy my code' }).click();
  await expect(page.getByRole('button', { name: 'Code copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  await page.screenshot({ path: test.info().outputPath('invite.png') });

  // One friend joins through the short link; another through the long one members shared before it, which still works.
  const longLink = { s: 'invite', r: code, utm_source: 'invite', utm_medium: 'link', utm_campaign: 'invite' };
  const joined: string[] = [];
  for (const query of [Object.fromEntries(link.searchParams), longLink]) {
    const friend = await freshPage(browser);
    const other = freshPhone();
    await joinThrough(friend, request, query, other.typed, other.e164);
    await expect(friend.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
    joined.push((await friend.getByTestId('member-number').innerText()).trim());
    await friend.context().close();
  }

  await page.reload();
  await expect(page.getByTestId('invite-count')).toHaveText('2 friends joined · 0 rewards');

  // Staff see both sign-ups with the same source and utm: the short link counts as the long one did.
  const staff = await freshPage(browser);
  await signIn(staff);
  await expect(staff.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const members = (await (await staff.request.get(`/api/g/${E2E.groupId}/crm/show/members?limit=500`)).json()) as { result: { rows: { memberNumber: number | null; source: string; utm: unknown }[] } };
  const recorded = joined.map((number) => members.result.rows.find((row) => String(row.memberNumber) === number));
  expect(recorded).toEqual([0, 1].map(() => expect.objectContaining({ source: 'invite', utm: { source: 'invite', medium: 'link', campaign: 'invite' } })));
  await staff.context().close();
});

test("with the group's invite art set, the invite card draws it behind the headline, the button and the count, at a fixed height", async ({ page, request }) => {
  await atEvidenceSize(page);
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const uploaded = await page.request.post(`/api/g/${E2E.groupId}/crm/media/tier-badge`, { headers: { 'content-type': 'image/png' }, data: anArt() });
  expect(uploaded.status()).toBe(201);
  const { mediaId } = (await uploaded.json()) as { mediaId: string };
  await page.context().clearCookies();
  await page.route('**/crm/show/membership-pictures*', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { result: { rows: unknown[] } };
    body.result.rows = [{ pictures: { inviteArt: mediaId } }];
    await route.fulfill({ response, json: body });
  });
  await openReferral(page, { to: 'inviter', trigger: 'on first redemption' });
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);

  const card = page.getByTestId('invite-art-card');
  await expect(card.locator('img')).toHaveAttribute('src', `/api/g/${E2E.groupId}/crm/media/tier-badge/${mediaId}`);
  await expect(card.getByRole('heading', { name: 'Bring your Kaki, Share KM together! 🔥' })).toBeVisible();
  await expect(card.getByTestId('invite-count')).toHaveText('0 friends joined · 0 rewards');
  expect((await card.boundingBox())?.height).toBe(177);
  // Today's dark card's words are not drawn over the art.
  await expect(page.getByText('Good food is better with friends')).toHaveCount(0);
  await card.getByRole('button', { name: /^Invite a friend/ }).click();
  await expect(page.getByTestId('invite-code')).toHaveText(/^[0-9A-HJKMNP-TV-Z]{8}$/);
});

test('with no invite campaign open, the member page shows no invite at all', async ({ page, request }) => {
  await atEvidenceSize(page);
  // The real read, which anyone may make: no invite campaign open in this group.
  const read = page.waitForResponse((response) => response.url().endsWith('/crm/show/open-referral'));
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  const answer = await read;
  expect(answer.status()).toBe(200);
  // No row while the group never had one; `referral: null` once its last one ended.
  const { result } = (await answer.json()) as { result: { outcome: string; rows: readonly { referral: unknown }[] } };
  expect(result.outcome).toBe('rows');
  expect(result.rows.filter((row) => row.referral !== null)).toEqual([]);
  await expect(page.getByText('No vouchers right now.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Invite a friend/ })).toHaveCount(0);
  await expect(page.getByText('Good food is better with friends')).toHaveCount(0);
  await expect(page.getByTestId('invite-count')).toHaveCount(0);
  await evidence(page, 'hidden');
});

test('an invite campaign that rewards both: the invite says you both get a reward, and counts friends and rewards', async ({ page, request }) => {
  await atEvidenceSize(page);
  await openReferral(page, { to: 'both', trigger: 'on sign-up' });
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await expect(page.getByText(/^Invite friends to join .+\. You both get a reward\.$/)).toBeVisible();
  await expect(page.getByTestId('invite-count')).toHaveText('0 friends joined · 0 rewards');
  await evidence(page, 'both');
  await page.getByRole('button', { name: /^Invite a friend/ }).click();
  await expect(page.getByText('Share your link, or tell friends your code to type as they join. Rewards for your invites show up in your vouchers.')).toBeVisible();
});

test('an invite campaign that rewards the friend only: the invite says the friend gets a reward when they join, and counts friends only', async ({ page, request }) => {
  await atEvidenceSize(page);
  await openReferral(page, { to: 'invitee', trigger: 'on sign-up' });
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await expect(page.getByText(/^Invite friends to join .+\. Your friend gets a reward when they join\.$/)).toBeVisible();
  await expect(page.getByTestId('invite-count')).toHaveText('0 friends joined');
  await evidence(page, 'friend-only');
  await page.getByRole('button', { name: /^Invite a friend/ }).click();
  await expect(page.getByText('Share your link, or tell friends your code to type as they join.', { exact: true })).toBeVisible();
});

test('an invite campaign not open yet, or past its last day, shows no invite', async ({ page, request }) => {
  const change = await openReferral(page, { to: 'both', trigger: 'on sign-up', from: '2999-01-01' });
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await expect(page.getByText('No vouchers right now.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Invite a friend/ })).toHaveCount(0);
  change({ to: 'both', trigger: 'on sign-up', until: '2020-01-01' });
  await page.reload();
  await expect(page.getByText('No vouchers right now.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Invite a friend/ })).toHaveCount(0);
});

/**
 * The cloud's answer for the open invite campaign, as if one were open with
 * these terms. Intercepted: a real open invite campaign is the group's one and
 * would pay every other test's invited friends (see campaigns.spec.ts).
 * Returns what changes the terms the next read answers.
 */
async function openReferral(page: Page, terms: ReferralTerms): Promise<(next: ReferralTerms) => void> {
  const rowOf = (given: ReferralTerms) => ({ referral: { campaignId: '0192a1b2-0000-7000-8000-00000000f00d', to: given.to, trigger: given.trigger, from: given.from ?? '2026-01-01', until: given.until ?? null } });
  let row = rowOf(terms);
  await page.route('**/crm/show/open-referral', (route) => route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: 'crm', op: 'show', result: { outcome: 'rows', rows: [row] }, warnings: [] } }));
  return (next) => {
    row = rowOf(next);
  };
}

interface ReferralTerms {
  readonly to: 'inviter' | 'invitee' | 'both';
  readonly trigger: 'on sign-up' | 'on first redemption';
  readonly from?: string;
  readonly until?: string;
}

/** The phone project at 390 px, an iPhone's width, for the screenshots; the desktop project as it is. */
async function atEvidenceSize(page: Page): Promise<void> {
  if (test.info().project.name === 'phone-360') await page.setViewportSize({ width: 390, height: 844 });
}

/** The invite section's screenshot, full page once the welcome toast is gone, named by case and project, kept with the test's output. */
async function evidence(page: Page, name: string): Promise<void> {
  await expect(page.getByRole('status').filter({ hasText: /^Welcome/ })).toHaveCount(0, { timeout: 10_000 });
  await page.screenshot({ path: test.info().outputPath(`invite-auto-${name}-${test.info().project.name === 'phone-360' ? '390' : 'desktop'}.png`), fullPage: true });
}

/** A share sheet that keeps what it is handed, in place of the phone's: `navigator.share` exists on a phone's browser, not on every test browser. */
function stubShareSheet(): void {
  const shared: ShareData[] = [];
  Object.assign(window, { shared });
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: (data: ShareData) => {
      shared.push(data);
      return Promise.resolve();
    },
  });
}

/** A browser with no share sheet, as most desktops: no `navigator.share` at all. */
function noShareSheet(): void {
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(Navigator.prototype, 'share');
}

/** Taps Share on WhatsApp and returns the one thing the share sheet was handed: text only, the link inside it, since some apps drop the text when a url comes with it. */
async function sharedText(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Share on WhatsApp' }).click();
  const shared = await page.evaluate(() => (window as unknown as { shared: ShareData[] }).shared);
  expect(shared).toHaveLength(1);
  expect(Object.keys(shared[0] ?? {})).toEqual(['text']);
  return shared[0]?.text ?? '';
}

test('Share on WhatsApp hands the invite to the share sheet; with no share sheet, a desktop opens wa.me and a phone opens the WhatsApp app', async ({ page, request }, testInfo) => {
  await openReferral(page, { to: 'both', trigger: 'on sign-up' });
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await page.getByRole('button', { name: /^Invite a friend/ }).click();
  const code = (await page.getByTestId('invite-code').textContent()) ?? '';
  const holdsInvite = (text: string) => {
    expect(text).toContain(`invite code ${code}`);
    const link = new URL(/https?:\/\/\S+/.exec(text)?.[0] ?? '');
    expect(link.searchParams.get('r')).toBe(code);
  };
  await expect(page.getByRole('link', { name: 'Share on WhatsApp' })).toHaveCount(0);

  if (testInfo.project.name === 'phone-360') {
    // No share sheet on this phone: the WhatsApp app itself, by its own address, since iOS keeps a wa.me tap in the browser.
    await page.evaluate(noShareSheet);
    const opened = page.waitForEvent('request', (sent) => sent.url().startsWith('whatsapp:'));
    await page.getByRole('button', { name: 'Share on WhatsApp' }).click();
    const app = new URL((await opened).url());
    expect(app.protocol + app.host + app.pathname).toBe('whatsapp:send');
    holdsInvite(app.searchParams.get('text') ?? '');
  } else {
    await page.evaluate(noShareSheet);
    await page.context().route('https://wa.me/**', (route) => route.fulfill({ body: 'WhatsApp' }));
    const popup = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Share on WhatsApp' }).click();
    const tab = await popup;
    await tab.waitForURL(/^https:\/\/wa\.me\//);
    const wa = new URL(tab.url());
    expect(wa.origin + wa.pathname).toBe('https://wa.me/');
    holdsInvite(wa.searchParams.get('text') ?? '');
  }

  await page.evaluate(stubShareSheet);
  holdsInvite(await sharedText(page));
});

test("a friend types a member's invite code as they join: a wrong code is refused in plain words, the right one links them", async ({ page, request, browser }) => {
  await openReferral(page, { to: 'both', trigger: 'on sign-up' });
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await page.getByRole('button', { name: /^Invite a friend/ }).click();
  const code = (await page.getByTestId('invite-code').textContent()) ?? '';
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);

  const friend = await freshPage(browser);
  const other = freshPhone();
  await friend.goto(href(routes.join, { groupId: E2E.groupId }));
  await friend.getByLabel('Phone number').fill(other.typed);
  await friend.getByRole('button', { name: 'Send code' }).click();
  const sent = await awaitCodeSent(request, other.e164);
  await friend.getByLabel(CODE).fill(sent.code);
  await friend.getByRole('textbox', { name: 'Invite code', exact: true }).fill(code === '22222222' ? '33333333' : '22222222');
  await fillProfile(friend);
  await friend.getByRole('button', { name: 'Join' }).click();
  await expect(friend.getByText('No member has this code. Check it, or leave it empty.')).toBeVisible();
  await friend.getByRole('textbox', { name: 'Invite code', exact: true }).fill(code.toLowerCase());
  await friend.getByRole('button', { name: 'Join' }).click();
  await expect(friend.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  await friend.context().close();

  await page.reload();
  await expect(page.getByTestId('invite-count')).toHaveText('1 friend joined · 0 rewards');
});

test('an invite link whose code nobody holds shows the code in the field to fix, and joining with it empty goes through', async ({ browser, request }) => {
  const friend = await freshPage(browser);
  const other = freshPhone();
  await friend.goto(href(routes.join, { groupId: E2E.groupId }, { s: 'invite', r: '22222222' }));
  await expect(friend.getByRole('textbox', { name: 'Invite code', exact: true })).toHaveCount(0);
  await friend.getByLabel('Phone number').fill(other.typed);
  await friend.getByRole('button', { name: 'Send code' }).click();
  const sent = await awaitCodeSent(request, other.e164);
  await friend.getByLabel(CODE).fill(sent.code);
  await fillProfile(friend);
  await friend.getByRole('button', { name: 'Join' }).click();
  const field = friend.getByRole('textbox', { name: 'Invite code', exact: true });
  await expect(field).toHaveValue('22222222');
  await expect(field).toBeFocused();
  await expect(friend.getByText('No member has this code. Check it, or leave it empty.')).toBeVisible();
  await field.fill('');
  await expect(friend.getByText('No member has this code. Check it, or leave it empty.')).toHaveCount(0);
  await fillProfile(friend);
  await friend.getByRole('button', { name: 'Join' }).click();
  await expect(friend.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  await friend.context().close();
});

test('the member page with no pass asks for the phone; a number that is not a member is told to join', async ({ page, request }) => {
  const phone = freshPhone();
  await page.goto(href(routes.member, { groupId: E2E.groupId }));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Become a KM Member! 🔥');
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  const sent = await awaitCodeSent(request, phone.e164);
  await expect(page.getByRole('button', { name: /^Send a new code in \d+ s$/ })).toBeDisabled();
  await page.getByLabel(CODE).fill(sent.code);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'This number is not a member yet' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Join now' })).toHaveAttribute('href', href(routes.join, { groupId: E2E.groupId }));
});
