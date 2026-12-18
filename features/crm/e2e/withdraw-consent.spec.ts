import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { joinThrough, maskedOn, openMembers, signIn } from './helpers.ts';

/**
 * A customer at the counter asks the owner to stop one channel's offers: on
 * Members, the member's details hold a Withdraw button for each channel they
 * said yes to; it asks first, in plain words, then `withdraw consent` stops
 * that channel only, and the member's row shows it withdrawn with the date.
 */

const today = new Date().toLocaleDateString('en-MY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' });

/** The owner opens Members and the details of the member with this number. */
async function openDetails(page: Page, number: string) {
  await signIn(page);
  await openMembers(page);
  await page.getByRole('searchbox', { name: 'Search' }).fill(number);
  const row = page.getByRole('row').filter({ hasText: 'Aina' });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: 'Open Aina' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Offers by SMS', { exact: true })).toBeVisible();
  return { row, sheet };
}

/** The outcomes of `withdraw consent` the cloud recorded for this member: accepted, or refused for this reason. */
async function withdrawals(page: Page, memberId: string, outcome: 'accepted' | 'not opted in'): Promise<readonly unknown[]> {
  const query = outcome === 'accepted' ? 'outcome=accepted' : `outcome=refused&refusal=${encodeURIComponent(outcome)}`;
  const outcomes = (await (await page.request.get(`/api/g/${E2E.groupId}/outcomes?kind=withdraw-consent&${query}&limit=200`)).json()) as { result: { rows: readonly object[] } };
  return outcomes.result.rows.filter((row) => JSON.stringify(row).includes(memberId));
}

// Untagged: crm.consent-per-channel is the customer withdrawing on their own page (task 387 part 2); this is the owner at the counter.
test('the owner withdraws one channel of a member\'s offers after a plain-words confirm; the other channel stays, the row shows the channel withdrawn with the date, and a second withdraw is refused in plain words', async ({ page, browser, request, isMobile }) => {
  const phone = freshPhone();
  await joinThrough(page, request, { s: 'poster-a' }, phone.typed, phone.e164, undefined, { whatsapp: 'Yes', sms: 'Yes' });
  const number = (await page.getByTestId('member-number').textContent()) ?? '';
  expect(number).toMatch(/^\d{6,7}$/);

  const sent: { memberId: string; channel: string }[] = [];
  page.on('request', (asked) => {
    if (asked.url().endsWith('/crm/withdraw-consent')) sent.push(asked.postDataJSON() as { memberId: string; channel: string });
  });
  const { row, sheet } = await openDetails(page, number);
  // The phone stays masked, as the page shows it to anyone who has not asked to see it.
  await expect(sheet.getByText(maskedOn(isMobile, phone.last3), { exact: true })).toBeVisible();

  // Both channels said yes, so each has its own Withdraw.
  const whatsappWithdraw = sheet.getByRole('button', { name: 'Withdraw offers by WhatsApp' });
  const smsWithdraw = sheet.getByRole('button', { name: 'Withdraw offers by SMS' });
  await expect(sheet.getByRole('button', { name: /^Withdraw offers by / })).toHaveCount(2);
  await expect(whatsappWithdraw).toBeVisible();
  await expect(smsWithdraw).toBeVisible();

  // It asks first, in plain words: what stops, and that it cannot be turned on again. Keep changes nothing.
  await smsWithdraw.click();
  const confirm = sheet.getByRole('group', { name: /^Stop offers by SMS to Aina\?/ });
  await expect(confirm).toContainText('No more offers will go to Aina by SMS. This cannot be undone: offers by SMS cannot be turned on again for this member.');
  await confirm.getByRole('button', { name: 'Keep' }).click();
  await expect(confirm).toBeHidden();
  expect(sent).toEqual([]);

  // A second page holds the same details open and asks too, before the first page withdraws.
  const stale = await (await browser.newContext()).newPage();
  const second = await openDetails(stale, number);
  await second.sheet.getByRole('button', { name: 'Withdraw offers by SMS' }).click();
  await expect(second.sheet.getByRole('button', { name: 'Stop offers by SMS' })).toBeVisible();

  await smsWithdraw.click();
  await sheet.getByRole('button', { name: 'Stop offers by SMS' }).click();
  await expect(sheet.getByText(`Withdrawn on ${today}`, { exact: true })).toBeVisible();
  await expect(smsWithdraw).toBeHidden();
  await expect(whatsappWithdraw).toBeVisible();
  expect(sent).toHaveLength(1);
  const memberId = sent[0]?.memberId ?? '';
  expect(sent[0]).toEqual({ memberId, channel: 'sms' });
  expect(await withdrawals(page, memberId, 'accepted')).toHaveLength(1);
  if (!isMobile) {
    // The table's SMS column says No and when it was withdrawn (this year's date leaves the year out); WhatsApp still says Yes.
    await page.keyboard.press('Escape');
    await expect(row.getByText(/^Withdrawn on /)).toHaveText(`Withdrawn on ${new Date().toLocaleDateString('en-MY', { day: 'numeric', month: 'short', timeZone: 'Asia/Kuala_Lumpur' })}`);
    await expect(row.getByText('Yes', { exact: true })).toHaveCount(1);
  }

  // The second page's ask is now out of date: the cloud refuses it, and the page says so in plain words and shows the channel withdrawn.
  await second.sheet.getByRole('button', { name: 'Stop offers by SMS' }).click();
  await expect(second.sheet.getByText('Offers by SMS were already stopped for this member.', { exact: true })).toBeVisible();
  await expect(second.sheet.getByText(`Withdrawn on ${today}`, { exact: true })).toBeVisible();
  expect(await withdrawals(page, memberId, 'accepted')).toHaveLength(1);
  expect(await withdrawals(page, memberId, 'not opted in')).toHaveLength(1);
  await stale.context().close();
});

