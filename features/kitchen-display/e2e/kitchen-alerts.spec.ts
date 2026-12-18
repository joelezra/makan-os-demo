import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { MENU } from '../../menu-catalogue/domain/values.ts';
import { ORDERING_SITE } from '../../ordering-site/domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';

const OUTLET = '0192a1b2-0000-7000-8000-0000000de301';
const MONT_KIARA = '0192a1b2-0000-7000-8000-0000000de302';
const NOODLES = '0192a1b2-0000-7000-8000-00000000f001';
const TICKET = '0192a1b2-0000-7000-8000-00000000c012';

function alert(fields: { outletId?: string; ticketId?: string; position?: number; callNumber?: number; why?: { reason: string; note: string | null }; raised?: boolean; closed?: object | null }) {
  const { outletId = OUTLET, ticketId = TICKET, position = 2, callNumber = 12, why = { reason: 'out of stock', note: null }, raised = true, closed = null } = fields;
  return { outletId, ticketId, unit: { part: 'bowl', position }, raised: raised ? { callNumber, item: NOODLES, why, at: '2026-11-20T12:06:00+08:00', on: 'kds-1' } : null, closed };
}

const envelope = (feature: string, rows: readonly object[]) => ({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature, op: 'show', result: { outcome: 'rows', rows }, warnings: [] } });

const outletRow = (outletId: string, name: string) => ({ outletId, brandId: '0192a1b2-0000-7000-8000-0000000b0001', name, reportingHour: 4, addedAt: '2026-11-01T09:00:00+08:00', setAt: '2026-11-01T09:00:00+08:00' });

async function kitchen(page: Page, rows: () => readonly { outletId: string }[], outlets: readonly object[] = [outletRow(OUTLET, 'Bangsar')], online: readonly string[] = []): Promise<void> {
  await page.route('**/kitchen-display/show/kitchen-alerts*', (route) => {
    const outletId = new URL(route.request().url()).searchParams.get('outletId');
    return route.fulfill(envelope('kitchen-display', rows().filter((row) => outletId === null || row.outletId === outletId)));
  });
  await page.route(`**/${MENU.feature}/show/${MENU.menuItems}*`, (route) =>
    new URL(route.request().url()).search === ''
      ? route.fulfill(envelope(MENU.feature, [{ itemId: NOODLES, name: 'Pork noodles' }]))
      : route.fulfill({ status: 400, json: { v: 1, ok: false, target: { kind: 'cloud' }, feature: MENU.feature, op: 'show', result: { outcome: 'invalid', issues: [] }, warnings: [] } }),
  );
  await page.route(`**/${ORGANISATION.feature}/show/${ORGANISATION.outlets}*`, (route) => route.fulfill(envelope(ORGANISATION.feature, outlets)));
  await page.route(`**/${ORDERING_SITE.feature}/show/${ORDERING_SITE.onlineOrders}*`, (route) => {
    const draftId = new URL(route.request().url()).searchParams.get('draftId');
    return route.fulfill(envelope(ORDERING_SITE.feature, draftId !== null && online.includes(draftId) ? [{ draftId, outletId: OUTLET }] : []));
  });
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

function home(page: Page) {
  const needs = page.getByRole('region', { name: 'Needs attention' });
  return { lines: needs.getByRole('list', { name: 'Needs attention' }).getByRole('listitem'), nothing: needs.getByText('Nothing needs you right now.') };
}


test("Home lists an item the kitchen can't make, nothing for one settled or taken back, and links to Kitchen alerts", async ({ page }) => {
  await kitchen(page, () => [
    alert({}),
    alert({ ticketId: '0192a1b2-0000-7000-8000-00000000c013', callNumber: 13, closed: { outcome: 'refunded', note: null, by: 'staff-1', at: '2026-11-20T12:10:00+08:00' } }),
    alert({ ticketId: '0192a1b2-0000-7000-8000-00000000c014', callNumber: 14, raised: false }),
  ]);
  await signIn(page);
  const { lines, nothing } = home(page);
  await expect(lines).toHaveCount(1);
  await expect(lines.nth(0)).toContainText("Can't make it");
  await expect(lines.nth(0)).toContainText(/Pork noodles · buzzer\s12 · Out of stock/);
  await expect(nothing).toBeHidden();
  await lines.nth(0).getByRole('link', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { name: 'Kitchen alerts', level: 1 })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(href(routes.alerts, {}));
});

test("an online order's alert is named by its W call number on Home and on Kitchen alerts, not a buzzer", async ({ page }) => {
  const ONLINE = '0192a1b2-0000-7000-8000-00000000c015';
  await kitchen(page, () => [alert({ ticketId: ONLINE, callNumber: 7 })], [outletRow(OUTLET, 'Bangsar')], [ONLINE]);
  await signIn(page);
  const { lines } = home(page);
  await expect(lines).toHaveCount(1);
  await expect(lines.nth(0)).toContainText(/Pork noodles · online\sW7 · Out of stock/);
  await lines.nth(0).getByRole('link', { name: 'Open' }).click();
  await expect(page.getByText('Online W7')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close online W7' })).toBeVisible();
});

test('a kitchen line leaves an open Home once a manager closes the alert, with no reload', async ({ page }) => {
  let rows: readonly { outletId: string }[] = [alert({})];
  await kitchen(page, () => rows);
  await signIn(page);
  const { lines, nothing } = home(page);
  await expect(lines).toHaveCount(1);
  rows = [alert({ closed: { outcome: 'swapped', note: null, by: 'staff-1', at: '2026-11-20T12:10:00+08:00' } })];
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(lines).toHaveCount(0);
  await expect(nothing).toBeVisible();
});

test("when the kitchen's alerts cannot be read, Home says so in their place, never that nothing needs the manager", async ({ page }) => {
  await kitchen(page, () => []);
  await page.route('**/kitchen-display/show/kitchen-alerts*', (route) =>
    route.fulfill({ status: 404, json: { v: 1, ok: false, target: { kind: 'cloud' }, feature: 'kitchen-display', op: 'show', result: { outcome: 'unknown projection' }, warnings: [] } }),
  );
  await signIn(page);
  const { lines, nothing } = home(page);
  const failed = lines.filter({ hasText: 'Could not read Kitchen' });
  await expect(failed).toHaveCount(1);
  await expect(failed.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(nothing).toBeHidden();
});


test("a manager closes an item the kitchen can't make as refunded on Kitchen alerts; one the cook marked Other takes a note first", async ({ page }) => {
  let rows: readonly { outletId: string }[] = [alert({}), alert({ ticketId: '0192a1b2-0000-7000-8000-00000000c015', callNumber: 15, why: { reason: 'other', note: null } })];
  await kitchen(page, () => rows);
  const sent: unknown[] = [];
  await page.route('**/api/g/*/kitchen-display/close-kitchen-alert', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: 'kitchen-display', op: 'close-kitchen-alert', result: { outcome: 'accepted', events: [] }, warnings: [] } });
  });
  await signIn(page);
  await page.goto(href(routes.alerts, {}));

  const open = page.getByRole('list', { name: 'Kitchen alerts' }).getByRole('listitem');
  await expect(open).toHaveCount(2);
  await expect(open.nth(0)).toContainText('Buzzer 12');
  await expect(open.nth(0)).toContainText('Pork noodles');
  await expect(open.nth(0)).toContainText('Out of stock');
  await page.getByRole('button', { name: 'Close buzzer 12' }).click();
  let dialog = page.getByRole('dialog', { name: 'Close buzzer 12: Pork noodles' });
  await dialog.getByRole('radio', { name: 'Refunded at the counter' }).check();
  rows = [alert({ closed: { outcome: 'refunded', note: null, by: 'staff-1', at: '2026-11-20T12:10:00+08:00' } }), ...rows.slice(1)];
  await dialog.getByRole('button', { name: 'Close item' }).click();
  await expect(dialog).toBeHidden();
  await expect(open).toHaveCount(1);
  expect(sent).toEqual([{ outletId: OUTLET, ticketId: TICKET, part: 'bowl', position: 2, outcome: 'refunded' }]);

  await page.getByRole('button', { name: 'Close buzzer 15' }).click();
  dialog = page.getByRole('dialog', { name: 'Close buzzer 15: Pork noodles' });
  await dialog.getByRole('radio', { name: 'Swapped for another item' }).check();
  await dialog.getByRole('button', { name: 'Close item' }).click();
  await expect(dialog.getByText('The cook picked Other: say what it was.')).toBeVisible();
  expect(sent).toHaveLength(1);
  await dialog.getByLabel('Note').fill('Burnt, made again');
  await dialog.getByRole('button', { name: 'Close item' }).click();
  await expect(dialog).toBeHidden();
  expect(sent[1]).toEqual({ outletId: OUTLET, ticketId: '0192a1b2-0000-7000-8000-00000000c015', part: 'bowl', position: 2, outcome: 'swapped', note: 'Burnt, made again' });
});

