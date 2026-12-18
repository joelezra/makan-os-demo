import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { E2E, freshPhone, journey, openFromMenu } from '@makan/command-center/e2e';
import { ORGANISATION } from '../domain/values.ts';

/**
 * A group's own host, as Kampong Mala's member.kampongmalamy.com will be:
 * our ops add it, and from then on the group's customer pages open there
 * with no group id, its printed cards carry it, a host no group holds and a
 * path naming another group are refused, and staff stay on the product's
 * host. `member.km.localhost` stands in for the client's domain: Chromium
 * resolves any *.localhost to this machine, as the client's DNS record will
 * point theirs at the load balancer.
 */
const { groupId, host, email } = E2E.hostGroup;
const onHost = (path: string) => `http://${host}:${String(E2E.port)}${path}`;

/** Joins on the page open on this phone, as a person does: phone, the code the emulator "sent" (read on the product's host, like the SMS), the details, Join. */
async function join(phone: Page, request: APIRequestContext): Promise<void> {
  const number = freshPhone();
  await phone.getByLabel('Phone number').fill(number.typed);
  await phone.getByRole('button', { name: 'Send code' }).click();
  await expect(phone.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  let code = '';
  await expect
    .poll(async () => {
      const sent = await request.get(`/__emulator/one-time-code/${encodeURIComponent(number.e164)}`, { maxRetries: 1 });
      code = sent.ok() ? ((await sent.json()) as { code: string }).code : '';
      return code;
    })
    .not.toBe('');
  await phone.getByLabel('6-digit code', { exact: true }).fill(code);
  await phone.getByLabel('Name', { exact: true }).fill('Aina');
  await phone.getByLabel('Female', { exact: true }).check();
  await phone.getByLabel('Day', { exact: true }).selectOption('3');
  await phone.getByLabel('Month', { exact: true }).selectOption('9');
  await phone.getByLabel('Year', { exact: true }).selectOption('1996');
  for (const channel of ['Offers on WhatsApp', 'Offers by SMS']) await phone.getByRole('group', { name: channel }).getByLabel('No', { exact: true }).check();
  await phone.getByRole('button', { name: 'Join' }).click();
}

test.beforeAll(async ({ request }) => {
  const added = await request.post(`/api/g/${groupId}/${ORGANISATION.feature}/${ORGANISATION.addHost}`, { data: { host }, headers: { authorization: `Ops ${E2E.opsToken}` } });
  expect(added.status()).toBe(200);
});

test("a customer opens the group's own host and joins with no group id in the address, landing on their member page there", journey('organisation.custom-host'), async ({ browser, request }) => {
  const phone = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  await phone.goto(onHost('/'));
  await expect(phone).toHaveURL(onHost('/join'));
  await join(phone, request);
  await expect(phone.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  expect(new URL(phone.url()).pathname).toBe('/m');
  expect(new URL(phone.url()).host).toBe(`${host}:${String(E2E.port)}`);
});

test('a customer who opened the join page before a deploy and joins after it lands on their member page, not a blank one', async ({ browser, request }) => {
  const phone = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  await phone.goto(onHost('/join'));
  // The deploy replaced the build the page was loaded from: its member page's file is gone, once, until the page loads the new build.
  let gone = false;
  await phone.route(/\/assets\/member-[^/]+\.js$/, async (route) => {
    if (gone) return route.continue();
    gone = true;
    await route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
  });
  await join(phone, request);
  await expect(phone.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  expect(gone).toBe(true);
  expect(new URL(phone.url()).pathname).toBe('/m');
});

test("the group's own host refuses a host no group holds, another group's pages and data, and staff", journey('organisation.custom-host'), async ({ page, request }) => {
  expect((await request.get(onHost(`/join/${E2E.groupId}`))).status()).toBe(404);
  expect((await request.get(onHost(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/show/${ORGANISATION.brands}`))).status()).toBe(404);
  expect((await request.get(`http://unmapped.km.localhost:${String(E2E.port)}/join`)).status()).toBe(404);
  expect((await request.post(onHost('/api/auth/sign-in'), { data: { email, password: E2E.staff.password } })).status()).toBe(404);
  expect((await request.get(onHost(`/join/${groupId}`))).status()).toBe(200);
  await page.goto(onHost('/sign-in'));
  await expect(page.getByText('This page does not exist.')).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveCount(0);
});

test("the group's printed cards carry its own host: the printer's file and the QR sheet's 5 codes, and a phone that scans one joins there", journey('organisation.custom-host'), async ({ page, browser, request }) => {
  const name = `Host cards ${randomUUID().slice(0, 6)}`;
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await openFromMenu(page, 'Campaigns');
  await page.getByRole('button', { name: 'New campaign' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('radio', { name: 'Printed cards' }).check();
  const reward = page.getByTestId('reward').first();
  await reward.getByRole('radio', { name: 'Free grams' }).check();
  await reward.getByRole('textbox', { name: 'Grams given free' }).fill('100');
  await reward.getByRole('textbox', { name: 'Cards' }).fill('5');
  await reward.getByRole('textbox', { name: /^Label/ }).fill('Mala');
  await page.getByRole('textbox', { name: /^Starts with/ }).fill('km-host-');
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the cards' }).click();

  const run = page.getByTestId('print-run');
  await expect(run.getByRole('heading', { name: 'KM-HOST-0001 to KM-HOST-0005' })).toBeVisible();
  // The cards open the group's own host, not the staff page's localhost; over http in this test it still is not public.
  await expect(run.getByRole('status').filter({ hasText: `The cards' QR codes would open ${host}:${String(E2E.port)}` })).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), run.getByRole('button', { name: 'Download for the printer' }).click()]);
  const lines = (await readFile(await file.path(), 'utf8')).trim().split('\n');
  expect(lines).toHaveLength(6);
  const link = lines[1]?.split(',')[2] ?? '';
  expect(link.startsWith(onHost('/join?'))).toBe(true);
  expect(link).not.toContain(groupId);

  await run.getByRole('button', { name: 'Print QR sheet' }).click();
  await expect(page.getByTestId('card-sheet').getByTestId('card-qr')).toHaveCount(5);

  const phone = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  await phone.goto(link);
  await join(phone, request);
  await expect(phone.getByTestId('voucher').filter({ hasText: name })).toContainText('100');
  expect(new URL(phone.url()).pathname).toBe('/m');
});
