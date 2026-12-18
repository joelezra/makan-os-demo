import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { routes as billRoutes } from '../../bill-and-receipt/domain/values.ts';
import { routes as crmRoutes } from '../../crm/domain/values.ts';
import { routes as kitchenRoutes } from '../../kitchen-display/domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';

/**
 * The toolkit as a tester and a manager meet it, against the e2e cloud
 * (MAKAN_ENV test, where it is off by default, as in production): a manager
 * names a tester and turns it on for testers; the tester snips the screen,
 * marks it up and sends it; the item is in the manager's inbox with its
 * picture. Staff who are not testers, and customers, see no pill and load
 * none of its code.
 */
const PASSWORD = 'tester password for e2e only';

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

/** A new outlet manager of the counter outlet (or owner), named a tester, with the toolkit on for testers: what an owner sets up for someone testing in production. */
async function newTester(browser: Browser, role: 'outlet-manager' | 'owner' = 'outlet-manager'): Promise<{ readonly email: string }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, E2E.staff.email, E2E.staff.password);
  const email = `tester-${randomUUID().slice(0, 8)}@ngj.example`;
  const outlets = (await (await page.request.get(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/show/${ORGANISATION.outlets}`)).json()) as { result: { rows: readonly { outletId: string; name: string }[] } };
  const outletId = outlets.result.rows.find((row) => row.name === E2E.outletManager.outlet)?.outletId;
  const added = await page.request.post(`/api/g/${E2E.groupId}/staff-accounts`, { data: { email, password: PASSWORD, role, ...(role === 'outlet-manager' && { outletIds: [outletId] }) } });
  expect(added.status()).toBe(201);
  const { staffId } = (await added.json()) as { staffId: string };
  const run = (command: string, body: object) => page.request.post(`/api/g/${E2E.groupId}/feedback/${command}`, { data: body, headers: { 'command-id': uuidV7() } });
  expect((await run('add-feedback-tester', { staffId })).status()).toBe(200);
  expect((await run('set-feedback-toolkit', { mode: 'testers' })).status()).toBe(200);
  await context.close();
  return { email };
}

function uuidV7(): string {
  const hex = randomUUID().replaceAll('-', '');
  const ms = Date.now().toString(16).padStart(12, '0');
  return `${ms.slice(0, 8)}-${ms.slice(8, 12)}-7${hex.slice(13, 16)}-${((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

test('a tester snips the screen, marks it up and sends it; the owner finds it in the inbox with its picture', async ({ browser, page }) => {
  const { email } = await newTester(browser);
  await signIn(page, email, PASSWORD);

  const pill = page.getByRole('button', { name: 'Feedback', exact: true });
  await expect(pill).toBeVisible();
  await pill.click();
  await page.getByRole('button', { name: 'Snip' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Drag over the part to send' })).toBeVisible();
  const viewport = page.viewportSize() ?? { width: 360, height: 780 };
  await page.mouse.move(20, 120);
  await page.mouse.down();
  await page.mouse.move(viewport.width / 2, 260, { steps: 4 });
  await page.mouse.move(viewport.width - 20, 400, { steps: 4 });
  await page.mouse.up();

  const sheet = page.getByRole('dialog', { name: 'Send feedback' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('radio', { name: 'Box' }).click();
  const canvas = sheet.getByRole('img', { name: 'The picture, to draw on' });
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('no canvas');
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7, { steps: 5 });
  await page.mouse.up();
  await expect(sheet.getByRole('button', { name: 'Undo' })).toBeEnabled();

  const words = `The members heading sits too close to the bar ${randomUUID().slice(0, 6)}`;
  await sheet.getByRole('radio', { name: 'Blocker' }).check();
  await sheet.getByLabel('What happened, or what should?').fill(words);
  await sheet.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(sheet.getByRole('heading', { name: 'Thanks, it is in.' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).last().click();

  // The tester reads it back under My feedback.
  await pill.click();
  await page.getByRole('button', { name: 'My feedback' }).click();
  await expect(page.getByRole('list', { name: 'My feedback' })).toContainText(words);

  // The manager finds it in the inbox, picture and all.
  const manager = await browser.newContext({ viewport: page.viewportSize() ?? { width: 1280, height: 800 } });
  const inbox = await manager.newPage();
  await signIn(inbox, E2E.staff.email, E2E.staff.password);
  await inbox.goto(href(routes.inbox, {}));
  const open = inbox.getByRole('button', { name: `Open: ${words.slice(0, 60)}` });
  await expect(open).toBeVisible();
  // A long item keeps to its row (on a phone, its card): cut short, the list never scrolls sideways.
  expect(await inbox.locator('[data-slot="table-container"]').evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await open.click();
  const detail = inbox.getByRole('dialog');
  await expect(detail.getByText(words, { exact: true })).toBeVisible();
  const picture = detail.getByRole('img', { name: 'Screenshot' });
  await expect(picture).toBeVisible();
  expect(await picture.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(100);
  await expect(detail.getByText('Blocker')).not.toHaveCount(0);
  await expect(detail.getByText('Seen', { exact: true })).toBeVisible();
  await manager.close();
});

test('the pill steps aside while the page shows a dialog, and comes back when it closes', async ({ browser, page }) => {
  const { email } = await newTester(browser);
  await signIn(page, email, PASSWORD);
  await page.goto(href(crmRoutes.members, {}));
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();

  // includeHidden: a modal dialog marks the rest of the page aria-hidden, which alone would read as gone.
  const pill = page.getByRole('button', { name: 'Feedback', exact: true, includeHidden: true });
  await expect(pill).toBeVisible();
  await page.getByRole('button', { name: 'Sign-up link' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign-up link' });
  await expect(dialog).toBeVisible();
  await expect(pill).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(pill).toBeVisible();
});

test('the toolkit is off by default outside local and staging: a manager who is no tester sees no pill and loads none of its code', async ({ page }) => {
  const chunks: string[] = [];
  page.on('request', (request) => {
    if (/\/assets\/toolkit-/.test(request.url())) chunks.push(request.url());
  });
  await signIn(page, E2E.staff.email, E2E.staff.password);
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('button', { name: 'Feedback', exact: true })).toHaveCount(0);
  expect(chunks).toEqual([]);
});

test('a customer page without a staff session has no pill, loads none of its code and never asks for a staff session', async ({ page }) => {
  const chunks: string[] = [];
  const sessions: string[] = [];
  page.on('request', (request) => {
    if (/\/assets\/toolkit-/.test(request.url())) chunks.push(request.url());
    if (new URL(request.url()).pathname === '/api/auth/session') sessions.push(request.url());
  });
  await page.goto(href(crmRoutes.join, { groupId: E2E.groupId }));
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('button', { name: 'Feedback', exact: true })).toHaveCount(0);
  expect(chunks).toEqual([]);
  expect(sessions).toEqual([]);
});

test('a tester who signed in on this browser still has the pill on a customer page', async ({ browser, page }) => {
  const { email } = await newTester(browser);
  await signIn(page, email, PASSWORD);
  await page.goto(href(crmRoutes.join, { groupId: E2E.groupId }));
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Feedback', exact: true })).toBeVisible();
});

/** How far the pill's bottom edge sits above the top of the frame's foot bars on screen (the status bar, the tab bar when shown), or above the window's foot on a page without them. */
async function pillClearance(page: Page): Promise<number> {
  const pill = await page.getByRole('button', { name: 'Feedback', exact: true }).boundingBox();
  if (pill === null) throw new Error('no pill');
  const bars = [page.getByRole('contentinfo', { name: 'Status' }), page.locator('[data-tabbar]')];
  const tops = await Promise.all(bars.map(async (bar) => ((await bar.isVisible()) ? ((await bar.boundingBox())?.y ?? null) : null)));
  const foot = Math.min(page.viewportSize()?.height ?? 0, ...tops.filter((top) => top !== null));
  return foot - (pill.y + pill.height);
}

/** The dock's own gap to any edge it rests on (glass.tsx GAP). */
const DOCK_GAP = 12;

test('the pill rests just above the foot bars on screen at every width, and just above the window foot where there are none', async ({ browser, page }) => {
  test.skip(test.info().project.name !== 'desktop', 'each width is set here');
  const { email } = await newTester(browser);
  await signIn(page, email, PASSWORD);
  await expect(page.getByRole('button', { name: 'Feedback', exact: true })).toBeVisible();
  // 639 and 640 straddle the width the tab bar hides at (kit.css --breakpoint-tablet).
  for (const width of [639, 640, 700, 1024]) {
    await page.setViewportSize({ width, height: 780 });
    await expect.poll(() => pillClearance(page), `at ${String(width)} px`).toBeCloseTo(DOCK_GAP, 0);
  }

  // A customer page has no frame; back on a staff page the frame's bars come back without a resize, and the pill moves up over them.
  const staffPath = new URL(page.url()).pathname;
  await page.evaluate((path) => {
    history.pushState(null, '', path);
    dispatchEvent(new PopStateEvent('popstate'));
  }, href(crmRoutes.join, { groupId: E2E.groupId }));
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
  await expect.poll(() => pillClearance(page), 'on a customer page').toBeCloseTo(DOCK_GAP, 0);
  await page.goBack();
  await expect.poll(() => new URL(page.url()).pathname).toBe(staffPath);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await expect.poll(() => pillClearance(page), 'back on a staff page').toBeCloseTo(DOCK_GAP, 0);
});

const HANDLE = { shown: 'Show the Feedback button', out: 'Put the Feedback button away' };
const SIZES = [
  { width: 320, height: 700, every: false },
  { width: 360, height: 780, every: true },
  { width: 390, height: 780, every: false },
  { width: 780, height: 360, every: true },
  { width: 800, height: 800, every: false },
  { width: 1280, height: 800, every: true },
];
const CONFIGURES = [kitchenRoutes.settings, kitchenRoutes.departments, billRoutes.paymentSettings, billRoutes.orderSettings, crmRoutes.campaigns, routes.inbox];

/** Every control of the page and its frame the tucked dock's handle overlaps, at any scroll position. */
const coveredByHandle = (page: Page) =>
  page.evaluate(async (name) => {
    const handle = document.querySelector(`[aria-label="${name}"]`);
    if (handle === null) return ['no handle'];
    const box = handle.getBoundingClientRect();
    const covered = new Set<string>();
    const end = document.documentElement.scrollHeight - innerHeight;
    for (let y = 0; ; y += 40) {
      scrollTo(0, Math.min(y, end));
      await new Promise(requestAnimationFrame);
      for (const control of Array.from(document.querySelectorAll<HTMLElement>('a, button, input, select, textarea, label, summary, [role="button"], [role="switch"]'))) {
        if (control.closest('[data-capture-skip]') !== null || !control.checkVisibility()) continue;
        const at = control.getBoundingClientRect();
        if (at.right > box.left + 0.5 && at.left < box.right - 0.5 && at.bottom > box.top + 0.5 && at.top < box.bottom - 0.5) covered.add(control.getAttribute('aria-label') ?? control.innerText);
      }
      if (y >= end) break;
    }
    scrollTo(0, 0);
    return [...covered];
  }, HANDLE.shown);

// One test per size, so the sizes spread across workers and no single test sets a browser shard's floor.
for (const size of SIZES) test.describe(`at ${String(size.width)}x${String(size.height)}`, () => {
  test('on a page where staff configure something, the pill tucks off the edge of the screen: its handle covers no control, Save takes its tap, and the handle brings the pill out and puts it away', async ({ browser, page }) => {
    test.skip(test.info().project.name !== 'desktop', 'each size is set here');
    test.setTimeout(60_000);
    const { email } = await newTester(browser, 'owner');
    await signIn(page, email, PASSWORD);
    const pill = page.getByRole('button', { name: 'Feedback', exact: true });
    const shown = page.getByRole('button', { name: HANDLE.shown });
    const out = page.getByRole('button', { name: HANDLE.out });
    await expect(pill).toBeVisible();
    await expect(shown).toHaveCount(0);
    await page.setViewportSize(size);
    for (const route of size.every ? CONFIGURES : [kitchenRoutes.settings]) {
      const where = `${route.path} at ${String(size.width)}x${String(size.height)}`;
      await page.goto(href(route, {}));
      await expect(page.getByRole('main').getByRole('button').first()).toBeVisible();
      await expect(shown).toBeVisible();
      await expect(pill, where).toBeHidden();
      const box = await shown.boundingBox();
      expect([box?.width, box?.height], where).toEqual([44, 44]);
      expect((box?.x ?? 0) + (box?.width ?? 0), where).toBeCloseTo(size.width, 0);
      expect(await coveredByHandle(page), where).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(0);
      for (const save of await page.getByRole('button', { name: 'Save', exact: true }).all()) {
        await save.scrollIntoViewIfNeeded();
        // A trial click fails when anything else would take the tap.
        for (const x of [4, ((await save.boundingBox())?.width ?? 8) - 4]) await save.click({ trial: true, position: { x, y: 12 } });
      }
    }
    await page.goto(href(kitchenRoutes.settings, {}));
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
    await shown.click();
    await expect(pill).toBeVisible();
    await expect(out).toBeFocused();
    await expect(out).toHaveAttribute('aria-expanded', 'true');
    for (const button of [pill, out]) {
      await expect.poll(async () => (((await button.boundingBox())?.x ?? 0) >= 0 && ((await button.boundingBox())?.x ?? 0) + ((await button.boundingBox())?.width ?? 0) <= size.width)).toBe(true);
    }
    // One element the whole time: a resize keeps it and its focus.
    await page.setViewportSize({ width: size.width + 1, height: size.height });
    await expect(out).toBeFocused();
    await page.setViewportSize(size);
    await out.click();
    await expect(pill).toBeHidden();
    await expect(shown).toBeFocused();
  });
});

test('the tucked pill answers the keyboard, tucks again on a fresh visit, never tucks with its panel open, and floats as ever on every other page', async ({ browser, page }) => {
  test.skip(test.info().project.name !== 'desktop', 'the sidebar is a desk\'s');
  const { email } = await newTester(browser, 'owner');
  await signIn(page, email, PASSWORD);
  const pill = page.getByRole('button', { name: 'Feedback', exact: true });
  const shown = page.getByRole('button', { name: HANDLE.shown });
  const out = page.getByRole('button', { name: HANDLE.out });
  const go = (name: string) => page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name, exact: true }).click();
  await go('Payment settings');
  await expect(shown).toBeVisible();
  await expect(pill).toBeHidden();
  await shown.focus();
  await page.keyboard.press('Enter');
  await expect(pill).toBeVisible();
  await page.keyboard.press('Space');
  await expect(pill).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(out).toBeFocused();

  // With the panel open it stays out, and its handle steps aside.
  await pill.click();
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await expect(out).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(pill).toBeVisible();
  await expect(pill).toBeFocused();

  // A screen reader's or a voice's press is a click with no pointer.
  await pill.dispatchEvent('click');
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(pill).toBeVisible();

  for (const key of ['Enter', 'Space']) {
    await pill.press(key);
    await expect(pill).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(pill).toHaveAttribute('aria-expanded', 'false');
  }

  // Another such page is a fresh visit, and so is another view of one.
  await page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: 'Campaigns' }).click();
  await expect(shown).toBeVisible();
  await shown.click();
  await page.getByRole('button', { name: 'New campaign' }).click();
  await expect(page.getByRole('heading', { name: 'New campaign', level: 1 })).toBeVisible();
  await expect(shown).toBeVisible();
  await expect(pill).toBeHidden();
  await shown.click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Campaigns', level: 1 })).toBeVisible();
  await expect(shown).toBeVisible();
  await expect(pill).toBeHidden();
  await go('Order settings');
  await expect(page.getByRole('heading', { name: 'Order settings', level: 1 })).toBeVisible();
  await expect(shown).toBeVisible();
  await expect(pill).toBeHidden();

  // The shortcut opens the panel from the tucked dock, and leaves the pill out.
  await page.keyboard.press('ControlOrMeta+Shift+f');
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(pill).toBeVisible();

  await go('Payment alerts');
  await expect(page.getByRole('heading', { name: 'Payment alerts', level: 1 })).toBeVisible();
  await expect(pill).toBeVisible();
  await expect(shown).toHaveCount(0);
  await expect(out).toHaveCount(0);
});

test('a drag the browser cancels leaves the pill where it rested, and the handle of the next page at its edge', async ({ browser, baseURL }) => {
  test.skip(test.info().project.name !== 'phone-360', 'a finger\'s');
  const { email } = await newTester(browser, 'owner');
  const context = await browser.newContext({ ...(baseURL !== undefined && { baseURL }), viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await signIn(page, email, PASSWORD);
  const pill = page.getByRole('button', { name: 'Feedback', exact: true });
  const shown = page.getByRole('button', { name: HANDLE.shown });
  const out = page.getByRole('button', { name: HANDLE.out });
  await page.goto(href(billRoutes.paymentSettings, {}));
  await shown.tap();
  await expect(pill).toBeVisible();
  // Out, and still: 12 px from the edge.
  await expect.poll(async () => Math.round(((await pill.boundingBox())?.x ?? 999) + ((await pill.boundingBox())?.width ?? 0))).toBe(378);
  await page.waitForTimeout(300);
  const rested = await pill.boundingBox();
  if (rested === null) throw new Error('no pill');
  const touch = await context.newCDPSession(page);
  const finger = (type: 'touchStart' | 'touchMove' | 'touchCancel', at?: { x: number; y: number }) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [at] });
  const start = { x: rested.x + 60, y: rested.y + 22 };
  const drag = async () => {
    await finger('touchStart', start);
    for (let step = 1; step <= 6; step += 1) await finger('touchMove', { x: start.x - step * 25, y: start.y - step * 50 });
    await expect.poll(async () => (await pill.boundingBox())?.y ?? 999).toBeLessThan(rested.y - 200);
  };
  await drag();
  await finger('touchCancel');
  await expect.poll(() => pill.boundingBox()).toEqual(rested);
  await out.tap();
  await expect(shown).toBeVisible();
  await expect.poll(async () => ((await shown.boundingBox())?.x ?? 0) + ((await shown.boundingBox())?.width ?? 0)).toBe(390);
  expect(await coveredByHandle(page)).toEqual([]);
  // Cancelled, then the next such page: its handle is at the edge, and a tap still opens the panel.
  await shown.tap();
  await expect.poll(() => pill.boundingBox()).toEqual(rested);
  await drag();
  await finger('touchCancel');
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await page.getByRole('dialog').getByRole('link', { name: 'Order settings', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Order settings', level: 1 })).toBeVisible();
  await expect.poll(async () => ((await shown.boundingBox())?.x ?? 0) + ((await shown.boundingBox())?.width ?? 0)).toBe(390);
  expect(await coveredByHandle(page)).toEqual([]);
  await shown.tap();
  await pill.tap();
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await context.close();
});

test('a recording keeps its controls in reach on a page that tucks, and on the next one', async ({ browser, page }) => {
  test.skip(test.info().project.name !== 'phone-360', 'a voice note: a phone records no screen');
  const { email } = await newTester(browser, 'owner');
  await page.addInitScript(() => {
    Reflect.deleteProperty(MediaDevices.prototype, 'getDisplayMedia');
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: () => Promise.resolve(new AudioContext().createMediaStreamDestination().stream) });
  });
  await signIn(page, email, PASSWORD);
  await page.goto(href(billRoutes.paymentSettings, {}));
  await page.getByRole('button', { name: HANDLE.shown }).click();
  await page.getByRole('button', { name: 'Feedback', exact: true }).click();
  await page.getByRole('button', { name: 'Voice note' }).click();
  const controls = [page.getByRole('button', { name: /^pause/i }), page.getByRole('button', { name: /^stop/i })];
  const reach = async () => {
    for (const control of controls) {
      await control.click({ trial: true });
      const box = await control.boundingBox();
      expect([box?.width, box?.height]).toEqual([44, 44]);
      expect((box?.x ?? 999) + 44).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
    }
    for (const name of [HANDLE.shown, HANDLE.out]) await expect(page.getByRole('button', { name })).toBeHidden();
  };
  await expect(controls[0] as Locator).toBeVisible();
  await reach();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Order settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Order settings', level: 1 })).toBeVisible();
  await reach();
});

test('the selected kitchen tab is whole beside the handle however late the toolkit comes, and crossing from a phone to a tablet keeps the handle, its focus and its free column', async ({ browser, page }) => {
  test.skip(test.info().project.name !== 'desktop', 'each size is set here');
  test.setTimeout(120_000);
  const { email } = await newTester(browser, 'owner');
  await signIn(page, email, PASSWORD);
  const shown = page.getByRole('button', { name: HANDLE.shown });
  const out = page.getByRole('button', { name: HANDLE.out });
  let late = 700;
  await page.route(/\/assets\/toolkit-/, async (route) => {
    await new Promise((done) => setTimeout(done, late));
    await route.continue();
  });
  // How far the selected tab runs past the strip's end, or before its start.
  const cut = () =>
    page.evaluate(() => {
      const tab = document.querySelector('main nav [aria-current="page"]');
      const strip = tab?.closest('nav');
      if (tab == null || strip == null) return 999;
      const [at, frame] = [tab.getBoundingClientRect(), strip.getBoundingClientRect()];
      return Math.max(0, at.right - frame.right, frame.left - at.left);
    });
  for (const size of SIZES) {
    await page.setViewportSize(size);
    for (const route of [kitchenRoutes.settings, kitchenRoutes.departments, kitchenRoutes.items, kitchenRoutes.screens]) {
      await page.goto(href(route, {}));
      await expect(shown).toBeVisible();
      await expect.poll(cut, `${route.path} at ${String(size.width)}`).toBeLessThanOrEqual(0.5);
    }
  }
  late = 0;

  await page.setViewportSize({ width: 639, height: 800 });
  await page.goto(href(billRoutes.paymentSettings, {}));
  await shown.click();
  await expect(out).toBeFocused();
  const first = await out.elementHandle();
  for (const width of [641, 639, 800, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(out).toBeFocused();
    expect(await out.evaluate((node, before) => node === before, first)).toBe(true);
    await out.press('Enter');
    await expect(shown).toBeFocused();
    await expect.poll(async () => ((await shown.boundingBox())?.x ?? 0) + ((await shown.boundingBox())?.width ?? 0)).toBe(width);
    expect(await coveredByHandle(page), String(width)).toEqual([]);
    await shown.press('Enter');
  }
});

test('beside the handle, a new campaign\'s controls keep inside their cards on the narrowest phone, and a wide screen\'s voucher station set-up stays centred', async ({ browser, page }) => {
  test.skip(test.info().project.name !== 'desktop', 'each size is set here');
  const { email } = await newTester(browser, 'owner');
  await signIn(page, email, PASSWORD);
  const handle = page.locator('.gl-handle');
  await page.setViewportSize({ width: 320, height: 700 });
  for (const [language, open, label] of [['en', 'New campaign', 'Amount off (RM)'], ['ms', 'Kempen baharu', 'Jumlah diskaun (RM)']] as const) {
    await page.goto(`${href(crmRoutes.campaigns, {})}?lang=${language}`);
    await page.getByRole('button', { name: open }).click();
    await expect(page.getByLabel(label)).toBeVisible();
    await expect(handle).toBeVisible();
    const past = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('main form button, main form input[type="text"], main form input:not([type]), main form select')).flatMap((control) => {
        const card = control.closest('section');
        if (card === null || !control.checkVisibility()) return [];
        const end = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
        return control.getBoundingClientRect().right > end + 0.5 ? [control.getAttribute('aria-label') ?? (control.innerText || control.id)] : [];
      }),
    );
    expect(past, language).toEqual([]);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${href(crmRoutes.voucherStation, { groupId: E2E.groupId })}?lang=en`);
  await expect(page.getByRole('heading', { name: 'Set up this voucher station' })).toBeVisible();
  await expect(handle).toBeVisible();
  const form = await page.locator('main form').boundingBox();
  expect((form?.x ?? 0) + (form?.width ?? 0) / 2).toBeCloseTo(640, 0);
});