test("in a group of two outlets, Home names the outlet of an item the kitchen can't make, and Kitchen alerts lists it there to close", async ({ page }) => {
  let rows: readonly { outletId: string }[] = [alert({ outletId: MONT_KIARA })];
  await kitchen(page, () => rows, [outletRow(OUTLET, 'Bangsar'), outletRow(MONT_KIARA, 'Mont Kiara')]);
  const sent: unknown[] = [];
  await page.route('**/api/g/*/kitchen-display/close-kitchen-alert', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { v: 1, ok: true, target: { kind: 'cloud' }, feature: 'kitchen-display', op: 'close-kitchen-alert', result: { outcome: 'accepted', events: [] }, warnings: [] } });
  });
  await signIn(page);
  const { lines } = home(page);
  await expect(lines).toHaveCount(1);
  await expect(lines.nth(0)).toContainText(/Mont Kiara · Pork noodles · buzzer\s12 · Out of stock/);
  await lines.nth(0).getByRole('link', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { name: 'Kitchen alerts', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Outlet')).toBeHidden();

  const open = page.getByRole('list', { name: 'Kitchen alerts' }).getByRole('listitem');
  await expect(open).toHaveCount(1);
  await expect(open.nth(0)).toContainText('Buzzer 12');
  await expect(open.nth(0)).toContainText('Mont Kiara · Pork noodles');
  await page.getByRole('button', { name: 'Close buzzer 12' }).click();
  const dialog = page.getByRole('dialog', { name: 'Close buzzer 12: Pork noodles' });
  await dialog.getByRole('radio', { name: 'Swapped for another item' }).check();
  rows = [alert({ outletId: MONT_KIARA, closed: { outcome: 'swapped', note: null, by: 'staff-1', at: '2026-11-20T12:10:00+08:00' } })];
  await dialog.getByRole('button', { name: 'Close item' }).click();
  await expect(dialog).toBeHidden();
  await expect(open).toHaveCount(0);
  expect(sent).toEqual([{ outletId: MONT_KIARA, ticketId: TICKET, part: 'bowl', position: 2, outcome: 'swapped' }]);
});
