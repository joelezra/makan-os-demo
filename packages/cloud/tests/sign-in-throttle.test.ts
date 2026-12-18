import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant } from '@makan/contracts';
import { buildCloud, type Cloud, type CloudConfig } from '../src/main.ts';
import { registry } from './fixture-feature.ts';

/**
 * Tests here boot a fresh PGlite (WebAssembly Postgres plus migrations), so
 * they get 15 s, not 5 s (vitest.config.ts).
 */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * Every scrypt the cloud starts, counted while it runs; with `hold` set, a
 * started one waits until the test lets it go, so a test sees how many run at once.
 */
const hashing = vi.hoisted(() => ({ running: 0, most: 0, hold: false, held: [] as (() => void)[] }));
vi.mock('node:crypto', async (importOriginal) => {
  const crypto = await importOriginal<typeof import('node:crypto')>();
  const scrypt = (password: string, salt: Buffer, keyLength: number, options: object, callback: (error: Error | null, key: Buffer) => void) => {
    hashing.running += 1;
    hashing.most = Math.max(hashing.most, hashing.running);
    const run = () => {
      crypto.scrypt(password, salt, keyLength, options, (error, key) => {
        hashing.running -= 1;
        callback(error, key);
      });
    };
    if (hashing.hold) hashing.held.push(run);
    else run();
  };
  return { ...crypto, default: { ...crypto, scrypt }, scrypt };
});

