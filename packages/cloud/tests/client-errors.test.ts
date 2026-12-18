import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { buildRegistry } from '@makan/contracts';
import { buildCloud, clientErrorReportLine, WHERE_LABEL, type Cloud } from '../src/main.ts';
import { ClientErrorReport, KNOWN_WHERE, deviceOf } from '../src/http/client-errors.ts';

/** A fresh PGlite per test (auth.test.ts): 15 s, not 5 s; at load 35 one took 5.7 s (2026-11-23). */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * A page error on a phone reaches our own log as the Error Reporting line a
 * server error writes (POST /api/client-errors): the stack mapped back to our
 * files through the build's source maps, which only the server holds; no
 * phone digits, email, name or path value on the line; and a flood from one
 * address is turned away.
 */
const PHONE_DIGITS = ['60123456789', '123456789', '012-345 6789'];
const NAME = 'Siti Aminah';

/** Google Cloud Error Reporting's format for a log entry (cloud.google.com/error-reporting/docs/formatting-error-messages). */
const ReportedErrorEvent = z.object({
  severity: z.literal('ERROR'),
  '@type': z.literal('type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent'),
  serviceContext: z.object({ service: z.string().min(1), version: z.string().min(1) }),
  message: z.string().regex(/^\w*Error\b.*\n\s+at /),
  where: z.string(),
  whereSent: z.string().optional(),
  context: z.object({ httpRequest: z.object({ method: z.string(), url: z.string(), userAgent: z.string() }) }),
  trail: z.array(z.record(z.string(), z.unknown())),
});

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

let cloud: Cloud;
let written: string[];
let maps: string;

