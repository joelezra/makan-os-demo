import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { atCounter, joinThrough, lunch, openMembers, passOf, redeemAtCounter, signIn } from './helpers.ts';

/**
 * The owner gave a voucher by mistake, or sees one misused: on Members, Find
 * a member shows each usable voucher with Withdraw voucher; the owner picks
 * one of the three reasons and confirms, `revoke voucher` takes it back, the
 * card reads Withdrawn, the campaign counts it, and a counter that still
 * shows it is refused. A voucher used in the meantime is never acted on from
 * a stale card: the page reads it again first and says so in plain words.
 */

type Outcomes = { result: { rows: readonly object[] } };

/** A by-link campaign giving one RM5 off voucher at any time, set up through the command routes as `pos crm set-campaign` does: its name and source tag. */
async function aCampaign(page: Page): Promise<{ readonly name: string; readonly source: string }> {
  const name = `Take back ${randomUUID().slice(0, 6)}`;
  const source = `e2e-${randomUUID().slice(0, 8)}`;
  const post = async (op: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/crm/${op}`, { data })).json()) as { result: { events: { payload: Record<string, string> }[] } }).result;
  const offer = await post('publish-offer', { name: 'RM5 off', terms: { ...lunch, window: null } });
  await post('set-campaign', { offerIds: [offer.events[0]?.payload['offerId']], campaign: { name, distribution: { kind: 'by link', source }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } });
  return { name, source };
}

/** A member who joined through the campaign's link on their own phone: their phone as typed, and their member pass. */
async function aMember(browser: Browser, page: Page, source: string): Promise<{ readonly typed: string; readonly pass: string }> {
  const customer = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const phone = freshPhone();
  await joinThrough(customer, page.request, { s: source }, phone.typed, phone.e164);
  await expect(customer.getByTestId('member-qr')).toBeVisible();
  const pass = (await passOf(customer)) ?? '';
  await customer.context().close();
  return { typed: phone.typed, pass };
}

/** The campaign's Time to use note on its page, which counts the vouchers taken back. */
async function timeNote(page: Page, name: string) {
  await page.goto(href(routes.campaigns, {}));
  await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Details' }).click();
  return page.getByText('Time to use', { exact: true }).first().locator('xpath=..').locator('p').last();
}

/** The member found by phone on Members: their voucher card. */
async function foundVoucher(page: Page, typed: string, name: string) {
  await page.goto(href(routes.members, {}));
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
  const find = page.getByRole('region', { name: 'Find a member' });
  await find.getByRole('textbox', { name: /^Phone/ }).fill(typed);
  await find.getByRole('button', { name: 'Find' }).click();
  return page.getByTestId('found-member').getByTestId('voucher').filter({ hasText: name });
}

/** The accepted `revoke voucher` outcomes the cloud recorded for this voucher. */
async function revokes(page: Page, voucherId: string): Promise<readonly object[]> {
  const answer = (await (await page.request.get(`/api/g/${E2E.groupId}/outcomes?kind=revoke-voucher&outcome=accepted&limit=200`)).json()) as Outcomes;
  return answer.result.rows.filter((row) => JSON.stringify(row).includes(voucherId));
}

// Untagged: no journey names taking a voucher back alone; crm.campaign-results counts it, and its own test revokes by command.
test('the owner withdraws a member\'s voucher on Members with a reason: the card reads Withdrawn, the campaign counts it, a counter still showing it is refused, and a voucher used meanwhile is never withdrawn from a stale card', async ({ page, browser }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const { name, source } = await aCampaign(page);
  const [given, used] = [await aMember(browser, page, source), await aMember(browser, page, source)];
  await expect(await timeNote(page, name)).toContainText(' · 0 withdrawn · ');

  // A counter scanned the first member and picked the voucher, but has not pressed Redeem yet.
  const counter = await atCounter(browser, given.pass, name);

  const sent: { voucherId: string; reason: string }[] = [];
  page.on('request', (asked) => {
    if (asked.url().endsWith('/crm/revoke-voucher')) sent.push(asked.postDataJSON() as { voucherId: string; reason: string });
  });
  const card = await foundVoucher(page, given.typed, name);
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('button', { name: 'Withdraw voucher' })).toBeVisible();
  await card.getByRole('button', { name: 'Withdraw voucher' }).click();

  // It asks first, in plain words, and needs a reason; Keep changes nothing.
  await expect(card.getByRole('status').filter({ hasText: 'Withdraw this voucher? The member can no longer use it. This cannot be undone.' })).toBeVisible();
  const reasons = card.getByRole('group', { name: 'Why' });
  await expect(reasons.getByRole('radio')).toHaveCount(3);
  await card.getByRole('button', { name: 'Keep' }).click();
  await expect(card.getByRole('button', { name: 'Withdraw voucher' })).toBeVisible();
  await card.getByRole('button', { name: 'Withdraw voucher' }).click();
  await card.getByRole('button', { name: 'Withdraw it' }).click();
  await expect(card.getByText('Pick why you are withdrawing it.', { exact: true })).toBeVisible();
  expect(sent).toEqual([]);

  await reasons.getByRole('radio', { name: 'Given by mistake' }).check();
  await card.getByRole('button', { name: 'Withdraw it' }).click();
  await expect(card.getByText('Withdrawn', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Withdraw voucher' })).toHaveCount(0);
  expect(sent).toHaveLength(1);
  const voucherId = sent[0]?.voucherId ?? '';
  expect(sent[0]).toEqual({ voucherId, reason: 'issued in error' });
  expect(await revokes(page, voucherId)).toHaveLength(1);

  // The counter that still shows it is refused, in plain words.
  await counter.getByRole('button', { name: /^Redeem/ }).click();
  await expect(counter.getByText('This voucher was withdrawn.', { exact: true })).toBeVisible();
  await counter.context().close();

  await expect(await timeNote(page, name)).toContainText(' · 1 withdrawn · ');

  // The second member's card is open on Members when a counter redeems the voucher: Withdraw reads it again first and says it was used.
  const stale = await foundVoucher(page, used.typed, name);
  await stale.getByRole('button', { name: 'Withdraw voucher' }).click();
  await redeemAtCounter(browser, used.pass, name);
  await stale.getByRole('radio', { name: 'Misused' }).check();
  await stale.getByRole('button', { name: 'Withdraw it' }).click();
  await expect(stale.getByText(/^This voucher was already used on .+, so it cannot be withdrawn\.$/)).toBeVisible();
  await expect(stale.getByText('Used', { exact: true })).toBeVisible();
  await expect(stale.getByRole('button', { name: /^Withdraw/ })).toHaveCount(0);
  expect(sent).toHaveLength(1);
  await expect(await timeNote(page, name)).toContainText(' · 1 withdrawn · ');
});

test('an outlet manager finds a member at the counter and sees their vouchers, with no Withdraw: only the owner takes a voucher back', async ({ page, browser }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const { name, source } = await aCampaign(page);
  const member = await aMember(browser, page, source);
  await page.context().clearCookies();

  await signIn(page, E2E.outletManager.password, E2E.outletManager.email);
  await openMembers(page);
  const card = await foundVoucher(page, member.typed, name);
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('button')).toHaveCount(0);
});
