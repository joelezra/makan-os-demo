import { expect, test, type Page } from '@playwright/test';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { joinThrough, openMembers, signIn } from './helpers.ts';

/**
 * The Members list on a staff phone (390 px): one compact row per member,
 * the name, the masked phone with the manager's eye, and the date joined;
 * a tap on the row opens the member's details, which hold the rest. The
 * page asks the cloud only for what is on screen, so a phone's list records
 * no reveal of gender or age until a member's details open. A desk keeps
 * the table with every column.
 */

const DATE = { day: 'numeric', month: 'short', timeZone: 'Asia/Kuala_Lumpur' } as const;
const joinedToday = (year?: 'numeric') => new Date().toLocaleDateString('en-MY', { ...DATE, year });

/** A member joins (Aina, female, born 1996), then a manager opens Members and finds her by member number: her number, and what the page asked the cloud to reveal. */
async function aMemberListed(page: Page, request: Parameters<typeof joinThrough>[1]) {
  const phone = freshPhone();
  await joinThrough(page, request, { s: 'poster-a' }, phone.typed, phone.e164);
  const number = (await page.getByTestId('member-number').textContent()) ?? '';
  expect(number).toMatch(/^\d{6,7}$/);
  const details: (readonly string[])[] = [];
  const phones: string[] = [];
  page.on('request', (sent) => {
    if (sent.url().endsWith('/crm/reveal-member-details')) details.push((sent.postDataJSON() as { memberIds: readonly string[] }).memberIds);
    if (sent.url().endsWith('/crm/reveal-member-phone')) phones.push((sent.postDataJSON() as { memberId: string }).memberId);
  });
  await signIn(page);
  await openMembers(page);
  await page.getByRole('searchbox', { name: 'Search' }).fill(number);
  const row = page.getByRole('row').filter({ hasText: 'Aina' });
  await expect(row).toHaveCount(1);
  return { phone, number, row, asked: { details, phones } };
}

/** The recorded outcomes of a kind that name this member. */
async function recorded(page: Page, kind: string, memberId: string): Promise<number> {
  const outcomes = (await (await page.request.get(`/api/g/${E2E.groupId}/outcomes?kind=${kind}&limit=200`)).json()) as { result: { rows: readonly object[] } };
  return outcomes.result.rows.filter((row) => JSON.stringify(row).includes(memberId)).length;
}

