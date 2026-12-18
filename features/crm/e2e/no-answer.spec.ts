import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, untilGivenUp } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { signIn } from './helpers.ts';

/**
 * A call the cloud does not answer (kit/api.ts) has one of two causes, and
 * the page says which: no connection, which the person can fix, or a fault
 * on our side (a 5xx), which they cannot. While the call is tried again the
 * kit's line over the page says so, and after 8 s says more. A 5xx never
 * tells anyone to check their connection.
 */
const joinUrl = href(routes.join, { groupId: E2E.groupId }, { s: 'poster-a' });
const START = '**/api/g/*/crm/start-sign-up';
const OUR_SIDE = 'Something went wrong on our side. Please try again in a minute.';
const NO_CONNECTION = 'Could not connect. Check your connection and try again.';

async function askForCode(page: Page): Promise<void> {
  await page.getByLabel('Phone number').fill(freshPhone().typed);
  await page.getByRole('button', { name: 'Send code' }).click();
}

/** Runs the page's clock until the call gives up (RETRY_FOR_MS) and the page says `words`. */
async function untilSaid(page: Page, words: string): Promise<void> {
  await untilGivenUp(page, page.getByText(words, { exact: true }));
}

test('a 500 while a phone signs up: the page keeps trying, says it is taking longer, then says the fault is on our side', async ({ page }, testInfo) => {
  await page.clock.install();
  await page.goto(joinUrl);
  await page.route(START, (route) => route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' }));
  await askForCode(page);

  const line = page.getByTestId('reconnecting');
  await expect(line).toHaveText('Reconnecting…');
  await page.clock.runFor(9_000);
  await expect(line).toHaveText('Still trying. This is taking longer than usual.');
  await page.screenshot({ path: testInfo.outputPath('still-trying-our-side.png') });

  await untilSaid(page, OUR_SIDE);
  await expect(line).toHaveCount(0);
  await expect(page.getByText(/connection|Wi-Fi/i)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send code' })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('our-side.png') });
});

test('no connection while a phone signs up: the page keeps trying, says to check Wi-Fi or mobile data, then says it could not connect', async ({ page }, testInfo) => {
  await page.clock.install();
  await page.goto(joinUrl);
  await page.route(START, (route) => route.abort('internetdisconnected'));
  await askForCode(page);

  const line = page.getByTestId('reconnecting');
  await expect(line).toHaveText('Reconnecting…');
  await page.clock.runFor(9_000);
  await expect(line).toHaveText('Still trying. Check your Wi-Fi or mobile data.');
  await page.screenshot({ path: testInfo.outputPath('still-trying-no-connection.png') });

  await untilSaid(page, NO_CONNECTION);
  await expect(line).toHaveCount(0);
  await expect(page.getByText(OUR_SIDE)).toHaveCount(0);
});

for (const [lang, stillTrying, ourSide] of [
  ['ms', 'Masih mencuba. Proses ini mengambil masa lebih lama daripada biasa.', 'Maaf, berlaku masalah di pihak kami. Sila cuba lagi dalam seminit.'],
  ['zh', '仍在尝试，所需时间比平时长。', '抱歉，系统出现问题。请一分钟后重试。'],
] as const) {
  test(`a 500 is said in the page's language: ${lang}`, async ({ page }) => {
    await page.clock.install();
    await page.goto(`${joinUrl}&lang=${lang}`);
    await page.route(START, (route) => route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' }));
    await page.getByRole('textbox').fill(freshPhone().typed);
    await page.getByRole('textbox').press('Enter');
    await expect(page.getByTestId('reconnecting')).toBeVisible();
    await page.clock.runFor(9_000);
    await expect(page.getByTestId('reconnecting')).toHaveText(stillTrying);
    await untilSaid(page, ourSide);
  });
}

test('a 500 on the members list: staff are told the fault is on our side, with Try again', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'a staff page: the desktop project');
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.clock.install();
  await page.route('**/api/g/*/crm/show/members*', (route) => route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' }));
  await page.goto(routes.members.path);
  await untilSaid(page, OUR_SIDE);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByText(/^Could not connect/)).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('members-our-side.png') });
});

test('on a phone, the waiting line over a staff page sits clear of the tab bar', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone-360', 'a staff page at phone width: the phone-360 project');
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.clock.install();
  await page.route('**/api/g/*/crm/show/members*', (route) => route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' }));
  await page.goto(routes.members.path);
  const line = page.getByTestId('reconnecting');
  await expect(line).toBeVisible();
  await page.clock.runFor(9_000);
  await expect(line).toHaveText('Still trying. This is taking longer than usual.');
  const tabBar = page.getByRole('navigation', { name: 'Menu' });
  await expect(tabBar).toBeVisible();
  const [a, b] = [await line.boundingBox(), await tabBar.boundingBox()];
  if (a === null || b === null) throw new Error('a box is not shown');
  expect(a.y + a.height, 'the line ends above the tab bar').toBeLessThanOrEqual(b.y);
  await page.screenshot({ path: testInfo.outputPath('members-still-trying-phone.png') });
});
