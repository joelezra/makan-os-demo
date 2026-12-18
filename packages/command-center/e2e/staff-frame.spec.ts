import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { E2E, unfoldMenu } from './fixture.ts';

/**
 * The staff frame stays on screen between staff pages: a tap on a menu
 * entry swaps only the page under the frame. The menu (the sidebar on a
 * desk, the tab bar on a phone) is the same element the whole time, and no
 * frame is painted without it or with an empty page area. The session read
 * and every script file are slowed, so a blank window would be wide enough
 * to see; the watch runs on every DOM change and every animation frame, not
 * only before and after a tap. A quick move shows no waiting at all: the
 * page tapped from stays until the next one is ready; only a slow one shows
 * the page's skeleton.
 */

const MENU = 'Menu';
/** Slower than the frame waits before it shows a skeleton. */
const SLOW_MS = 600;
/** Quicker than that: no skeleton, no spinner. */
const QUICK_MS = 300;
/** Script files this slow are still loading when a move comes, past the skeleton's 400 ms. */
const SLOW_FILES_MS = 1500;
/** A move between staff pages reads the session three times: the frame's background read, the layers' and the page's own. */
const MOVE_READS = 3;
/** The header a session read carries to say who made it: `page` for the page's own, `shell` for the frame's and the layers'. */
const READ_BY = 'x-e2e-read';
const SIGN_IN_BUDGET_MS = 10_000;
const BUDGET_PER_MENU_ENTRY_MS = 1_500;

const wait = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** The menu a person sees: the sidebar's on a desk, the tab bar's on a phone. */
const shownMenu = (page: Page): Locator => page.getByRole('navigation', { name: MENU }).locator('visible=true').first();

/** Starts watching the page: every moment the menu shown at the start is gone, hidden, or the page area is empty (`gaps`), and every moment the page area waits instead of showing a page (`waits`). */
async function watchFrame(page: Page): Promise<void> {
  await page.evaluate((menu) => {
    const shown = (element: Element) => element.isConnected && element.getBoundingClientRect().width > 0 && getComputedStyle(element).visibility !== 'hidden';
    const menus = Array.from(document.querySelectorAll<HTMLElement>(`nav[aria-label="${menu}"]`));
    const held = menus.find(shown);
    const seen = { gaps: new Set<string>(), waits: new Set<string>() };
    const look = (when: string) => {
      if (held === undefined || !shown(held)) seen.gaps.add(`${when}: the menu is not on screen`);
      // Suspense hides a page it holds back (display: none) and keeps it in the DOM: only a main on screen counts.
      const main = Array.from(document.querySelectorAll('main')).find((element) => element.getClientRects().length > 0) ?? null;
      if (main === null || main.innerText.trim() === '') seen.gaps.add(`${when}: the page area is empty`);
      else if (main.getAttribute('aria-busy') === 'true') seen.waits.add(`${when}: the page area shows the skeleton`);
      else if (main.querySelector('h1') === null) seen.waits.add(`${when}: the page area has no title`);
    };
    look('start');
    new MutationObserver(() => {
      look('change');
    }).observe(document.body, { childList: true, subtree: true, attributes: true });
    const frame = () => {
      look('frame');
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    (window as unknown as { frameSeen: typeof seen }).frameSeen = seen;
  }, MENU);
}

const frameSeen = (page: Page) =>
  page.evaluate(() => {
    const { gaps, waits } = (window as unknown as { frameSeen: { gaps: Set<string>; waits: Set<string> } }).frameSeen;
    return { gaps: [...gaps], waits: [...waits] };
  });

/** Signs in, slows the session read and every script file by `slowMs`, and taps every menu entry in turn, then the first again; what the watch saw. */
async function walkTheMenu(page: Page, slowMs: number) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const menu = shownMenu(page);
  await expect(menu.locator('a[aria-current="page"]')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await unfoldMenu(menu);
  // Each entry by its address: its name grows its count once that is read.
  const links = await menu.getByRole('link').all();
  const hrefs = (await Promise.all(links.map((link) => link.getAttribute('href')))).filter((href) => href !== null);
  expect(hrefs.length).toBeGreaterThanOrEqual(3);
  test.setTimeout(SIGN_IN_BUDGET_MS + hrefs.length * BUDGET_PER_MENU_ENTRY_MS);

  await page.route('**/api/auth/session', async (route) => {
    await wait(slowMs);
    await route.continue();
  });
  await page.route('**/assets/*.js', async (route) => {
    await wait(slowMs);
    await route.continue();
  });
  await watchFrame(page);

  // Every entry in turn, then back to the first.
  for (const href of [...hrefs.slice(1), hrefs[0] ?? '']) {
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
    });
    const link = menu.locator(`a[href="${href}"]`);
    const title = page.getByRole('heading', { level: 1 });
    const from = await title.innerText();
    await link.click();
    // The menu marks the tap at once; the page follows when it is ready.
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(menu.locator('a[aria-current="page"]')).toHaveCount(1);
    await expect(title).not.toHaveText(from);
    await expect(title).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(`^${(await title.innerText()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} - `));
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // The focus leaves the tapped entry, as it would on a page loaded afresh.
    expect(await page.evaluate((menuName) => (document.activeElement?.closest(`nav[aria-label="${menuName}"]`) ?? null) === null, MENU)).toBe(true);
    // A moment for a late read to blank the page after it first drew.
    await wait(slowMs + 100);
    expect((await frameSeen(page)).gaps, `on the way to ${href}`).toEqual([]);
  }
  return frameSeen(page);
}

