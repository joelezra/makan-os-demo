import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { E2E } from './fixture.ts';

/**
 * The top bar's account button stays whole at every width a staff member
 * opens the command center at: the avatar and the chevron inside the window
 * and the header, a long email cut with an ellipsis where the bar has room
 * to write it, ending 8 px of empty columns before the chevron's ink, the ask
 * field and the language button as tall as the button and level with it, the
 * two chevrons one size and one colour, and no sideways scroll. Signed in
 * with an address longer than the button can show.
 */
const PASSWORD = 'long email password for e2e only';
const WIDTHS = [360, 640, 700, 1024, 1440] as const;
/** The bar writes the email from this width (the sidebar's breakpoint, kit.css). */
const EMAIL_FROM = 1024;

/** A new outlet manager of the counter outlet (read from its manager's session) with a long address, added by the owner. */
async function longEmailStaff(browser: Browser): Promise<string> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, E2E.outletManager.email, E2E.outletManager.password);
  const { outletIds } = ((await (await page.request.get('/api/auth/session')).json()) as { staff: { outletIds: readonly string[] } }).staff;
  await signIn(page, E2E.staff.email, E2E.staff.password);
  const email = `tester-${randomUUID().slice(0, 8)}@ngj-command-center-testing.example`;
  const added = await page.request.post(`/api/g/${E2E.groupId}/staff-accounts`, { data: { email, password: PASSWORD, role: 'outlet-manager', outletIds } });
  expect(added.status()).toBe(201);
  await context.close();
  return email;
}

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('not on screen');
  return box;
}

function expectInside(inner: Box, outer: Box, what: string): void {
  expect.soft(inner.x, `${what}: left edge`).toBeGreaterThanOrEqual(outer.x - 0.5);
  expect.soft(inner.y, `${what}: top edge`).toBeGreaterThanOrEqual(outer.y - 0.5);
  expect.soft(inner.x + inner.width, `${what}: right edge`).toBeLessThanOrEqual(outer.x + outer.width + 0.5);
  expect.soft(inner.y + inner.height, `${what}: bottom edge`).toBeLessThanOrEqual(outer.y + outer.height + 0.5);
}

/**
 * Which columns of a clip of the page hold ink: a pixel off the clip's
 * top-left colour by more than antialiasing's faint edge. Decoded in the
 * page, which has an image decoder and a canvas.
 */
async function inkColumns(page: Page, clip: Box): Promise<readonly boolean[]> {
  const png = await page.screenshot({ clip, scale: 'css' });
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const pen = new OffscreenCanvas(image.width, image.height).getContext('2d');
    if (pen === null) throw new Error('no canvas');
    pen.drawImage(image, 0, 0);
    const { data } = pen.getImageData(0, 0, image.width, image.height);
    const off = (x: number, y: number) => {
      const at = (y * image.width + x) * 4;
      return Math.max(Math.abs((data[at] ?? 0) - (data[0] ?? 0)), Math.abs((data[at + 1] ?? 0) - (data[1] ?? 0)), Math.abs((data[at + 2] ?? 0) - (data[2] ?? 0)));
    };
    return Array.from({ length: image.width }, (_, x) => Array.from({ length: image.height }, (_, y) => off(x, y)).some((difference) => difference > 48));
  }, png.toString('base64'));
}

/** The empty columns between the last ink of the email (its ellipsis) and the first ink of the chevron. */
async function ellipsisToChevron(page: Page, written: Locator, chevron: Locator): Promise<number> {
  const text = await boxOf(written);
  const arrow = await boxOf(chevron);
  const left = Math.floor(text.x) - 4;
  const ink = await inkColumns(page, { x: left, y: Math.floor(arrow.y), width: Math.ceil(arrow.x + arrow.width) - left, height: Math.ceil(arrow.height) });
  const textEnd = ink.findLastIndex((inked, x) => inked && left + x < arrow.x);
  const arrowStart = ink.findIndex((inked, x) => inked && left + x >= arrow.x);
  return arrowStart - textEnd - 1;
}

