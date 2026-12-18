import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, journey, openFromMenu } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

async function signIn(page: Page, email: string = E2E.staff.email): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

const send = async (as: Page, feature: string, op: string, data: object, groupId: string) => ((await (await as.request.post(`/api/g/${groupId}/${feature}/${op}`, { data })).json()) as Answer).result;
const created = (answer: Answer['result'], field: string) => String(answer.events?.[0]?.payload[field]);

const OUTLET = '0192a1b2-0000-7000-8000-0000000de301';

/** An uploaded attempt as `tender-attempts` shows it, only what the page reads differing between rows. */
function attempt(fields: { attemptId: string; state: string; void: string; buzzer: number; startedAt: string; terminalInvoice: string | null; approvedGross: number | null; answerRefused: object | null; orderEndedAt?: string | null; stationId?: string }) {
  return { draftId: `draft-${fields.attemptId}`, outletId: OUTLET, stationId: 'kiosk-a1b2c3d4e5', rail: 'card', bill: { due: 1250 }, echoTag: 'E1', railTimeoutMs: 120_000, parked: null, payer: null, declined: null, abandonedAt: null, voidWhy: null, failedPaymentLimit: 3, orderEndedAt: null, terminalCheck: null, ...fields };
}

async function uploadedLive(page: Page, rows: () => readonly object[]): Promise<void> {
  await page.route('**/bill-and-receipt/show/tender-attempts*', (route) =>
    route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: 'bill-and-receipt', op: 'show', result: { outcome: 'rows', rows: rows() }, warnings: [] } }),
  );
}

async function kiosk(page: Page): Promise<void> {
  await page.route(`**/${ORGANISATION.feature}/show/${ORGANISATION.stations}*`, (route) =>
    route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: ORGANISATION.feature, op: 'show', result: { outcome: 'rows', rows: [{ stationId: 'kiosk-a1b2c3d4e5', outletId: OUTLET, name: 'Kiosk 1', role: 'unattended', tokenHash: 'c'.repeat(64), boundAt: '2026-11-20T09:00:00+08:00' }] }, warnings: [] } }),
  );
}

async function signInWith(page: Page, rows: readonly object[]): Promise<void> {
  await uploadedLive(page, () => rows);
  await kiosk(page);
  await signIn(page);
}

function home(page: Page) {
  const needs = page.getByRole('region', { name: 'Needs attention' });
  return { lines: needs.getByRole('list', { name: 'Needs attention' }).getByRole('listitem'), nothing: needs.getByText('Nothing needs you right now.') };
}


test('with no card or QR payment needing a manager, Home says nothing needs them', async ({ page }) => {
  await signInWith(page, []);
  await expect(home(page).nothing).toBeVisible();
  await expect(home(page).lines).toHaveCount(0);
});