test('moving between staff pages keeps the menu on screen and never paints a blank page', async ({ page }) => {
  const seen = await walkTheMenu(page, SLOW_MS);
  expect(seen.gaps).toEqual([]);
});

test('a quick move between staff pages keeps the page tapped from until the next is ready: no loading state at all', async ({ page }) => {
  const seen = await walkTheMenu(page, QUICK_MS);
  expect(seen).toEqual({ gaps: [], waits: [] });
});

test('a session that ends on any read, not only the move\'s own, sends staff to sign-in', async ({ page }) => {
  // Script files slowed from the start, as on a loaded runner: the page moved to reads the session only once its file is in.
  await page.route('**/assets/*.js', async (route) => {
    await wait(SLOW_FILES_MS);
    await route.continue();
  });
  // Each session read says who made it: the frame's and the layers' live in the files the page starts with (the entry and the
  // chunks it preloads, such as the one shared with the ordering site), a page's in its own file, loaded when it is first
  // shown. Which comes last depends on how soon the page's file is in, so a read is named by its maker.
  // The files it starts with are the ones the served page names; the app adds preload tags for a page's files later, so the
  // live document would count those too.
  const served = await (await page.request.get('/sign-in')).text();
  const shell = [...served.matchAll(/<(?:script type="module"[^>]* src|link rel="modulepreload"[^>]* href)="([^"]+)"/g)].map((tag) => tag[1]);
  expect(shell.length).toBeGreaterThan(0);
  await page.addInitScript(({ header, startFiles }) => {
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname !== '/api/auth/session') return original(input, init);
      const files = (new Error().stack ?? '').match(/\/assets\/[^\s:)]+\.js/g) ?? [];
      const headers = new Headers(init?.headers);
      headers.set(header, files.some((file) => !startFiles.includes(file)) ? 'page' : 'shell');
      return original(input, { ...init, headers });
    };
  }, { header: READ_BY, startFiles: shell });
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const menu = shownMenu(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const to = await menu.locator('a:not([aria-current="page"])').first().getAttribute('href');
  expect(to).not.toBeNull();

  // The move reads the session three times: the frame's read in the background, the layers' read, and the page's own once its
  // file is in, which may come seconds after the others. All three are held until the third arrives (never for a set time,
  // which a slow file outlasts). Then only the layers' read hears the session has ended: the page's own read would send staff
  // to sign-in by itself, so the move gets there only through the session the frame shares. Every other read is answered as it is.
  const reads: { readonly route: Route; readonly by: string | undefined }[] = [];
  let gathered = false;
  await page.route('**/api/auth/session', async (route) => {
    if (gathered) {
      await route.continue();
      return;
    }
    reads.push({ route, by: route.request().headers()[READ_BY] });
    if (reads.length < MOVE_READS) return;
    gathered = true;
    const ended = reads.findLast((read) => read.by === 'shell');
    await Promise.all(reads.map((read) => (read === ended ? read.route.fulfill({ status: 401, json: {} }) : read.route.continue())));
  });

  await menu.locator(`a[href="${to ?? ''}"]`).click();
  await expect(page).toHaveURL((url) => url.pathname === '/sign-in' && url.searchParams.get('next') === to);
  expect(reads.map((read) => read.by).sort()).toEqual(['page', 'shell', 'shell']);
});

