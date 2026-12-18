import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type Request } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { CODE, awaitCodeSent, fillProfile, joinThrough } from './helpers.ts';

/**
 * No tap on a member's page ends in silence. An answer the page has no
 * words of its own for (a refusal a newer cloud added while this tab stayed
 * open, an outcome no page expects) and an error thrown while handling an
 * answer both say "Something went wrong on our side", with a next step, and
 * are reported to our own log (kit/failure.ts): the kind of answer and the
 * page's route pattern, never what the person typed.
 */
const UNEXPECTED = 'Something went wrong on our side. Please try again.';
const joinUrl = href(routes.join, { groupId: E2E.groupId }, { s: 'poster-a' });

/** The cloud answering a command with `result`, as a newer build of it might. */
const answering = (page: Page, command: string, result: object) =>
  page.route(`**/api/g/*/crm/${command}`, (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ v: 1, ok: false, target: { kind: 'cloud' }, feature: 'crm', op: command, result, warnings: [] }) }));

function reportsOf(page: Page): Request[] {
  const sent: Request[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/client-errors') sent.push(request);
  });
  return sent;
}

interface Report {
  readonly where: string;
  readonly name: string;
  readonly message: string;
  readonly route: string;
}

/** The one report the page sent, once the cloud took it (204: its shape is one the cloud accepts). */
async function theReport(page: Page, sent: Request[], taken: Promise<{ status(): number }>): Promise<{ readonly report: Report; readonly body: string }> {
  expect((await taken).status()).toBe(204);
  expect(sent).toHaveLength(1);
  const [request] = sent;
  if (request === undefined) throw new Error('no report sent');
  return { report: request.postDataJSON() as Report, body: request.postData() ?? '' };
}

const reportTaken = (page: Page) => page.waitForResponse((response) => new URL(response.url()).pathname === '/api/client-errors');

async function toCodePage(page: Page, request: Parameters<typeof awaitCodeSent>[0]): Promise<{ readonly typed: string; readonly code: string }> {
  const phone = freshPhone();
  await page.goto(joinUrl);
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  return { typed: phone.typed, code: (await awaitCodeSent(request, phone.e164)).code };
}

test('a refusal the details page does not know says so with Reload, and is reported by kind only', async ({ page, request }, testInfo) => {
  const sent = reportsOf(page);
  const { typed, code } = await toCodePage(page, request);
  await page.getByLabel(CODE).fill(code);
  await fillProfile(page, 'Aina Binti Test');
  await answering(page, 'join', { outcome: 'refused', refusal: 'a refusal of a newer cloud' });
  const taken = reportTaken(page);
  await page.getByRole('button', { name: 'Join' }).click();

  await expect(page.getByText(UNEXPECTED, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload page' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Join' })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('details-no-words.png'), fullPage: true });

  const { report, body } = await theReport(page, sent, taken);
  expect(report).toMatchObject({ where: 'no words', name: 'NoWords', message: 'refused: a refusal of a newer cloud', route: '/join/:groupId' });
  for (const typedValue of ['Aina', typed, typed.replaceAll(/\D/g, '').slice(-7), code]) expect(body, typedValue).not.toContain(typedValue);
});

