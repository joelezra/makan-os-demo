import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page, type Request } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, journey } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { CODE, maskedOn, answerMarketing, awaitCodeSent, fillProfile, joinThrough, openMembers, scanned, signIn, withProgramme, xlsxText } from './helpers.ts';

const membersUrl = href(routes.members, {});

/** A member-count answer, as the cloud sends it. */
type MemberCountAnswer = { readonly result: { readonly rows: readonly { readonly total: number; readonly erased: number }[] } };

const digitsOf = (text: string | null) => (text ?? '').replace(/\D/g, '');

/** The number of members not erased that a member-count answer gives. */
const notErased = (answer: MemberCountAnswer) => String((answer.result.rows[0]?.total ?? 0) - (answer.result.rows[0]?.erased ?? 0));

const isMemberCount = (request: Request) => request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/crm/show/member-count');

/**
 * Every member-count answer the page reads (the Members total's and the menu's) to a request it made since the latest
 * `reloaded()`, as members not erased, in the order they arrive. Other tests add members to the same group while one runs,
 * so a number shown is checked against the answer the page read, never against a count the test reads later.
 */
function countsRead(page: Page): { readonly read: string[]; reloaded: () => void } {
  const read: string[] = [];
  const askedIn = new WeakMap<Request, number>();
  let generation = 0;
  page.on('request', (request) => {
    if (isMemberCount(request)) askedIn.set(request, generation);
  });
  page.on('response', async (response) => {
    const asked = askedIn.get(response.request());
    if (asked !== generation) return;
    const answer = (await response.json().catch(() => undefined)) as MemberCountAnswer | undefined;
    if (answer !== undefined && asked === generation) read.push(notErased(answer));
  });
  return {
    read,
    reloaded: () => {
      generation += 1;
      read.length = 0;
    },
  };
}

/**
 * Staff sign in to the command center and see members: the masked phone,
 * source, consent per channel, visits, the counts and the funnel. The member is made through the public page, as a customer would.
 */

