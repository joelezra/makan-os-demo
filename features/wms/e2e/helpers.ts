import { randomInt } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { E2E, openFromMenu } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';

/**
 * What the WMS journeys share. The e2e cloud is shared by every test of a
 * run (the phone and desktop projects run each journey in turn), and a code
 * is the group's for good, so each run of a test takes codes and names of
 * its own (`fresh`).
 */

/** Letters and digits no other run of a test has drawn, for codes and names: "k3f9q2". */
export const fresh = (): string => `${Date.now().toString(36).slice(-4)}${randomInt(36 ** 3).toString(36).padStart(3, '0')}`.toUpperCase();

/** Signs in as the demo group's owner, landing on Home. */
export async function signInAsOwner(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

/** Opens a WMS page from the staff menu, as the owner does, and waits for its title. */
export async function openStockPage(page: Page, name: 'Stock items' | 'Suppliers' | 'Stock locations' | 'Recipes' | 'Stock on hand' | 'Waste' | 'Counts' | 'Stock months'): Promise<void> {
  await openFromMenu(page, name);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

/** The list's row that names `text` (an item's or a supplier's name). */
export const rowOf = (page: Page, text: string) => page.getByRole('row').filter({ hasText: text });

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

/** Sends a command as the signed-in owner; what it answered, and the first event's field `field` when it is accepted. */
export async function send(page: Page, feature: string, command: string, data: object, field?: string): Promise<string> {
  const { result } = (await (await page.request.post(`/api/g/${E2E.groupId}/${feature}/${command}`, { data })).json()) as Answer;
  expect(result.outcome).toBe('accepted');
  return field === undefined ? result.outcome : String(result.events?.[0]?.payload[field]);
}

/**
 * A warehouse of its own for this run (its own legal entity, so nothing
 * another run does touches it) holding `grams` g of a gram item of its own
 * at RM 3.00 a kg, from an opening balance on `day` (today if not given): their names, and their ids for a journey that sends commands about them.
 */
export async function stockedWarehouse(page: Page, run: string, grams: number, day?: string): Promise<{ readonly warehouse: string; readonly item: string; readonly stockLocationId: string; readonly stockItemId: string }> {
  const ssmNumber = `202601${String(randomInt(100_000, 999_999))}`;
  const legalEntityId = await send(page, ORGANISATION.feature, ORGANISATION.setLegalEntity, { registeredName: `KM Stock ${run} Sdn. Bhd.`, ssmNumber, oldSsmNumber: null, tin: 'C1234567890', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' }, contactNumber: '+60123450100' }, 'legalEntityId');
  const warehouse = `Store ${run}`;
  const item = `Dried chilli ${run}`;
  const stockLocationId = await send(page, 'wms', 'add-warehouse', { legalEntityId, name: warehouse, address: 'Lot 12, Jalan Utas 15/7, Shah Alam' }, 'stockLocationId');
  const stockItemId = await send(page, 'wms', 'add-stock-item', { code: `C${run}`, name: item, baseUnit: 'gram', category: 'other' }, 'stockItemId');
  await send(page, 'wms', 'record-opening-balance', { stockLocationId, ...(day !== undefined && { day }), lines: [{ stockItemId, baseUnits: grams, costSen: (grams * 300) / 1000 }] });
  return { warehouse, item, stockLocationId, stockItemId };
}
