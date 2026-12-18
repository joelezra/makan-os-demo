import { expect, test, type Page } from '@playwright/test';
import { E2E, journey } from '@makan/command-center/e2e';
import { fresh, openStockPage, rowOf, send, signInAsOwner, stockedWarehouse } from './helpers.ts';

interface ScopesRow {
  readonly scopes: readonly { readonly countScopeId: string }[] | null;
  readonly stockItems: readonly { readonly stockItemId: string; readonly name: string }[];
}

async function addScopeSetWholeUntilListed(page: Page, run: string, item: string): Promise<string> {
  const name = `Chilli shelf ${run}`;
  await expect(async () => {
    const answer = (await (await page.request.get(`/api/g/${E2E.groupId}/wms/show/count-scopes`)).json()) as { readonly result: { readonly rows: readonly ScopesRow[] } };
    const row = answer.result.rows[0];
    const stockItemId = row?.stockItems.find((each) => each.name === item)?.stockItemId;
    expect(stockItemId).toBeDefined();
    const scopes = row?.scopes ?? [{ countScopeId: 'every-item', name: 'Every item', covers: { kind: 'every stock item' } }];
    if (!scopes.some((scope) => scope.countScopeId === `shelf-${run.toLowerCase()}`)) await send(page, 'wms', 'set-count-scopes', { scopes: [...scopes, { countScopeId: `shelf-${run.toLowerCase()}`, name, covers: { kind: 'stock items', stockItemIds: [stockItemId] } }] });
    const again = (await (await page.request.get(`/api/g/${E2E.groupId}/wms/show/count-scopes`)).json()) as { readonly result: { readonly rows: readonly ScopesRow[] } };
    expect(again.result.rows[0]?.scopes?.some((scope) => scope.countScopeId === `shelf-${run.toLowerCase()}`)).toBe(true);
  }).toPass();
  return name;
}

test("the owner starts a count at a warehouse from a count scope, is stopped in words while an item on the sheet has no figure, keys the sheet and finishes it: the count lists the difference and stock on hand becomes what was counted", journey('wms.count-stock', 'wms.count-sheet'), async ({ page }) => {
  const run = fresh();
  await signInAsOwner(page);
  const { warehouse, item } = await stockedWarehouse(page, run, 5_000);
  const scope = await addScopeSetWholeUntilListed(page, run, item);
  await openStockPage(page, 'Counts');

  await page.getByRole('button', { name: 'Start a count' }).click();
  const start = page.getByRole('dialog', { name: 'Start a count' });
  await start.getByLabel('Stock location').selectOption({ label: warehouse });
  await start.getByLabel('Count scope').selectOption({ label: scope });
  await start.getByRole('button', { name: 'Start a count' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Count started.' })).toBeVisible();

  const row = rowOf(page, warehouse);
  await expect(row).toContainText('Open');
  await expect(row).toContainText('0 of 1 keyed');
  await row.getByRole('button').click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Finish count', exact: true }).click();
  await sheet.getByRole('button', { name: 'Finish it now' }).click();
  await expect(sheet.getByText('on the sheet have no counted figure yet')).toBeVisible();

  await sheet.getByLabel(`${item}, in grams`).fill('4200');
  await sheet.getByRole('button', { name: 'Save counted figures' }).click();
  await expect(sheet.getByRole('status').filter({ hasText: 'Counted figures saved.' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Finish count', exact: true }).click();
  await sheet.getByRole('button', { name: 'Finish it now' }).click();
  await expect(sheet.getByRole('status').filter({ hasText: 'Count finished.' })).toBeVisible();
  await expect(sheet).toContainText(`${item}: expected 5,000 g, counted 4,200 g, difference -800 g`);
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(row).toContainText('1 item differs');

  await openStockPage(page, 'Stock on hand');
  await page.getByLabel('Stock location').selectOption({ label: warehouse });
  await expect(rowOf(page, item)).toContainText('4,200 g');
});
