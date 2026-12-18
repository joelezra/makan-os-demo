import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, journey } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { CODE, anEventQr, awaitCodeSent, fillProfile, openMembers, signIn } from './helpers.ts';

/**
 * The CRM demo of 19 October as journeys: a phone signs up on the public
 * page and appears in the command center with its voucher. The one-time
 * code is what the emulator adapter's test route says it sent, where a
 * person would wait for their SMS. Everything else is the page as a
 * customer and staff use it.
 */
const joinUrl = href(routes.join, { groupId: E2E.groupId }, { s: 'poster-a' });

async function askForCode(page: Page, typed: string): Promise<void> {
  await page.goto(joinUrl);
  await page.getByLabel('Phone number').fill(typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
}

async function expectNoSideways(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0);
}

// Not tagged crm.consent-per-channel: no screen withdraws one channel's consent (a staff command with no page), so a customer cannot see that promise kept.
test("a phone signs up on the public page through an event QR: phone, code, details with consent per channel, and the campaign's voucher", journey('crm.sign-up-with-voucher'), async ({ page, request }) => {
  const source = await anEventQr(page, 'Opening week at TRX');
  const phone = freshPhone();
  await page.goto(href(routes.join, { groupId: E2E.groupId }, { s: source }));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Become a KM Member! 🔥');
  await expect(page).toHaveTitle(/^Join (as a member|.+ members)$/);
  await expect(page.getByLabel('Phone number')).toHaveAttribute('inputmode', 'tel');
  await expectNoSideways(page);

  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText('Enter a mobile number, like 012-345 6789.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Country: Malaysia +60' })).toBeVisible();
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();

  // The code page holds the code and nothing else: no details, no notice yet.
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  await expect(page.getByText(`We sent a 6-digit code by SMS to ${phone.typed}.`)).toBeVisible();
  await expect(page.getByLabel(CODE)).toBeFocused();
  await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
  await expectNoSideways(page);

  const sent = await awaitCodeSent(request, phone.e164);
  await page.getByLabel(CODE).fill(sent.code);

  await expect(page.getByRole('heading', { name: 'Almost there' })).toBeVisible();
  await expect(page.getByText(`Your number ${phone.typed} is checked. Tell us about you to join.`)).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
  await expect(page.getByLabel(CODE)).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Privacy notice' }), 'a customer is shown no draft line or notice version').not.toContainText(/draft|not final/i);
  // Every field must be answered, and none says required or optional; each marketing channel is a yes or no with neither picked.
  for (const channel of ['Offers on WhatsApp', 'Offers by SMS']) {
    for (const answer of ['Yes', 'No']) await expect(page.getByRole('group', { name: channel }).getByLabel(answer, { exact: true })).not.toBeChecked();
  }
  await expect(page.getByText(/required|optional/i)).toHaveCount(0);
  await expect(page.getByLabel(/email/i)).toHaveCount(0);
  await expectNoSideways(page);

  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByText('Enter your name.')).toBeVisible();
  await expect(page.getByText('Choose the day, month and year you were born.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Background' }), 'sign-up asks no race').toHaveCount(0);
  for (const race of ['Malay', 'Chinese', 'Indian', 'Others']) await expect(page.getByLabel(race, { exact: true })).toHaveCount(0);
  for (const channel of ['Offers on WhatsApp', 'Offers by SMS']) await expect(page.getByRole('group', { name: channel }).getByText('Choose yes or no.')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('details-unanswered.png'), fullPage: true });
  await expect(page.getByLabel('Prefer not to say')).toHaveCount(0);
  await fillProfile(page, 'Aina', { whatsapp: 'Yes' });
  await page.getByLabel('Day', { exact: true }).selectOption('29');
  await page.getByLabel('Month', { exact: true }).selectOption('2');
  await page.getByLabel('Year', { exact: true }).selectOption('2001');
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByText('That month does not have that day.')).toBeVisible();
  await page.getByLabel('Year', { exact: true }).selectOption('1996');
  await expect(page.getByText('Choose yes or no.')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('details-answered.png'), fullPage: true });
  await page.getByRole('button', { name: 'Join' }).click();

  await expect(page.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  await expect(page.getByTestId('voucher')).toContainText('RM5');
  await expect(page.getByTestId('voucher')).toContainText('Opening week at TRX');
  await expect(page.getByTestId('member-qr')).toBeVisible();
  // The member page reads the member's own name with their pass: the band's heading is it.
  await expect(page.getByRole('heading', { level: 1, name: 'Aina' })).toBeVisible();
  await expectNoSideways(page);
});

