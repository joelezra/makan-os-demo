import { expect, test, type APIRequestContext } from '@playwright/test';
import { E2E } from '@makan/command-center/e2e';
import { fresh, openStockPage, rowOf, signInAsOwner } from './helpers.ts';

/** What the cloud answered a command: its outcome, and a refusal's name and detail. */
interface Answered {
  readonly result: { readonly outcome: string; readonly refusal?: string; readonly detail?: Readonly<Record<string, unknown>> };
}

/** Our ops import a file of stock lists for the demo group over HTTP, as their tooling does: `Ops <token>` issues `import stock lists` as the system. */
async function importAsOps(request: APIRequestContext, file: object): Promise<Answered> {
  const answer = await request.post(`/api/g/${E2E.groupId}/wms/import-stock-lists`, { data: file, headers: { authorization: `Ops ${E2E.opsToken}` } });
  return (await answer.json()) as Answered;
}

/**
 * The owner's read of an import, not the import journey: the import is our
 * ops' direct call with the ops token, never the owner's screen, so the
 * recipe proves wms.import-items (checks/set-up.recipes.ts) and this test is
 * tagged with no journey (decision D-050 pick 8).
 */
test("the owner's read of an import: our ops import a file of stock items and suppliers, and the owner reads the imported item and the import, with the system its codes came from, on Stock items; a file with a failing row is refused whole, its rows listed with their reasons, and none of it lands", async ({ page, request }) => {
  const run = fresh();
  const item = { code: `I${run}`, name: `Lamb slices ${run}` };
  const good = await importAsOps(request, {
    sourceSystem: 'autocount',
    items: [{ code: item.code, name: item.name, baseUnit: 'gram', category: 'Self-serve counter', packSizes: 'carton = 5000', sourceId: `LAMB-${run}` }],
    suppliers: [{ code: `IS${run}`, name: `Sin Ma Trading ${run}`, sourceId: `400-${run}` }],
  });
  expect(good.result.outcome).toBe('accepted');

  const bad = await importAsOps(request, {
    sourceSystem: 'autocount',
    items: [
      { code: `B${run}`, name: `Pork belly ${run}`, baseUnit: 'gram', category: 'Self-serve counter' },
      { code: `C${run}`, name: `Chicken wings ${run}`, baseUnit: 'kilo', category: 'Self-serve counter' },
    ],
    suppliers: [],
  });
  // Refused whole: the failing row is listed with its line in the sheet (the header is line 1), its code, its reason and the cell.
  expect(bad.result).toMatchObject({ outcome: 'refused', refusal: 'rows refused', detail: { 'items.3.code': `C${run}`, 'items.3.reason': 'unknown base unit', 'items.3.value': 'kilo' } });

  await signInAsOwner(page);
  await openStockPage(page, 'Stock items');
  const row = rowOf(page, item.name);
  await expect(row).toContainText(item.code);
  await expect(row).toContainText('Grams');
  await expect(row).toContainText('carton = 5,000 g');
  await expect(row).toContainText(`LAMB-${run}`);
  // Nothing of the refused file landed, its good row neither.
  await expect(rowOf(page, `Pork belly ${run}`)).toHaveCount(0);
  await expect(rowOf(page, `Chicken wings ${run}`)).toHaveCount(0);

  // The import that landed, the newest first: its codes from AutoCount, one item added and one supplier added.
  const imports = page.getByRole('region', { name: 'Imports from a file' });
  const newest = imports.getByRole('row').filter({ has: page.getByRole('cell') }).first();
  const cells = newest.getByRole('cell');
  await expect(cells.nth(1)).toHaveText(/AutoCount$/);
  await expect(cells.nth(2)).toHaveText(/(?<!\d)1 added, 0 changed$/);
  await expect(cells.nth(3)).toHaveText(/(?<!\d)1 added, 0 changed$/);
  await expect(cells.nth(4)).toHaveText(/(?<!\d)0$/);
});
