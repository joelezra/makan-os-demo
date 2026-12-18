import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant } from '@makan/contracts';
import { buildCloud, type Cloud, type CloudConfig } from '../src/main.ts';
import { limitedRoutes } from '../src/http/rate-limit.ts';
import { registry } from './fixture-feature.ts';

/**
 * Tests here boot a fresh PGlite (WebAssembly Postgres plus migrations: 0.6 s
 * alone, several times that on a busy machine), so tests and hooks in this
 * file get 15 s, not 5 s and 10 s; a hang still goes red (vitest.config.ts).
 */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * What the public needs before any staging exposure: per-IP limits on the
 * routes a customer may call (each command's manifest `publicLimit`, here the
 * fixture guestbook's) and sign-in, and the command center's built files
 * served by the same server (the SPA's routes fall back to index.html).
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
/** The load balancer's own address: it appends it after the client's (Google's external Application Load Balancer to a serverless NEG). */
const LB = '35.244.149.130';
let cloud: Cloud | undefined;

afterEach(async () => {
  await cloud?.close();
  cloud = undefined;
});

const boot = async (extra: Partial<CloudConfig> = {}) => {
  cloud = await buildCloud({ registry, identityKeySecret: new TextEncoder().encode('public-test-secret'), ...extra, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  await cloud.store.groups.open(groupId, Instant.parse('2026-10-19T02:00:00.000Z'));
  return cloud;
};
const requestVisit = (c: Cloud, ip: string, phone = '+60123456789') =>
  c.app.request(`/api/g/${groupId}/guestbook/request-visit`, {
    method: 'POST',
    body: JSON.stringify({ phone, tag: 'poster-a' }),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `203.0.113.250, ${ip}` },
  });

describe('rate limiter', () => {
  it('counts per key in a fixed window from its first hit, says when to come back, and sweeps ended windows', async () => {
    const { rateLimits } = (await boot()).store;
    const limit = { max: 2, windowMs: 60_000 };
    const at = (seconds: number) => Instant.parse(new Date(Date.parse('2026-10-19T02:00:00.000Z') + seconds * 1000).toISOString());
    expect(await rateLimits.hit('r', 'a', limit, at(0))).toEqual({ ok: true });
    expect(await rateLimits.hit('r', 'a', limit, at(1))).toEqual({ ok: true });
    expect(await rateLimits.hit('r', 'b', limit, at(1))).toEqual({ ok: true });
    expect(await rateLimits.hit('other', 'a', limit, at(1))).toEqual({ ok: true });
    expect(await rateLimits.hit('r', 'a', limit, at(15))).toEqual({ ok: false, retryAfterSeconds: 45 });
    expect(await rateLimits.hit('r', 'a', limit, at(60))).toEqual({ ok: true });
    expect(await rateLimits.sweep(at(90))).toBe(2);
  });
});

describe('per-IP limits on the public routes', () => {
  it('a limited command answers 429 with Retry-After past the limit for that IP only, behind one trusted proxy', async () => {
    const c = await boot({ trustProxyHops: 1, rateLimits: { 'guestbook/request-visit': { max: 2, windowMs: 600_000 } } });
    expect((await requestVisit(c, '198.51.100.7', '+60123450001')).status).toBe(200);
    expect((await requestVisit(c, '198.51.100.7', '+60123450002')).status).toBe(200);
    const limited = await requestVisit(c, '198.51.100.7', '+60123450003');
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('600');
    expect(await limited.json()).toMatchObject({ v: 1, ok: false, op: 'request-visit', result: { outcome: 'rate limited', retryAfterSeconds: 600 } });
    expect((await requestVisit(c, '198.51.100.8', '+60123450004')).status).toBe(200);
  });

  it('requests turned away are counted per route and hour, not a row each (R-022)', async () => {
    const c = await boot({ trustProxyHops: 1, rateLimits: { 'guestbook/request-visit': { max: 1, windowMs: 600_000 } } });
    expect((await requestVisit(c, '198.51.100.20', '+60123450021')).status).toBe(200);
    for (let i = 0; i < 30; i += 1) expect((await requestVisit(c, '198.51.100.20', '+60123450022')).status).toBe(429);
    const counted = await c.runtime.rejections(groupId, { kind: 'system', process: 'test' });
    expect(counted).toMatchObject({ outcome: 'rows', rows: [{ reason: 'rate limited', route: 'guestbook/request-visit', count: 30 }] });
    expect(await c.runtime.outcomes(groupId, { kind: 'system', process: 'test' }, {})).toMatchObject({ outcome: 'rows', rows: [{ kind: 'request visit', outcome: 'accepted' }] });
  });

  it('every limited command and sign-in are limited, each on its own count; other routes are not', async () => {
    const c = await boot({ trustProxyHops: 1, rateLimits: { 'guestbook/admit-guest': { max: 1, windowMs: 60_000 }, 'auth/sign-in': { max: 1, windowMs: 60_000 } } });
    const headers = { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.9' };
    const admit = () => c.app.request(`/api/g/${groupId}/guestbook/admit-guest`, { method: 'POST', body: '{}', headers });
    expect((await admit()).status).toBe(400);
    expect((await admit()).status).toBe(429);
    const signIn = () => c.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email: 'a@b.example', password: 'x'.repeat(12) }), headers });
    expect((await signIn()).status).toBe(401);
    expect((await signIn()).status).toBe(429);
    expect((await c.app.request('/api/health', { headers })).status).toBe(200);
    expect((await c.app.request('/api/health', { headers })).status).toBe(200);
  });

  it('an IPv6 client is keyed by its /64, so rotating the low 64 bits escapes no limit; an IPv4-mapped address is its IPv4', async () => {
    const c = await boot({ trustProxyHops: 1, rateLimits: { 'auth/sign-in': { max: 2, windowMs: 60_000 } } });
    const signIn = (ip: string) => c.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email: 'a@b.example', password: 'x'.repeat(12) }), headers: { 'content-type': 'application/json', 'x-forwarded-for': ip } });
    expect((await signIn('2001:db8:aa:bb::1')).status).toBe(401);
    expect((await signIn('2001:DB8:AA:BB:1234:5678:9abc:def0')).status).toBe(401);
    expect((await signIn('2001:db8:aa:bb:ffff::')).status).toBe(429);
    expect((await signIn('2001:db8:aa:bc::1')).status).toBe(401);
    expect((await signIn('198.51.100.70')).status).toBe(401);
    expect((await signIn('::ffff:198.51.100.70')).status).toBe(401);
    expect((await signIn('198.51.100.70')).status).toBe(429);
  });

  it('behind the load balancer, customers on different addresses keep their own counts: its own address is stripped from the right', async () => {
    const c = await boot({ trustProxyHops: 1, trustedProxyAddresses: [LB], rateLimits: { 'guestbook/request-visit': { max: 1, windowMs: 600_000 } } });
    const viaLb = (ip: string, phone: string) => c.app.request(`/api/g/${groupId}/guestbook/request-visit`, { method: 'POST', body: JSON.stringify({ phone, tag: 'poster-a' }), headers: { 'content-type': 'application/json', 'x-forwarded-for': `${ip}, ${LB}` } });
    expect((await viaLb('198.51.100.30', '+60123450031')).status).toBe(200);
    expect((await viaLb('198.51.100.31', '+60123450032')).status).toBe(200);
    expect((await viaLb('198.51.100.30', '+60123450033')).status).toBe(429);
  });

  it('the limited routes are the manifest commands with a publicLimit, the projections read by key, plus sign-in, staff account lists, station pulls, station claims and page error reports; an override naming no limited route is refused', async () => {
    expect([...limitedRoutes(registry).entries()]).toEqual([
      ['guestbook/request-visit', { methods: ['POST'], path: '/api/g/:groupId/guestbook/request-visit', feature: 'guestbook', op: 'request-visit', limit: { max: 30, windowMs: 600_000 }, byCaller: true }],
      ['guestbook/admit-guest', { methods: ['POST'], path: '/api/g/:groupId/guestbook/admit-guest', feature: 'guestbook', op: 'admit-guest', limit: { max: 60, windowMs: 600_000 }, byCaller: true }],
      ['guestbook/wave', { methods: ['POST'], path: '/api/g/:groupId/guestbook/wave', feature: 'guestbook', op: 'wave', limit: { max: 600, windowMs: 600_000 }, byCaller: true }],
      ['guestbook/show/visit-asks', { methods: ['GET', 'POST'], path: '/api/g/:groupId/guestbook/show/visit-asks', feature: 'guestbook', op: 'show visit-asks', limit: { max: 90, windowMs: 600_000 } }],
      ['auth/sign-in', { methods: ['POST'], path: '/api/auth/sign-in', feature: 'auth', op: 'sign-in', limit: { max: 100, windowMs: 900_000 } }],
      ['auth/staff-accounts', { methods: ['GET'], path: '/api/g/:groupId/staff-accounts', feature: 'auth', op: 'staff-accounts', limit: { max: 120, windowMs: 600_000 } }],
      ['station/sync', { methods: ['POST'], path: '/api/g/:groupId/station/sync', feature: 'station', op: 'sync', limit: { max: 600, windowMs: 60_000 } }],
      ['station/claim', { methods: ['POST'], path: '/api/station/claim', feature: 'station', op: 'claim', limit: { max: 1200, windowMs: 600_000 } }],
      ['client/errors', { methods: ['POST'], path: '/api/client-errors', feature: 'client', op: 'errors', limit: { max: 60, windowMs: 600_000 } }],
    ]);
    await expect(boot({ rateLimits: { 'request visit': { max: 1, windowMs: 60_000 } } })).rejects.toThrow(/rateLimits: 'request visit' is not a limited route/);
  });

  it('a scale multiplies every default limit, keeping its window; an override stands as given', () => {
    expect([...limitedRoutes(registry, { 'auth/sign-in': { max: 2, windowMs: 1000 } }, 20).values()].map((route) => route.limit)).toEqual([
      { max: 600, windowMs: 600_000 },
      { max: 1200, windowMs: 600_000 },
      { max: 12000, windowMs: 600_000 },
      { max: 1800, windowMs: 600_000 },
      { max: 2, windowMs: 1000 },
      { max: 2400, windowMs: 600_000 },
      { max: 12000, windowMs: 60_000 },
      { max: 24000, windowMs: 600_000 },
      { max: 1200, windowMs: 600_000 },
    ]);
  });

  it('a read by key is limited per IP like a command, and a customer reads the one row they name', async () => {
    const c = await boot({ trustProxyHops: 1, rateLimits: { 'guestbook/show/visit-asks': { max: 2, windowMs: 600_000 } } });
    const asked = (await (await requestVisit(c, '198.51.100.30', '+60123450030')).json()) as { result: { events: { payload: { visitId: string } }[] } };
    const visitId = asked.result.events[0]?.payload.visitId ?? '';
    const read = (ip: string) => c.app.request(`/api/g/${groupId}/guestbook/show/visit-asks?visitId=${visitId}`, { headers: { 'x-forwarded-for': `203.0.113.250, ${ip}` } });
    const first = await read('198.51.100.30');
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ ok: true, result: { outcome: 'rows', rows: [{ visitId, requests: 1 }] } });
    expect((await read('198.51.100.30')).status).toBe(200);
    const limited = await read('198.51.100.30');
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ ok: false, op: 'show visit-asks', result: { outcome: 'rate limited' } });
    const posted = await c.app.request(`/api/g/${groupId}/guestbook/show/visit-asks`, { method: 'POST', body: JSON.stringify({ visitId }), headers: { 'content-type': 'application/json', 'x-forwarded-for': `203.0.113.250, 198.51.100.30` } });
    expect(posted.status, 'the same read as a POST counts against the same window').toBe(429);
    expect((await read('198.51.100.31')).status).toBe(200);
  });

  it('a read by key behind the load balancer keys each customer on their own address too', async () => {
    const c = await boot({ trustProxyHops: 1, trustedProxyAddresses: [LB], rateLimits: { 'guestbook/show/visit-asks': { max: 1, windowMs: 600_000 } } });
    const asked = (await (await requestVisit(c, '198.51.100.40', '+60123450040')).json()) as { result: { events: { payload: { visitId: string } }[] } };
    const visitId = asked.result.events[0]?.payload.visitId ?? '';
    const viaLb = (ip: string) => c.app.request(`/api/g/${groupId}/guestbook/show/visit-asks?visitId=${visitId}`, { headers: { 'x-forwarded-for': `203.0.113.250, ${ip}, ${LB}` } });
    expect((await viaLb('198.51.100.40')).status).toBe(200);
    expect((await viaLb('198.51.100.41')).status).toBe(200);
    expect((await viaLb('198.51.100.40')).status).toBe(429);
  });

  it('without a trusted proxy a forwarded header is ignored, so it cannot be used to dodge the limit', async () => {
    const c = await boot({ rateLimits: { 'guestbook/request-visit': { max: 1, windowMs: 60_000 } } });
    expect((await requestVisit(c, '198.51.100.10', '+60123450005')).status).toBe(200);
    expect((await requestVisit(c, '198.51.100.11', '+60123450006')).status).toBe(429);
  });
});