test('an existing member on a new phone: step 1 looks exactly like a first sign-up; the right code signs them in from the code page, with no details asked and no second voucher', journey('crm.one-voucher-per-phone'), async ({ page, request }) => {
  const phone = freshPhone();
  await askForCode(page, phone.typed);
  const first = await awaitCodeSent(request, phone.e164);
  await page.getByLabel(CODE).fill(first.code);
  await fillProfile(page);
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByTestId('member-qr')).toBeVisible();

  await page.evaluate(() => {
    localStorage.clear();
  });
  await askForCode(page, phone.typed);
  await expect(page.getByText(`We sent a 6-digit code by SMS to ${phone.typed}.`)).toBeVisible();
  const second = await awaitCodeSent(request, phone.e164, first.key);
  await page.getByLabel(CODE).fill(second.code);
  await expect(page.getByRole('status').filter({ hasText: 'Welcome back' })).toBeVisible();
  await expect(page.getByTestId('member-qr')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Almost there' })).toHaveCount(0);
});

test('a wrong code stays on the code page and says how many tries are left; after the last one the number is locked for the day, with no new code offered, until a manager unlocks it from the Members page', async ({ page, browser, request }) => {
  const phone = freshPhone();
  await askForCode(page, phone.typed);
  const first = await awaitCodeSent(request, phone.e164);
  const wrong = '654321';

  await page.getByLabel(CODE).fill('12');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Enter the 6-digit code from the SMS.')).toBeVisible();

  for (const left of [4, 3, 2, 1]) {
    await page.getByLabel(CODE).fill(wrong);
    await expect(page.getByText(`That code is not right. ${String(left)} ${left === 1 ? 'try' : 'tries'} left.`)).toBeVisible();
    await expect(page.getByLabel(CODE)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel(CODE)).toHaveValue('');
    await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  }
  await page.getByLabel(CODE).fill(wrong);
  await expect(page.getByText('That code is not right.', { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('code-wrong.png') });
  await page.getByLabel(CODE).fill(first.code);
  const alert = page.getByRole('alert').filter({ hasText: 'Too many wrong codes for this number today. Please speak to a manager at the outlet to unlock it, or try again tomorrow.' });
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Send a new code/ })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('code-locked.png') });

  const manager = await browser.newPage();
  await signIn(manager);
  await openMembers(manager);
  await manager.getByRole('button', { name: 'Unlock a phone' }).click();
  const dialog = manager.getByRole('dialog', { name: 'Unlock a phone' });
  await dialog.getByLabel('Phone number').fill(phone.typed);
  await dialog.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(dialog.getByRole('status').filter({ hasText: 'is unlocked. They can ask for a new code now. Recorded under your name at' })).toBeVisible();
  await manager.screenshot({ path: test.info().outputPath('manager-unlocked.png') });
  await dialog.getByLabel('Phone number').fill(phone.typed);
  await dialog.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(dialog.getByRole('status').filter({ hasText: 'This number is not locked. It can ask for a code now.' })).toBeVisible();
  await manager.close();

  await askForCode(page, phone.typed);
  const after = await awaitCodeSent(request, phone.e164, first.key);
  await page.getByLabel(CODE).fill(after.code);
  await expect(page.getByRole('heading', { name: 'Almost there' })).toBeVisible();
});

