import { randomInt } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { cliName } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { AddStockItem, AddSupplier, AddWarehouse, RecordOpeningBalance, feature as wms } from '../../wms/domain/index.ts';

/** Letters and digits no other run of a test has drawn, for codes and names: "K3F9Q2". The e2e cloud is shared by every test of a run, so each run takes names of its own. */
export const fresh = (): string => `${Date.now().toString(36).slice(-4)}${randomInt(36 ** 3).toString(36).padStart(3, '0')}`.toUpperCase();

/** Signs in as the demo group's owner, landing on Home. */
export async function signInAsOwner(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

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
 * A warehouse of this run's own (its own legal entity) holding `grams` g of a
 * gram item of its own: their names, and their ids for the commands about them.
 */
export async function stockedWarehouse(page: Page, run: string, grams: number): Promise<{ readonly warehouse: string; readonly item: string; readonly stockLocationId: string; readonly stockItemId: string }> {
  const ssmNumber = `202601${String(randomInt(100_000, 999_999))}`;
  const legalEntityId = await send(page, ORGANISATION.feature, ORGANISATION.setLegalEntity, { registeredName: `KM Supply ${run} Sdn. Bhd.`, ssmNumber, oldSsmNumber: null, tin: 'C1234567890', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' }, contactNumber: '+60123450100' }, 'legalEntityId');
  const warehouse = `Store ${run}`;
  const item = `Dried chilli ${run}`;
  const stockLocationId = await send(page, wms.name, cliName(AddWarehouse.kind), { legalEntityId, name: warehouse, address: 'Lot 12, Jalan Utas 15/7, Shah Alam' }, 'stockLocationId');
  const stockItemId = await send(page, wms.name, cliName(AddStockItem.kind), { code: `C${run}`, name: item, baseUnit: 'gram', category: 'other' }, 'stockItemId');
  await send(page, wms.name, cliName(RecordOpeningBalance.kind), { stockLocationId, lines: [{ stockItemId, baseUnits: grams, costSen: (grams * 300) / 1000 }] });
  return { warehouse, item, stockLocationId, stockItemId };
}

/** A supplier of this run's own, named `Ah Seng <run>`: its id. */
export async function addedSupplier(page: Page, run: string): Promise<string> {
  return send(page, wms.name, cliName(AddSupplier.kind), { code: `P${run}`, name: `Ah Seng ${run}`, sourceIds: {} }, 'supplierId');
}
