import { expect, test, type Page } from '@playwright/test';
import { goToTab, ownKitchen, openKitchen } from './own-kitchen.ts';

/** The table row whose first column's button opens `opens` (Change Soup, Cooking Lime tea). */
const row = (page: Page, opens: string) => page.getByRole('row').filter({ has: page.getByRole('button', { name: opens, exact: true }) });

/** The row reads `cells` in order: its first cell's words, then each other cell as a screen reader names it (on a phone each cell also shows its column's label, hidden from the reader). */
async function expectRow(page: Page, opens: string, [first, ...rest]: readonly string[]): Promise<void> {
  const cells = row(page, opens).getByRole('cell');
  await expect(cells).toHaveCount(rest.length + 1);
  await expect(cells.nth(0)).toHaveText(first ?? '');
  for (const [index, name] of rest.entries()) await expect(cells.nth(index + 1)).toHaveAccessibleName(name);
}

/**
 * The owner sets up an outlet's kitchen in the command center: the outlet
 * runs the starter Kitchen until the first department is added, which
 * replaces it and takes the items no department names; a second one added
 * beside it does not take them. Then a drink goes to the second department
 * with a cook time of its own, and the other drink stays with the first at
 * its usual time.
 */
// Not tagged kitchen-display.departments-setting: its user is the outlet manager, who cannot reach Kitchen yet; tag it once they can. The KDS queueing by them is read on the KDS, not here.
test("the group's owner adds an outlet's kitchen departments, replacing the starter Kitchen, and gives a drink its department and cook time, still set after a reload", async ({ page }) => {
  const kitchen = await ownKitchen(page, { drinks: ['Lime tea', 'Barley'] });
  const lime = kitchen.items['Lime tea']?.name ?? '';
  const barley = kitchen.items['Barley']?.name ?? '';
  await openKitchen(page, kitchen, 'Departments', 'Kitchen departments');
  await expect(page.getByText('This outlet runs one department, Kitchen, until you add your own. The first one you add replaces it.')).toBeVisible();

  const add = async (name: string, cooks: string, seconds: string) => {
    await page.getByRole('button', { name: 'Add a department' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add a department' });
    await sheet.getByRole('textbox', { name: 'Department', exact: true }).fill(name);
    await sheet.getByRole('textbox', { name: 'Cooks at once', exact: true }).fill(cooks);
    await sheet.getByRole('textbox', { name: 'Usual cook time, seconds', exact: true }).fill(seconds);
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toBeHidden();
  };
  await add('Soup', '2', '300');
  await expect(page.getByText('This outlet runs one department, Kitchen, until you add your own.', { exact: false })).toBeHidden();
  await add('Drinks', '1', '60');

  // Name, cooks at once, usual cook time, takes other items, own targets.
  await expectRow(page, 'Change Soup', ['Soup', '2', '5 minutes', 'Yes', "The outlet's"]);
  await expectRow(page, 'Change Drinks', ['Drinks', '1', '1 minute', 'No', "The outlet's"]);
  await expect(row(page, 'Change Kitchen')).toHaveCount(0);

  await goToTab(page, 'Items', 'Item cooking');
  // Item, department, cook time: an item no department names goes to the one that takes other items, at its usual time.
  await expectRow(page, `Cooking ${lime}`, [lime, 'Soup (takes other items)', 'Usual (5 minutes)']);
  await page.getByRole('button', { name: `Cooking ${lime}` }).click();
  const sheet = page.getByRole('dialog', { name: `Cooking ${lime}` });
  await sheet.getByLabel('Department', { exact: true }).selectOption({ label: 'Drinks' });
  await sheet.getByRole('textbox', { name: 'Own cook time, seconds', exact: true }).fill('90');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  await expectRow(page, `Cooking ${lime}`, [lime, 'Drinks', '90 seconds']);
  await expectRow(page, `Cooking ${barley}`, [barley, 'Soup (takes other items)', 'Usual (5 minutes)']);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Item cooking' })).toBeVisible();
  await expectRow(page, `Cooking ${lime}`, [lime, 'Drinks', '90 seconds']);
  await goToTab(page, 'Departments', 'Kitchen departments');
  await expectRow(page, 'Change Drinks', ['Drinks', '1', '1 minute', 'No', "The outlet's"]);
});
