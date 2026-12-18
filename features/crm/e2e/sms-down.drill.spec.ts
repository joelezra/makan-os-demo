import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { CODE, awaitCodeSent, openMembers, signIn } from './helpers.ts';

/**
 * The SMS gateway down while a customer waits for their code. Arming the
 * one-time code emulator changes every send of the run, so these run in
 * project drills, one at a time, after every other journey of the server.
 */
const armCodes = async (request: APIRequestContext, scenario: 'gateway-down' | 'delivered') => {
  const response = await request.post('/__emulator/one-time-code/arm', { data: { scenario } });
  expect(response.ok()).toBe(true);
};

test.afterEach(async ({ request }) => {
  await armCodes(request, 'delivered');
});

test('a code the gateway could not send says so under the field and lets the customer ask again at once; the new code counts down again', async ({ page, request }, testInfo) => {
  const phone = freshPhone();
  await armCodes(request, 'gateway-down');
  await page.goto(href(routes.join, { groupId: E2E.groupId }, { s: 'poster-a' }));
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();

  await expect(page.getByText("We could not send the code. Please try again.")).toBeVisible({ timeout: 5_000 });
  const resend = page.getByRole('button', { name: 'Send a new code', exact: true });
  await expect(resend).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('join-send-failed.png') });

  await armCodes(request, 'delivered');
  await resend.click();
  await expect(page.getByRole('button', { name: /^Send a new code in \d+ s$/ })).toBeDisabled();
  await expect(page.getByText("We could not send the code. Please try again.")).toHaveCount(0);
  await awaitCodeSent(request, phone.e164);
  await expect(page.getByLabel(CODE)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('join-resent.png') });
});

test('a new code that could not be sent either says only that it could not be sent, not that a new code was sent', async ({ page, request }, testInfo) => {
  const phone = freshPhone();
  await armCodes(request, 'gateway-down');
  await page.goto(href(routes.join, { groupId: E2E.groupId }, { s: 'poster-a' }));
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  const failed = page.getByText("We could not send the code. Please try again.");
  await expect(failed).toBeVisible({ timeout: 5_000 });

  await page.getByRole('button', { name: 'Send a new code', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Send a new code in \d+ s$/ })).toBeDisabled();
  await expect(failed).toBeVisible({ timeout: 5_000 });
  await expect(page.getByRole('button', { name: 'Send a new code', exact: true })).toBeEnabled();
  await expect(page.getByText('A new code has been sent. The previous code is no longer valid.')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('join-resend-failed.png') });
});

test('signing in on the member page: a code the gateway could not send says so and the button works at once', async ({ page, request }, testInfo) => {
  const phone = freshPhone();
  await armCodes(request, 'gateway-down');
  await page.goto(href(routes.member, { groupId: E2E.groupId }));
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();

  await expect(page.getByText("We could not send the code. Please try again.")).toBeVisible({ timeout: 5_000 });
  await expect(page.getByRole('button', { name: 'Send a new code', exact: true })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('member-send-failed.png') });
});

test('a manager opens the day\'s undelivered codes from the members page warning: the masked phone, when, why in plain words, the source, and that the customer later got a code', async ({ page, browser, request }, testInfo) => {
  const phone = freshPhone();
  await armCodes(request, 'gateway-down');
  const customer = await (await browser.newContext()).newPage();
  // A source of its own picks the row: two random phones of one run can share the last three digits the masked phone shows.
  const source = `poster-${randomUUID().slice(0, 6)}`;
  await customer.goto(href(routes.join, { groupId: E2E.groupId }, { s: source }));
  await customer.getByLabel('Phone number').fill(phone.typed);
  await customer.getByRole('button', { name: 'Send code' }).click();
  await expect(customer.getByText("We could not send the code. Please try again.")).toBeVisible({ timeout: 5_000 });

  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await openMembers(page);
  await page.getByRole('button', { name: 'See which sign-ups' }).click();
  const dialog = page.getByRole('dialog', { name: 'Codes not delivered today' });
  const row = dialog.getByRole('row').filter({ hasText: source });
  await expect(row).toContainText(`+6012****${phone.last3}`);
  await expect(row).toContainText('SMS service down');
  await expect(row).toContainText('No code since');
  // The dialog pops in from transparent: let it settle, then it is a solid surface over an even scrim, or the rows are hard to read.
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
  const look = await dialog.evaluate((element) => {
    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    const box = overlay?.getBoundingClientRect();
    return {
      opacity: getComputedStyle(element).opacity,
      background: getComputedStyle(element).backgroundColor,
      scrim: overlay === null ? null : { opacity: getComputedStyle(overlay).opacity, width: box?.width, height: box?.height },
      viewport: { width: innerWidth, height: innerHeight },
    };
  });
  expect(look.opacity).toBe('1');
  expect(look.background).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
  expect(look.scrim).toEqual({ opacity: '1', ...look.viewport });
  await page.screenshot({ path: testInfo.outputPath('undelivered-list.png') });

  await armCodes(request, 'delivered');
  await customer.getByRole('button', { name: 'Send a new code', exact: true }).click();
  await awaitCodeSent(request, phone.e164);
  await expect(row).toContainText('Got a code later', { timeout: 10_000 });
  await expect(row).toContainText('SMS service down');
  await page.screenshot({ path: testInfo.outputPath('undelivered-list-later.png') });

  const digits = phone.e164.slice(3);
  expect(await page.content()).not.toContain(digits);
});

test('on a bad day the undelivered codes dialog shows the latest 50 and says how many more, reading a phone for those 50 only', async ({ page, request }, testInfo) => {
  await armCodes(request, 'gateway-down');
  // A source of its own, so a retry on the same server counts only its own 55.
  const source = `flood-${randomUUID().slice(0, 6)}`;
  for (let i = 0; i < 55; i += 1) {
    const response = await request.post(`/api/g/${E2E.groupId}/crm/start-sign-up`, { data: { phone: freshPhone().e164, source } });
    expect(response.ok()).toBe(true);
  }

  await signIn(page);
  await openMembers(page);
  const failedToday = async () => {
    const rows = ((await (await page.request.get(`/api/g/${E2E.groupId}/crm/show/sign-ups?limit=500`)).json()) as { result: { rows: { source: string; lastFailure: unknown }[] } }).result.rows;
    return rows.filter((row) => row.source === source && row.lastFailure !== null).length;
  };
  await expect.poll(failedToday, { timeout: 15_000 }).toBe(55);

  const phoneReads: string[] = [];
  page.on('request', (sent) => {
    if (sent.url().includes('/crm/show/sign-ups?') && sent.url().includes('challengeId=')) phoneReads.push(sent.url());
  });
  await page.reload();
  await page.getByRole('button', { name: 'See which sign-ups' }).click();
  const dialog = page.getByRole('dialog', { name: 'Codes not delivered today' });
  await expect(dialog.getByTestId('undelivered-code')).toHaveCount(50);
  await expect(dialog.getByText(/^and \d+ more$/)).toBeVisible();
  await expect(dialog.getByTestId('undelivered-code').filter({ hasText: /\+6012\*{4}\d{3}/ })).toHaveCount(50);
  expect(phoneReads).toHaveLength(50);
  await dialog.getByText(/^and \d+ more$/).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('undelivered-more.png') });
});