test('staff sign in and see a new member with a masked phone; the full phone never reaches the browser', journey('crm.member-count'), async ({ page, request, isMobile }) => {
  const phone = freshPhone();
  const name = `Aina ${randomUUID().slice(0, 6)}`;
  await page.goto(href(routes.join, { groupId: E2E.groupId }, { s: 'poster-b' }));
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  const sent = await awaitCodeSent(request, phone.e164);
  await page.getByLabel(CODE).fill(sent.code);
  await fillProfile(page, name, { sms: 'Yes' });
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByTestId('member-qr')).toBeVisible();

  const answers: string[] = [];
  page.on('response', (response) => {
    if (response.url().includes('/api/')) void response.text().then((text) => answers.push(text), () => undefined);
  });
  await signIn(page);
  await openMembers(page);

  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row.getByRole('cell').nth(1)).toContainText(maskedOn(isMobile, phone.last3));
  if (isMobile) {
    // A phone's row holds the name, phone and date joined; the source and the consent per channel (offers by SMS only) are in the member's details.
    await row.getByRole('button', { name: `Open ${name}` }).click();
    const sheet = page.getByRole('dialog');
    const fact = (label: string) => sheet.getByText(label, { exact: true }).locator('..');
    await expect(fact('Source')).toContainText('poster-b');
    await expect(fact('Offers by WhatsApp')).toHaveText(/No$/);
    await expect(fact('Offers by SMS')).toHaveText(/Yes$/);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  } else {
    await expect(row).toContainText('poster-b');
    // Offers by SMS only, and no visit yet: the consent per channel (after the phone, the date joined and the manager's gender and age) and the visit columns.
    await expect(row.getByRole('cell').nth(6)).toHaveText(/No$/);
    await expect(row.getByRole('cell').nth(7)).toHaveText(/Yes$/);
    await expect(row).toContainText('Never');
  }
  await expect(page.getByTestId('member-count')).toHaveText(/^[1-9]\d*$/);
  await expect(page.getByRole('heading', { name: 'By source' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign-ups' })).toBeVisible();

  const digits = phone.e164.slice(3);
  expect(await page.content()).not.toContain(digits);
  expect(answers.join('\n')).not.toContain(digits);
  expect(answers.length).toBeGreaterThan(0);
});

test('a member erased through support is listed as erased, with no phone or name, the total says how many are erased, and the number cannot join again', journey('crm.erase-member'), async ({ page, request, isMobile, browser }) => {
  const phone = freshPhone();
  const name = `Aina ${randomUUID().slice(0, 6)}`;
  const joinUrl = href(routes.join, { groupId: E2E.groupId }, { s: 'poster-a' });
  await page.goto(joinUrl);
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  const first = await awaitCodeSent(request, phone.e164);
  await page.getByLabel(CODE).fill(first.code);
  await fillProfile(page, name);
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByTestId('member-qr')).toBeVisible();

  await signIn(page);
  await openMembers(page);
  const masked = maskedOn(isMobile, phone.last3);
  await expect(page.getByRole('row').filter({ hasText: name })).toContainText(masked);
  await expect(page.getByRole('button', { name: /^erase/i })).toHaveCount(0); // erasure is a support operation, not a button (a row of an erased member opens as "Open Erased")

  // Support erases through the command route, as `pos crm erase-member` does, on the signed-in staff session.
  const listed = (await (await page.request.get(`/api/g/${E2E.groupId}/crm/show/members?limit=500`)).json()) as { result: { rows: { memberId: string; identity?: { name: string | null } }[] } };
  const memberId = listed.result.rows.find((row) => row.identity?.name === name)?.memberId;
  expect(memberId).toBeDefined();
  const erased = await page.request.post(`/api/g/${E2E.groupId}/crm/erase-member`, { data: { memberId } });
  expect(erased.status()).toBe(200);

  const { read, reloaded } = countsRead(page);
  reloaded();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
  // Real members only: the total counts the members not erased, with no "(N erased)" beside it.
  await expect(page.getByTestId('member-count-erased')).toHaveCount(0);
  // The total is the members not erased of the member-count answer the page read. Other tests add members to the same group
  // while this one runs, and on a loaded runner the page's next read comes late, so a count the test reads itself can be
  // ahead of the page's for longer than any wait: the page's reads are held, another member joins, and the total still
  // shows what the page read.
  const shown = async () => {
    expect(read.length).toBeGreaterThan(0);
    expect(digitsOf(await page.getByTestId('member-count').textContent())).toBe(read.at(-1));
  };
  await expect(shown).toPass({ timeout: 15_000 });
  const held: (() => void)[] = [];
  await page.route('**/crm/show/member-count*', (route) => {
    held.push(() => void route.continue());
  });
  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  const otherPhone = freshPhone();
  await joinThrough(other, request, { s: 'poster-a' }, otherPhone.typed, otherPhone.e164);
  await expect(other.getByTestId('member-qr')).toBeVisible();
  await elsewhere.close();
  await shown();
  // Released before the unroute: unrouting continues the reads still held, and a second continue throws.
  for (const release of held) release();
  await page.unroute('**/crm/show/member-count*');
  // The Members entry in the menu counts the same real members as the total, each from an answer the page read since it
  // loaded: the menu reads member-count on its own, so a member who joins between the two reads is not a difference.
  // On a phone the menu with counts opens from More.
  await expect(async () => {
    reloaded();
    await page.reload();
    const total = digitsOf(await page.getByTestId('member-count').textContent());
    expect(total).not.toBe('');
    const more = page.getByRole('button', { name: 'More', exact: true });
    const onPhone = await more.isVisible();
    if (onPhone) await more.click();
    const entry = page.getByRole('link', { name: /^Members\s*[\d,]+$/ });
    await expect(entry).toBeVisible({ timeout: 2_000 });
    const counted = digitsOf(await entry.textContent());
    if (onPhone) await page.keyboard.press('Escape');
    expect(read).toContain(total);
    expect(read).toContain(counted);
  }).toPass({ timeout: 15_000 });
  // "Erased" where the name was and where the phone was: nothing left that names the person (the date of the erasure is in the details).
  await expect(page.getByRole('row').filter({ hasText: /^Erased\s*(Phone\s*)?Erased/ }).first()).toBeVisible();
  await expect(page.getByText(name)).toHaveCount(0);
  const after = (await (await page.request.get(`/api/g/${E2E.groupId}/crm/show/members?memberId=${String(memberId)}`)).json()) as { result: { rows: { identity?: { phone: string | null; name: string | null } }[] } };
  expect(after.result.rows[0]?.identity).toEqual({ phone: null, name: null });

  await page.evaluate(() => {
    localStorage.clear();
  });
  await page.goto(joinUrl);
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  const again = await awaitCodeSent(request, phone.e164, first.key);
  await page.getByLabel(CODE).fill(again.code);
  await expect(page.getByRole('heading', { name: 'This number cannot join again' })).toBeFocused();
  await expect(page.getByTestId('voucher')).toHaveCount(0);
});

