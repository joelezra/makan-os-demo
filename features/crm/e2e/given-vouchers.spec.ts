import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { E2E, journey, openFromMenu } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { signIn } from './helpers.ts';

interface Answer {
  readonly result: { readonly outcome: string; readonly minted?: readonly string[]; readonly events?: readonly { readonly kind: string; readonly payload: Record<string, unknown> }[] };
}

test("the manager finds a cash voucher card by its printed serial on Given vouchers, opens its history and exports the list, and no code is on the page", journey('crm.voucher-history'), async ({ page, playwright }) => {
  const tag = randomUUID().slice(0, 4).toUpperCase().replace(/[^A-Z0-9]/g, 'X');
  const prefix = `GV${tag}-`;
  const name = `Given ${tag}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const send = async (feature: string, op: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as Answer).result;
  const idOf = (result: Answer['result'], field: string) => String(result.events?.[0]?.payload[field]);
  const terms = { benefit: { kind: 'amount off', sen: 5000 }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const offerId = idOf(await send('crm', 'publish-offer', { name: `RM50 ${name}`, terms }), 'offerId');
  const campaignId = idOf(await send('crm', 'set-campaign', { offerIds: [offerId], campaign: { name, distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }), 'campaignId');
  const run = await send('crm', 'print-cards', { campaignId, prefix, digits: 4, ranges: [{ count: 3, offerId }], kind: 'cash voucher card', firstDay: '2026-01-01', lastDay: '2099-12-31', orderTypes: ['dine in'] });
  const codes = run.minted ?? [];
  expect(codes).toHaveLength(3);
  const brandId = idOf(await send(ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' }), 'brandId');
  const outletId = idOf(await send(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: `Outlet ${name}`, reportingHour: 4 }), 'outletId');
  const token = `kiosk-${randomUUID().replace(/-/g, '')}`;
  expect((await send(ORGANISATION.feature, ORGANISATION.bindStation, { stationId: `kiosk-${randomUUID().slice(0, 8)}`, outletId, name: 'Kiosk 1', role: 'unattended', token })).outcome).toBe('accepted');
  const device = await playwright.request.newContext({ baseURL: new URL(page.url()).origin });
  const draftId = randomUUID().replace(/^(.{8})-(.{4})-./, '$1-$2-7');
  const held = (await (await device.post(`/api/g/${E2E.groupId}/crm/hold-card`, { data: { draftId, orderType: 'dine in', code: codes[1] }, headers: { station: token } })).json()) as Answer;
  expect(held.result.outcome).toBe('accepted');
  await device.dispose();

  await page.goto('/');
  await openFromMenu(page, 'Given vouchers');
  await expect(page.getByRole('heading', { name: 'Given vouchers', level: 1 })).toBeVisible();
  await page.getByLabel('Reference, member number or phone').fill(prefix);
  await expect(page.getByText(`${prefix}0001`)).toBeVisible();
  await expect(page.getByText(`${prefix}0003`)).toBeVisible();
  await expect(page.getByText('3 of', { exact: false })).toBeVisible();

  await page.getByRole('button', { name: `Open voucher ${prefix}0002` }).click();
  const history = page.getByTestId('voucher-history');
  await expect(history.getByText('Printed')).toBeVisible();
  await expect(history.getByText(`Held by an order at`, { exact: false })).toBeVisible();
  await page.keyboard.press('Escape');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  expect((await download).suggestedFilename()).toMatch(/^given-vouchers-\d{4}-\d{2}-\d{2}\.xlsx$/);
  await expect(page.getByText('3 vouchers exported')).toBeVisible();

  for (const code of codes) await expect(page.getByText(code)).toHaveCount(0);
});