test('Home lists an answer the kiosk could not record and a void waiting, newest first, nothing for a paid attempt, each linking to Payment alerts', async ({ page }) => {
  await signInWith(page, [
    attempt({ attemptId: 'a-void', state: 'confirmed', void: 'sent', buzzer: 12, startedAt: '2026-11-20T11:00:00+08:00', terminalInvoice: '000731', approvedGross: 2390, answerRefused: null }),
    attempt({ attemptId: 'a-refused', state: 'in flight', void: 'none', buzzer: 27, startedAt: '2026-11-20T12:30:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: { refused: { refusal: 'draft closed' }, at: '2026-11-20T12:31:00+08:00' } }),
    attempt({ attemptId: 'a-paid', state: 'confirmed', void: 'none', buzzer: 40, startedAt: '2026-11-20T12:45:00+08:00', terminalInvoice: '000732', approvedGross: 1250, answerRefused: null }),
  ]);
  const { lines, nothing } = home(page);
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText('Answer not recorded');
  await expect(lines.nth(0)).toContainText(/Kiosk 1 · buzzer\s27 · RM\s?12\.50/);
  await expect(lines.nth(1)).toContainText('Void waiting');
  await expect(lines.nth(1)).toContainText(/Kiosk 1 · buzzer\s12 · RM\s?23\.90/);
  await expect(nothing).toBeHidden();
  await lines.nth(0).getByRole('link', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { name: 'Payment alerts', level: 1 })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(href(routes.paymentAlerts, {}));
});

test('Home lists an alert on the newest of more attempts than one page shows: it reads every attempt, as the cloud pages them by key', async ({ page }) => {
  const paid = Array.from({ length: 600 }, (_, i) => attempt({ attemptId: `a-${String(i).padStart(4, '0')}`, state: 'confirmed', void: 'none', buzzer: 40, startedAt: '2026-11-20T09:00:00+08:00', terminalInvoice: `00${String(i).padStart(4, '0')}`, approvedGross: 1250, answerRefused: null }));
  const rows = [...paid, attempt({ attemptId: 'a-9999', state: 'confirmed', void: 'not done', buzzer: 33, startedAt: '2026-11-20T13:00:00+08:00', terminalInvoice: '009999', approvedGross: 1250, answerRefused: null })];
  // The cloud's paging (group-runtime pageOf): by row key after `after`, `limit` rows, 100 when the query names none.
  await page.route('**/bill-and-receipt/show/tender-attempts*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    const after = query.get('after');
    const shown = rows.filter((row) => after === null || row.attemptId > after).slice(0, Number(query.get('limit') ?? 100));
    return route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: 'bill-and-receipt', op: 'show', result: { outcome: 'rows', rows: shown }, warnings: [] } });
  });
  await kiosk(page);
  await signIn(page);
  const { lines } = home(page);
  await expect(lines).toHaveCount(1);
  await expect(lines.nth(0)).toContainText('Void not done');
  await expect(lines.nth(0)).toContainText(/buzzer\s33/);
});