test("on a 390 px phone a member is one row of name, masked phone and date joined; the eye shows one phone and records one reveal; a tap opens the details, the first time gender and age are asked for", async ({ page, request, isMobile }) => {
  test.skip(!isMobile, 'the phone project');
  await page.setViewportSize({ width: 390, height: 844 });
  const { phone, number, row, asked } = await aMemberListed(page, request);

  // The row: her name, her masked phone grouped as the full one is, the date without this year. No labels, and nothing of the other columns.
  const masked = `+60 12 *** *${phone.last3}`;
  await expect(row.getByRole('cell')).toHaveText([/^A\s+Aina$/, masked, joinedToday()], { useInnerText: true });
  for (const left of ['poster-a', 'Female', 'Never', 'Source', 'Date joined']) await expect(row.getByText(left, { exact: true })).toBeHidden();
  await expect(page.getByRole('columnheader').first()).toBeHidden();
  // The date is quieter than the name: smaller, and muted.
  const [dateLook, nameLook] = await Promise.all([row.getByText(joinedToday(), { exact: true }), row.getByText('Aina', { exact: true })].map((words) => words.evaluate((node) => ({ size: parseFloat(getComputedStyle(node).fontSize), color: getComputedStyle(node).color }))));
  expect(dateLook?.size).toBeLessThan(nameLook?.size ?? 0);
  expect(dateLook?.color).not.toBe(nameLook?.color);
  // The row is two compact lines, not a card of label and value pairs (which ran to 250 px).
  expect((await row.boundingBox())?.height).toBeLessThan(100);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  // The masked phone finds her as the row writes it. It is not hers alone: any member whose phone ends in the same three digits is listed too, so the search goes back to her number.
  await page.getByRole('searchbox', { name: 'Search' }).fill(masked);
  await expect(row.first()).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search' }).fill(number);
  await expect(row).toHaveCount(1);

  // Nothing of her was revealed for a list that shows no gender, age or full phone.
  await page.waitForTimeout(1_000);
  expect(asked.details).toEqual([]);
  expect(asked.phones).toEqual([]);

  // The eye is a button of its own: it shows her phone where the masked one was, asks once, and opens no details.
  const shown = phone.e164.replace(/^\+60(\d{2})(\d{3})(\d{4})$/, '+60 $1 $2 $3');
  await row.getByRole('button', { name: 'Show the full phone of Aina' }).tap();
  await expect(row.getByRole('cell').nth(1)).toHaveText(shown, { useInnerText: true });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(asked.phones).toHaveLength(1);
  const memberId = asked.phones[0] ?? '';
  expect(await recorded(page, 'reveal-member-phone', memberId)).toBe(1);
  expect(asked.details).toEqual([]);
  await row.getByRole('button', { name: 'Hide the full phone of Aina' }).tap();
  await expect(row.getByRole('cell').nth(1)).toHaveText(masked, { useInnerText: true });
  expect(asked.phones).toHaveLength(1);

  // A tap on the row (its date, no button) opens her details: now her gender and year are asked for, hers only, once.
  await row.getByText(joinedToday(), { exact: true }).tap();
  const sheet = page.getByRole('dialog');
  const fact = (label: string) => sheet.getByText(label, { exact: true }).locator('..');
  await expect(fact('Gender')).toHaveText(/Female$/);
  await expect(fact('Year of birth')).toHaveText(/1996$/);
  await expect(fact('Source')).toContainText('poster-a');
  await expect(fact('Phone')).toContainText(masked);
  expect(asked.details).toEqual([[memberId]]);
  // Recorded, as a desk's reveal is (another manager's desk, in a journey running beside this one, may have listed her too).
  expect(await recorded(page, 'reveal-member-details', memberId)).toBeGreaterThanOrEqual(1);
  expect(asked.phones).toHaveLength(1);
});

test('on a 390 px phone a filter by gender asks for the gender of the members listed, so the list can say who matches', async ({ page, request, isMobile }) => {
  test.skip(!isMobile, 'the phone project');
  await page.setViewportSize({ width: 390, height: 844 });
  const { row, asked } = await aMemberListed(page, request);
  await page.waitForTimeout(500);
  expect(asked.details).toEqual([]);

  await page.getByRole('button', { name: 'Filters' }).click();
  const filters = page.getByRole('dialog', { name: 'Filters' });
  await filters.getByRole('combobox', { name: 'Gender' }).click();
  await page.getByRole('option', { name: 'Female' }).click();
  await page.keyboard.press('Escape');
  await expect(row).toHaveCount(1);
  expect(asked.details.flat().length).toBeGreaterThan(0);
  expect(asked.details.flat().length).toBe(new Set(asked.details.flat()).size);

  await page.getByRole('button', { name: /Filters/ }).click();
  await filters.getByRole('combobox', { name: 'Gender' }).click();
  await page.getByRole('option', { name: 'Male', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(row).toHaveCount(0);
});

test('at a desk the members list is the table it was: every column under its label, the masked phone as the cloud writes it, the date with its year, gender and age revealed with the list', async ({ page, request, isMobile }) => {
  test.skip(isMobile, 'the desktop project');
  const { phone, row, asked } = await aMemberListed(page, request);
  await expect(page.getByRole('columnheader')).toHaveText(['Member', 'Phone', 'Source', 'Date joined', 'Gender', 'Age', 'WhatsApp', 'SMS', 'Visits', 'Last visit', 'Since last visit', 'Most visited']);
  const age = String(new Date().getFullYear() - 1996);
  await expect(row.getByRole('cell')).toHaveText([/^A\s+Aina$/, `+6012****${phone.last3}`, 'poster-a', joinedToday('numeric'), 'Female', age, 'No', 'No', '0', 'Never', '-', '-'], { useInnerText: true });
  expect(asked.details.flat().length).toBeGreaterThan(0);
  expect(asked.phones).toEqual([]);
  // No chevron: that is a phone row's.
  await expect(row.locator('td[aria-hidden="true"]')).toBeHidden();
});