describe('command center statics', () => {
  const builtApp = () => {
    const dir = mkdtempSync(join(tmpdir(), 'cc-dist-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Command center</title><div id="root"></div>');
    writeFileSync(join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
    return dir;
  };

  it('serves the files, falls back to index.html for the app routes, and leaves /api and /__emulator alone', async () => {
    const c = await boot({ staticDir: builtApp(), clock: () => Instant.parse('2026-10-19T02:00:00.000Z') });
    const asset = await c.app.request('/assets/app-abc123.js');
    expect(asset.status).toBe(200);
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    for (const path of ['/', `/visit/${groupId}?s=poster-a`, '/sign-in', `/g/${groupId}/guestbook/guests`]) {
      const page = await c.app.request(path);
      expect(page.status, path).toBe(200);
      expect(page.headers.get('content-type'), path).toContain('text/html');
      expect(page.headers.get('cache-control'), path).toBe('no-cache');
      expect(await page.text(), path).toContain('<title>Command center</title>');
    }
    expect((await c.app.request('/assets/missing.js')).status).toBe(404);
    expect((await c.app.request('/api/nothing-here')).status).toBe(404);
    expect((await c.app.request('/__emulator/one-time-code/+60100000000')).status).toBe(404);
    expect((await c.app.request('/')).headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('never serves a source map, even one an older build left in dist/assets', async () => {
    const dir = builtApp();
    writeFileSync(join(dir, 'assets', 'app-abc123.js.map'), '{"version":3}');
    const c = await boot({ staticDir: dir, clock: () => Instant.parse('2026-10-19T02:00:00.000Z') });
    expect((await c.app.request('/assets/app-abc123.js.map')).status).toBe(404);
    expect((await c.app.request('/assets/app-abc123.js')).status).toBe(200);
  });

  it('serves the build’s brotli or gzip copy to a browser that accepts it, and the plain file to one that does not', async () => {
    const dir = builtApp();
    const script = 'console.log("the app")';
    writeFileSync(join(dir, 'assets', 'app-abc123.js.br'), brotliCompressSync(script));
    writeFileSync(join(dir, 'assets', 'app-abc123.js.gz'), gzipSync(script));
    const page = '<!doctype html><title>Command center</title><div id="root"></div>';
    writeFileSync(join(dir, 'index.html.br'), brotliCompressSync(page));
    const c = await boot({ staticDir: dir, clock: () => Instant.parse('2026-10-19T02:00:00.000Z') });
    const get = (path: string, encodings?: string) => c.app.request(path, encodings === undefined ? {} : { headers: { 'accept-encoding': encodings } });

    const br = await get('/assets/app-abc123.js', 'gzip, deflate, br');
    expect(br.headers.get('content-encoding')).toBe('br');
    expect(br.headers.get('content-type')).toContain('javascript');
    expect(br.headers.get('vary')).toContain('Accept-Encoding');
    expect(br.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(brotliDecompressSync(Buffer.from(await br.arrayBuffer())).toString()).toBe(script);

    const gz = await get('/assets/app-abc123.js', 'gzip');
    expect(gz.headers.get('content-encoding')).toBe('gzip');
    expect(gunzipSync(Buffer.from(await gz.arrayBuffer())).toString()).toBe(script);

    const plain = await get('/assets/app-abc123.js');
    expect(plain.headers.get('content-encoding')).toBeNull();
    expect(await plain.text()).toBe('console.log(1)');

    for (const path of ['/', `/visit/${groupId}?s=poster-a`]) {
      const html = await get(path, 'gzip, deflate, br');
      expect(html.headers.get('content-encoding'), path).toBe('br');
      expect(html.headers.get('content-type'), path).toContain('text/html');
      expect(html.headers.get('cache-control'), path).toBe('no-cache');
      expect(brotliDecompressSync(Buffer.from(await html.arrayBuffer())).toString(), path).toBe(page);
    }
  });
});

describe('the ordering site entry', () => {
  const builtWithSite = () => {
    const dir = mkdtempSync(join(tmpdir(), 'cc-dist-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Command center</title>');
    writeFileSync(join(dir, 'site.html'), '<!doctype html><title>Ordering site</title>');
    // As the build writes it (vite.config.ts siteEntry), for a fixture route: no feature declares a site route yet.
    writeFileSync(join(dir, 'site-routes.json'), JSON.stringify([{ path: '/order/:groupId', access: 'public' }, { path: '/order/:groupId/bowl/:bowl', access: 'public' }]));
    return dir;
  };
  const titleOf = async (c: Cloud, path: string) => {
    const page = await c.app.request(path);
    expect(page.status, path).toBe(200);
    expect(page.headers.get('cache-control'), path).toBe('no-cache');
    return /<title>(.*)<\/title>/.exec(await page.text())?.[1];
  };

  it("serves site.html, never the staff app, for a site route's path, as declared or without /:groupId as on a group's own host", async () => {
    const c = await boot({ staticDir: builtWithSite(), clock: () => Instant.parse('2026-10-19T02:00:00.000Z') });
    for (const path of [`/order/${groupId}`, `/order/${groupId}/`, `/order/${groupId.toUpperCase()}`, `/order/${groupId}/bowl/2`, '/order', '/order/bowl/2', '/site.html']) expect(await titleOf(c, path), path).toBe('Ordering site');
    for (const path of ['/', '/sign-in', `/visit/${groupId}`, '/order/not-a-group/extra/parts', '/orders']) expect(await titleOf(c, path), path).toBe('Command center');
  });

  it('serves index.html for every path when the build lists no site route', async () => {
    const dir = builtWithSite();
    writeFileSync(join(dir, 'site-routes.json'), '[]');
    const c = await boot({ staticDir: dir, clock: () => Instant.parse('2026-10-19T02:00:00.000Z') });
    expect(await titleOf(c, `/order/${groupId}`)).toBe('Command center');
  });
});

describe('GET /api/address', () => {
  const address = async (c: Cloud, forwardedFor?: string, host = 'localhost') => {
    const response = await c.app.request(`http://${host}/api/address`, { headers: forwardedFor === undefined ? {} : { 'x-forwarded-for': forwardedFor } });
    expect(response.status).toBe(200);
    return (await response.json()) as { readonly address: string; readonly forwardedFor: string | null };
  };

  it('answers the caller its own address as the limits key it, and the X-Forwarded-For it arrived with', async () => {
    const c = await boot({ trustProxyHops: 1, trustedProxyAddresses: [LB] });
    expect((await c.app.request('/api/address')).headers.get('cache-control')).toBe('private, no-store');
    // run.app: Cloud Run appends the client.
    expect(await address(c, '198.51.100.7')).toEqual({ address: '198.51.100.7', forwardedFor: '198.51.100.7' });
    // the custom host: the load balancer appends the client, then itself.
    expect(await address(c, `198.51.100.7, ${LB}`)).toEqual({ address: '198.51.100.7', forwardedFor: `198.51.100.7, ${LB}` });
    // a client cannot pick its own key by sending the header, on either path.
    expect((await address(c, `203.0.113.9, 198.51.100.7, ${LB}`)).address).toBe('198.51.100.7');
    expect((await address(c, `203.0.113.9, ${LB}, 198.51.100.7`)).address).toBe('198.51.100.7');
    expect((await address(c, `${LB}, 198.51.100.7, ${LB}`)).address).toBe('198.51.100.7');
  });

  it('without trusted addresses the last hop wins, as before; with no proxy trusted the header is ignored', async () => {
    expect((await address(await boot({ trustProxyHops: 1 }), `198.51.100.7, ${LB}`)).address).toBe(LB);
    await cloud?.close();
    expect((await address(await boot(), '198.51.100.7')).address).toBe('unknown');
  });

  it("answers on a group's own host too, where every other /api/ path outside its group is refused", async () => {
    const c = await boot({ trustProxyHops: 1, trustedProxyAddresses: [LB], productHosts: ['makan.example'] });
    expect((await address(c, `198.51.100.7, ${LB}`, 'member.example')).address).toBe('198.51.100.7');
  });
});
