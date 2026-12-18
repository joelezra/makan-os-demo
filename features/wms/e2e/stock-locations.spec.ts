import { randomInt } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { E2E } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { fresh, openStockPage, rowOf, signInAsOwner } from './helpers.ts';

/**
 * Outlet stock locations prove no journey yet: wms.stock-locations waits for
 * the warehouse (board task #368). An outlet has one stock location in use
 * at a time (one whose location was ended may be given a new one, D-050)
 * and the e2e cloud is shared by every run of this test (the phone and
 * desktop projects, side by side), so the counter outlet's is added by the
 * first run to get there and renamed by every run.
 */
test("the owner adds the counter outlet's stock location from the menu, picking the outlet, then renames and readdresses it, and the list shows the outlet's name beside it", async ({ page }) => {
  const run = fresh();
  const outlet = E2E.outletManager.outlet;
  await signInAsOwner(page);
  await openStockPage(page, 'Stock locations');

  const add = page.getByRole('button', { name: 'Add stock location' });
  const listed = page.getByRole('row').filter({ hasText: outlet });
  await expect(add.or(listed).first()).toBeVisible();
  if ((await listed.count()) === 0) {
    await add.click();
    const sheet = page.getByRole('dialog', { name: 'Add a stock location' });
    await sheet.getByLabel('Outlet').selectOption({ label: outlet });
    await sheet.getByLabel('Name', { exact: true }).fill(`Counter store ${run}`);
    await sheet.getByLabel('Address').fill('Lot 3, TRX, Kuala Lumpur');
    await sheet.getByRole('button', { name: 'Add stock location' }).click();
    // The other project's run may add it first: then the outlet's one is refused in words, and the list shows theirs.
    const taken = sheet.getByText('This outlet already has a stock location in use');
    await expect(page.getByRole('status').filter({ hasText: `Counter store ${run} is added.` }).or(taken)).toBeVisible();
    if (await taken.isVisible()) await page.reload();
  }
  await expect(listed).toHaveCount(1);

  await listed.getByRole('button').click();
  const sheet = page.getByRole('dialog');
  const was = await sheet.getByLabel('Name', { exact: true }).inputValue();
  await sheet.getByLabel('Name', { exact: true }).fill(`Counter back room ${run}`);
  await sheet.getByLabel('Address').fill(`Lot ${run}, TRX, Kuala Lumpur`);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: `Counter back room ${run} is saved.` })).toBeVisible();
  // The other project's run may rename it again right after this save: the outlet's row then shows its name, never the one before.
  await expect(async () => {
    await page.reload();
    const shown = await listed.innerText();
    expect(shown).toContain(outlet);
    expect(shown).not.toContain(was);
    if (shown.includes(`Counter back room ${run}`)) expect(shown).toContain(`Lot ${run}, TRX, Kuala Lumpur`);
  }).toPass();
});

test('the owner adds a warehouse, picking the legal entity that owns its stock; a name another stock location bears is refused in plain words, and a warehouse no longer used stays listed', async ({ page }) => {
  const run = fresh();
  await signInAsOwner(page);
  const ssmNumber = `202601${String(randomInt(100_000, 999_999))}`;
  const company = `KM Stock ${run} Sdn. Bhd.`;
  const set = await page.request.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/${ORGANISATION.setLegalEntity}`, {
    data: { registeredName: company, ssmNumber, oldSsmNumber: null, tin: 'C1234567890', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' }, contactNumber: '+60123450100' },
  });
  expect(((await set.json()) as { readonly result: { readonly outcome: string } }).result.outcome).toBe('accepted');
  await openStockPage(page, 'Stock locations');

  const name = `KM warehouse ${run}`;
  await page.getByRole('button', { name: 'Add warehouse' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a warehouse' });
  await sheet.getByLabel('Legal entity').selectOption({ label: company });
  await sheet.getByLabel('Name', { exact: true }).fill(name);
  await sheet.getByLabel('Address').fill('Lot 12, Jalan Utas 15/7, Shah Alam');
  await sheet.getByRole('button', { name: 'Add warehouse' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${name} is added.` })).toBeVisible();
  const row = rowOf(page, name);
  await expect(row).toContainText('Warehouse');
  await expect(row).toContainText('Lot 12, Jalan Utas 15/7, Shah Alam');

  await page.getByRole('button', { name: 'Add warehouse' }).click();
  await sheet.getByLabel('Legal entity').selectOption({ label: company });
  await sheet.getByLabel('Name', { exact: true }).fill(name.toLowerCase());
  await sheet.getByLabel('Address').fill('Lot 14, Jalan Utas 15/7, Shah Alam');
  await sheet.getByRole('button', { name: 'Add warehouse' }).click();
  await expect(sheet.getByText(`Another stock location is called "${name.toLowerCase()}" already.`)).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: `Open ${name}` }).click();
  const warehouseSheet = page.getByRole('dialog', { name });
  await expect(warehouseSheet).toContainText(company);
  await warehouseSheet.getByRole('button', { name: 'Stop using', exact: true }).click();
  await warehouseSheet.getByRole('button', { name: 'Stop using it' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${name} is no longer used.` })).toBeVisible();
  await expect(row).toContainText('No longer used');
});
