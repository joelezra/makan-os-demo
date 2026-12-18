import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { freshPhone } from '@makan/command-center/e2e';
import { joinThrough, openMembers, signIn } from './helpers.ts';

/**
 * The Members page's Filters sheet on a staff phone (Joel's iPhone, 4
 * November): gender offers only what sign-up asks, as every member gives
 * one, and a filter's list closes when its box is tapped again or the sheet
 * is tapped beside it, as a phone's own select does, without picking a value.
 */

/** A member joins (the list shows Filters once it holds one), then a manager opens the Filters sheet on a 390 px phone. */
async function openFilters(page: Page, request: APIRequestContext): Promise<Locator> {
  await page.setViewportSize({ width: 390, height: 844 });
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  await expect(page.getByTestId('member-qr')).toBeVisible();
  await signIn(page);
  await openMembers(page);
  await page.getByRole('button', { name: 'Filters' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filters' });
  await expect(sheet.getByRole('combobox', { name: 'Gender' })).toBeVisible();
  // Tapped where it rests, not part way through sliding in.
  await sheet.evaluate((panel) => Promise.all(panel.getAnimations({ subtree: true }).map((slide) => slide.finished)));
  return sheet;
}

/** The open list where it rests, popped in, as a person sees it before tapping again. */
async function opened(page: Page): Promise<void> {
  const list = page.getByRole('listbox');
  await expect(list).toBeVisible();
  await list.evaluate((card) => Promise.all(card.getAnimations({ subtree: true }).map((pop) => pop.finished)));
}

test('gender, age and birthday month offer no "Not given": sign-up asks all three', async ({ page, request }) => {
  const sheet = await openFilters(page, request);
  const choicesOf = async (name: string) => {
    await sheet.getByRole('combobox', { name }).click();
    const options = await page.getByRole('option').allTextContents();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toBeHidden();
    return options;
  };
  expect(await choicesOf('Gender')).toEqual(['All genders', 'Female', 'Male']);
  expect(await choicesOf('Age')).toEqual(['All ages', 'Under 18', '18 to 24', '25 to 34', '35 to 44', '45 to 54', '55 and over']);
  expect(await choicesOf('Birthday month')).toEqual(['Any month', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
});

test('on a phone, tapping an open filter again, or the sheet beside it, closes its list and keeps the value', async ({ page, request, isMobile }) => {
  test.skip(!isMobile, 'a tap is a touch');
  const sheet = await openFilters(page, request);
  const gender = sheet.getByRole('combobox', { name: 'Gender' });
  const list = page.getByRole('listbox');
  /**
   * Where a finger lands on this, measured while no list is open: an open list
   * hides the sheet from the accessibility tree and takes the page's pointer
   * events, so the second tap is a finger on the screen, as Joel's was.
   */
  const spotOf = async (target: Locator) => {
    const box = await target.boundingBox();
    if (box === null) throw new Error('not on screen');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const box = await spotOf(gender);
  const title = await spotOf(sheet.getByText('Filters', { exact: true }));

  await gender.tap();
  await opened(page);
  await page.touchscreen.tap(box.x, box.y);
  await expect(list, 'a second tap on the box closes the list').toBeHidden();
  await expect(gender).toHaveText('All genders');

  await gender.tap();
  await opened(page);
  await page.touchscreen.tap(title.x, title.y);
  await expect(list, 'a tap beside the list closes it').toBeHidden();
  await expect(sheet, 'and leaves the sheet open').toBeVisible();
  await expect(gender).toHaveText('All genders');

  // A tap on the field's label after that opens the list, as a tap on the box does.
  await sheet.getByText('Gender', { exact: true }).tap();
  await opened(page);
  await page.touchscreen.tap(box.x, box.y);
  await expect(list).toBeHidden();

  // The list still works: a tap opens it, a tap on a value picks it and closes it.
  await gender.tap();
  await page.getByRole('option', { name: 'Female' }).tap();
  await expect(list).toBeHidden();
  await expect(gender).toHaveText('Female');
});

test('with a mouse and keys, a filter opens, closes on a second click and picks from the keyboard', async ({ page, request, isMobile }) => {
  test.skip(isMobile, 'a mouse and a keyboard');
  const sheet = await openFilters(page, request);
  const gender = sheet.getByRole('combobox', { name: 'Gender' });
  const list = page.getByRole('listbox');
  const box = await gender.boundingBox();
  if (box === null) throw new Error('not on screen');

  await gender.click();
  await opened(page);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(list, 'a second click on the box closes the list').toBeHidden();

  await gender.focus();
  await page.keyboard.press('Enter');
  await opened(page);
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(sheet).toBeVisible();
  await expect(gender).toBeFocused();
  await page.keyboard.press('Enter');
  await opened(page);
  await expect(page.getByRole('option', { name: 'All genders' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('option', { name: 'Female' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(list).toBeHidden();
  await expect(gender).toHaveText('Female');
});