test('the code page: six boxes for the SMS autofill, a digit per box as it is typed, backspace steps back, and a paste of the code fills every box and goes on', journey('crm.sign-up-code-page'), async ({ page, request }) => {
  const phone = freshPhone();
  await askForCode(page, phone.typed);
  const sent = await awaitCodeSent(request, phone.e164);
  const field = page.getByLabel(CODE);
  const boxes = page.locator('[data-code-box]');
  await expect(boxes).toHaveCount(6);
  await expect(field).toHaveAttribute('autocomplete', 'one-time-code');
  await expect(field).toHaveAttribute('inputmode', 'numeric');
  expect(parseFloat(await field.evaluate((input) => getComputedStyle(input).fontSize))).toBeGreaterThanOrEqual(16);
  await expect(page.getByRole('button', { name: /^Send a new code in \d+ s$/ })).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath('code-empty.png') });

  // Typed: each digit lands in the next box; backspace takes the last one back.
  await field.pressSequentially('1a2');
  await expect(boxes.nth(0)).toHaveText('1');
  await expect(boxes.nth(1)).toHaveText('2');
  await expect(boxes.nth(2)).toHaveText('');
  await field.press('Backspace');
  await expect(boxes.nth(1)).toHaveText('');
  await expect(field).toHaveValue('1');
  await field.press('Backspace');
  await expect(field).toHaveValue('');

  // Pasted, with the SMS's spaces: every box at once, and the code is checked with no press.
  await field.evaluate((input, code) => {
    const data = new DataTransfer();
    data.setData('text/plain', `${code.slice(0, 3)} ${code.slice(3)}`);
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, sent.code);
  await expect(page.getByRole('heading', { name: 'Almost there' })).toBeVisible();
  await fillProfile(page);
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
});

test('"Change number" on the code page goes back to the phone page, and a new number gets its own code', async ({ page, request }) => {
  const first = freshPhone();
  const second = freshPhone();
  await askForCode(page, first.typed);
  await awaitCodeSent(request, first.e164);
  await page.getByRole('button', { name: 'Change number' }).click();
  await expect(page.getByLabel('Phone number')).toHaveValue(first.typed);
  await page.getByLabel('Phone number').fill(second.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText(`We sent a 6-digit code by SMS to ${second.typed}.`)).toBeVisible();
  const sent = await awaitCodeSent(request, second.e164);
  await page.getByLabel(CODE).fill(sent.code);
  await expect(page.getByText(`Your number ${second.typed} is checked. Tell us about you to join.`)).toBeVisible();
});

test('after a code is sent the resend button is greyed and counts down 30 s, then works', async ({ page, request }, testInfo) => {
  await page.clock.install();
  const phone = freshPhone();
  await askForCode(page, phone.typed);
  await awaitCodeSent(request, phone.e164);

  const counting = page.getByRole('button', { name: /^Send a new code in \d+ s$/ });
  await expect(counting).toBeDisabled();
  await expect(counting).toHaveText(/^Send a new code in (30|29) s$/);
  await page.screenshot({ path: testInfo.outputPath('resend-counting.png') });
  await page.clock.fastForward(10_000);
  await expect(counting).toHaveText(/^Send a new code in (20|19) s$/);
  await page.clock.fastForward(21_000);
  await expect(page.getByRole('button', { name: 'Send a new code', exact: true })).toBeEnabled();
  await expectNoSideways(page);
});

test("a resend the cloud refuses greys the button for the cloud's real wait", async ({ page, request }, testInfo) => {
  // The page's clock runs ahead of the cloud's, so its 30 s countdown ends while the cloud still holds the wait.
  await page.clock.install();
  const phone = freshPhone();
  await askForCode(page, phone.typed);
  await awaitCodeSent(request, phone.e164);
  await page.clock.fastForward(31_000);

  const resend = page.getByRole('button', { name: 'Send a new code', exact: true });
  await expect(resend).toBeEnabled();
  const answered = page.waitForResponse((response) => response.url().endsWith('/crm/start-sign-up'));
  await resend.click();
  const { result } = (await (await answered).json()) as { result: { refusal?: string; detail?: { retryAfterSeconds?: number } } };
  expect(result.refusal).toBe('resend too soon');
  const counting = page.getByRole('button', { name: /^Send a new code in \d+ s$/ });
  await expect(counting).toBeDisabled();
  await expect(counting).toHaveText(`Send a new code in ${String(Math.ceil(result.detail?.retryAfterSeconds ?? 0))} s`);
  await expect(page.getByRole('alert').filter({ hasText: /^Send a new code in/ })).toHaveCount(0);
  await expectNoSideways(page);
  await page.screenshot({ path: testInfo.outputPath('resend-refused.png') });
});