test('staff make the sign-up link and its QR code for a source tag; customers who join through it appear on the open page newest first, with that tag, without Refresh', journey('crm.sign-up-source'), async ({ page, browser, context, request }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const tag = `hoarding-${randomUUID().slice(0, 6)}`;
  const earlier = `Mei ${randomUUID().slice(0, 6)}`;
  const name = `Ravi ${randomUUID().slice(0, 6)}`;
  await signIn(page);
  await openMembers(page);

  await page.getByRole('button', { name: 'Sign-up link' }).click();
  const source = page.getByRole('dialog', { name: 'Sign-up link' }).getByLabel('Source tag');
  await source.fill('Hoarding Poster');
  await expect(page.getByText('Use lowercase letters, digits and dashes')).toBeVisible();
  await expect(page.getByTestId('sign-up-link')).toHaveCount(0);
  await expect(page.getByTestId('sign-up-qr')).toHaveCount(0);

  await source.fill(tag);
  const linkBy = (medium: string) => new URL(href(routes.join, { groupId: E2E.groupId }, { s: tag, utm_source: tag, utm_medium: medium, utm_campaign: tag }), page.url()).href;
  const link = linkBy('link');
  await expect(page.getByTestId('sign-up-link')).toHaveText(link);
  const qr = page.getByRole('img', { name: `QR code for ${link}` });
  await expect(qr).toBeVisible();
  expect(await scanned(qr)).toBe(linkBy('qr'));
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Two customers join through the link in turn; the page reads again every 5 seconds while shown, and nobody clicks Refresh.
  const join = async (name: string) => {
    const customer = await browser.newPage();
    const phone = freshPhone();
    await customer.goto(linkBy('qr'));
    await customer.getByLabel('Phone number').fill(phone.typed);
    await customer.getByRole('button', { name: 'Send code' }).click();
    await customer.getByLabel(CODE).fill((await awaitCodeSent(request, phone.e164)).code);
    await fillProfile(customer, name);
    await customer.getByRole('button', { name: 'Join' }).click();
    await expect(customer.getByTestId('member-qr')).toBeVisible();
    await customer.close();
    await expect(page.getByRole('row').filter({ hasText: name })).toContainText(tag, { timeout: 8000 });
    await expect(page.getByRole('row').filter({ hasText: name })).toContainText('QR code');
  };
  await join(earlier);
  await join(name);

  // Newest first: the later joiner is listed above the earlier one (other tests add members to this group meanwhile,
  // so "above" rather than "row 1"), the earlier row is still shown, and neither repeats.
  const names = await page.getByRole('table').locator('tbody tr').evaluateAll((rows) => rows.map((row) => row.textContent));
  expect(names.filter((text) => text.includes(name))).toHaveLength(1);
  expect(names.filter((text) => text.includes(earlier))).toHaveLength(1);
  expect(names.findIndex((text) => text.includes(name))).toBeLessThan(names.findIndex((text) => text.includes(earlier)));
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeEnabled();
});

