import { expect, test, type Locator, type Page } from '@playwright/test';
import { freshPhone } from '@makan/command-center/e2e';
import { joinThrough, passOf, pixelsOf, scannedOnScreen } from './helpers.ts';

/**
 * The member code in a phone browser that darkens pages itself. Chrome on
 * Android, with its auto-dark setting on, darkens a page that has no dark
 * look of its own, which paints a QR's white dark grey and its black light
 * grey: an inverted code, which a scanner may not read. Chromium's
 * WebContentsForceDark is that setting, and only the full Chromium has it,
 * not the headless shell, so the channel is set for the whole file. The page
 * around the codes is darkened; the codes are painted as drawn.
 */
test.use({ channel: 'chromium', colorScheme: 'dark', launchOptions: { args: ['--enable-features=WebContentsForceDark'] } });

const CARD = 'My tier and cashback';

test('with auto-dark on, the member code is painted black on white, on the card and opened big, and reads off the screen', async ({ page, request }) => {
  const phone = freshPhone();
  await joinThrough(page, request, {}, phone.typed, phone.e164);
  const card = page.getByRole('region', { name: CARD });
  await expect(card).toContainText('RM0.00');
  const pass = await passOf(page);

  // The setting is on: the card around the code is darkened.
  expect(meanLight(await pixelsOf(page, await card.screenshot({ scale: 'css' }))), 'the card painted dark').toBeLessThan(110);

  const small = page.getByTestId('member-qr');
  expect(await paintedModules(page, small), 'the card code').toEqual({ quiet: 'white', finder: 'black' });
  expect(await scannedOnScreen(small)).toBe(pass);

  await card.getByRole('button', { name: 'Show my member code bigger' }).click();
  const view = page.getByTestId('member-qr-scan-view');
  await view.evaluate((shown) => Promise.all(shown.getAnimations().map((fade) => fade.finished)));
  expect(meanLight(await pixelsOf(page, await view.screenshot({ scale: 'css' }))), 'the scan view painted white around the code').toBeGreaterThan(200);
  const big = view.getByTestId('member-qr-scan');
  expect(await paintedModules(page, big), 'the big code').toEqual({ quiet: 'white', finder: 'black' });
  expect(await scannedOnScreen(big)).toBe(pass);
});

/** How light a picture is on average, 0 (black) to 255 (white). */
function meanLight({ pixels }: { readonly pixels: Uint8ClampedArray }): number {
  let sum = 0;
  for (let at = 0; at < pixels.length; at += 4) sum += ((pixels[at] ?? 0) + (pixels[at + 1] ?? 0) + (pixels[at + 2] ?? 0)) / 3;
  return sum / (pixels.length / 4);
}

/** The colours a QR on screen is painted in: a pixel in its quiet zone and one in the middle of its top-left finder, each white, black or the colour it was painted. */
async function paintedModules(page: Page, svg: Locator): Promise<{ readonly quiet: string; readonly finder: string }> {
  const modules = Number((await svg.getAttribute('viewBox'))?.split(' ')[2]);
  const shot = await pixelsOf(page, await svg.screenshot({ scale: 'css' }));
  const module = shot.width / modules;
  const colour = (x: number, y: number) => {
    const at = (Math.floor(y * module) * shot.width + Math.floor(x * module)) * 4;
    const rgb = [shot.pixels[at] ?? 0, shot.pixels[at + 1] ?? 0, shot.pixels[at + 2] ?? 0];
    return rgb.every((value) => value === 255) ? 'white' : rgb.every((value) => value === 0) ? 'black' : `rgb(${rgb.join(', ')})`;
  };
  return { quiet: colour(1.5, 1.5), finder: colour(7.5, 7.5) };
}
