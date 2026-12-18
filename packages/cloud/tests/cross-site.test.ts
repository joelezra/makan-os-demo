import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId } from '@makan/contracts';
import { buildCloud, type Cloud } from '../src/main.ts';
import { registry } from './fixture-feature.ts';
import { signedIn } from './testing.ts';

/** Tests here boot a fresh PGlite, so tests and hooks get 15 s (vitest.config.ts). */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * A staff session cookie is SameSite=Strict, and a sibling subdomain is the
 * same site: a page on member.kampongmalamy.com that an attacker controls
 * gets the cookie sent to admin.kampongmalamy.com. These requests are what a
 * browser sends for such a page's `fetch(..., { mode: 'no-cors', credentials:
 * 'include', body: JSON.stringify(...) })`: text/plain, so no preflight, with
 * its Origin and `Sec-Fetch-Site: same-site`.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const STAFF_HOST = 'https://admin.kampongmalamy.com';
const SIBLING = 'https://member.kampongmalamy.com';
const PASSWORD = 'correct horse battery staple';

let cloud: Cloud;
let cookie: string;

beforeEach(async () => {
  cloud = await buildCloud({ registry, identityKeySecret: new TextEncoder().encode('cross-site-test-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  ({ cookie } = await signedIn(cloud, { email: 'boss@ngj.example', password: PASSWORD, groupId, role: 'owner' }));
});
afterEach(async () => {
  await cloud.close();
});

const fromSibling = { origin: SIBLING, 'sec-fetch-site': 'same-site', 'content-type': 'text/plain;charset=UTF-8' };
const fromOwnPage = { origin: STAFF_HOST, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
const post = (path: string, body: unknown, headers: Record<string, string>) => cloud.app.request(`${STAFF_HOST}${path}`, { method: 'POST', body: JSON.stringify(body), headers });
const guestbook = (name: string) => `/api/g/${groupId}/guestbook/${name}`;

/** A guest a customer signed up, for staff to strike. */
async function aGuest(): Promise<string> {
  const json = { 'content-type': 'application/json' };
  const requested = (await (await post(guestbook('request-visit'), { phone: '+60123456789', tag: 'poster-a' }, json)).json()) as { result: { events: { payload: { visitId: string } }[] } };
  const admitted = (await (await post(guestbook('admit-guest'), { visitId: requested.result.events[0]?.payload.visitId }, json)).json()) as { result: { events: { payload: { guestId: string } }[] } };
  return admitted.result.events[0]?.payload.guestId ?? '';
}

describe('a cookie-authenticated mutation from another origin of the same site', () => {
  it('a staff command posted as text/plain from a sibling subdomain is refused and writes nothing', async () => {
    const guestId = await aGuest();
    const forged = await post(guestbook('strike-guest'), { guestId }, { ...fromSibling, cookie });
    expect(forged.status).toBe(403);
    const real = await post(guestbook('strike-guest'), { guestId }, { ...fromOwnPage, cookie });
    expect(real.status).toBe(200);
    expect(((await real.json()) as { result: { events: { kind: string }[] } }).result.events.map((event) => event.kind)).toEqual(['guest struck']);
  });

  it('adding a staff account from a sibling subdomain is refused, the account is not added', async () => {
    const forged = await post(`/api/g/${groupId}/staff-accounts`, { email: 'mallory@evil.example', password: PASSWORD, role: 'owner' }, { ...fromSibling, cookie });
    expect(forged.status).toBe(403);
    expect((await cloud.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email: 'mallory@evil.example', password: PASSWORD }), headers: { 'content-type': 'application/json' } })).status).toBe(401);
  });

  it('sign-out from a sibling subdomain is refused and the session lives on', async () => {
    const forged = await cloud.app.request(`${STAFF_HOST}/api/auth/sign-out`, { method: 'POST', headers: { origin: SIBLING, 'sec-fetch-site': 'same-site', cookie } });
    expect(forged.status).toBe(403);
    expect((await cloud.app.request(`${STAFF_HOST}/api/auth/session`, { headers: { cookie } })).status).toBe(200);
  });

  it('JSON from a sibling subdomain is refused too: the browser says the origin is not this one', async () => {
    const guestId = await aGuest();
    expect((await post(guestbook('strike-guest'), { guestId }, { ...fromSibling, 'content-type': 'application/json', cookie })).status).toBe(403);
    expect((await post(guestbook('strike-guest'), { guestId }, { origin: SIBLING, 'content-type': 'application/json', cookie })).status).toBe(403);
    expect((await post(guestbook('strike-guest'), { guestId }, { origin: 'null', 'content-type': 'application/json', cookie })).status).toBe(403);
  });

  it('a same-origin page still needs a content type that forces a preflight', async () => {
    const guestId = await aGuest();
    expect((await post(guestbook('strike-guest'), { guestId }, { origin: STAFF_HOST, 'content-type': 'text/plain', cookie })).status).toBe(403);
    expect((await post(guestbook('strike-guest'), { guestId }, { origin: STAFF_HOST, 'content-type': 'application/json', cookie })).status).toBe(200);
  });
});

describe('signing in and out', () => {
  it('a tab loaded before this guard signs out with no content type, and its session ends', async () => {
    const out = await cloud.app.request(`${STAFF_HOST}/api/auth/sign-out`, { method: 'POST', headers: { origin: STAFF_HOST, 'sec-fetch-site': 'same-origin', cookie } });
    expect(out.status).toBe(200);
    expect((await cloud.app.request(`${STAFF_HOST}/api/auth/session`, { headers: { cookie } })).status).toBe(401);
  });

  it('sign-in from a sibling subdomain is refused, so its page cannot sign this browser into another account', async () => {
    const credentials = { email: 'boss@ngj.example', password: PASSWORD };
    for (const headers of [fromSibling, { origin: SIBLING, 'content-type': 'application/json' }]) {
      const forged = await post('/api/auth/sign-in', credentials, headers);
      expect(forged.status).toBe(403);
      expect(forged.headers.get('set-cookie')).toBeNull();
    }
    expect((await post('/api/auth/sign-in', credentials, fromOwnPage)).status).toBe(200);
  });
});

describe('a refusal on stderr', () => {
  it('says one line per refusal, naming the route and the reason, never the cookie or the body', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const guestId = await aGuest();
      await post(guestbook('strike-guest'), { guestId }, { ...fromSibling, cookie });
      await post(guestbook('strike-guest'), { guestId }, { origin: STAFF_HOST, 'content-type': 'text/plain', cookie });
      const lines = write.mock.calls.map(([line]) => String(line)).filter((line) => line.startsWith('cross-site request refused'));
      expect(lines).toEqual(['cross-site request refused: POST /api/g/:groupId/:feature/:command, not this origin\n', 'cross-site request refused: POST /api/g/:groupId/:feature/:command, no preflight content type\n']);
      const token = cookie.split('=')[1] ?? '';
      for (const line of lines) {
        expect(line).not.toContain(token);
        expect(line).not.toContain(guestId);
      }
    } finally {
      write.mockRestore();
    }
  });
});

describe('callers the guard leaves alone', () => {
  it('a client with no browser headers (a script holding the cookie) still posts JSON', async () => {
    const guestId = await aGuest();
    expect((await post(guestbook('strike-guest'), { guestId }, { 'content-type': 'application/json', cookie })).status).toBe(200);
  });

  it('a public page with no cookie posts across origins as before: it acts as nobody', async () => {
    expect((await post(guestbook('request-visit'), { phone: '+60123456789', tag: 'poster-a' }, { origin: SIBLING, 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' })).status).toBe(200);
  });

  it('reads with the cookie from a sibling are not refused here (a read changes nothing; CORS keeps its answer from the page)', async () => {
    expect((await cloud.app.request(`${STAFF_HOST}/api/auth/session`, { headers: { origin: SIBLING, 'sec-fetch-site': 'same-site', cookie } })).status).toBe(200);
  });
});