test('a wrong password is refused without saying which part was wrong; the members page without a session goes to sign-in', async ({ page }) => {
  await page.goto(membersUrl);
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await signIn(page, 'not the password at all');
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password.');
  await expect(page.getByLabel('Password')).toHaveValue('');
});

test('sign out ends the session', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: `Account: ${E2E.staff.email}` }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto(membersUrl);
  await expect(page).toHaveURL(/\/sign-in\?next=/);
});

test('a manager narrows the members by gender, country, how they came and month of birth, and exports what matches to Excel with the full phone and birthday, recorded with no value', journey('crm.member-phone-export'), async ({ page, request, isMobile }) => {
  const tag = `filters-${randomUUID().slice(0, 6)}`;
  await withProgramme(page);
  const joinAs = async (name: string, gender: 'Female' | 'Male', month: string) => {
    const phone = freshPhone();
    await page.goto(href(routes.join, { groupId: E2E.groupId }, { s: tag, utm_source: tag, utm_medium: 'qr', utm_campaign: tag }));
    await page.getByLabel('Phone number').fill(phone.typed);
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByLabel(CODE).fill((await awaitCodeSent(request, phone.e164)).code);
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByLabel(gender, { exact: true }).check();
    await page.getByLabel('Day', { exact: true }).selectOption('9');
    await page.getByLabel('Month', { exact: true }).selectOption(month);
    await page.getByLabel('Year', { exact: true }).selectOption('1990');
    await answerMarketing(page, 'Offers on WhatsApp', 'No');
    await answerMarketing(page, 'Offers by SMS', 'No');
    await page.getByRole('button', { name: 'Join' }).click();
    await expect(page.getByTestId('member-qr')).toBeVisible();
    await page.evaluate(() => {
      localStorage.clear();
    });
    return phone;
  };
  const her = `Siti ${randomUUID().slice(0, 6)}`;
  const him = `Wei ${randomUUID().slice(0, 6)}`;
  const herPhone = await joinAs(her, 'Female', '3');
  const hisPhone = await joinAs(him, 'Male', '7');

  await signIn(page);
  await openMembers(page);
  await page.getByRole('button', { name: 'Filters' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filters' });
  await sheet.getByRole('combobox', { name: 'Source' }).click();
  await page.getByRole('option', { name: tag }).click();
  await sheet.getByRole('combobox', { name: 'Gender' }).click();
  await page.getByRole('option', { name: 'Female', exact: true }).click();
  await sheet.getByRole('combobox', { name: 'Came by' }).click();
  await page.getByRole('option', { name: 'QR code' }).click();
  await sheet.getByRole('combobox', { name: 'Country' }).click();
  await page.getByRole('option', { name: /Malaysia/ }).click();
  await sheet.getByRole('combobox', { name: 'Birthday month' }).click();
  await page.getByRole('option', { name: 'March' }).click();
  await expect(sheet.getByText('Accumulated spend')).toBeVisible();
  await expect(sheet.getByRole('textbox', { name: 'Last visit' })).toBeDisabled();
  await sheet.getByRole('button', { name: 'Show 1' }).click();
  await expect(page.getByRole('button', { name: 'Filters, 5' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: her })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: him })).toHaveCount(0);

  // The row on screen keeps the masked phone; only the file holds the full one.
  await expect(page.getByRole('row').filter({ hasText: her })).toContainText(maskedOn(isMobile, herPhone.last3));
  /** Each `export members` answer the page got, read as it arrives; awaited below, after the download. */
  const answers: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.url().includes('/crm/export-members')) answers.push(response.text());
  });
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export to Excel' }).click()]);
  expect(file.suggestedFilename()).toMatch(/^Members \d{4}-\d{2}-\d{2}\.xlsx$/);
  const bytes = await readFile(await file.path());
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  const cells = xlsxText(bytes);
  expect(cells, 'her full phone').toContain(herPhone.e164);
  expect(cells, 'her birthday: day, month and year').toContain('1990-03-09');
  expect(cells).toContain('>Birthday<');
  expect(cells).not.toContain('Birthday month');
  expect(cells, 'her level and the cashback she holds').toContain('>Membership level<');
  expect(cells).toContain('>Cashback (RM)<');
  expect(cells, 'a new member starts at the first tier').toContain('>Bronze<');
  expect(cells, 'one source column: the tag').not.toContain('UTM source');
  expect(cells, 'no masked phone').not.toContain('****');
  expect(cells, 'the member the filters leave out is not in the file').not.toContain(hisPhone.e164);

  // The trail: one `members exported` naming her, never her phone or birthday; the man the gender filter leaves out is not named, so his values never left the cloud.
  const exportsAsked = await Promise.all(answers);
  expect(exportsAsked).toHaveLength(1);
  const { result } = JSON.parse(exportsAsked[0] ?? '{}') as { result: { events: readonly { kind: string; payload: { memberIds: readonly string[]; count: number; last: boolean } }[]; revealed: readonly object[] } };
  expect(result.events.map((event) => event.kind)).toEqual(['members exported']);
  expect(result.events[0]?.payload).toMatchObject({ count: 1, last: true });
  expect(result.revealed).toHaveLength(1);
  expect(JSON.stringify(result.events)).not.toContain(herPhone.e164.slice(3));
  expect(exportsAsked[0]).not.toContain(hisPhone.e164);
});

