import { expect, test, type Page, type Request } from '@playwright/test';
import { publicPages } from './banner.ts';
import { E2E } from './fixture.ts';

/**
 * A page error on a phone reaches our own log (src/kit/client-errors.ts,
 * cloud http/client-errors.ts): a page that throws while it draws, and a
 * promise nobody caught, each send one report that the cloud takes (204).
 * The report names the route's pattern, never the path or its query, and
 * its trail holds pages and API calls by pattern too.
 */
const page0 = publicPages('', E2E.groupId).find((page) => page.entry === 'app');
if (page0 === undefined) throw new Error('no public page to open');
const PHONE = '60123456789';
const opened = `${page0.url}${page0.url.includes('?') ? '&' : '?'}phone=${PHONE}`;
const chunk = new RegExp(`/assets/${page0.id.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}-[^/]+\\.js$`, 'i');

const reportOf = (request: Request) => request.postDataJSON() as { where: string; name: string; message: string; stack: string; route: string; release: string; trail: { kind: string; route?: string }[] };

function reportsOf(page: Page): Request[] {
  const sent: Request[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/client-errors') sent.push(request);
  });
  return sent;
}

test('a page that throws while it draws sends one report: the route pattern, the trail, no path or query', async ({ page }) => {
  const sent = reportsOf(page);
  await page.route(chunk, (route) => route.fulfill({ contentType: 'text/javascript', body: "export default function Page() { throw new Error('a page that throws'); }" }));
  const answered = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/client-errors');
  await page.goto(opened);
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
  expect((await answered).status()).toBe(204);
  const [first] = sent;
  if (first === undefined) throw new Error('no report sent');
  const report = reportOf(first);
  expect(report).toMatchObject({ where: 'page boundary', name: 'Error', message: 'a page that throws' });
  expect(report.stack).toMatch(/\/assets\//);
  expect(report.stack).not.toContain('a page that throws');
  expect(report.route).toMatch(/:groupId/);
  expect(report.trail[0]).toMatchObject({ kind: 'page', route: report.route });
  const body = first.postData() ?? '';
  expect(body).not.toContain(PHONE);
  expect(body).not.toContain(E2E.groupId);
});

test('a promise nobody caught sends one report, and the same error twice sends it once', async ({ page }) => {
  const sent = reportsOf(page);
  await page.goto(opened);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const answered = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/client-errors');
  await page.evaluate(() => {
    for (let i = 0; i < 2; i += 1) void Promise.reject(new TypeError('nobody caught this'));
  });
  expect((await answered).status()).toBe(204);
  await page.waitForTimeout(300);
  expect(sent.map((request) => reportOf(request))).toMatchObject([{ where: 'unhandledrejection', name: 'TypeError', message: 'nobody caught this' }]);
  expect(reportOf(sent[0] as Request).trail.some((step) => step.kind === 'api' && step.route?.startsWith('/api/') === true)).toBe(true);
});