test('Home lists an order the kiosk ended after 3 failed payments as one line: kiosk, buzzer, amount and the tries; nothing for the declines before it', async ({ page }) => {
  const ended = new Date(Date.now() - 60_000).toISOString();
  await signInWith(page, [
    attempt({ attemptId: 'a-first', state: 'declined', void: 'none', buzzer: 9, startedAt: '2026-11-20T12:00:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: null }),
    attempt({ attemptId: 'a-second', state: 'declined', void: 'none', buzzer: 9, startedAt: '2026-11-20T12:01:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: null }),
    attempt({ attemptId: 'a-third', state: 'declined', void: 'none', buzzer: 9, startedAt: '2026-11-20T12:02:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: null, orderEndedAt: ended }),
  ]);
  const { lines } = home(page);
  await expect(lines).toHaveCount(1);
  await expect(lines.nth(0)).toContainText('Diner could not pay');
  await expect(lines.nth(0)).toContainText(/Kiosk 1 · buzzer\s9 · RM\s?12\.50 · 3\stries/);
});

test('the line for an order its failed payments ended leaves Home by itself 15 minutes after the order ended', async ({ page }) => {
  const ended = new Date(Date.now() - 16 * 60_000).toISOString();
  await signInWith(page, [attempt({ attemptId: 'a-old', state: 'declined', void: 'none', buzzer: 9, startedAt: ended, terminalInvoice: null, approvedGross: null, answerRefused: null, orderEndedAt: ended })]);
  await expect(home(page).nothing).toBeVisible();
  await expect(home(page).lines).toHaveCount(0);
});

test('a payment line leaves an open Home once the kiosk records the terminal check, with no reload', async ({ page }) => {
  const stuck = attempt({ attemptId: 'a-stuck', state: 'abandoned', void: 'none', buzzer: 12, startedAt: '2026-11-20T12:05:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: null });
  let rows: readonly object[] = [stuck];
  await uploadedLive(page, () => rows);
  await kiosk(page);
  await signIn(page);
  const { lines, nothing } = home(page);
  await expect(lines).toHaveCount(1);
  await expect(lines.nth(0)).toContainText('Payment stopped');
  rows = [{ ...stuck, terminalCheck: { finding: 'not charged' } }];
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(lines).toHaveCount(0);
  await expect(nothing).toBeVisible();
});

test('when the payments cannot be read, Home says so in their place, never that nothing needs the manager', async ({ page }) => {
  await page.route('**/bill-and-receipt/show/tender-attempts*', (route) =>
    route.fulfill({ status: 404, json: { v: 1, ok: false, target: { kind: 'cloud' }, feature: 'bill-and-receipt', op: 'show', result: { outcome: 'unknown projection' }, warnings: [] } }),
  );
  await kiosk(page);
  await signIn(page);
  const { lines, nothing } = home(page);
  const failed = lines.filter({ hasText: 'Could not read Payments' });
  await expect(failed).toHaveCount(1);
  await expect(failed.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(nothing).toBeHidden();
});


test('a manager opens Payment alerts and sees that no card or QR payment needs them', async ({ page }) => {
  await signIn(page);
  await page.goto(href(routes.paymentAlerts, {}));
  await expect(page.getByRole('heading', { name: 'Payment alerts' })).toBeVisible();
  await expect(page.getByText('No card or QR payment needs a manager.')).toBeVisible();
});

test('a manager sees an answer the kiosk could not record and a void waiting, newest first, and nothing for a paid attempt', async ({ page }) => {
  await signIn(page);
  const rows = [
    attempt({ attemptId: 'a-void', state: 'confirmed', void: 'sent', buzzer: 12, startedAt: '2026-11-20T11:00:00+08:00', terminalInvoice: '000731', approvedGross: 2390, answerRefused: null }),
    attempt({ attemptId: 'a-refused', state: 'in flight', void: 'none', buzzer: 27, startedAt: '2026-11-20T12:30:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: { refused: { refusal: 'draft closed' }, at: '2026-11-20T12:31:00+08:00' } }),
    attempt({ attemptId: 'a-paid', state: 'confirmed', void: 'none', buzzer: 40, startedAt: '2026-11-20T12:45:00+08:00', terminalInvoice: '000732', approvedGross: 1250, answerRefused: null }),
  ];
  await page.route('**/bill-and-receipt/show/tender-attempts*', (route) =>
    route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: 'bill-and-receipt', op: 'show', result: { outcome: 'rows', rows }, warnings: [] } }),
  );
  await page.goto(href(routes.paymentAlerts, {}));

  const alerts = page.getByRole('row').filter({ has: page.getByRole('cell') });
  await expect(alerts).toHaveCount(2);
  await expect(alerts.nth(0)).toContainText('Terminal answer not recorded: check the terminal slip, a bill or a void is owed');
  await expect(alerts.nth(0)).toContainText('27');
  await expect(alerts.nth(1)).toContainText('Void waiting at the terminal');
  await expect(alerts.nth(1)).toContainText('000731');
  await expect(page.getByText('No card or QR payment needs a manager.')).toBeHidden();
});

test('an alert on the newest of more attempts than one page shows: the page reads every attempt, as the cloud pages them by key', async ({ page }) => {
  await signIn(page);
  const paid = Array.from({ length: 600 }, (_, i) => attempt({ attemptId: `a-${String(i).padStart(4, '0')}`, state: 'confirmed', void: 'none', buzzer: 40, startedAt: '2026-11-20T09:00:00+08:00', terminalInvoice: `00${String(i).padStart(4, '0')}`, approvedGross: 1250, answerRefused: null }));
  const rows = [...paid, attempt({ attemptId: 'a-9999', state: 'confirmed', void: 'not done', buzzer: 33, startedAt: '2026-11-20T13:00:00+08:00', terminalInvoice: '009999', approvedGross: 1250, answerRefused: null })];
  await page.route('**/bill-and-receipt/show/tender-attempts*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    const after = query.get('after');
    const shown = rows.filter((row) => after === null || row.attemptId > after).slice(0, Number(query.get('limit') ?? 100));
    return route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: 'bill-and-receipt', op: 'show', result: { outcome: 'rows', rows: shown }, warnings: [] } });
  });
  await page.goto(href(routes.paymentAlerts, {}));

  const alerts = page.getByRole('row').filter({ has: page.getByRole('cell') });
  await expect(alerts).toHaveCount(1);
  await expect(alerts.nth(0)).toContainText('Void not done: still owed');
  await expect(alerts.nth(0)).toContainText('33');
});

/** Serve `rows` as the uploaded tender attempts. */
async function uploaded(page: Page, rows: readonly object[]): Promise<void> {
  await page.route('**/bill-and-receipt/show/tender-attempts*', (route) =>
    route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: 'bill-and-receipt', op: 'show', result: { outcome: 'rows', rows }, warnings: [] } }),
  );
}

test('a manager sees an order the kiosk ended after 3 failed payments as one line: kiosk, buzzer, amount and what to do; nothing for the declines before it', async ({ page }) => {
  await signIn(page);
  const ended = new Date(Date.now() - 60_000).toISOString();
  const rows = [
    attempt({ attemptId: 'a-first', state: 'declined', void: 'none', buzzer: 9, startedAt: '2026-11-20T12:00:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: null }),
    attempt({ attemptId: 'a-second', state: 'declined', void: 'none', buzzer: 9, startedAt: '2026-11-20T12:01:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: null }),
    attempt({ attemptId: 'a-third', state: 'declined', void: 'none', buzzer: 9, startedAt: '2026-11-20T12:02:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: null, orderEndedAt: ended }),
  ];
  await uploaded(page, rows);
  await page.goto(href(routes.paymentAlerts, {}));

  const alerts = page.getByRole('row').filter({ has: page.getByRole('cell') });
  await expect(alerts).toHaveCount(1);
  await expect(alerts.nth(0)).toContainText(/buzzer 9, RM\s?12\.50: the diner could not pay after 3 tries\. Check on them\./);
});

test('the alert for an order its failed payments ended clears by itself 15 minutes after the order ended', async ({ page }) => {
  await signIn(page);
  const ended = new Date(Date.now() - 16 * 60_000).toISOString();
  await uploaded(page, [attempt({ attemptId: 'a-old', state: 'declined', void: 'none', buzzer: 9, startedAt: ended, terminalInvoice: null, approvedGross: null, answerRefused: null, orderEndedAt: ended })]);
  await page.goto(href(routes.paymentAlerts, {}));
  await expect(page.getByText('No card or QR payment needs a manager.')).toBeVisible();
});

test("an abandoned card payment the terminal cannot void alerts its outlet's manager, who can only record what the terminal shows, never its outcome or an amount, and never sees another outlet's", journey('bill-and-receipt.abandoned-alerts-manager'), async ({ browser, page, request }) => {
  // The owner of a group of its own, who reads its alerts, adds two outlets with a kiosk each and a manager of the first: no other test reads them.
  const { groupId, email } = E2E.alertsGroup;
  await signIn(page, email);
  const brand = await send(page, ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' }, groupId);
  const outletAt = async (name: string) => {
    const outletId = created(await send(page, ORGANISATION.feature, ORGANISATION.setOutlet, { brandId: created(brand, 'brandId'), name: `${name} ${randomUUID().slice(0, 6)}`, reportingHour: 4 }, groupId), 'outletId');
    const run = randomUUID().replaceAll('-', '');
    const kiosk = { stationId: `kiosk-${run.slice(0, 10)}`, name: `Kiosk ${run.slice(0, 8)}`, token: `${run}-token` };
    expect(await send(page, ORGANISATION.feature, ORGANISATION.bindStation, { stationId: kiosk.stationId, name: kiosk.name, outletId, role: 'unattended', token: kiosk.token }, groupId)).toMatchObject({ outcome: 'accepted' });

    // The kiosk uploads its card payment for buzzer 12, parked when the terminal went silent and abandoned 10 minutes on with no void, since the
    // terminal never gave its invoice. Sent as its outbox sends it, to the cloud's ingest route with its own login; the page then reads the row
    // the cloud folds from them. The e2e cloud runs no station: the recipe abandonedAlertsManager proves the kiosk raises these events.
    const attemptId = `0192a1b2-0000-7000-8000-${run.slice(0, 12)}`;
    const kioskEvents = abandonedAttempt({ run, groupId, outletId, stationId: kiosk.stationId, attemptId });
    const upload = await request.post(`/api/g/${groupId}/station/ingest`, {
      headers: { station: kiosk.token },
      data: { streamId: `${kiosk.stationId}@1`, after: 0, senderClock: new Date().toISOString(), unsent: 0, oldestUnsentAt: null, events: kioskEvents },
    });
    expect({ status: upload.status(), body: (await upload.json()) as unknown }).toMatchObject({ status: 200, body: { cursor: kioskEvents.length } });
    return { outletId, kiosk, attemptId };
  };
  const own = await outletAt('Outlet');
  const other = await outletAt('Other outlet');
  const login = { email: `alerts-${randomUUID().slice(0, 8)}@ngj.example`, password: E2E.staff.password };
  const added = await page.request.post(`/api/g/${groupId}/staff-accounts`, { data: { ...login, role: 'outlet-manager', outletIds: [own.outletId] } });
  expect(added.status()).toBe(201);

  const manager = await (await browser.newContext()).newPage();
  await signIn(manager, login.email);
  const sent: unknown[] = [];
  manager.on('request', (call) => {
    if (call.method() === 'POST' && call.url().endsWith('/bill-and-receipt/record-terminal-check')) sent.push(call.postDataJSON());
  });
  await openFromMenu(manager, 'Payment alerts');
  await expect(manager.getByRole('heading', { name: 'Payment alerts', level: 1 })).toBeVisible();

  // Their outlet's one alert, and none of the other outlet's, though the owner sees both.
  const alert = manager.getByRole('row').filter({ has: manager.getByRole('cell'), hasText: own.kiosk.name });
  await expect(alert).toHaveCount(1);
  await expect(manager.getByRole('row').filter({ has: manager.getByRole('cell') })).toHaveCount(1);
  await expect(manager.getByText(other.kiosk.name)).toHaveCount(0);
  const cells = alert.getByRole('cell');
  // Under the alert, when it started: the attempt's eventTime, 04:05 UTC, read in the outlet's zone (UTC+8).
  await expect(cells.nth(0)).toHaveText(/^Payment stopped: check the terminal slip\s*20 Nov 2026,? 12:05$/);
  await expect(cells.nth(1)).toHaveText(own.kiosk.name);
  await expect(cells.nth(2)).toHaveText('12');
  await expect(cells.nth(3)).toHaveText(/^RM\s?12\.50$/);
  await expect(cells.nth(4)).toHaveText('-');
  // Nobody records its outcome by hand: the one thing to do is a terminal check, what the terminal itself shows.
  await expect(alert.getByRole('button')).toHaveText(['Close']);
  await alert.getByRole('button', { name: 'Close' }).click();
  const dialog = manager.getByRole('dialog', { name: 'Close a stuck payment' });
  await expect(dialog.getByText('Find the sale on the card terminal: its receipt, transaction history or batch report. Record what it shows. You never enter an amount: a paid sale is for the amount the kiosk asked.')).toBeVisible();
  await expect(dialog.getByLabel('What the terminal shows').locator('option')).toHaveText(['Paid', 'Not charged']);
  // Every field the dialog asks for, in order: none of them an amount.
  const fields = dialog.locator('input:not([type="hidden"]), select, textarea');
  const asked = ['What the terminal shows', 'Paid by', 'Invoice number', 'Approval code', 'Read from'];
  await expect(fields).toHaveCount(asked.length);
  for (const [index, name] of asked.entries()) await expect(fields.nth(index)).toHaveAccessibleName(name);

  await dialog.getByLabel('What the terminal shows').selectOption('approved');
  await dialog.getByLabel('Invoice number').fill('000004');
  await dialog.getByRole('button', { name: 'Close payment' }).click();
  // A card's approval code is asked for before anything is sent.
  await expect(dialog.getByText('Enter the approval code as printed: up to 8 characters.')).toBeVisible();
  expect(sent).toEqual([]);
  await dialog.getByLabel('Approval code').fill('770926');
  await dialog.getByRole('button', { name: 'Close payment' }).click();
  await expect(dialog.getByText(`Sent to ${own.kiosk.name}. The alert clears once the kiosk records it.`)).toBeVisible();
  const finding = { outcome: 'approved', paidBy: 'card', terminalInvoice: '000004', approvalCode: '770926', seenOn: 'receipt' };
  expect(sent).toEqual([{ outletId: own.outletId, stationId: own.kiosk.stationId, attemptId: own.attemptId, finding }]);

  // The other outlet's payment is not theirs to close, by its outlet or by its kiosk under their own.
  expect(await send(manager, 'bill-and-receipt', 'record-terminal-check', { outletId: other.outletId, stationId: other.kiosk.stationId, attemptId: other.attemptId, finding }, groupId)).toMatchObject({ outcome: 'refused', refusal: 'outside your outlets' });
  expect(await send(manager, 'bill-and-receipt', 'record-terminal-check', { outletId: own.outletId, stationId: other.kiosk.stationId, attemptId: other.attemptId, finding }, groupId)).toMatchObject({ outcome: 'refused', refusal: 'unknown station' });

  // The owner still sees both outlets' alerts, the other outlet's with no manager of its own among them.
  await openFromMenu(page, 'Payment alerts');
  for (const kiosk of [own.kiosk, other.kiosk]) await expect(page.getByRole('row').filter({ has: page.getByRole('cell'), hasText: kiosk.name })).toHaveCount(1);
  await manager.context().close();
});

/**
 * What a kiosk's outbox uploads for a card payment of RM12.50 for buzzer 12 that the terminal never answered: the draft it pays, its
 * one drink (no bowl, so no clip), the attempt, its park after the rail's 120 s timeout and one silent resolve, and its abandonment when
 * the 10 minute park window ended. One command each, in sequence 1 to 5 of the kiosk's first stream, from 12:03 on 20 November 2026 in the outlet's zone. Ids are UUIDv7,
 * as the kiosk mints them. The cloud parses each payload by its kind, so none can drift from what a kiosk raises.
 */
function abandonedAttempt(at: { run: string; groupId: string; outletId: string; stationId: string; attemptId: string }): object[] {
  const id = (n: number) => `0192a1b2-0000-7000-8${String(n).padStart(3, '0')}-${at.run.slice(0, 12)}`;
  const draftId = id(1);
  const envelope = (sequence: number, eventTime: string, kind: string, kindVersion: number, payload: object) => ({
    kind, kindVersion, payload, sequence, eventTime,
    eventId: id(10 + sequence), commandId: id(20 + sequence), streamId: `${at.stationId}@1`, groupId: at.groupId, outletId: at.outletId, stationId: at.stationId,
    businessDay: { date: '2026-11-20', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 },
    actor: { kind: 'device', stationId: at.stationId },
    trading: { mode: 'live' },
    // Every tender event carries money: the money-rules version it was priced under.
    moneyRulesVersion: 1,
  });
  const totals = { menuAmount: 1250, discounts: 0, netSales: 1250, tax: 0, totalSales: 1250, rounding: 0, collected: 1250 };
  const bill = { totals, cashback: 0, due: 1250, lines: [{ lineId: id(2), menuAmount: 1250, discountedValue: 1250, taxRateBp: 0, tax: 0 }] };
  return [
    envelope(1, '2026-11-20T04:03:00.000Z', 'draft started', 1, { draftId, subtotal: 0 }),
    envelope(2, '2026-11-20T04:04:00.000Z', 'line added', 1, { draftId, itemId: id(3), name: 'Iced lemon tea', count: 1, unitPrice: 1250, menuAmount: 1250, subtotal: 1250 }),
    envelope(3, '2026-11-20T04:05:00.000Z', 'payment attempted', 2, { attemptId: at.attemptId, draftId, rail: 'card', bill, service: { buzzer: 12, clips: [], dining: 'dine in' }, echoTag: 'E1A2', railTimeoutMs: 120_000, adapter: { brand: 'emulator', mode: 'emulator' }, attemptOnDraft: 1, failedPaymentLimit: 3 }),
    envelope(4, '2026-11-20T04:07:00.000Z', 'tender attempt parked', 1, { attemptId: at.attemptId, draftId, why: 'no answer', windowEndsAt: '2026-11-20T04:17:00.000Z' }),
    envelope(5, '2026-11-20T04:17:00.000Z', 'tender attempt abandoned', 1, { attemptId: at.attemptId, draftId, parkedAt: '2026-11-20T04:07:00.000Z', resolveTries: 1, closure: 'closed by machine' }),
  ];
}

test('a parked payment shows with a Close; a void nobody finished takes only a terminal check of voided at the terminal', async ({ page }) => {
  await signIn(page);
  await uploaded(page, [
    attempt({ attemptId: 'a-parked', state: 'parked', void: 'none', buzzer: 7, startedAt: '2026-11-20T12:10:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: null }),
    attempt({ attemptId: 'a-void', state: 'declined', void: 'not done', buzzer: 8, startedAt: '2026-11-20T12:00:00+08:00', terminalInvoice: '000731', approvedGross: 1235, answerRefused: null }),
  ]);
  await page.route(`**/${ORGANISATION.feature}/show/${ORGANISATION.stations}*`, (route) =>
    route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: ORGANISATION.feature, op: 'show', result: { outcome: 'rows', rows: [{ stationId: 'kiosk-a1b2c3d4e5', outletId: OUTLET, name: 'Kiosk 1', role: 'unattended', tokenHash: 'c'.repeat(64), boundAt: '2026-11-20T09:00:00+08:00' }] }, warnings: [] } }),
  );
  await page.goto(href(routes.paymentAlerts, {}));
  const alerts = page.getByRole('row').filter({ has: page.getByRole('cell') });
  await expect(alerts).toHaveCount(2);
  await expect(alerts.nth(0)).toContainText('Waiting for the terminal to answer: if the diner is waiting, check the terminal slip');
  await alerts.nth(1).getByRole('button', { name: 'Close' }).click();
  const dialog = page.getByRole('dialog', { name: 'Close a stuck payment' });
  await expect(dialog.getByLabel('What the terminal shows').locator('option')).toHaveText(['Voided at the terminal']);
  await expect(dialog.getByLabel('Invoice number')).toHaveValue('');
});

test('a payment whose kiosk the stations list does not show still has a Close, and its terminal check names the outlet the payment was made at', async ({ page }) => {
  await signIn(page);
  await uploaded(page, [attempt({ attemptId: 'a-parked', state: 'parked', void: 'none', buzzer: 7, startedAt: '2026-11-20T12:10:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: null })]);
  await page.route(`**/${ORGANISATION.feature}/show/${ORGANISATION.stations}*`, (route) =>
    route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: ORGANISATION.feature, op: 'show', result: { outcome: 'rows', rows: [] }, warnings: [] } }),
  );
  const sent: unknown[] = [];
  await page.route('**/bill-and-receipt/record-terminal-check', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: 'bill-and-receipt', op: 'record-terminal-check', result: { outcome: 'accepted', events: [] }, warnings: [] } });
  });
  await page.goto(href(routes.paymentAlerts, {}));
  const alert = page.getByRole('row').filter({ has: page.getByRole('cell') });
  await expect(alert).toHaveCount(1);
  await expect(alert.getByRole('button')).toHaveText(['Close']);
  await alert.getByRole('button', { name: 'Close' }).click();
  const dialog = page.getByRole('dialog', { name: 'Close a stuck payment' });
  await dialog.getByLabel('What the terminal shows').selectOption('not charged');
  await dialog.getByRole('button', { name: 'Close payment' }).click();
  await expect(dialog.getByText('The alert clears once the kiosk records it.', { exact: false })).toBeVisible();
  expect(sent).toEqual([{ outletId: OUTLET, stationId: 'kiosk-a1b2c3d4e5', attemptId: 'a-parked', finding: { outcome: 'not charged', seenOn: 'receipt' } }]);
});

test('a terminal check the cloud refuses as outside their outlets says so in its own words (their outlets changed while the page was open)', async ({ page }) => {
  await signIn(page);
  await uploaded(page, [attempt({ attemptId: 'a-parked', state: 'parked', void: 'none', buzzer: 7, startedAt: '2026-11-20T12:10:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: null })]);
  await page.route('**/bill-and-receipt/record-terminal-check', (route) =>
    route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: 'bill-and-receipt', op: 'record-terminal-check', result: { outcome: 'refused', refusal: 'outside your outlets' }, warnings: [] } }),
  );
  await page.goto(href(routes.paymentAlerts, {}));
  await page.getByRole('row').filter({ has: page.getByRole('cell') }).getByRole('button', { name: 'Close' }).click();
  const dialog = page.getByRole('dialog', { name: 'Close a stuck payment' });
  await dialog.getByLabel('What the terminal shows').selectOption('not charged');
  await dialog.getByRole('button', { name: 'Close payment' }).click();
  await expect(dialog.getByText('This payment was made at an outlet you do not manage.')).toBeVisible();
});

test("an owner's alerts from four kiosks read in lines, never a word per line, and each Close shows whole inside the table", async ({ page }) => {
  await signIn(page);
  const kiosks = ['18e5e71e', 'da810f3a', 'f6e0917d', 'f86b61a3'];
  await uploaded(page, [
    ...kiosks.map((kiosk) => attempt({ attemptId: `a-${kiosk}`, stationId: `kiosk-${kiosk}`, state: 'abandoned', void: 'none', buzzer: 12, startedAt: '2026-11-20T12:05:00+08:00', terminalInvoice: null, approvedGross: null, answerRefused: null })),
    attempt({ attemptId: 'a-refused', stationId: 'kiosk-18e5e71e', state: 'in flight', void: 'none', buzzer: 27, startedAt: '2026-11-20T12:30:00+08:00', terminalInvoice: '000731', approvedGross: null, answerRefused: { refused: { refusal: 'draft closed' }, at: '2026-11-20T12:31:00+08:00' } }),
  ]);
  await page.route(`**/${ORGANISATION.feature}/show/${ORGANISATION.stations}*`, (route) =>
    route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: ORGANISATION.feature, op: 'show', result: { outcome: 'rows', rows: kiosks.map((kiosk) => ({ stationId: `kiosk-${kiosk}`, outletId: OUTLET, name: `Kiosk ${kiosk}`, role: 'unattended', tokenHash: 'c'.repeat(64), boundAt: '2026-11-20T09:00:00+08:00' })) }, warnings: [] } }),
  );
  await page.goto(href(routes.paymentAlerts, {}));
  const alerts = page.getByRole('row').filter({ has: page.getByRole('cell') });
  await expect(alerts).toHaveCount(5);

  // How far each row's Close cell reaches past the table's card, in px: the card clips what spills.
  const card = await page.getByRole('table').locator('xpath=..').boundingBox();
  const spills = [];
  for (const alert of await alerts.all()) {
    const close = await alert.getByRole('cell').last().boundingBox();
    spills.push(close === null || card === null ? null : Math.max(0, Math.round(close.x + close.width - (card.x + card.width))));
  }
  expect(spills).toEqual([0, 0, 0, 0, 0]);
  await alerts.nth(1).getByRole('button', { name: 'Close' }).scrollIntoViewIfNeeded();
  await expect(alerts.nth(1).getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });

  // The lines each alert's words take: "Payment stopped: check the terminal slip" in two at most, the longest alert in four.
  const linesOf = (row: number) =>
    alerts.nth(row).getByRole('cell').first().evaluate((cell) => {
      const words = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT).nextNode();
      if (words === null) return 0;
      const range = document.createRange();
      range.selectNodeContents(words);
      return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
    });
  if (test.info().project.name === 'desktop') {
    expect(await linesOf(1), 'lines of "Payment stopped: check the terminal slip"').toBeLessThanOrEqual(2);
    expect(await linesOf(0), 'lines of the longest alert').toBeLessThanOrEqual(4);
  }
});