beforeEach(async () => {
  written = [];
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
    written.push(String(chunk));
    return true;
  });
  maps = mkdtempSync(join(tmpdir(), 'makan-maps-'));
  // index-abc123.js, line 1: column 1 is api.ts 1:1; column 11 is api.ts 5:3, inside readBalance, where it reads `balance`;
  // column 31 is api.ts 9:10, the call of readBalance.
  writeFileSync(join(maps, 'index-abc123.js.map'), JSON.stringify({ version: 3, file: 'index-abc123.js', sources: ['../../src/kit/api.ts'], names: ['balance', 'readBalance'], mappings: 'AAAA,UAIEA,oBAIOC' }));
  cloud = await buildCloud({ registry: buildRegistry([]), identityKeySecret: new TextEncoder().encode('client-errors-secret'), service: 'makan-staging', revision: 'makan-staging-00200-xyz', wakeDispatcher: false, sourceMapsDir: maps, rateLimits: { 'client/errors': { max: 4, windowMs: 60_000 } }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
});
afterEach(async () => {
  await cloud.close();
  rmSync(maps, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const reports = () => written.flatMap((line) => line.split('\n')).filter((line) => line.includes('ReportedErrorEvent')).map((line) => ReportedErrorEvent.parse(JSON.parse(line)));

const report = (body: unknown, userAgent = IPHONE) => cloud.app.request('/api/client-errors', { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': userAgent }, body: JSON.stringify(body) });

const pageError = {
  where: 'error',
  name: 'TypeError',
  message: "Cannot read properties of undefined (reading 'balance')",
  stack: "TypeError: Cannot read properties of undefined (reading 'balance')\n    at Kn (https://member.kampongmalamy.com/assets/index-abc123.js:1:11)\n    at Wq (https://member.kampongmalamy.com/assets/index-abc123.js:1:31)\n    at https://member.kampongmalamy.com/assets/vendor-zzz.js?v=1:4:20",
  route: '/m/:groupId',
  release: 'feb11468',
  trail: [
    { kind: 'page', route: '/join/:groupId', at: 10 },
    { kind: 'tap', target: 'join-submit', at: 2_000 },
    { kind: 'api', method: 'POST', route: '/api/g/:groupId/shop/verify-code', status: 200, at: 2_400 },
    { kind: 'page', route: '/m/:groupId', at: 2_500 },
  ],
};

describe('POST /api/client-errors', () => {
  it('writes one Error Reporting line beside the server errors: the stack mapped to our file, the route pattern, the coarse device, the trail', async () => {
    const response = await report(pageError);
    expect(response.status).toBe(204);
    const [line, ...more] = reports();
    expect(more).toEqual([]);
    expect(line).toMatchObject({
      serviceContext: { service: 'makan-staging-web', version: 'feb11468' },
      where: 'phone: error',
      context: { httpRequest: { method: 'GET', url: '/m/:groupId', userAgent: 'Safari on iOS' } },
      trail: pageError.trail,
    });
    const [head, first, second, third] = line?.message.split('\n') ?? [];
    expect(head).toBe("TypeError: Cannot read properties of undefined (reading '[quoted]')");
    // Named by its caller's call site, not by what it read at its own place (`balance`).
    expect(first).toBe('    at readBalance (packages/command-center/src/kit/api.ts:5:3)');
    // Its caller has no mapped caller of its own to name it.
    expect(second).toBe('    at <anonymous> (packages/command-center/src/kit/api.ts:9:10)');
    // No map for that file: its own place, without the host or the query.
    expect(third).toBe('    at /assets/vendor-zzz.js:4:20');
  });

  it('keeps a report whose where it does not know (a newer page) as other, with the sent label beside it', async () => {
    expect((await report({ ...pageError, where: 'cart drawer' })).status).toBe(204);
    const [line, ...more] = reports();
    expect(more).toEqual([]);
    expect(line).toMatchObject({ where: 'phone: other', whereSent: 'cart drawer' });
  });

  it('writes an unknown where on the line only when it is a short lowercase label, else [label]', () => {
    const notLabels = ['tel60123456789', '012.345.6789', '\uFF10\uFF11\uFF12\uFF13\uFF14\uFF15\uFF16\uFF17\uFF18\uFF19', 'siti\uFF20example.com', NAME, `"${NAME}`, 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln', 'https://a.co/r?t=SECRET', `call ${'x'.repeat(40)}`];
    const lines = notLabels.map((sent) => lineOf({ ...pageError, where: sent }));
    expect(lines.map((line) => [line.where, line.whereSent])).toEqual(notLabels.map(() => ['phone: other', '[label]']));
  });

  it('keeps a report whose where is longer than any label, as other with [label] beside it: a report is never refused for its where', async () => {
    expect((await report({ ...pageError, where: 'x'.repeat(70) })).status).toBe(204);
    const [line, ...more] = reports();
    expect(more).toEqual([]);
    expect(line).toMatchObject({ where: 'phone: other', whereSent: '[label]' });
  });

  it('holds every where a page can send (the kit types it as KNOWN_WHERE) to the line\'s label pattern, so an older cloud writes it as sent, never as [label]', () => {
    expect(KNOWN_WHERE.filter((where) => !WHERE_LABEL.test(where))).toEqual([]);
  });

  it('writes a where it knows as it was sent, with no sent text beside it', async () => {
    await report({ ...pageError, where: 'slot section' });
    const [line] = reports();
    expect(line?.where).toBe('phone: slot section');
    expect(line).not.toHaveProperty('whereSent');
  });

  it('reads a Safari stack (fn@url:line:col) the same way', async () => {
    await report({ ...pageError, stack: 'Kn@https://member.kampongmalamy.com/assets/index-abc123.js:1:11\n@https://member.kampongmalamy.com/assets/index-abc123.js:1:31' });
    expect(reports()[0]?.message.split('\n').slice(1)).toEqual(['    at readBalance (packages/command-center/src/kit/api.ts:5:3)', '    at <anonymous> (packages/command-center/src/kit/api.ts:9:10)']);
  });

  it('keeps a phone number, an email and a name off the line, wherever the phone put them', async () => {
    await report({
      ...pageError,
      message: `no member "${NAME}" for 60123456789 or 012-345 6789, mail siti@example.com, at https://member.kampongmalamy.com/m/x?name=Siti&pass=abc#Aminah`,
      stack: `Error: no member "${NAME}" for 60123456789\n    at x (https://member.kampongmalamy.com/assets/index-abc123.js:1:11)\n    at y (https://member.kampongmalamy.com/assets/a.js?phone=60123456789&name=Siti#Aminah:1:1)`,
      trail: [{ kind: 'tap', target: 'call 60123456789', at: 1 }],
    });
    const all = written.join('');
    expect(reports()).toHaveLength(1);
    for (const digits of PHONE_DIGITS) expect(all).not.toContain(digits);
    expect(all).not.toContain('siti@example.com');
    expect(all).not.toContain('Siti');
    expect(all).not.toContain('Aminah');
    expect(all).not.toContain('pass=abc');
    expect(reports()[0]?.message.split('\n')[0]).toContain('https://member.kampongmalamy.com/m/x?[query]');
  });

  it('refuses a route that is a path, not a pattern, and a report that is not one, writing nothing', async () => {
    expect((await report({ ...pageError, route: '/m/abc?phone=60123456789' })).status).toBe(400);
    expect((await report({ ...pageError, trail: [{ kind: 'typed', text: NAME, at: 1 }] })).status).toBe(400);
    expect((await report({ hello: 'world' })).status).toBe(400);
    expect((await cloud.app.request('/api/client-errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'not json' })).status).toBe(400);
    expect(reports()).toEqual([]);
  });

  it('refuses a report over its size cap', async () => {
    const response = await report({ ...pageError, stack: 'x'.repeat(40_000) });
    expect(response.status).toBe(413);
    expect(reports()).toEqual([]);
  });

  it('turns a flood from one address away (429) once its limit is spent', async () => {
    const statuses: number[] = [];
    for (let at = 0; at < 6; at += 1) statuses.push((await report(pageError)).status);
    expect(statuses).toEqual([204, 204, 204, 204, 429, 429]);
    expect(reports()).toHaveLength(4);
  });
});

/** The line a report the route accepts (ClientErrorReport) is written as, past the route's rate limit. */
const lineOf = (body: unknown) => {
  const { where, ...report } = ClientErrorReport.parse(body);
  return ReportedErrorEvent.parse(JSON.parse(clientErrorReportLine({ ...where, ...report, frames: [], device: 'Safari on iOS' },{ service: 'makan-staging', version: 'makan-staging-00200-xyz' })));
};

describe('what a route or a device can carry', () => {
  const PASS = 'Zm9vYmFyYmF6cXV4cXV1eHF1dXhxdXV4cXV1eHF1dXg';

  it('masks a phone, a date and a pass in the route, the release and every trail route, keeping the patterns', async () => {
    const response = await report({
      ...pageError,
      route: '/m/60123456789',
      release: '1990-05-17',
      trail: [
        { kind: 'page', route: '/join/:groupId/012-345-6789', at: 1 },
        { kind: 'page', route: '/m/born-1990-05-17', at: 2 },
        { kind: 'api', method: 'GET', route: `/api/g/:groupId/shop/show/pass/${PASS}`, status: 200, at: 3 },
        { kind: 'api', method: 'POST', route: '/api/g/:groupId/shop/verify-code', status: 200, at: 4 },
      ],
    });
    expect(response.status).toBe(204);
    const all = written.join('');
    for (const value of ['60123456789', '012-345-6789', '0123456789', '1990-05-17', PASS]) expect(all).not.toContain(value);
    const [line] = reports();
    expect(line?.context.httpRequest.url).toBe('/m/[value]');
    expect(line?.serviceContext.version).toBe('[release]');
    expect(line?.trail.map((step) => step['route'])).toEqual(['/join/:groupId/[value]', '/m/[value]', '/api/g/:groupId/shop/show/pass/[value]', '/api/g/:groupId/shop/verify-code']);
  });

  it('masks a phone or a pass beside a dot, an underscore or a letter in a route segment, and keeps our patterns', () => {
    const sent = ['/m/a.60123456789', '/m/p60123456789', '/m/_60123456789', `/m/${PASS}.json`, `/m/x.${PASS}`, '/m/:p60123456789'];
    const kept = ['/join/:groupId', '/api/g/:groupId/shop/verify-code', '/api/g/:groupId/shop/show/member-count', '/api/g/:groupId/shop-and-till/media/:slot', '/api/auth/sign-in', '/', '(unmatched)'];
    for (const route of [...sent, ...kept]) {
      const line = lineOf({ ...pageError, route, trail: [{ kind: 'page', route, at: 1 }] });
      const logged = sent.includes(route) ? '/m/[value]' : route;
      expect(line.context.httpRequest.url).toBe(logged);
      expect(line.trail[0]?.['route']).toBe(logged);
    }
  });

  it('masks a pass or a phone sent as the release, and keeps a commit id', () => {
    for (const [release, logged] of [
      [PASS, '[release]'],
      ['60123456789', '[release]'],
      ['1234567', '[release]'],
      ['v.60123456789', '[release]'],
      ['60123456789a', '[release]'],
      ['feb11468', 'feb11468'],
      ['dev', 'dev'],
    ] as const) expect(lineOf({ ...pageError, release }).serviceContext.version).toBe(logged);
  });

  it('logs the device as browser and OS family only: no version, model or build', async () => {
    const android = 'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.6167.178 Mobile Safari/537.36';
    await report(pageError, android);
    const [line] = reports();
    expect(line?.context.httpRequest.userAgent).toBe('Samsung Internet on Android');
    const all = written.join('');
    for (const detail of ['SM-S918B', 'UP1A', '121.0', '25.0', 'Android 14', 'Mozilla']) expect(all).not.toContain(detail);
  });
});

describe('deviceOf', () => {
  it('names the browser and the OS family only', () => {
    expect(deviceOf(IPHONE)).toBe('Safari on iOS');
    expect(deviceOf('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36')).toBe('Samsung Internet on Android');
    expect(deviceOf('Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UQ1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/129.0 Mobile Safari/537.36')).toBe('WebView on Android');
    expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/129.0 Mobile/15E148 Safari/604.1')).toBe('Chrome on iOS');
    expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36 Edg/129.0')).toBe('Edge on Windows');
    expect(deviceOf(undefined)).toBe('Other on Other');
  });
});
