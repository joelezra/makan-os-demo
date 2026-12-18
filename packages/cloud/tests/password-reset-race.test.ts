import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant } from '@makan/contracts';
import { buildCloud, type Cloud } from '../src/main.ts';
import { registry } from './fixture-feature.ts';
import { signedIn } from './testing.ts';

/**
 * Tests here boot a fresh PGlite (WebAssembly Postgres plus migrations), so
 * they get 15 s, not 5 s (vitest.config.ts).
 */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/** With `holdNext` set, the next scrypt the cloud starts waits until the test lets it go; every other one runs. */
const hashing = vi.hoisted(() => ({ holdNext: false, held: [] as (() => void)[] }));
vi.mock('node:crypto', async (importOriginal) => {
  const crypto = await importOriginal<typeof import('node:crypto')>();
  const scrypt = (password: string, salt: Buffer, keyLength: number, options: object, callback: (error: Error | null, key: Buffer) => void) => {
    const run = () => {
      crypto.scrypt(password, salt, keyLength, options, callback);
    };
    if (hashing.holdNext) {
      hashing.holdNext = false;
      hashing.held.push(run);
    } else run();
  };
  return { ...crypto, default: { ...crypto, scrypt }, scrypt };
});

/**
 * An owner resets a staff member's password (G60). A sign-in that checked the
 * old password while the reset ran must not hold a session once the reset
 * has answered: the reset ends every session the old password opened (R11).
 * And the reset is one transaction: once its event is in the log, the old
 * password is gone, whatever fails after.
 *
 * These run on PGlite, one connection, so statements never interleave here;
 * that a session another connection commits during a reset is not live
 * (sessionOf's generation check) is the store contract test's.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const OLD_PASSWORD = 'correct horse battery staple';
const NEW_PASSWORD = 'a different long password';
let cloud: Cloud | undefined;

afterEach(async () => {
  for (const run of hashing.held.splice(0)) run();
  await cloud?.close();
  cloud = undefined;
});

const json = (body: unknown, headers: Record<string, string> = {}) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });

describe('a password reset during a sign-in', () => {
  it('leaves no live session for the old password, though the sign-in checked it before the reset', async () => {
    const c = (cloud = await buildCloud({ registry, identityKeySecret: new TextEncoder().encode('reset-race-secret'), clock: () => Instant.parse('2026-10-19T02:00:00.000Z'), passwordCost: { N: 2 ** 10, r: 8, p: 1 } }));
    const owner = await signedIn(c, { email: 'owner@ngj.example', password: OLD_PASSWORD, groupId, role: 'owner' });
    await signedIn(c, { email: 'staff@ngj.example', password: OLD_PASSWORD, groupId, role: 'owner', by: owner.actor });

    // The sign-in reads the old hash, then its scrypt is held: the reset runs start to end in that gap.
    hashing.holdNext = true;
    const signingIn = c.app.request('/api/auth/sign-in', json({ email: 'staff@ngj.example', password: OLD_PASSWORD }));
    await expect.poll(() => hashing.held.length).toBe(1);
    const reset = await c.app.request(`/api/g/${groupId}/staff-accounts/password`, json({ email: 'staff@ngj.example', password: NEW_PASSWORD }, owner.headers));
    expect(reset.status).toBe(200);
    for (const run of hashing.held.splice(0)) run();

    const signedInOld = await signingIn;
    const cookie = /^(makan_staff=[^;]+)/.exec(signedInOld.headers.get('set-cookie') ?? '')?.[1];
    const session = cookie === undefined ? undefined : await c.app.request('/api/auth/session', { headers: { cookie } });
    expect({ signIn: signedInOld.status, session: session?.status ?? 'no session cookie' }).toEqual({ signIn: 401, session: 'no session cookie' });
    expect((await c.app.request('/api/auth/sign-in', json({ email: 'staff@ngj.example', password: NEW_PASSWORD }))).status).toBe(200);
  });

  it('once the reset is in the log the old password is gone and its sessions ended, even when a write after the commit fails', async () => {
    const c = (cloud = await buildCloud({ registry, identityKeySecret: new TextEncoder().encode('reset-race-secret'), clock: () => Instant.parse('2026-10-19T02:00:00.000Z'), passwordCost: { N: 2 ** 10, r: 8, p: 1 } }));
    const owner = await signedIn(c, { email: 'owner@ngj.example', password: OLD_PASSWORD, groupId, role: 'owner' });
    const staff = await signedIn(c, { email: 'staff@ngj.example', password: OLD_PASSWORD, groupId, role: 'owner', by: owner.actor });

    // The reset's event commits; then the outcome log's write, the next step, fails as a dropped connection would.
    vi.spyOn(c.store.outcomes, 'append').mockRejectedValueOnce(new Error('connection lost'));
    const reset = await c.app.request(`/api/g/${groupId}/staff-accounts/password`, json({ email: 'staff@ngj.example', password: NEW_PASSWORD }, owner.headers));
    expect(reset.status).toBe(500);

    const after = {
      oldPassword: (await c.app.request('/api/auth/sign-in', json({ email: 'staff@ngj.example', password: OLD_PASSWORD }))).status,
      oldSession: (await c.app.request('/api/auth/session', { headers: staff.headers })).status,
      newPassword: (await c.app.request('/api/auth/sign-in', json({ email: 'staff@ngj.example', password: NEW_PASSWORD }))).status,
    };
    expect(after).toEqual({ oldPassword: 401, oldSession: 401, newPassword: 200 });
  });
});
