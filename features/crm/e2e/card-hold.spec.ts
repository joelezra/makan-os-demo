import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { E2E, journey, openFromMenu } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { signIn } from './helpers.ts';

/**
 * A cash voucher card in use, as the manager sees it on the cards view
 * (fnb-pos docs/spec/cash-voucher-cards.md, section 4): a kiosk holds a card
 * for its order, a card scanned on the wrong kind of order is refused and
 * holds nothing, and a confirmed order uses the card up. The kiosk is played
 * by calls with its own station token and no staff session, as the device
 * sends them; the codes are this test's own run's, made by the e2e cloud.
 */
interface Answer {
  readonly result: { readonly outcome: string; readonly refusal?: string; readonly minted?: readonly string[]; readonly events?: readonly { readonly kind: string; readonly payload: Record<string, unknown> }[] };
}

/** A by-card campaign with one RM50 voucher, a run of 3 dine in only cash voucher cards with their codes, and a kiosk bound at a new outlet. */
async function aRunAndAKiosk(page: Page): Promise<{ readonly name: string; readonly codes: readonly string[]; readonly printRunId: string; readonly token: string }> {
  const name = `Card hold ${randomUUID().slice(0, 6)}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const send = async (feature: string, op: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as Answer).result;
  const idOf = (result: Answer['result'], field: string) => String(result.events?.[0]?.payload[field]);
  const terms = { benefit: { kind: 'amount off', sen: 5000 }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const offerId = idOf(await send('crm', 'publish-offer', { name: `RM50 ${name}`, terms }), 'offerId');
  const campaignId = idOf(await send('crm', 'set-campaign', { offerIds: [offerId], campaign: { name, distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }), 'campaignId');
  // The first day is set well back, so the cards work whatever the hour the test runs at (a business day starts at 04:00).
  const run = await send('crm', 'print-cards', { campaignId, prefix: 'KM-CH-', digits: 4, ranges: [{ count: 3, offerId }], kind: 'cash voucher card', firstDay: '2026-01-01', lastDay: '2099-12-31', orderTypes: ['dine in'] });
  expect(run.minted).toHaveLength(3);
  const brandId = idOf(await send(ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' }), 'brandId');
  const outletId = idOf(await send(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: `Outlet ${name}`, reportingHour: 4 }), 'outletId');
  const token = `kiosk-${randomUUID().replace(/-/g, '')}`;
  const bound = await send(ORGANISATION.feature, ORGANISATION.bindStation, { stationId: `kiosk-${randomUUID().slice(0, 8)}`, outletId, name: 'Kiosk 1', role: 'unattended', token });
  expect(bound.outcome).toBe('accepted');
  return { name, codes: run.minted ?? [], printRunId: idOf(run, 'printRunId'), token };
}

/** The kiosk's own call: its station token, and no staff session. */
const asKiosk = (request: APIRequestContext, token: string) => async (op: string, data: object) =>
  ((await (await request.post(`/api/g/${E2E.groupId}/crm/${op}`, { data, headers: { station: token } })).json()) as Answer).result;

/** The run on the campaign's cards view, read fresh. */
async function theRun(page: Page, name: string) {
  await page.goto('/');
  await openFromMenu(page, 'Campaigns');
  await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Cards and results' }).click();
  const run = page.getByTestId('print-run').filter({ hasText: 'KM-CH-0001 to KM-CH-0003' });
  await expect(run).toBeVisible();
  return run;
}

test('the manager sees a cash voucher card on a kiosk order, a scan on a takeaway order and a second card on the same order hold nothing, and a confirmed order shows the card used', journey('crm.cash-card-redeem', 'crm.cash-card-refused'), async ({ page, playwright }) => {
  const { name, codes, printRunId, token } = await aRunAndAKiosk(page);
  // A context of its own: the kiosk carries no staff cookie.
  const device = await playwright.request.newContext({ baseURL: new URL(page.url()).origin });
  const kiosk = asKiosk(device, token);
  const draftId = randomUUID().replace(/^(.{8})-(.{4})-./, '$1-$2-7');

  let run = await theRun(page, name);
  await expect(run.getByTestId('range-used')).toHaveText('0');
  await expect(run.getByText(/on a kiosk order right now|on kiosk orders right now/)).toHaveCount(0);

  // A dine in only card on a takeaway order: refused, and nothing is held.
  const takeaway = await kiosk('hold-card', { draftId, orderType: 'takeaway', code: codes[1] });
  expect(takeaway).toMatchObject({ outcome: 'refused', refusal: 'another dining mode' });
  run = await theRun(page, name);
  await expect(run.getByText(/on a kiosk order right now|on kiosk orders right now/)).toHaveCount(0);

  // The same card on a dine in order is held, and the manager sees it.
  const held = await kiosk('hold-card', { draftId, orderType: 'dine in', code: codes[1] });
  expect(held).toMatchObject({ outcome: 'accepted', events: [{ kind: 'card held', payload: { printRunId, serial: 2, serialText: 'KM-CH-0002', faceSen: 5000 } }] });
  run = await theRun(page, name);
  await expect(run.getByText('1 card is on a kiosk order right now.')).toBeVisible();
  await expect(run.getByTestId('range-used')).toHaveText('0');

  // A second card on the same order: refused by the cloud, whatever the kiosk sends. One order takes one card.
  expect(await kiosk('hold-card', { draftId, orderType: 'dine in', code: codes[2] })).toMatchObject({ outcome: 'refused', refusal: 'second card' });
  run = await theRun(page, name);
  await expect(run.getByText('1 card is on a kiosk order right now.')).toBeVisible();

  // The order is confirmed: the card is used, and no longer on an order.
  const redeemed = await kiosk('redeem-card-at-payment', { card: { printRunId, serial: 2 }, draftId, receiptNumber: 'U1-20261118-0123', discountSen: 1610 });
  expect(redeemed).toMatchObject({ outcome: 'accepted', events: [{ kind: 'card redeemed', payload: { serial: 2, receiptNumber: 'U1-20261118-0123', discountSen: 1610, again: false } }] });
  run = await theRun(page, name);
  await expect(run.getByTestId('range-used')).toHaveText('1');
  await expect(run.getByText('1 card is on a kiosk order right now.')).toHaveCount(0);

  // Used for good: the next scan of it is refused.
  expect(await kiosk('hold-card', { draftId: randomUUID().replace(/^(.{8})-(.{4})-./, '$1-$2-7'), orderType: 'dine in', code: codes[1] })).toMatchObject({ outcome: 'refused', refusal: 'used' });
  // No code is on the page.
  for (const code of codes) await expect(page.getByText(code)).toHaveCount(0);
  await device.dispose();
});