test('a visitor from Singapore picks their country from the list, searching it, and types the national number: the code goes to +65', async ({ page, request }) => {
  const digits = String(Math.floor(Math.random() * 10_000_000)).padStart(7, '0').slice(0, 7);
  const national = `9${digits.slice(0, 3)} ${digits.slice(3, 7)}`;
  await page.goto(joinUrl);
  await page.getByRole('button', { name: 'Country: Malaysia +60' }).click();
  await expect(page.getByRole('option').first()).toContainText('Malaysia');
  await page.getByRole('searchbox', { name: 'Search countries' }).fill('sing');
  await page.getByRole('option', { name: /Singapore/ }).click();
  await expect(page.getByRole('button', { name: 'Country: Singapore +65' })).toBeVisible();
  await page.getByLabel('Phone number').fill(national);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  await expect(page.getByLabel(CODE)).toBeVisible();
  await expect(page.getByText(`We sent a 6-digit code by SMS to +65 ${national}.`)).toBeVisible();
  await awaitCodeSent(request, `+659${digits}`);
});

test('a link to a group no one opened says the link is not valid, and offers no form a retry could never get through', async ({ page }) => {
  await page.goto(href(routes.join, { groupId: '0192a1b2-0000-7000-8000-0000000000ee' }, { s: 'poster-a' }));
  await expect(page.getByRole('heading', { name: 'This link is not valid' })).toBeVisible();
  await expect(page.getByText('Ask the outlet for a new one.')).toBeVisible();
  await expect(page.getByLabel('Phone number')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send code' })).toHaveCount(0);
  await expect(page).toHaveTitle('This link is not valid');
  await page.screenshot({ path: test.info().outputPath('link-not-valid.png') });
  await expectNoSideways(page);
});

test('a restart of the cloud while a phone signs up: the page says it is reconnecting, sends each command again under its command id, and the phone joins', async ({ page, request }) => {
  const phone = freshPhone();
  // Sending the code: the first attempt meets a gateway error, as while the cloud restarts.
  const starts: string[] = [];
  await page.route('**/crm/start-sign-up', async (route) => {
    starts.push(route.request().headers()['command-id'] ?? '');
    if (starts.length === 1) await route.fulfill({ status: 503, body: 'Service Unavailable' });
    else await route.continue();
  });
  await askForCode(page, phone.typed);
  expect(starts).toHaveLength(2);
  expect(new Set(starts).size).toBe(1);

  const sent = await awaitCodeSent(request, phone.e164);
  await page.getByLabel(CODE).fill(sent.code);
  await fillProfile(page);
  // Joining: two gateway errors, then the join lands but its answer is lost on the way back. The runtime answers the
  // fourth attempt, under the same command id, from its outcome log (packages/cloud/tests/runtime.test.ts proves it is not a second join).
  const joins: string[] = [];
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/crm/join', async (route) => {
    joins.push(route.request().headers()['command-id'] ?? '');
    if (joins.length <= 2) {
      if (joins.length === 2) await held;
      await route.fulfill({ status: 503, body: 'Service Unavailable' });
    } else if (joins.length === 3) {
      await route.fetch();
      await route.abort('connectionreset');
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Join' }).click();
  const reconnecting = page.getByTestId('reconnecting');
  await expect(reconnecting).toHaveText('Reconnecting…');
  await expect(page.getByText(/^Could not connect/)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('reconnecting.png') });
  release();
  await expect(page.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible({ timeout: 20_000 });
  await expect(reconnecting).toHaveCount(0);
  expect(joins).toHaveLength(4);
  expect(new Set(joins).size).toBe(1);
});
