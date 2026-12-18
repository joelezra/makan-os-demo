import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, journey, openFromMenu } from '@makan/command-center/e2e';
import { DEFAULT_CRM_SETTINGS, routes } from '../domain/values.ts';
import { awaitCodeSent, signIn } from './helpers.ts';

/**
 * The daily code budget on the owner's Sign-up settings page: the owner sets
 * how many sign-up codes the group sends in a day, the code that spends it
 * shows the staff a notice on Members, and the next sign-up is refused in
 * plain words. The next-day half stays with the recipe (dailyCodeBudget in
 * checks/recipes.ts): a day must pass.
 */

interface Settings {
  readonly channel: string;
  readonly codeTtlMinutes: number;
  readonly maxAttempts: number;
  readonly noticeVersion: string;
  readonly maxCodesPerDay: number;
}
interface Answer<Row> {
  readonly result: { readonly outcome: string; readonly rows?: readonly Row[] };
}

/** A count as an owner in Malaysia reads it: 2,000. */
const grouped = (count: number) => String(count).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** The settings in force, as the cloud answers them to the owner: the defaults until the first change. */
async function settingsOf(page: Page, groupId: string): Promise<Settings> {
  const answer = (await (await page.request.get(`/api/g/${groupId}/crm/show/crm-settings`)).json()) as Answer<{ readonly settings: Settings }>;
  return answer.result.rows?.[0]?.settings ?? DEFAULT_CRM_SETTINGS;
}

/** A customer on their own phone asks the group's join page for a sign-up code. */
async function askForCode(page: Page, groupId: string, typed: string): Promise<void> {
  await page.goto(href(routes.join, { groupId }, { s: 'poster-a' }));
  await page.getByLabel('Phone number').fill(typed);
  await page.getByRole('button', { name: 'Send code' }).click();
}

const field = (page: Page) => page.getByLabel('Sign-up codes a day');

/** What one code is on the channel the group sends codes on, as the field's hint names it. */
const oneCode = { sms: 'Each code is one SMS', whatsapp: 'Each code is one WhatsApp message' } as const;
type Channel = keyof typeof oneCode;
const channelOf = (settings: Settings): Channel => (settings.channel === 'whatsapp' ? 'whatsapp' : 'sms');

/** Another change of the settings, as the CLI or another tab makes it: the fields left out stay as they are. */
async function changeSettings(page: Page, groupId: string, settings: Pick<Settings, 'channel' | 'codeTtlMinutes' | 'maxAttempts' | 'noticeVersion'>): Promise<void> {
  const changed = await page.request.post(`/api/g/${groupId}/crm/change-crm-settings`, { data: { settings } });
  expect(((await changed.json()) as Answer<never>).result.outcome).toBe('accepted');
}