test("with a date set to count from, the dashboard leaves out every member who joined and every sign-up started before it; the total still counts every member not erased", async ({ page }) => {
  await signIn(page);
  await openMembers(page);
  await expect(page.getByTestId('member-count')).toHaveText(/^[1-9][\d,]*$/);
  // The group's settings as the page reads them, counting from a day no one has joined yet: the shared e2e group's own settings stay as they are.
  await page.route('**/crm/show/crm-settings*', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { result: { rows: { settings: Record<string, unknown> }[] } };
    // A group that never changed its settings has no row: the page reads the defaults then, so the fake gives one.
    const [row] = body.result.rows;
    body.result.rows = [{ ...row, settings: { ...row?.settings, countFrom: '2099-01-01' } }];
    await route.fulfill({ response, json: body });
  });
  await page.reload();
  await expect(page.getByTestId('member-count-week')).toHaveText('0');
  await expect(page.getByTestId('member-count-week-from')).toHaveText('Since 1 Jan');
  // The total is not bound by the date: still every member not erased (other tests add and erase members meanwhile, so it is read against the count at that moment).
  await expect(async () => {
    await page.reload();
    const counted = (await (await page.request.get(`/api/g/${E2E.groupId}/crm/show/member-count`)).json()) as { result: { rows: { total: number; erased: number }[] } };
    const row = counted.result.rows[0];
    expect(((await page.getByTestId('member-count').textContent()) ?? '').replace(/\D/g, '')).toBe(String((row?.total ?? 0) - (row?.erased ?? 0)));
  }).toPass({ timeout: 15_000 });
  const section = (name: string) => page.getByRole('heading', { name, exact: true }).locator('xpath=ancestor::section[1]');
  await expect(section('Sign-ups')).toHaveText('Sign-upsAsked for a code0Code sent0Joined0Code not delivered0Wrong codes typed0');
  for (const name of ['By source', 'By date joined']) await expect(section(name)).toContainText('Nothing yet');
  await expect(page.getByText('0 joined of 0 who asked for a code')).toBeVisible();
});