test('a refusal the code page does not know says so with Start again', async ({ page, request }) => {
  const sent = reportsOf(page);
  const { code } = await toCodePage(page, request);
  await answering(page, 'verify-sign-up-code', { outcome: 'refused', refusal: 'a refusal of a newer cloud' });
  const taken = reportTaken(page);
  await page.getByLabel(CODE).fill(code);

  await expect(page.getByText(UNEXPECTED, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start again' })).toBeVisible();
  const { report } = await theReport(page, sent, taken);
  expect(report).toMatchObject({ where: 'no words', message: 'refused: a refusal of a newer cloud', route: '/join/:groupId' });
});

test('an answer that breaks the code page while it is handled says so instead of nothing, and the error is reported', async ({ page, request }) => {
  const sent = reportsOf(page);
  const { code } = await toCodePage(page, request);
  // Accepted with no events: reading them throws inside the handler.
  await answering(page, 'verify-sign-up-code', { outcome: 'accepted' });
  const taken = reportTaken(page);
  await page.getByLabel(CODE).fill(code);

  await expect(page.getByText(UNEXPECTED, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled();
  const { report } = await theReport(page, sent, taken);
  expect(report).toMatchObject({ where: 'handler', name: 'TypeError', route: '/join/:groupId' });
});

test('an outcome the phone page does not expect says so, and is reported', async ({ page }) => {
  const sent = reportsOf(page);
  await page.goto(joinUrl);
  await answering(page, 'start-sign-up', { outcome: 'not allowed' });
  const taken = reportTaken(page);
  await page.getByLabel('Phone number').fill(freshPhone().typed);
  await page.getByRole('button', { name: 'Send code' }).click();

  await expect(page.getByText(UNEXPECTED, { exact: true })).toBeVisible();
  const { report } = await theReport(page, sent, taken);
  expect(report).toMatchObject({ where: 'no words', message: 'not allowed', route: '/join/:groupId' });
});

test("a refusal the member sign-in does not know says so, and is reported from the member page's route", async ({ page, request }) => {
  const sent = reportsOf(page);
  const phone = freshPhone();
  await page.goto(href(routes.member, { groupId: E2E.groupId }));
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  const { code } = await awaitCodeSent(request, phone.e164);
  await answering(page, 'sign-in-member', { outcome: 'refused', refusal: 'a refusal of a newer cloud' });
  const taken = reportTaken(page);
  await page.getByLabel(CODE).fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByText(UNEXPECTED, { exact: true })).toBeVisible();
  const { report } = await theReport(page, sent, taken);
  expect(report).toMatchObject({ where: 'no words', message: 'refused: a refusal of a newer cloud', route: '/m/:groupId' });
});

/** A member who holds their pass scans a voucher's own QR (`?s=&v=`) on their page. */
async function scanVoucherQr(page: Page, request: Parameters<typeof awaitCodeSent>[0], answer: object): Promise<void> {
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await expect(page.getByTestId('member-qr')).toBeVisible();
  await answering(page, 'enter-campaign', answer);
  await page.goto(href(routes.member, { groupId: E2E.groupId }, { s: 'poster-a', v: randomUUID() }));
}

test('a voucher QR scanned too many times says to wait a minute, and is not reported', async ({ page, request }, testInfo) => {
  const sent = reportsOf(page);
  await scanVoucherQr(page, request, { outcome: 'rate limited', retryAfterSeconds: 60 });

  await expect(page.getByText('Too many tries just now. Please wait a minute and scan again.', { exact: true })).toBeVisible();
  await expect(page.getByText(UNEXPECTED, { exact: true })).toHaveCount(0);
  await expect(page.getByText('No vouchers right now.')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('scan-rate-limited.png'), fullPage: true });
  expect(sent).toHaveLength(0);
});

test('an outcome a scanned voucher QR does not expect says so on the member page, and is reported', async ({ page, request }) => {
  const sent = reportsOf(page);
  const taken = reportTaken(page);
  await scanVoucherQr(page, request, { outcome: 'not allowed' });

  await expect(page.getByText(UNEXPECTED, { exact: true })).toBeVisible();
  const { report } = await theReport(page, sent, taken);
  expect(report).toMatchObject({ where: 'no words', message: 'not allowed', route: '/m/:groupId' });
});

test('a voucher QR scanned from a pass moved to another phone says nothing and is not reported: the sign-in that follows says so', async ({ page, request }, testInfo) => {
  const sent = reportsOf(page);
  await scanVoucherQr(page, request, { outcome: 'unauthenticated' });

  await expect(page.getByTestId('member-qr')).toBeVisible();
  await expect(page.getByText(UNEXPECTED, { exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('scan-moved-pass.png'), fullPage: true });
  expect(sent).toHaveLength(0);
});

test('an answer that breaks the voucher scan while it is handled says so on the member page, and the error is reported', async ({ page, request }, testInfo) => {
  const sent = reportsOf(page);
  const taken = reportTaken(page);
  // An envelope whose result is null: reading its outcome throws inside the handler.
  await scanVoucherQr(page, request, null as unknown as object);

  await expect(page.getByText(UNEXPECTED, { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('scan-handler-error.png'), fullPage: true });
  const { report } = await theReport(page, sent, taken);
  expect(report).toMatchObject({ where: 'handler', name: 'TypeError', route: '/m/:groupId' });
});

test('a refusal that does not look like a kind is reported as (other), so no value rides in it', async ({ page, request }) => {
  const sent = reportsOf(page);
  const { typed, code } = await toCodePage(page, request);
  await answering(page, 'verify-sign-up-code', { outcome: 'refused', refusal: `Aina ${typed}` });
  const taken = reportTaken(page);
  await page.getByLabel(CODE).fill(code);

  await expect(page.getByText(UNEXPECTED, { exact: true })).toBeVisible();
  const { report, body } = await theReport(page, sent, taken);
  expect(report).toMatchObject({ where: 'no words', message: 'refused: (other)' });
  expect(body).not.toContain('Aina');
});