test("a slow move shows the page's skeleton in the frame, then the page", async ({ page }) => {
  // Every script file slowed from the start, so the files fetched ahead after the first page are still on their way when the move comes.
  await page.route('**/assets/*.js', async (route) => {
    await wait(SLOW_FILES_MS);
    await route.continue();
  });
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const menu = shownMenu(page);
  await expect(menu.locator('a[aria-current="page"]')).toBeVisible({ timeout: 15_000 });
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toBeVisible({ timeout: 15_000 });
  const from = await title.innerText();
  await watchFrame(page);

  // By its address: an entry's name grows its count once that is read.
  const to = await menu.locator('a:not([aria-current="page"])').first().getAttribute('href');
  const next = menu.locator(`a[href="${to ?? ''}"]`);
  await next.click();
  await expect(next).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('main[aria-busy="true"]')).toBeVisible();
  await expect(title).not.toHaveText(from, { timeout: 15_000 });
  await expect(page.locator('main[aria-busy="true"]')).toHaveCount(0);
  expect((await frameSeen(page)).gaps).toEqual([]);
});

test("on a phone, the tab bar holds each label's whole word, in every language", async ({ page }) => {
  test.skip(test.info().project.name !== 'phone-360', 'phone widths: the phone-360 project');
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const tabBar = page.locator('[data-tabbar]');
  await expect(tabBar.locator('a[aria-current="page"]')).toBeVisible();
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 780 });
    for (const language of ['en', 'ms', 'zh']) {
      await page.goto(`${new URL(page.url()).pathname}?lang=${language}`);
      await expect(tabBar.locator('a[aria-current="page"]')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const labels = await tabBar.locator('span').evaluateAll((spans) => spans.filter((span) => span.childElementCount === 0).map((span) => ({ word: span.textContent, cut: span.scrollWidth - span.clientWidth })));
      expect(labels.length).toBe(5);
      expect(labels.filter((label) => label.cut > 0), `${language} at ${String(width)} px`).toEqual([]);
      const tabs = await tabBar.locator(':scope > *').evaluateAll((all) => all.map((tab) => tab.getBoundingClientRect().toJSON() as { left: number; right: number }));
      expect(await tabBar.evaluate((bar) => parseFloat(getComputedStyle(bar.querySelector('button') ?? bar).fontSize)), 'a label is never smaller than 11 px').toBeGreaterThanOrEqual(11);
      expect(tabs.every((tab, at) => at === 0 || tab.left >= (tabs[at - 1]?.right ?? 0) - 0.5), 'no tab over the next').toBe(true);
      expect(Math.min(...tabs.map((tab) => tab.left))).toBeGreaterThanOrEqual(0);
      expect(Math.max(...tabs.map((tab) => tab.right))).toBeLessThanOrEqual(width);
    }
  }
});

test('on a phone, More is marked while the page is one it holds', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone-360', 'phone widths: the phone-360 project');
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const tabBar = page.locator('[data-tabbar]');
  const more = tabBar.getByRole('button', { name: 'More', exact: true });
  await expect(tabBar.locator('a[aria-current="page"]')).toHaveCount(1);
  await expect(more).not.toHaveAttribute('aria-current');
  const tabs = new Set(await tabBar.getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('href'))));
  await more.click();
  await unfoldMenu(page.getByRole('dialog'));
  const menu = page.getByRole('dialog').getByRole('link');
  await expect(menu.first()).toBeVisible();
  const held = (await menu.evaluateAll((links) => links.map((link) => link.getAttribute('href')))).find((href) => !tabs.has(href));
  await page.goto(held ?? '');
  await expect(more).toHaveAttribute('aria-current', 'true');
  await expect(tabBar.locator('a[aria-current="page"]')).toHaveCount(0);
});
