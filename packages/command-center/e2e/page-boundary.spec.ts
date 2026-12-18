import { expect, test, type Page } from '@playwright/test';
import { publicPages } from './banner.ts';
import { E2E } from './fixture.ts';

/**
 * Every routed page sits in the kit's PageBoundary (src/kit/boundary.tsx):
 * a page that throws, or whose file will not load, shows "Something went
 * wrong" with Retry in the page's language, never a blank page. A file that
 * will not load is first loaded once more with the page, as after a deploy;
 * a second failure shows the boundary instead of reloading again.
 */
const page0 = publicPages('', E2E.groupId).find((page) => page.entry === 'app');
if (page0 === undefined) throw new Error('no public page to open');
const opened = page0.url;
/** The bundle file of the page `opened` names: its page file, and so its chunk, is named after its route id (join). */
const chunk = new RegExp(`/assets/${page0.id.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}-[^/]+\\.js$`, 'i');

function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

test('a page that throws while it draws shows "Something went wrong" and Retry, and logs the error', async ({ page }) => {
  const errors = errorsOf(page);
  await page.route(chunk, (route) => route.fulfill({ contentType: 'text/javascript', body: "export default function Page() { throw new Error('a page that throws'); }" }));
  await page.goto(opened);
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
  await expect(page).toHaveTitle(/^Something went wrong/);
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  expect(errors.some((text) => text.includes('page failed'))).toBe(true);

  await page.unroute(chunk);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

for (const [lang, title, retry] of [
  ['zh', '出现问题', '重试'],
  ['ms', 'Berlaku masalah', 'Cuba lagi'],
] as const) {
  test(`the boundary speaks the page's language: ${lang}`, async ({ page }) => {
    await page.route(chunk, (route) => route.fulfill({ contentType: 'text/javascript', body: "export default function Page() { throw new Error('a page that throws'); }" }));
    await page.goto(`${opened}?lang=${lang}`);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(page.getByRole('button', { name: retry })).toBeVisible();
  });
}

test("a page whose file will not load is loaded once more, then shows the boundary rather than reloading again", async ({ page }) => {
  let asked = 0;
  await page.route(chunk, async (route) => {
    asked += 1;
    await route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
  });
  let loads = 0;
  page.on('load', () => {
    loads += 1;
  });
  await page.goto(opened);
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
  expect(loads).toBe(2);
  expect(asked).toBe(2);
});