/**
 * Staff sign-in under attack (G07): every sign-in runs one 128 MiB scrypt, so
 * the cloud hashes only a few at once; wrong passwords are counted per
 * account, whatever address they come from; and one address's misses never
 * keep another staff member out.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const PASSWORD = 'correct horse battery staple';
const WRONG = 'wrong password, long enough';
let now = '2026-10-19T02:00:00.000Z';
let cloud: Cloud | undefined;

afterEach(async () => {
  hashing.hold = false;
  for (const run of hashing.held.splice(0)) run();
  await cloud?.close();
  cloud = undefined;
});

async function boot(config: Partial<CloudConfig> = {}): Promise<Cloud> {
  now = '2026-10-19T02:00:00.000Z';
  cloud = await buildCloud({ registry, identityKeySecret: new TextEncoder().encode('throttle-test-secret'), clock: () => Instant.parse(now), passwordCost: { N: 2 ** 10, r: 8, p: 1 }, ...config });
  return cloud;
}

const signIn = async (c: Cloud, email: string, password: string, from?: string): Promise<Response> =>
  c.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email, password }), headers: { 'content-type': 'application/json', ...(from !== undefined && { 'x-forwarded-for': from }) } });

describe('staff sign-in hashes', () => {
  it('runs at most 2 scrypts at once however many sign-ins arrive; 16 more wait, the rest are answered busy with Retry-After', async () => {
    const c = await boot();
    // The decoy hash an unknown email is checked against is drawn at start; let it finish first.
    expect((await signIn(c, 'warm-up@ngj.example', WRONG)).status).toBe(401);
    hashing.most = 0;
    hashing.hold = true;

    const answered: Response[] = [];
    const all = Array.from({ length: 30 }, (_, index) =>
      signIn(c, `nobody-${String(index)}@ngj.example`, WRONG).then((response) => {
        answered.push(response);
        return response;
      }),
    );
    await expect.poll(() => hashing.held.length).toBe(2);
    await expect.poll(() => answered.length).toBe(12);
    expect(answered.map((response) => response.status)).toEqual(Array.from({ length: 12 }, () => 429));
    expect(answered.every((response) => Number(response.headers.get('retry-after')) >= 1)).toBe(true);
    expect(hashing.held.length).toBe(2);

    hashing.hold = false;
    for (const run of hashing.held.splice(0)) run();
    const statuses = (await Promise.all(all)).map((response) => response.status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(18);
    expect(hashing.most).toBe(2);
  });
});

describe('wrong passwords, counted per account', () => {
  it('caps guessing one account from many addresses: after 50 misses in 15 minutes it is answered 429 from any address, the right password too, until the window ends', async () => {
    const c = await boot({ trustProxyHops: 1 });
    await c.staff.addFirstOwner({ email: 'owner@ngj.example', password: PASSWORD, groupId });
    for (let attempt = 1; attempt <= 50; attempt += 1) expect((await signIn(c, 'owner@ngj.example', WRONG, `198.51.100.${String(attempt)}`)).status).toBe(401);

    const held = await signIn(c, 'owner@ngj.example', WRONG, '198.51.100.51');
    expect(held.status).toBe(429);
    expect(Number(held.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await signIn(c, 'owner@ngj.example', PASSWORD, '198.51.100.52')).status).toBe(429);

    now = '2026-10-19T02:15:01.000Z';
    expect((await signIn(c, 'owner@ngj.example', PASSWORD, '198.51.100.53')).status).toBe(200);
  });

  it('never counts a sign-in with the right password against the account: 60 in 15 minutes all open a session, and its misses are still capped at 50', async () => {
    const c = await boot({ trustProxyHops: 1 });
    await c.staff.addFirstOwner({ email: 'owner@ngj.example', password: PASSWORD, groupId });
    for (let attempt = 1; attempt <= 60; attempt += 1) expect((await signIn(c, 'owner@ngj.example', PASSWORD, `192.0.2.${String(attempt)}`)).status).toBe(200);

    for (let attempt = 1; attempt <= 50; attempt += 1) expect((await signIn(c, 'owner@ngj.example', WRONG, `198.51.100.${String(attempt)}`)).status).toBe(401);
    expect((await signIn(c, 'owner@ngj.example', WRONG, '198.51.100.51')).status).toBe(429);
  });

  it('holds one address to 10 misses for an account, and an attacker address that spent them never keeps the owner out from another network', async () => {
    const c = await boot({ trustProxyHops: 1 });
    await c.staff.addFirstOwner({ email: 'owner@ngj.example', password: PASSWORD, groupId });
    for (let attempt = 0; attempt < 10; attempt += 1) expect((await signIn(c, 'owner@ngj.example', WRONG, '203.0.113.66')).status).toBe(401);
    expect((await signIn(c, 'owner@ngj.example', WRONG, '203.0.113.66')).status).toBe(429);
    expect((await signIn(c, 'owner@ngj.example', PASSWORD, '203.0.113.66')).status).toBe(429);

    expect((await signIn(c, 'owner@ngj.example', PASSWORD, '198.51.100.7')).status).toBe(200);
  });

  /** Misses of the owner's email from `addresses`, `each` from every one, all answered 401. */
  const miss = async (c: Cloud, addresses: readonly string[], each: number) => {
    for (const address of addresses) for (let attempt = 0; attempt < each; attempt += 1) expect((await signIn(c, 'owner@ngj.example', WRONG, address)).status).toBe(401);
  };

  it('an address the owner signed in from before still signs in while guessers from five others hold the account; a new address is held', async () => {
    const c = await boot({ trustProxyHops: 1 });
    await c.staff.addFirstOwner({ email: 'owner@ngj.example', password: PASSWORD, groupId });
    expect((await signIn(c, 'owner@ngj.example', PASSWORD, '192.0.2.10')).status).toBe(200);
    await miss(c, ['203.0.113.1', '203.0.113.2', '203.0.113.3', '203.0.113.4', '203.0.113.5'], 10);

    expect((await signIn(c, 'owner@ngj.example', PASSWORD, '192.0.2.10')).status).toBe(200);
    expect((await signIn(c, 'owner@ngj.example', PASSWORD, '192.0.2.11')).status).toBe(429);
  });

  it('an address the owner keeps signing in from stays known past 30 days from the first sign-in there', async () => {
    const c = await boot({ trustProxyHops: 1 });
    await c.staff.addFirstOwner({ email: 'owner@ngj.example', password: PASSWORD, groupId });
    expect((await signIn(c, 'owner@ngj.example', PASSWORD, '192.0.2.10')).status).toBe(200);
    now = '2026-11-17T02:00:00.000Z';
    expect((await signIn(c, 'owner@ngj.example', PASSWORD, '192.0.2.10')).status).toBe(200);
    now = '2026-11-19T02:00:00.000Z';
    await miss(c, ['203.0.113.1', '203.0.113.2', '203.0.113.3', '203.0.113.4', '203.0.113.5'], 10);

    expect((await signIn(c, 'owner@ngj.example', PASSWORD, '192.0.2.10')).status).toBe(200);
  });

  it("a sign-in gives back only its own try: the account's misses before it still count", async () => {
    const c = await boot({ trustProxyHops: 1 });
    await c.staff.addFirstOwner({ email: 'owner@ngj.example', password: PASSWORD, groupId });
    await miss(c, ['203.0.113.1', '203.0.113.2', '203.0.113.3', '203.0.113.4'], 10);
    await miss(c, ['203.0.113.5'], 9);
    expect((await signIn(c, 'owner@ngj.example', PASSWORD, '192.0.2.10')).status).toBe(200);

    expect((await signIn(c, 'owner@ngj.example', WRONG, '203.0.113.6')).status).toBe(401);
    expect((await signIn(c, 'owner@ngj.example', WRONG, '203.0.113.7')).status).toBe(429);
  });

  it("an address held for its own misses adds none to the account's count", async () => {
    const c = await boot({ trustProxyHops: 1 });
    await c.staff.addFirstOwner({ email: 'owner@ngj.example', password: PASSWORD, groupId });
    for (let attempt = 0; attempt < 30; attempt += 1) await signIn(c, 'owner@ngj.example', WRONG, '203.0.113.1');
    await miss(c, ['203.0.113.2', '203.0.113.3', '203.0.113.4'], 10);

    expect((await signIn(c, 'owner@ngj.example', PASSWORD, '192.0.2.10')).status).toBe(200);
  });

  it('counts an email as signing in reads it: case and spaces around it share one count', async () => {
    const c = await boot();
    await c.staff.addFirstOwner({ email: 'owner@ngj.example', password: PASSWORD, groupId });
    for (let attempt = 0; attempt < 10; attempt += 1) expect((await signIn(c, attempt % 2 === 0 ? '  Owner@NGJ.example ' : 'OWNER@ngj.example', WRONG)).status).toBe(401);
    expect((await signIn(c, 'owner@ngj.example', PASSWORD)).status).toBe(429);
  });

  it("counts an account's 429 with the rejections, under the sign-in route", async () => {
    const c = await boot();
    for (let attempt = 0; attempt < 11; attempt += 1) await signIn(c, 'nobody@ngj.example', WRONG);
    expect(await c.store.outcomes.rejections(10)).toContainEqual(expect.objectContaining({ reason: 'rate limited', route: 'auth/sign-in', count: 1 }));
  });

  it('a sign-in answered busy spends none of the account\'s tries', async () => {
    const c = await boot();
    await c.staff.addFirstOwner({ email: 'owner@ngj.example', password: PASSWORD, groupId });
    expect((await signIn(c, 'warm-up@ngj.example', WRONG)).status).toBe(401);
    hashing.hold = true;
    // 18 take every hash place and queue place; the owner's 5, sent at the same moment, find them taken.
    const fillers = Array.from({ length: 18 }, (_, index) => signIn(c, `filler-${String(index)}@ngj.example`, WRONG));
    const owners = Array.from({ length: 5 }, () => signIn(c, 'owner@ngj.example', WRONG));
    expect((await Promise.all(owners)).map((response) => response.status)).toEqual([429, 429, 429, 429, 429]);
    await expect.poll(() => hashing.held.length).toBe(2);
    hashing.hold = false;
    for (const run of hashing.held.splice(0)) run();
    await Promise.all(fillers);

    for (let attempt = 0; attempt < 10; attempt += 1) expect((await signIn(c, 'owner@ngj.example', WRONG)).status).toBe(401);
    expect((await signIn(c, 'owner@ngj.example', WRONG)).status).toBe(429);
  });

  it('turns away an email or password longer than any real one before hashing it', async () => {
    const c = await boot();
    expect((await signIn(c, 'warm-up@ngj.example', WRONG)).status).toBe(401);
    hashing.most = 0;
    expect((await signIn(c, `${'a'.repeat(250)}@ngj.example`, WRONG)).status).toBe(401);
    expect((await signIn(c, 'owner@ngj.example', 'p'.repeat(1025))).status).toBe(401);
    expect(hashing.most).toBe(0);
  });

  it('never holds back a staff member who mistypes: signing in clears their misses', async () => {
    const c = await boot();
    await c.staff.addFirstOwner({ email: 'owner@ngj.example', password: PASSWORD, groupId });
    for (let round = 0; round < 2; round += 1) {
      for (let attempt = 0; attempt < 9; attempt += 1) expect((await signIn(c, 'owner@ngj.example', WRONG)).status).toBe(401);
      expect((await signIn(c, 'owner@ngj.example', PASSWORD)).status).toBe(200);
    }
  });

  it("one venue address's misses never keep a different staff member out", async () => {
    const c = await boot();
    const owner = await c.staff.addFirstOwner({ email: 'owner@ngj.example', password: PASSWORD, groupId });
    if (owner.outcome !== 'added') throw new Error('the owner was not added');
    const other = await c.staff.add({ email: 'other@ngj.example', password: PASSWORD, groupId, role: 'owner', outletIds: [], by: { kind: 'staff', staffId: owner.staffId, role: 'owner' } });
    expect(other.outcome).toBe('added');

    // Every request here comes from one address, as a venue's Wi-Fi puts its staff and guests behind one.
    for (let attempt = 0; attempt < 25; attempt += 1) await signIn(c, 'owner@ngj.example', WRONG);
    for (let attempt = 0; attempt < 25; attempt += 1) await signIn(c, `guess-${String(attempt)}@ngj.example`, WRONG);
    expect((await signIn(c, 'other@ngj.example', PASSWORD)).status).toBe(200);
  });
});