/** The button's gap between its parts (gap-s2). */
const GAP = 8;
/** The widest the written email may be (max-w-[14rem], frame.tsx). */
const EMAIL_CAP = 224;

test('the account button fits in the top bar at every width, a long email cut with an ellipsis', async ({ browser, page }) => {
  const email = await longEmailStaff(browser);
  await signIn(page, email, PASSWORD);

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 780 });
    const header = page.getByRole('banner');
    const button = header.getByRole('button', { name: `Account: ${email}` });
    await expect(button).toBeVisible();
    const viewport = { x: 0, y: 0, width, height: 780 };
    const headerBox = await boxOf(header);
    const buttonBox = await boxOf(button);
    const chevronBox = await boxOf(button.locator('svg').last());
    expectInside(buttonBox, viewport, `${String(width)} px: the button in the window`);
    expectInside(buttonBox, headerBox, `${String(width)} px: the button in the header`);
    expectInside(chevronBox, viewport, `${String(width)} px: the chevron in the window`);
    expectInside(chevronBox, buttonBox, `${String(width)} px: the chevron in the button`);

    const others = [
      { what: 'the ask field', control: header.getByRole('textbox', { name: /^Ask or search/ }) },
      { what: 'the language button', control: header.getByRole('button', { name: 'Switch language' }) },
    ];
    for (const { what, control } of others) {
      if (!(await control.isVisible())) continue;
      const box = await boxOf(control);
      expect.soft(box.height, `${String(width)} px: ${what} as tall as the account button`).toBe(buttonBox.height);
      expect.soft(box.y, `${String(width)} px: ${what} level with the account button`).toBe(buttonBox.y);
    }

    const languageChevron = header.getByRole('button', { name: 'Switch language' }).locator('svg').last();
    const languageChevronBox = await boxOf(languageChevron);
    expect.soft(languageChevronBox.width, `${String(width)} px: both chevrons as wide`).toBe(chevronBox.width);
    expect.soft(languageChevronBox.height, `${String(width)} px: both chevrons as tall`).toBe(chevronBox.height);
    const colourOf = (chevron: Locator) => chevron.evaluate((element) => getComputedStyle(element).color);
    expect.soft(await colourOf(languageChevron), `${String(width)} px: both chevrons one colour`).toBe(await colourOf(button.locator('svg').last()));

    const written = button.getByText(email.slice(0, 15));
    if (width >= EMAIL_FROM) {
      await expect(written).toBeVisible();
      expectInside(await boxOf(written), buttonBox, `${String(width)} px: the email in the button`);
      const shown = await written.evaluate((element) => ({ text: element.textContent, spills: element.scrollWidth > element.clientWidth, width: element.getBoundingClientRect().width }));
      expect.soft(shown.text.endsWith('…') && email.startsWith(shown.text.slice(0, -1)), `${String(width)} px: the long email is cut to its start and an ellipsis (${shown.text})`).toBe(true);
      expect.soft(shown.spills, `${String(width)} px: the cut email fits its box, no second cut`).toBe(false);
      expect.soft(shown.width, `${String(width)} px: the email no wider than its cap`).toBeLessThanOrEqual(EMAIL_CAP);
      const gap = await ellipsisToChevron(page, written, button.locator('svg').last());
      expect.soft(gap, `${String(width)} px: ellipsis to chevron, in px of empty columns`).toBeGreaterThanOrEqual(GAP - 1);
      expect.soft(gap, `${String(width)} px: ellipsis to chevron, in px of empty columns`).toBeLessThanOrEqual(GAP + 1);
    } else {
      await expect(written).toBeHidden();
    }
    const sideways = await page.evaluate(() => ({ scroll: document.scrollingElement?.scrollWidth ?? 0, inner: window.innerWidth }));
    expect.soft(sideways.scroll, `${String(width)} px: no sideways scroll`).toBeLessThanOrEqual(sideways.inner);
  }
});
