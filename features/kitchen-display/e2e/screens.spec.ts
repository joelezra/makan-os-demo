import { expect, test, type Page } from '@playwright/test';
import { goToTab, ownKitchen, openKitchen } from './own-kitchen.ts';

/** One kitchen screen's form on the Screens tab, by the screen's name. */
const screenForm = (page: Page, name: string) => page.getByRole('form', { name: `Save ${name}` });

/**
 * Two kitchen screens bound to the outlet, neither given a view yet. The
 * owner adds a Soup department, which the Screens tab offers at once with no
 * code, gives the first screen Soup only and makes the second the pass (the
 * whole order); both are still set after a reload.
 */
// Not tagged kitchen-display.views-setting: its user is the outlet manager, who cannot reach Kitchen yet; tag it once they can. The KDS booting into its view is read on the KDS, not here.
test("the group's owner gives each kitchen screen its view in Kitchen screens, a new department offered with no code, and both are still set after a reload", async ({ page }) => {
  const kitchen = await ownKitchen(page, { screens: 2 });
  const [soupScreen, pass] = kitchen.screens;
  if (soupScreen === undefined || pass === undefined) throw new Error('the outlet has no two screens');
  await openKitchen(page, kitchen, 'Departments', 'Kitchen departments');
  await page.getByRole('button', { name: 'Add a department' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a department' });
  await sheet.getByRole('textbox', { name: 'Department', exact: true }).fill('Soup');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();

  await goToTab(page, 'Screens', 'Kitchen screens');
  const first = screenForm(page, soupScreen.name);
  const shows = first.getByLabel('Shows', { exact: true });
  // No view yet: the screen shows the whole order, and Save asks for a pick first.
  await expect(shows.locator('option:checked')).toHaveText('Not set');
  await expect(shows).toHaveAccessibleDescription(/^Shows the whole order\./);
  await expect(shows.locator('option')).toHaveText(['Not set', 'The whole order (the pass)', 'Soup only']);
  await first.getByRole('button', { name: 'Save' }).click();
  await expect(shows).toHaveAccessibleDescription(/Pick what this screen shows\./);

  await shows.selectOption({ label: 'Soup only' });
  await first.getByRole('button', { name: 'Save' }).click();
  await expect(first.getByText('Saved', { exact: true })).toBeVisible();

  const second = screenForm(page, pass.name);
  await second.getByLabel('Shows', { exact: true }).selectOption({ label: 'The whole order (the pass)' });
  await second.getByRole('button', { name: 'Save' }).click();
  await expect(second.getByText('Saved', { exact: true })).toBeVisible();
  // The screen showing the whole order is the pass.
  await expect(page.getByText('Pass', { exact: true })).toHaveCount(1);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Kitchen screens' })).toBeVisible();
  await expect(shows.locator('option:checked')).toHaveText('Soup only');
  await expect(second.getByLabel('Shows', { exact: true }).locator('option:checked')).toHaveText('The whole order (the pass)');
  await expect(page.getByText('Pass', { exact: true })).toHaveCount(1);
});
