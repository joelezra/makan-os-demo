import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, type Page } from '@playwright/test';

/**
 * The station app in a browser, for the `*.station.spec.ts` browser tests
 * (project station-web in playwright.config.ts): the Expo web export of
 * packages/station, built once per run and served as static files, the
 * laptop browser's demo shop with every seam on its emulator. A spec opens a
 * station by its demo shop id (`?station=kds-1`, or u1 for the kiosk) at the
 * screen sizes its feature lists, and asks `fitProblems` what does not fit.
 */
const STATION = fileURLToPath(new URL('../../station/', import.meta.url));

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

/** Serves `root` as the export lays it out; any path that is not a file is the app (index.html). */
function serveStatic(root: string): Promise<Server> {
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url ?? '/', 'http://station').pathname)).replace(/^(\.\.[/\\])+/, '');
    const asked = join(root, path);
    const file = asked.startsWith(root) && existsSync(asked) && statSync(asked).isFile() ? asked : join(root, 'index.html');
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    response.end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { resolve(server); }));
}

const SCREENS = { u1: 'kiosk', u2: 'kiosk', 'kds-1': 'kitchen display', 'kds-2': 'kitchen display' } as const;

export interface StationWeb {
  /**
   * Opens a demo shop station (`kds-1`, `kds-2`, `u1`) and waits for its screen (`testId`); `lan` links it to its demo
   * peer in another tab (`?lan=tab`: kiosk u1 hands its paid orders to kds-1). The first station a test opens is the
   * screen its video shows (its first page's), which the test notes as a `screen` annotation (e2e/videos.reporter.ts).
   */
  readonly open: (page: Page, station: keyof typeof SCREENS, testId: string, options?: { readonly lan?: boolean }) => Promise<void>;
}

export const test = base.extend<object, { stationWeb: StationWeb }>({
  stationWeb: [
    async ({}, use) => {
      // STATION_WEB_DIST: an export already built (a developer re-running one spec); else one built for this run.
      const given = process.env['STATION_WEB_DIST'];
      const dist = given ?? mkdtempSync(join(tmpdir(), 'station-web-'));
      if (given === undefined) execFileSync('pnpm', ['exec', 'expo', 'export', '--platform', 'web', '--output-dir', dist], { cwd: STATION, stdio: 'ignore' });
      const server = await serveStatic(dist);
      const { port } = server.address() as AddressInfo;
      await use({
        open: async (page, station, testId, options = {}) => {
          const { annotations } = base.info();
          if (!annotations.some((annotation) => annotation.type === 'screen')) annotations.push({ type: 'screen', description: SCREENS[station] });
          await page.goto(`http://127.0.0.1:${String(port)}/?station=${station}${options.lan === true ? '&lan=tab' : ''}`);
          await page.getByTestId(testId).waitFor({ timeout: 60_000 });
        },
      });
      await new Promise((resolve) => server.close(resolve));
      if (given === undefined) rmSync(dist, { recursive: true, force: true });
    },
    { scope: 'worker', timeout: 240_000 },
  ],
});
export { expect } from '@playwright/test';

/** Hides the laptop's demo panel (beside the station, or folded under it with its Demo controls strip), so the station has the whole viewport as on its own screen. */
export async function hideDemoPanel(page: Page): Promise<void> {
  await page.addStyleTag({ content: 'div:has(> [data-testid="demo-panel"]), [data-testid="demo-panel"], [data-testid="demo-toggle"] { display: none !important; }' });
}

/**
 * What does not fit the screen, in words, for a station screen `root` (its
 * testID): the page scrolls sideways; a button, tab or radio is under 48 px
 * either way; a text runs past a `clip` box (a box that cuts what leaves it,
 * by testID pattern: an order column); a `whole` child's first match ends
 * below the box's `foot` (the first item cut by the strip under it); a
 * `oneLine` text (by testID) wraps onto a second line; a `filled` list (its
 * area `box` and the `scroller` inside it, by testID) has items (by testID
 * pattern) waiting out of sight but leaves an empty band above the area's
 * foot instead of showing the next one in part, or shows no `more` cue (by
 * testID); an `uncut` text (by testID) ends in an ellipsis; a `footed` strip
 * (by testID pattern) leaves empty space under it in the box that holds it;
 * a `contained` box (by testID pattern: a pay card) has something of its own
 * drawn past its border on any side.
 */
