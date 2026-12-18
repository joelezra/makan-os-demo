import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { joinThrough, openMembers, signIn, withProgramme } from './helpers.ts';

async function edit(page: Page): Promise<void> {
  await signIn(page);
  await openMembers(page);
  await page.goto(href(routes.membership, { groupId: E2E.groupId }));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Edit membership' })).toBeVisible();
}

async function publish(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review and publish' })).toBeVisible();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText(/^Version \d+ is live\.$/)).toBeVisible();
}

const openTier = (page: Page, name: string) => page.getByRole('button', { name: `Edit ${name}`, exact: true }).first().click();

test('the owner adds a tier at 0.5% more, sees what RM40 earns before and after, renames it and removes it with where its members go', async ({ page }) => {
  await withProgramme(page);
  const name = `Top ${randomUUID().slice(0, 6)}`;
  await edit(page);
  await page.getByRole('button', { name: 'Add tier' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Name', { exact: true }).fill(name);
  await sheet.getByLabel('Spend to reach (RM)').fill('900000');
  await sheet.getByLabel('Cashback (%)').fill('1.555');
  await sheet.getByRole('button', { name: 'Save tier' }).click();
  await expect(sheet.getByText('Enter a percent from 0 to 100 with at most two decimals, like 0.5.')).toBeVisible();
  await sheet.getByLabel('Cashback (%)').fill('2.5');
  await expect(sheet.getByText('RM40 earns RM1.00')).toBeVisible();
  await sheet.getByRole('button', { name: 'Save tier' }).click();
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: name })).toContainText('Added');
  await expect(page.getByText('The kiosk on a RM40 bill')).toBeVisible();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText(/^Version \d+ is live\.$/)).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: name }).first()).toContainText('RM1.00');

  const renamed = `${name} X`;
  await edit(page);
  await openTier(page, name);
  await sheet.getByLabel('Name', { exact: true }).fill(renamed);
  await sheet.getByRole('button', { name: 'Save tier' }).click();
  await publish(page);
  await expect(page.getByRole('row').filter({ hasText: renamed }).first()).toBeVisible();

  await edit(page);
  await openTier(page, renamed);
  await expect(sheet.getByText('No members are in this tier now.')).toBeVisible();
  await expect(sheet.getByLabel('Its members go to')).toContainText('Gold');
  await sheet.getByRole('button', { name: 'Remove tier' }).click();
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: renamed })).toContainText('Removed');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText(/^Version \d+ is live\.$/)).toBeVisible();
});

test('a rename shows on a member page that is already open, with no reload; a publish made from an older version says so and changes nothing', async ({ page, request, browser }) => {
  await withProgramme(page);
  const member = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const phone = freshPhone();
  await joinThrough(member, request, {}, phone.typed, phone.e164);
  await expect(member.getByTestId('tier-name')).toContainText('Bronze');
  const other = await (await browser.newContext()).newPage();
  await edit(other);

  await edit(page);
  await openTier(page, 'Bronze');
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Name', { exact: true }).fill('Bronze bear');
  await sheet.getByRole('button', { name: 'Save tier' }).click();
  await publish(page);
  await expect(member.getByTestId('tier-name')).toContainText('Bronze bear', { timeout: 10_000 });

  await other.getByRole('button', { name: 'Review', exact: true }).click();
  await other.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(other.getByText('Someone published another version while you were editing. Start again from it.')).toBeVisible();

  await edit(page);
  await openTier(page, 'Bronze bear');
  await sheet.getByLabel('Name', { exact: true }).fill('Bronze');
  await sheet.getByRole('button', { name: 'Save tier' }).click();
  await publish(page);
});
