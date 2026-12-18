import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { E2E } from '@makan/command-center/e2e';
import { ownKitchen, openKitchen, type KitchenScreen, type OwnKitchen } from './own-kitchen.ts';

/** The Orders tab's open orders, top to bottom, by the buzzer each names. */
const orders = (page: Page) => page.getByRole('list', { name: 'Kitchen orders' }).getByRole('listitem');
const order = (page: Page, buzzer: number) => orders(page).filter({ hasText: `Buzzer ${String(buzzer)}` });

async function expectBuzzers(page: Page, buzzers: readonly number[]): Promise<void> {
  await expect(orders(page)).toHaveCount(buzzers.length);
  for (const [index, buzzer] of buzzers.entries()) await expect(orders(page).nth(index)).toContainText(`Buzzer ${String(buzzer)}`);
}

/**
 * Three paid orders on the outlet's kitchen screen: buzzer 31 already
 * cooking, 32 and 33 waiting, due one minute apart. The owner puts 33 first
 * for a reason of their own (Other needs a note), sees it marked first with
 * that note, behind 31 already cooking and ahead of 32, then takes it off and
 * sees it back in its place by when it is due.
 */
// Not tagged kitchen-display.priority-override: its user is the outlet manager, who cannot reach Kitchen yet; tag it once they can.
test("the group's owner puts a waiting order first in Kitchen orders with a reason, Other refused without a note, and taking it off puts it back by when it is due", async ({ page, request }) => {
  const kitchen = await ownKitchen(page, { screens: 1, drinks: ['Lime tea'] });
  const [screen] = kitchen.screens;
  if (screen === undefined) throw new Error('the outlet has no kitchen screen');
  await uploadTickets(request, kitchen, screen);

  await openKitchen(page, kitchen, 'Orders', 'Kitchen orders');
  await expectBuzzers(page, [31, 32, 33]);
  await expect(order(page, 31)).toContainText('Dine in · due 12:08');
  await expect(order(page, 31)).toContainText('Cooking');
  await expect(order(page, 33)).toContainText('Takeaway · due 12:10');
  await expect(order(page, 33)).toContainText('Waiting');

  await page.getByRole('button', { name: 'Put buzzer 33 first' }).click();
  const sheet = page.getByRole('dialog', { name: 'Put buzzer 33 first' });
  const why = sheet.getByRole('group', { name: 'Why' });
  const reasons = ['Remake after a complaint', 'Waited too long', 'Large group', 'Rider waiting', 'Other'];
  await expect(why.getByRole('radio')).toHaveCount(reasons.length);
  for (const [index, reason] of reasons.entries()) await expect(why.getByRole('radio').nth(index)).toHaveAccessibleName(reason);
  await why.getByRole('radio', { name: 'Other' }).check();
  await sheet.getByRole('button', { name: 'Put first' }).click();
  const note = sheet.getByRole('textbox', { name: 'Note' });
  await expect(note).toHaveAccessibleDescription(/Write a short note for Other\./);
  await expect(sheet).toBeVisible();

  await note.fill('Birthday table leaving soon');
  await sheet.getByRole('button', { name: 'Put first' }).click();
  await expect(sheet).toBeHidden();
  await expect(order(page, 33)).toContainText('First: Birthday table leaving soon');
  await expectBuzzers(page, [31, 33, 32]);
  await expectFirstOnly(orders(page), 33);

  await page.getByRole('button', { name: 'Remove first from buzzer 33' }).click();
  await expect(order(page, 33)).not.toContainText('First:');
  await expectBuzzers(page, [31, 32, 33]);
});

/** Only `buzzer`'s order is marked first. */
async function expectFirstOnly(list: Locator, buzzer: number): Promise<void> {
  await expect(list.filter({ hasText: 'First:' })).toHaveCount(1);
  await expect(list.filter({ hasText: 'First:' })).toContainText(`Buzzer ${String(buzzer)}`);
}

/**
 * What the outlet's kitchen screen uploads for three paid orders, as its
 * outbox sends them to the cloud's ingest route with its own login: tickets
 * for buzzers 31, 32 and 33 (one drink each, paid 12:00, 12:01 and 12:02 on 20
 * November 2026 in the outlet's zone, due 8 minutes later), and the cook
 * starting 31. The e2e cloud runs no station: the KDS recipes prove the KDS
 * raises these events; the cloud parses each payload by its kind.
 */
async function uploadTickets(request: APIRequestContext, kitchen: OwnKitchen, screen: KitchenScreen): Promise<void> {
  const item = kitchen.items['Lime tea']?.itemId ?? '';
  const id = (n: number) => `0192a1b2-0000-7000-8${String(n).padStart(3, '0')}-${kitchen.run.slice(0, 12)}`;
  const streamId = `${screen.stationId}@1`;
  const envelope = (sequence: number, eventTime: string, kind: string, kindVersion: number, payload: object) => ({
    kind, kindVersion, payload, sequence, eventTime,
    eventId: id(100 + sequence), commandId: id(200 + sequence), streamId, groupId: E2E.groupId, outletId: kitchen.outletId, stationId: screen.stationId,
    businessDay: { date: '2026-11-20', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 },
    actor: { kind: 'device', stationId: screen.stationId },
    trading: { mode: 'live' },
  });
  const ticket = (n: number, callNumber: number, dining: 'dine in' | 'takeaway') => {
    const placedAt = `2026-11-20T04:0${String(n)}:00.000Z`;
    const deadline = `2026-11-20T04:${String(8 + n).padStart(2, '0')}:00.000Z`;
    return envelope(n + 1, `2026-11-20T04:0${String(n)}:05.000Z`, 'kds ticket received', 2, {
      ticketId: id(10 + n), kiosk: `kiosk-${kitchen.run.slice(0, 10)}`, receivedAt: `2026-11-20T04:0${String(n)}:05.000Z`, restored: false, deadline, priority: null,
      units: [{ unit: { part: 'drink', position: 1 }, department: 'kitchen', cookSeconds: 240, startBy: `2026-11-20T04:0${String(4 + n)}:00.000Z` }],
      order: { orderId: id(20 + n), callNumber, dining, placedAt, receiptNumber: callNumber, bowls: [], snacks: [], drinks: [{ position: 1, item, count: 1 }] },
    });
  };
  const events = [ticket(0, 31, 'dine in'), ticket(1, 32, 'dine in'), ticket(2, 33, 'takeaway'), envelope(4, '2026-11-20T04:03:00.000Z', 'kds ticket started', 1, { ticketId: id(10) })];
  const upload = await request.post(`/api/g/${E2E.groupId}/station/ingest`, {
    headers: { station: screen.token },
    data: { streamId, after: 0, senderClock: new Date().toISOString(), unsent: 0, oldestUnsentAt: null, events },
  });
  expect({ status: upload.status(), body: (await upload.json()) as unknown }).toMatchObject({ status: 200, body: { cursor: events.length } });
}
