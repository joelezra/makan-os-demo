import { randomInt } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { journey } from '@makan/command-center/e2e';
import { anEventQr, joinThrough, openMembers, signIn } from './helpers.ts';

/**
 * Staff find a member by the phone the member says, in any country code, and
 * see their vouchers; the full phone is never shown. The member is a student
 * with a Singapore number who joined on the public page.
 */
test('staff find a member by a Singapore number and see their vouchers, the phone masked; a number nobody joined with is not found', journey('crm.member-lookup'), async ({ page, request }) => {
  const local = `9${String(randomInt(1_000_000, 9_999_999))}`;
  const e164 = `+65${local}`;
  const source = await anEventQr(page, 'Student week');
  await joinThrough(page, request, { s: source }, `+65 ${local.slice(0, 4)} ${local.slice(4)}`, e164);
  await expect(page.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  await page.evaluate(() => {
    localStorage.clear();
  });

  await signIn(page);
  await openMembers(page);
  const find = page.getByRole('region', { name: 'Find a member' });
  await find.getByRole('textbox', { name: 'Phone or member number' }).fill(`+65 ${local}`);
  await find.getByRole('button', { name: 'Find' }).click();
  const found = page.getByTestId('found-member');
  await expect(found).toContainText(`+65${local.slice(0, 2)}`);
  await expect(found).toContainText(local.slice(-3));
  await expect(found).not.toContainText(local);
  await expect(found.getByTestId('voucher')).toHaveCount(1);
  await expect(found.getByTestId('voucher')).toContainText('Student week');
  expect(await found.innerHTML()).not.toContain(local);

  await find.getByRole('textbox', { name: 'Phone or member number' }).fill('+65 8000 0001');
  await find.getByRole('button', { name: 'Find' }).click();
  await expect(find.getByText('No member has this number.')).toBeVisible();
  await expect(found).toHaveCount(0);

  await find.getByRole('textbox', { name: 'Phone or member number' }).fill('12');
  await find.getByRole('button', { name: 'Find' }).click();
  await expect(find.getByText('Enter a phone number, like 012-345 6789 or +65 9123 4567, or a member number, like 100023.')).toBeVisible();
  await expect(find.getByText('No member has this number.')).toHaveCount(0);
  await find.getByRole('textbox', { name: 'Phone or member number' }).fill('+65 8000 0001');
  await find.getByRole('button', { name: 'Find' }).click();
  await expect(find.getByText('No member has this number.')).toBeVisible();
  await expect(find.getByText('Enter a phone number, like 012-345 6789 or +65 9123 4567, or a member number, like 100023.')).toHaveCount(0);
  await find.getByRole('textbox', { name: 'Phone or member number' }).fill('9999999');
  await find.getByRole('button', { name: 'Find' }).click();
  await expect(find.getByText('No member has this number.')).toBeVisible();
});