test("the owner sets the daily code budget on the page; the code that spends it alerts the staff on Members, and the next sign-up is refused in plain words", journey('crm.daily-code-budget'), async ({ page, browser, request }) => {
  // A group of its own, and one project: a budget of one code would refuse every other journey's sign-ups.
  test.skip(test.info().project.name !== 'journeys', 'group-wide setting, one project');
  const { groupId, email } = E2E.budgetGroup;
  await signIn(page, E2E.staff.password, email);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await openFromMenu(page, 'Sign-up settings');
  await expect(page).toHaveURL(new RegExp(`${href(routes.signUpSettings, {})}$`));
  await expect(page.getByRole('heading', { name: 'Sign-up settings', level: 1 })).toBeVisible();
  const before = await settingsOf(page, groupId);
  await expect(page.getByTestId('code-budget-limit')).toContainText(grouped(before.maxCodesPerDay));
  await expect(field(page)).toHaveValue(String(before.maxCodesPerDay));
  // Today's count names what it counts (every try, delivered or not) and when it starts again: the market's midnight.
  await expect(page.getByText('Used today', { exact: true })).toBeVisible();
  await expect(page.getByText('Every code tried counts, delivered or not. Starts again at 00:00.')).toBeVisible();
  await expect(page.getByText(oneCode[channelOf(before)], { exact: false })).toBeVisible();
  // A retry on the same server finds today's codes already counted: the budget is the next code.
  const sent = Number((await page.getByTestId('code-budget-sent').innerText()).replace(/\D/g, ''));
  const budget = sent + 1;

  // While the page is open, another change of the settings lands (the code's life, as the CLI or another tab sets it).
  const ttl = before.codeTtlMinutes === 7 ? 8 : 7;
  await changeSettings(page, groupId, { channel: before.channel, codeTtlMinutes: ttl, maxAttempts: before.maxAttempts, noticeVersion: before.noticeVersion });

  await field(page).fill(String(budget));
  await page.getByRole('button', { name: 'Save limit' }).click();
  await expect(page.getByText(`Saved. The group now sends at most ${String(budget)} sign-up ${budget === 1 ? 'code' : 'codes'} a day.`)).toBeVisible();
  await expect(page.getByTestId('code-budget-limit')).toContainText(String(budget));
  // The page sent back the settings in force when it saved, not the ones it loaded: the other change stands.
  expect(await settingsOf(page, groupId)).toMatchObject({ channel: before.channel, codeTtlMinutes: ttl, maxAttempts: before.maxAttempts, noticeVersion: before.noticeVersion, maxCodesPerDay: budget });

  // A customer asks for a code: it is sent, and it spends the day's budget.
  const customer = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const first = freshPhone();
  await askForCode(customer, groupId, first.typed);
  await expect(customer.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  await awaitCodeSent(request, first.e164);

  // The staff see it on Members.
  await openFromMenu(page, 'Members');
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
  await expect(page.getByText(`Today's limit of sign-up codes (${String(budget)}) is used up. New sign-up codes are paused until tomorrow, or until you raise the limit.`)).toBeVisible();

  // The next customer, on another phone, is refused in plain words.
  const next = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  await askForCode(next, groupId, freshPhone().typed);
  await expect(next.getByText('Sign-up codes are paused for today. Please ask the staff, or try again tomorrow.')).toBeVisible();
  await expect(next.getByRole('heading', { name: 'Check your phone' })).toHaveCount(0);

  // Back on the settings page, today's count shows the code sent against the limit.
  await openFromMenu(page, 'Sign-up settings');
  await expect(page.getByTestId('code-budget-sent')).toContainText(String(budget));
  await expect(page.getByText(`Today's limit of sign-up codes (${String(budget)}) is used up.`, { exact: false })).toBeVisible();

  // The group sends its codes on the other channel: the hint says what one code is there, and no longer the first.
  const other: Channel = channelOf(before) === 'sms' ? 'whatsapp' : 'sms';
  await changeSettings(page, groupId, { channel: other, codeTtlMinutes: ttl, maxAttempts: before.maxAttempts, noticeVersion: before.noticeVersion });
  await page.reload();
  await expect(page.getByText(oneCode[other], { exact: false })).toBeVisible();
  await expect(page.getByText(oneCode[channelOf(before)], { exact: false })).toHaveCount(0);
  await changeSettings(page, groupId, { channel: before.channel, codeTtlMinutes: ttl, maxAttempts: before.maxAttempts, noticeVersion: before.noticeVersion });
  await customer.context().close();
  await next.context().close();
});

test('the owner is told in words when the daily code budget is empty or out of range, and nothing is saved', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await openFromMenu(page, 'Sign-up settings');
  await expect(page.getByRole('heading', { name: 'Sign-up settings', level: 1 })).toBeVisible();
  await expect(field(page)).toHaveAttribute('inputmode', 'numeric');
  const before = await settingsOf(page, E2E.groupId);
  const outOfRange = 'Enter a whole number from 1 to 1,000,000.';
  for (const [typed, words] of [
    ['', 'Enter how many sign-up codes the group may send in a day.'],
    ['0', outOfRange],
    ['1,000,001', outOfRange],
    ['2.5', outOfRange],
    ['lots', outOfRange],
  ] as const) {
    await field(page).fill(typed);
    await page.getByRole('button', { name: 'Save limit' }).click();
    await expect(page.getByText(words)).toBeVisible();
  }
  await field(page).fill('50');
  await expect(page.getByText(outOfRange)).toHaveCount(0);
  expect((await settingsOf(page, E2E.groupId)).maxCodesPerDay).toBe(before.maxCodesPerDay);
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(sideways, 'the page scrolls sideways').toBeLessThanOrEqual(0);
});

test('an outlet manager has no Sign-up settings: not in the menu, and the page by its address says only an owner or an operations manager changes the limit', async ({ page }) => {
  await signIn(page, E2E.outletManager.password, E2E.outletManager.email);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign-up settings' })).toHaveCount(0);
  await page.goto(href(routes.signUpSettings, {}));
  await expect(page.getByText("Only an owner or an operations manager changes the daily limit.")).toBeVisible();
  await expect(field(page)).toHaveCount(0);
});
