import { expect, test } from '@playwright/test';
import { ownKitchen, openKitchen } from './own-kitchen.ts';

const SAVED = 'Saved. Every kitchen screen of the outlet shows it now.';

// Not tagged kitchen-display.thresholds-setting: its user is the outlet manager, who cannot reach Kitchen yet; tag it once they can. Open tickets recolouring is read on the KDS, not here.
test("the group's owner changes an outlet's yellow and red minutes in Kitchen settings: red before yellow is refused at its field, the change is saved and still there after a reload", async ({ page }) => {
  const kitchen = await ownKitchen(page);
  await openKitchen(page, kitchen, 'Settings', 'Kitchen settings');

  const yellow = page.getByRole('textbox', { name: 'Yellow after, minutes', exact: true });
  const red = page.getByRole('textbox', { name: 'Red after, minutes', exact: true });
  // An outlet that never saved its settings runs the defaults.
  await expect(yellow).toHaveValue('6');
  await expect(red).toHaveValue('10');

  await yellow.fill('12');
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(red).toHaveAccessibleDescription(/Overdue must come later than the warning\./);
  await expect(page.getByText(SAVED)).toBeHidden();

  await red.fill('15');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(SAVED)).toBeVisible();
  await expect(red).not.toHaveAccessibleDescription(/Overdue must come later than the warning\./);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Kitchen settings' })).toBeVisible();
  await expect(yellow).toHaveValue('12');
  await expect(red).toHaveValue('15');
});

// Not tagged kitchen-display.language-setting: its user is the outlet manager, who cannot reach Kitchen yet; tag it once they can. Item names in the language are read on the KDS, not here.
test("the group's owner sets an outlet's kitchen screens to Malay in Kitchen settings, and it is saved and still Malay after a reload", async ({ page }) => {
  const kitchen = await ownKitchen(page);
  await openKitchen(page, kitchen, 'Settings', 'Kitchen settings');

  const language = page.getByLabel('Language', { exact: true });
  await expect(language.locator('option')).toHaveText(['English', 'Malay', 'Chinese']);
  await expect(language.locator('option:checked')).toHaveText('English');

  await language.selectOption({ label: 'Malay' });
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(SAVED)).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Kitchen settings' })).toBeVisible();
  await expect(language.locator('option:checked')).toHaveText('Malay');
});