async function memberWithDetails(page: Page, request: Parameters<typeof joinThrough>[1]) {
  const phone = freshPhone();
  await joinThrough(page, request, { s: 'poster-a' }, phone.typed, phone.e164, undefined, { whatsapp: 'Yes', sms: 'Yes' });
  const number = (await page.getByTestId('member-number').textContent()) ?? '';
  const shown = await openDetails(page, number);
  return { phone, memberId: await memberIdOf(page, phone.e164), ...shown };
}

async function memberIdOf(page: Page, e164: string): Promise<string> {
  const found = (await (await page.request.get(`/api/g/${E2E.groupId}/crm/show/members?phone=${encodeURIComponent(e164)}`)).json()) as { result: { rows: readonly { memberId: string }[] } };
  return found.result.rows[0]?.memberId ?? '';
}

function uuidV7(): string {
  const hex = randomUUID().replaceAll('-', '');
  const ms = Date.now().toString(16).padStart(12, '0');
  return `${ms.slice(0, 8)}-${ms.slice(8, 12)}-7${hex.slice(13, 16)}-${((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

test('focus moves into the confirm when it opens, back to its Withdraw on Keep or Escape; both buttons wait while it sends, one send for two taps, and the result is said where focus lands', async ({ page, request }) => {
  const { sheet } = await memberWithDetails(page, request);
  const smsWithdraw = sheet.getByRole('button', { name: 'Withdraw offers by SMS' });

  await smsWithdraw.click();
  const confirm = sheet.getByRole('group', { name: /^Stop offers by SMS to Aina\?/ });
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(confirm.getByRole('button', { name: 'Stop offers by SMS' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Keep' }).click();
  await expect(confirm).toBeHidden();
  await expect(smsWithdraw).toBeFocused();

  await smsWithdraw.click();
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(smsWithdraw).toBeFocused();

  const sent: string[] = [];
  let releaseAnswer: () => void = () => undefined;
  const answerHeldUntilBothWait = new Promise<void>((resolve) => {
    releaseAnswer = resolve;
  });
  await page.route('**/crm/withdraw-consent', async (route) => {
    sent.push(route.request().headers()['command-id'] ?? '');
    await answerHeldUntilBothWait;
    await route.continue();
  });
  await smsWithdraw.click();
  await confirm.getByRole('button', { name: 'Stop offers by SMS' }).click();
  const stopping = confirm.getByRole('button', { name: 'Stopping' });
  await expect(stopping).toBeDisabled();
  await expect(confirm.getByRole('button', { name: 'Keep' })).toBeDisabled();
  await expect(stopping).toBeFocused();
  await page.keyboard.press('Enter');
  await stopping.click({ force: true });
  await expect(stopping).toBeFocused();
  releaseAnswer();
  const said = sheet.getByRole('group', { name: 'Offers by SMS are stopped for Aina.' });
  await expect(said).toBeVisible();
  await expect(said).toBeFocused();
  await expect(smsWithdraw).toBeHidden();
  expect(sent).toHaveLength(1);
});

test('by keyboard, the question and the line said after it show a focus ring where focus lands', async ({ page, request }) => {
  const { sheet } = await memberWithDetails(page, request);
  const outline = (at: Locator) => at.evaluate((element) => getComputedStyle(element).outlineStyle);
  await sheet.getByRole('button', { name: 'Withdraw offers by SMS' }).focus();
  await page.keyboard.press('Enter');
  const confirm = sheet.getByRole('group', { name: /^Stop offers by SMS to Aina\?/ });
  await expect(confirm).toBeFocused();
  expect(await outline(confirm)).toBe('solid');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  const said = sheet.getByRole('group', { name: 'Offers by SMS are stopped for Aina.' });
  await expect(said).toBeFocused();
  expect(await outline(said)).toBe('solid');
});

test('an outlet manager finds a member who said yes and sees no Withdraw on their consent', async ({ page, request }) => {
  const phone = freshPhone();
  await joinThrough(page, request, { s: 'poster-a' }, phone.typed, phone.e164, undefined, { whatsapp: 'Yes', sms: 'Yes' });
  await signIn(page, E2E.outletManager.password, E2E.outletManager.email);
  await openMembers(page);
  const find = page.getByRole('region', { name: 'Find a member' });
  await find.getByRole('textbox', { name: 'Phone number' }).fill(phone.typed);
  await find.getByRole('button', { name: 'Find' }).click();
  await expect(page.getByTestId('found-member')).toContainText(phone.last3);
  await expect(page.getByRole('button', { name: /^Withdraw offers by / })).toHaveCount(0);
});

test('a withdraw the cloud does not allow says only an owner or an operations manager stops offers, and closes the confirm', async ({ page, request }) => {
  const { sheet } = await memberWithDetails(page, request);
  await page.route('**/crm/withdraw-consent', (route) => route.fulfill({ status: 403, json: { result: { outcome: 'not allowed' } } }));
  await sheet.getByRole('button', { name: 'Withdraw offers by SMS' }).click();
  await sheet.getByRole('button', { name: 'Stop offers by SMS' }).click();
  await expect(sheet.getByText("Only an owner or an operations manager can stop a member's offers.", { exact: true })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Stop offers by SMS' })).toBeHidden();
});

test('a member erased while the confirm is open: Stop says they were erased, in plain words', async ({ page, request }) => {
  const { sheet, memberId } = await memberWithDetails(page, request);
  await sheet.getByRole('button', { name: 'Withdraw offers by SMS' }).click();
  const erased = await page.request.post(`/api/g/${E2E.groupId}/crm/erase-member`, { data: { memberId }, headers: { 'command-id': uuidV7() } });
  expect(erased.status()).toBe(200);
  await sheet.getByRole('button', { name: 'Stop offers by SMS' }).click();
  await expect(page.getByText('This member was erased, so no offers go to them.', { exact: true })).toBeVisible();
});

test('a withdraw for a member the cloud does not know says so and closes the confirm, never "Try again"', async ({ page, request }) => {
  const { sheet } = await memberWithDetails(page, request);
  await page.route('**/crm/withdraw-consent', (route) => route.continue({ postData: JSON.stringify({ ...(route.request().postDataJSON() as object), memberId: uuidV7() }) }));
  await sheet.getByRole('button', { name: 'Withdraw offers by SMS' }).click();
  await sheet.getByRole('button', { name: 'Stop offers by SMS' }).click();
  await expect(sheet.getByText('This member could not be found. Search for them again.', { exact: true })).toBeVisible();
  await expect(sheet.getByText('Could not stop the offers. Try again.', { exact: true })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Stop offers by SMS' })).toBeHidden();
});

test('a refusal the page cannot place keeps the confirm open: focus goes to its Stop, which tries again, and the failure is an alert', async ({ page, request }) => {
  const { sheet } = await memberWithDetails(page, request);
  const sent: string[] = [];
  await page.route('**/crm/withdraw-consent', (route) => {
    sent.push(route.request().headers()['command-id'] ?? '');
    return route.fulfill({ json: { result: { outcome: 'refused', refusal: 'withdrawals paused' } } });
  });
  await sheet.getByRole('button', { name: 'Withdraw offers by SMS' }).click();
  const confirm = sheet.getByRole('group', { name: /^Stop offers by SMS to Aina\?/ });
  await confirm.getByRole('button', { name: 'Stop offers by SMS' }).click();
  await expect(confirm.getByRole('alert')).toHaveText('Could not stop the offers. Try again.');
  await expect(confirm.getByRole('button', { name: 'Stop offers by SMS' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => sent.length).toBe(2);
  await expect(confirm.getByRole('button', { name: 'Stop offers by SMS' })).toBeFocused();
});
