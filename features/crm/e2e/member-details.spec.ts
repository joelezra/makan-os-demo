import { randomInt } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { E2E, freshPhone, journey } from '@makan/command-center/e2e';
import { joinThrough, maskedOn, openMembers, signIn } from './helpers.ts';

/**
 * The Members page's personal columns: a manager sees each member's
 * gender and age (never a race: sign-up no longer asks it), revealed by the cloud and recorded as who saw whose; a
 * outlet manager gets the counter, no columns, and the cloud refuses their reveal.
 * On a phone the page is 390 px wide (the phone project is 360: both hold),
 * and nothing scrolls sideways but the table.
 */

/** On the phone project, the width of the phones the staff carry. */
async function at390(page: Page, isMobile: boolean): Promise<void> {
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
}

async function noSidewaysScroll(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test("a manager sees a member's gender and age, and no race, on the Members page and in their details, and the reveal is recorded with no value", journey('crm.member-details-reveal'), async ({ page, request, isMobile }) => {
  await at390(page, isMobile);
  const phone = freshPhone();
  await joinThrough(page, request, { s: 'poster-a' }, phone.typed, phone.e164);
  const memberNumber = page.getByTestId('member-number');
  await expect(memberNumber).toHaveText(/^\d{6,7}$/);
  const number = (await memberNumber.textContent()) ?? '';

  /** The ids each reveal the page sent asked for. */
  const reveals: (readonly string[])[] = [];
  page.on('request', (sent) => {
    if (sent.url().endsWith('/crm/reveal-member-details')) reveals.push((sent.postDataJSON() as { memberIds?: readonly string[] }).memberIds ?? []);
  });
  await signIn(page);
  await openMembers(page);
  // By the member number, through the search: the list shows a name only, and two random phones of one run can share the last three digits the masked phone shows.
  await page.getByRole('searchbox', { name: 'Search' }).fill(number);
  const row = page.getByRole('row').filter({ hasText: 'Aina' });
  await expect(row).toHaveCount(1);
  const age = String(new Date().getFullYear() - 1996);
  await expect(row.getByRole('cell').nth(1)).toContainText(maskedOn(isMobile, phone.last3));
  // A phone's row holds no gender or age: they are in her details, below.
  if (!isMobile) {
    await expect(row).toContainText('Female');
    await expect(row).toContainText(age);
  }
  await noSidewaysScroll(page);
  if (!isMobile) await expect(page.getByRole('columnheader', { name: 'Gender' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Race' })).toHaveCount(0);

  await row.getByRole('button').first().click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Gender', { exact: true }).locator('..')).toHaveText(/Female$/);
  await expect(sheet.getByText('Race', { exact: true })).toHaveCount(0);
  await expect(sheet.getByText('1996', { exact: true })).toBeVisible();
  await expect(sheet.getByText('September', { exact: true })).toBeVisible();

  // Each member is revealed once per page view: the re-read every 5 s asks only for members who joined since (other tests add some), never one already shown.
  expect(reveals.length).toBeGreaterThan(0);
  await page.waitForTimeout(6_000);
  const asked = reveals.flat();
  expect(asked.length).toBe(new Set(asked).size);

  const outcomes = (await (await page.request.get(`/api/g/${E2E.groupId}/outcomes?kind=reveal-member-details&limit=50`)).json()) as { result: { rows: readonly object[] } };
  expect(outcomes.result.rows.length).toBeGreaterThan(0);
  // Compare whole values, then look inside each string with its UUIDs cut out: a random member id can end in "1996".
  const stored = leavesOf(outcomes.result.rows);
  for (const value of ['malay', 'female', 1996, '1996']) expect(stored).not.toContainEqual(value);
  const text = stored.filter((value): value is string => typeof value === 'string').map((value) => value.replace(UUID, ''));
  for (const leak of [/\b(malay|female)\b/i, /(?<!\d)1996(?!\d)/]) expect(text.filter((value) => leak.test(value))).toEqual([]);
});

/** A box once it stops moving: the details sheet slides in from the right, so it must hold still for 300 ms. */
async function settledBox(target: Locator): Promise<{ x: number } | null> {
  await expect(target).toBeInViewport({ ratio: 1 });
  let last = await target.boundingBox();
  for (let tries = 0; tries < 20; tries += 1) {
    await target.page().waitForTimeout(300);
    const now = await target.boundingBox();
    if (now !== null && last !== null && Math.abs(now.x - last.x) < 0.5) return now;
    last = now;
  }
  throw new Error('the box never held still');
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Every primitive value in a JSON value. */
function leavesOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(leavesOf);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(leavesOf);
  return [value];
}

test('an outlet manager gets the counter with no gender or age, and the cloud refuses their reveal', async ({ page, request, isMobile }) => {
  await at390(page, isMobile);
  const phone = freshPhone();
  await joinThrough(page, request, { s: 'poster-a' }, phone.typed, phone.e164);
  await expect(page.getByTestId('member-qr')).toBeVisible();

  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.outletManager.email);
  await page.getByLabel('Password').fill(E2E.outletManager.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await openMembers(page);
  await expect(page.getByRole('heading', { name: 'Find a member' })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: 'Race' })).toHaveCount(0);

  const found = (await (await page.request.get(`/api/g/${E2E.groupId}/crm/show/members?phone=${encodeURIComponent(phone.e164)}`)).json()) as { result: { rows: readonly { memberId: string; identity: object }[] } };
  expect(found.result.rows[0]?.identity).toEqual({ phone: `+6012****${phone.last3}`, name: 'Aina' });
  const memberId = found.result.rows[0]?.memberId ?? '';
  const refused = await page.request.post(`/api/g/${E2E.groupId}/crm/reveal-member-details`, { data: { purpose: 'page', memberIds: [memberId] } });
  expect(refused.status()).toBe(403);
  expect(await refused.text()).not.toContain('malay');
  // The full phone: no eye on the outlet manager's counter, and the cloud refuses their reveal before it decides anything.
  await expect(page.getByRole('button', { name: /^Show the full phone of / })).toHaveCount(0);
  const phoneRefused = await page.request.post(`/api/g/${E2E.groupId}/crm/reveal-member-phone`, { data: { memberId } });
  expect(phoneRefused.status()).toBe(403);
  expect(await phoneRefused.text()).not.toContain(phone.e164.slice(3));
  // The export: no button on the outlet manager's counter, and the cloud refuses theirs.
  await expect(page.getByRole('button', { name: 'Export to Excel' })).toHaveCount(0);
  const exportRefused = await page.request.post(`/api/g/${E2E.groupId}/crm/export-members`, { data: { memberIds: [memberId], exportId: '0192a1b2-0000-7000-8000-0000000e4b01' } });
  expect(exportRefused.status()).toBe(403);
  expect(await exportRefused.text()).not.toContain(phone.e164.slice(3));
  await noSidewaysScroll(page);
});

test("a manager shows one member's full phone with the eye on their row and in their details: one recorded reveal per Show, never the phone in the record; Hide asks nothing; an erased member has no eye", journey('crm.member-phone-reveal'), async ({ page, browser, request, isMobile }) => {
  await at390(page, isMobile);
  const phone = freshPhone();
  await joinThrough(page, request, { s: 'poster-a' }, phone.typed, phone.e164);
  const number = (await page.getByTestId('member-number').textContent()) ?? '';
  expect(number).toMatch(/^\d{6,7}$/);
  // A +6011 mobile has one digit more, the longest phone shown (+60 11 2345 6789): she joins on her own phone.
  const longDigits = String(randomInt(0, 100_000_000)).padStart(8, '0');
  const longPage = await browser.newPage();
  await joinThrough(longPage, request, { s: 'poster-a' }, `011-${longDigits.slice(0, 4)} ${longDigits.slice(4)}`, `+6011${longDigits}`);
  const longNumber = (await longPage.getByTestId('member-number').textContent()) ?? '';
  expect(longNumber).toMatch(/^\d{6,7}$/);
  await longPage.close();

  /** The member ids each phone reveal the page sent asked for. */
  const asked: string[] = [];
  page.on('request', (sent) => {
    if (sent.url().endsWith('/crm/reveal-member-phone')) asked.push((sent.postDataJSON() as { memberId: string }).memberId);
  });
  await signIn(page);
  await openMembers(page);
  // Phone is the second column, beside the member.
  if (!isMobile) await expect(page.getByRole('columnheader').nth(1)).toHaveText('Phone');
  await expect(page.getByRole('button', { name: /^Show the full phone of / }).first()).toBeVisible();
  // The page sends no reveal until the eye is clicked.
  await page.waitForTimeout(1_000);
  expect(asked).toEqual([]);

  // The search finds her by member number: the Member cell holds the name only, the masked phone sits in its own column.
  const search = page.getByRole('searchbox', { name: 'Search' });
  await search.fill(number);
  const row = page.getByRole('row').filter({ hasText: 'Aina' });
  await expect(row).toHaveCount(1);
  await expect(row.getByRole('cell').first()).not.toContainText('+60');
  await expect(row.getByRole('cell').first()).not.toContainText(number);
  const masked = maskedOn(isMobile, phone.last3);
  await expect(row).toContainText(masked);
  // And by the masked phone.
  await search.fill(masked);
  await expect(page.getByRole('row').filter({ hasText: 'Aina' }).first()).toBeVisible();
  await search.fill(number);

  // In international form, as libphonenumber writes it (+60 12 345 6789).
  const shown = new RegExp(phone.e164.replace(/^\+60(\d{2})(\d{3})(\d{4})$/, '\\+60 $1[ -]$2 $3'));
  const phoneCell = row.getByRole('cell').nth(1);
  const before = await phoneCell.boundingBox();
  const sourceBefore = await row.getByRole('cell').nth(2).boundingBox();
  const eyeBefore = await row.getByRole('button', { name: 'Show the full phone of Aina' }).boundingBox();
  await row.getByRole('button', { name: 'Show the full phone of Aina' }).click();
  await expect(phoneCell).toContainText(shown);
  await expect(phoneCell).not.toContainText(masked);
  expect(asked).toHaveLength(1);
  // The eye stays where it was: the value keeps a set width, masked or shown.
  expect(Math.abs(((await row.getByRole('button', { name: 'Hide the full phone of Aina' }).boundingBox())?.x ?? -99) - (eyeBefore?.x ?? 0))).toBeLessThanOrEqual(1);
  // A fixed width: showing the phone moves no column.
  if (!isMobile) {
    expect((await phoneCell.boundingBox())?.width).toBe(before?.width);
    expect((await row.getByRole('cell').nth(2).boundingBox())?.x).toBe(sourceBefore?.x);
  }
  await noSidewaysScroll(page);

  // Hide drops it and asks nothing; Show again is a second recorded reveal.
  await row.getByRole('button', { name: 'Hide the full phone of Aina' }).click();
  await expect(phoneCell).toContainText(masked);
  await expect(phoneCell).not.toContainText(shown);
  expect(asked).toHaveLength(1);

  // The same eye in her details.
  await row.getByRole('button').first().click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText(number);
  const sheetEye = await settledBox(sheet.getByRole('button', { name: 'Show the full phone of Aina' }));
  await sheet.getByRole('button', { name: 'Show the full phone of Aina' }).click();
  await expect(sheet).toContainText(shown);
  expect(Math.abs(((await sheet.getByRole('button', { name: 'Hide the full phone of Aina' }).boundingBox())?.x ?? -99) - (sheetEye?.x ?? 0))).toBeLessThanOrEqual(1);
  expect(asked).toHaveLength(2);
  const memberId = asked[0] ?? '';
  expect(asked).toEqual([memberId, memberId]);

  // The record: two reveals of her, by the manager, and nowhere her phone.
  const outcomes = (await (await page.request.get(`/api/g/${E2E.groupId}/outcomes?kind=reveal-member-phone&limit=50`)).json()) as { result: { rows: readonly object[] } };
  const ours = outcomes.result.rows.filter((row) => JSON.stringify(row).includes(memberId));
  expect(ours.length).toBe(2);
  const digits = phone.e164.slice(3);
  expect(JSON.stringify(outcomes.result.rows)).not.toContain(digits);

  // Erased: the row and its Phone cell read "Erased", with no eye; the server refuses a reveal.
  await page.keyboard.press('Escape');
  expect((await page.request.post(`/api/g/${E2E.groupId}/crm/erase-member`, { data: { memberId } })).status()).toBe(200);
  await page.reload();
  await page.getByRole('searchbox', { name: 'Search' }).fill(number);
  const erased = page.getByRole('row').filter({ hasText: 'Erased' });
  await expect(erased).toHaveCount(1);
  await expect(erased.getByRole('cell').first()).toHaveText(/^Erased$/);
  await expect(erased.getByRole('cell').nth(1)).toHaveText(/Erased$/);
  await expect(erased.getByRole('button', { name: /full phone/ })).toHaveCount(0);
  const refused = await page.request.post(`/api/g/${E2E.groupId}/crm/reveal-member-phone`, { data: { memberId } });
  expect(await refused.text()).toContain('member erased');
  expect(await refused.text()).not.toContain(digits);

  // The longest phone: the eye holds still and the whole phone shows, on her row and in her details.
  const longShown = new RegExp(`\\+60 11[ -]${longDigits.slice(0, 4)} ${longDigits.slice(4)}`);
  await page.getByRole('searchbox', { name: 'Search' }).fill(longNumber);
  const longRow = page.getByRole('row').filter({ hasText: 'Aina' });
  await expect(longRow).toHaveCount(1);
  await showHoldsEye(longRow, longShown);
  await longRow.getByRole('button', { name: 'Hide the full phone of Aina' }).click();
  await longRow.getByRole('button').first().click();
  await showHoldsEye(page.getByRole('dialog'), longShown);
  // The shown phone and its eye keep clear of the next fact (Gender), on a phone too.
  const eyeBox = await page.getByRole('dialog').getByRole('button', { name: 'Hide the full phone of Aina' }).boundingBox();
  const genderBox = await page.getByRole('dialog').getByText('Gender', { exact: true }).locator('..').boundingBox();
  if (eyeBox === null || genderBox === null) throw new Error('the eye or the Gender fact is not on screen');
  const apart = eyeBox.x + eyeBox.width <= genderBox.x || genderBox.x + genderBox.width <= eyeBox.x || eyeBox.y + eyeBox.height <= genderBox.y || genderBox.y + genderBox.height <= eyeBox.y;
  expect(apart).toBe(true);
  await noSidewaysScroll(page);
});

/** Shows Aina's phone with the eye in `scope`: the eye stays where it was, and the shown phone is whole, not cut. */
async function showHoldsEye(scope: Locator, shown: RegExp): Promise<void> {
  const eye = await settledBox(scope.getByRole('button', { name: 'Show the full phone of Aina' }));
  await scope.getByRole('button', { name: 'Show the full phone of Aina' }).click();
  const value = scope.getByText(shown);
  await expect(value).toBeVisible();
  expect(Math.abs(((await scope.getByRole('button', { name: 'Hide the full phone of Aina' }).boundingBox())?.x ?? -99) - (eye?.x ?? 0))).toBeLessThanOrEqual(1);
  expect(await value.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
}
