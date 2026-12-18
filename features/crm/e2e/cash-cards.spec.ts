import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { E2E, openFromMenu } from '@makan/command-center/e2e';
import { signIn } from './helpers.ts';

/**
 * A print run of cash voucher cards, as the campaign's cards view shows it.
 * The run is made through the cloud, as the CLI makes one (the page's own
 * form is driven in cash-card-page.spec.ts): its codes come back in that one
 * answer, and the page afterwards offers nothing to download.
 */
test('a cash voucher run answers its codes once and the cards view offers no download of them, while a claim card run beside it still does', async ({ page }) => {
  const name = `Cash cards ${randomUUID().slice(0, 6)}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const send = async (op: string, data: object, headers: Record<string, string> = {}) =>
    ((await (await page.request.post(`/api/g/${E2E.groupId}/crm/${op}`, { data, headers })).json()) as { result: { outcome: string; minted?: string[]; events?: { payload: Record<string, unknown> }[] } }).result;
  const terms = { benefit: { kind: 'amount off', sen: 5000 }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const offerId = String((await send('publish-offer', { name: `RM50 ${name}`, terms })).events?.[0]?.payload['offerId']);
  const campaign = { name, distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null };
  const campaignId = String((await send('set-campaign', { offerIds: [offerId], campaign })).events?.[0]?.payload['campaignId']);
  const ranges = [{ count: 3, offerId }];
  await send('print-cards', { campaignId, prefix: 'CLAIM-', digits: 3, ranges, secret: randomUUID().repeat(2).replaceAll('-', '').slice(0, 40) });

  const commandId = '01a20000-0000-7000-8000-' + randomUUID().slice(-12);
  const cash = { campaignId, prefix: 'KM-CV-', digits: 4, ranges, kind: 'cash voucher card', lastDay: '2099-12-31', orderTypes: ['dine in'] };
  const made = await send('print-cards', cash, { 'command-id': commandId });
  expect(made.outcome).toBe('accepted');
  expect(made.minted).toHaveLength(3);
  for (const code of made.minted ?? []) expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{10}$/);
  expect(JSON.stringify(made.events)).not.toContain(made.minted?.[0]);
  // A retry of the same request is answered with the run it made, and no codes.
  const retry = await send('print-cards', cash, { 'command-id': commandId });
  expect(retry.outcome).toBe('accepted');
  expect(retry.minted).toBeUndefined();

  await openFromMenu(page, 'Campaigns');
  await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Cards and results' }).click();
  // A claim card run is among them, and it has a sheet to print: the page says so.
  await expect(page.getByText('Each card has its own QR code that works once. Send the printer the file, or print the sheet here.', { exact: true })).toBeVisible();
  const cashRun = page.getByTestId('print-run').filter({ hasText: 'KM-CV-0001 to KM-CV-0003' });
  await expect(cashRun.getByText('Cash voucher cards. Their codes were given once, when the run was made, and cannot be downloaded again. If the file is lost, void these cards and make a new run.')).toBeVisible();
  await expect(cashRun.getByRole('button', { name: 'Download for the printer' })).toHaveCount(0);
  await expect(cashRun.getByRole('button', { name: 'Print QR sheet' })).toHaveCount(0);
  await expect(cashRun.getByRole('button', { name: 'Void lost cards' })).toBeVisible();
  for (const code of made.minted ?? []) await expect(page.getByText(code)).toHaveCount(0);

  const claimRun = page.getByTestId('print-run').filter({ hasText: 'CLAIM-001 to CLAIM-003' });
  await expect(claimRun.getByRole('button', { name: 'Download for the printer' })).toBeVisible();
  await expect(claimRun.getByRole('button', { name: 'Print QR sheet' })).toBeVisible();
});
