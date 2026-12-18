import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone, journey } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';
import { CODE, awaitCodeSent, fillProfile, openMembers, signIn, withProgramme } from './helpers.ts';

interface Answer {
  readonly result: { readonly outcome: string; readonly refusal?: string; readonly minted?: readonly string[]; readonly events?: readonly { readonly kind: string; readonly payload: Record<string, unknown> }[] };
}

async function aKiosk(page: Page, request: APIRequestContext): Promise<(paidSen: number) => Promise<string>> {
  await withProgramme(page);
  await signIn(page);
  await openMembers(page);
  const send = async (op: string, data: object) => ((await (await page.request.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/${op}`, { data })).json()) as Answer).result;
  const idOf = (result: Answer['result'], field: string) => String(result.events?.[0]?.payload[field]);
  const brandId = idOf(await send(ORGANISATION.setBrand, { name: 'KampongMala' }), 'brandId');
  const outletId = idOf(await send(ORGANISATION.setOutlet, { brandId, name: `Cashback ${randomUUID().slice(0, 6)}`, reportingHour: 4 }), 'outletId');
  const token = `kiosk-${randomUUID().replace(/-/g, '')}`;
  expect((await send(ORGANISATION.bindStation, { stationId: `kiosk-${randomUUID().slice(0, 8)}`, outletId, name: 'Kiosk 1', role: 'unattended', token })).outcome).toBe('accepted');
  await page.context().clearCookies();
  return async (paidSen) => {
    const billId = randomUUID().replace(/^(.{8})-(.{4})-./, '$1-$2-7');
    const answer = await request.post(`/api/g/${E2E.groupId}/crm/offer-bill-rewards`, { data: { billId, receiptNumber: `U1-20261129-${String(Math.floor(Math.random() * 9000) + 1000)}`, paidSen }, headers: { station: token } });
    const [code] = ((await answer.json()) as Answer).result.minted ?? [];
    if (code === undefined) throw new Error('the cloud made no code');
    return code;
  };
}

const qrLink = (code: string) => `${href(routes.join, { groupId: E2E.groupId }, { s: 'kiosk-cashback' })}#${code}`;

async function joinFromTheQr(page: Page, request: APIRequestContext, code: string): Promise<void> {
  await page.goto(qrLink(code));
  await expect(page.getByRole('heading', { name: 'Get your cashback' })).toBeVisible();
  const phone = freshPhone();
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  await page.getByLabel(CODE).fill((await awaitCodeSent(request, phone.e164)).code);
  await fillProfile(page);
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByTestId('member-qr')).toBeVisible();
}

async function aPhone(browser: Browser): Promise<Page> {
  return (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
}

test("a new diner scans the paid screen's QR, joins with the phone code, and has the bill's cashback added once; the code leaves the address", journey('crm.cashback-claim'), async ({ page, request, browser }) => {
  const offer = await aKiosk(page, request);
  const code = await offer(4300);
  const phone = await aPhone(browser);
  await joinFromTheQr(phone, request, code);
  await expect(phone.getByText('RM0.43 cashback added to your account. Bronze rate.')).toBeVisible();
  await expect.poll(() => new URL(phone.url()).hash).toBe('');
  await phone.reload();
  await expect(phone.getByTestId('member-qr')).toBeVisible();
  await expect(phone.getByText('RM0.43 cashback added to your account.')).toHaveCount(0);
  await phone.goto(qrLink(code));
  await expect(phone.getByText("This order's cashback is already in your account.")).toBeVisible();
});

test('a member already on the phone scans the QR and the cashback is added with no code to type; another member scanning it after is told it went to another account', journey('crm.cashback-claim'), async ({ page, request, browser }) => {
  const offer = await aKiosk(page, request);
  const first = await aPhone(browser);
  await joinFromTheQr(first, request, await offer(1500));
  const code = await offer(2800);
  await first.goto(qrLink(code));
  await expect(first.getByText('RM0.28 cashback added to your account.')).toBeVisible();
  await expect(first.getByLabel('Phone number')).toHaveCount(0);

  const second = await aPhone(browser);
  await joinFromTheQr(second, request, await offer(1000));
  await second.goto(qrLink(code));
  await expect(second.getByText('This cashback was already added to another account.')).toBeVisible();
});

test("a member whose spend reached a higher tier is paid that tier's rate on the next bill, and the card names the tier", journey('crm.tier-cashback'), async ({ page, request, browser }) => {
  const offer = await aKiosk(page, request);
  const phone = await aPhone(browser);
  await joinFromTheQr(phone, request, await offer(20_000));
  await expect(phone.getByText('RM2.00 cashback added to your account. Bronze rate.')).toBeVisible();
  await expect(phone.getByTestId('tier-name')).toContainText('Silver');
  await phone.goto(qrLink(await offer(4000)));
  await expect(phone.getByText('RM0.60 cashback added to your account. Silver rate.')).toBeVisible();
  await expect(phone.getByTestId('cashback-amount')).toHaveText('RM2.60');
});

test('a code the cloud never made finds no cashback, and the member is told the QR holds none', async ({ page, request, browser }) => {
  const offer = await aKiosk(page, request);
  const phone = await aPhone(browser);
  await joinFromTheQr(phone, request, await offer(1000));
  await phone.goto(qrLink('ZZZZZZZZZZ'));
  await expect(phone.getByText("This QR doesn't hold any cashback.")).toBeVisible();
  await expect.poll(() => new URL(phone.url()).hash).toBe('');
});

test('a rate-limited claim keeps the code in the address, so a reload adds the cashback', async ({ page, request, browser }) => {
  const offer = await aKiosk(page, request);
  const phone = await aPhone(browser);
  await joinFromTheQr(phone, request, await offer(1000));
  const code = await offer(2300);
  await phone.route('**/crm/collect-bill-rewards', (route) => route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ v: 1, ok: false, result: { outcome: 'rate limited', retryAfterSeconds: 60 } }) }));
  await phone.goto(qrLink(code));
  await expect(phone.getByText('Too many tries just now. Please wait a minute and scan again.')).toBeVisible();
  await expect.poll(() => new URL(phone.url()).hash).toBe(`#${code}`);
  await phone.unroute('**/crm/collect-bill-rewards');
  await phone.reload();
  await expect(phone.getByText('RM0.23 cashback added to your account.')).toBeVisible();
  await expect.poll(() => new URL(phone.url()).hash).toBe('');
});