export async function fitProblems(page: Page, check: { readonly root: string; readonly clip?: string; readonly contained?: string; readonly whole?: { readonly item: string; readonly foot: readonly string[] }; readonly oneLine?: readonly string[]; readonly filled?: { readonly item: string; readonly box: string; readonly scroller: string; readonly more: string }; readonly uncut?: readonly string[]; readonly footed?: string }): Promise<readonly string[]> {
  return page.evaluate(({ root, clip, contained, whole, oneLine, filled, uncut, footed }) => {
    const problems: string[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth) problems.push(`the page scrolls sideways (${String(doc.scrollWidth)} px in ${String(doc.clientWidth)})`);
    const screen = document.querySelector(`[data-testid="${root}"]`);
    if (screen === null) return [`no ${root} on the page`];
    for (const control of Array.from(screen.querySelectorAll<HTMLElement>('[role="button"], [role="tab"], [role="radio"]'))) {
      const box = control.getBoundingClientRect();
      if (box.width > 0 && (box.width < 47.5 || box.height < 47.5)) problems.push(`"${control.textContent.trim().slice(0, 30)}" is ${String(Math.round(box.width))}x${String(Math.round(box.height))}, under 48`);
    }
    for (const id of oneLine ?? []) {
      const text = screen.querySelector(`[data-testid="${id}"]`);
      if (text === null) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const lines = new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0).map((r) => Math.round(r.top)));
      if (lines.size > 1) problems.push(`${id} wraps`);
    }
    for (const id of uncut ?? []) {
      const text = screen.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      if (text !== null && text.scrollWidth > text.clientWidth + 1) problems.push(`${id} is cut: "${text.textContent.trim()}"`);
    }
    if (footed !== undefined) {
      const pattern = new RegExp(footed);
      for (const strip of Array.from(screen.querySelectorAll<HTMLElement>('[data-testid]')).filter((item) => pattern.test(item.dataset['testid'] ?? ''))) {
        const under = (strip.parentElement?.getBoundingClientRect().bottom ?? 0) - strip.getBoundingClientRect().bottom;
        if (under > 1) problems.push(`${strip.dataset['testid'] ?? ''} has ${String(Math.round(under))} px empty under it`);
      }
    }
    if (filled !== undefined) {
      const box = screen.querySelector(`[data-testid="${filled.box}"]`);
      if (box === null) return [`no ${filled.box} on the page`];
      const pattern = new RegExp(filled.item);
      const foot = box.getBoundingClientRect().bottom;
      // What the scroller lets show: an item past its bottom is out of sight, however near the area's foot.
      const sight = Math.min(foot, box.querySelector(`[data-testid="${filled.scroller}"]`)?.getBoundingClientRect().bottom ?? foot);
      const items = Array.from(box.querySelectorAll<HTMLElement>('[data-testid]')).filter((item) => pattern.test(item.dataset['testid'] ?? '')).map((item) => item.getBoundingClientRect());
      if (items.some((edge) => edge.bottom > sight + 1)) {
        // Something waits out of sight: the list runs to the area's foot (the next item shows in part) and says so.
        const shown = Math.max(...items.filter((edge) => edge.top < sight).map((edge) => Math.min(edge.bottom, sight)));
        if (shown < foot - 1) problems.push(`${filled.box} leaves ${String(Math.round(foot - shown))} px empty above its foot while items wait below`);
        if (screen.querySelector(`[data-testid="${filled.more}"]`) === null) problems.push(`${filled.box} has items below its foot and no ${filled.more}`);
      }
    }
    if (contained !== undefined) {
      const pattern = new RegExp(contained);
      for (const box of Array.from(screen.querySelectorAll<HTMLElement>('[data-testid]')).filter((item) => pattern.test(item.dataset['testid'] ?? ''))) {
        const edge = box.getBoundingClientRect();
        const past = Array.from(box.querySelectorAll('*')).map((part) => part.getBoundingClientRect()).filter((part) => part.width > 0 && part.height > 0);
        const sides = [
          ['top', past.some((part) => part.top < edge.top - 1)],
          ['bottom', past.some((part) => part.bottom > edge.bottom + 1)],
          ['left', past.some((part) => part.left < edge.left - 1)],
          ['right', past.some((part) => part.right > edge.right + 1)],
        ] as const;
        for (const [side, over] of sides) if (over) problems.push(`${box.dataset['testid'] ?? ''}: drawn past its ${side} border`);
      }
    }
    if (clip !== undefined) {
      const pattern = new RegExp(clip);
      for (const holder of Array.from(screen.querySelectorAll<HTMLElement>('[data-testid]'))) {
        const id = holder.dataset['testid'] ?? '';
        if (!pattern.test(id)) continue;
        const edge = holder.getBoundingClientRect();
        for (const text of Array.from(holder.querySelectorAll('div[dir="auto"]'))) {
          const box = text.getBoundingClientRect();
          if (box.width > 0 && (box.right > edge.right + 1 || box.left < edge.left - 1)) problems.push(`${id}: "${text.textContent.trim().slice(0, 30)}" runs past its edge`);
        }
        if (whole !== undefined) {
          const first = holder.querySelector(whole.item);
          const foot = whole.foot.map((f) => holder.querySelector(`[data-testid="${id}${f}"]`)).find((f) => f !== null);
          if (first !== null && foot !== undefined && first.getBoundingClientRect().bottom > foot.getBoundingClientRect().top + 1) problems.push(`${id}: its first item is cut`);
        }
      }
    }
    return [...new Set(problems)];
  }, check);
}
