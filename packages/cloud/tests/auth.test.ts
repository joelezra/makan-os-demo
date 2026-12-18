import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, StaffId, cliName, type Actor } from '@makan/contracts';
import { buildCloud, type Cloud } from '../src/main.ts';
import { PASSWORD_COST, hashPassword, readHash, verifyPassword } from '../src/auth/staff-accounts.ts';
import { registry } from './fixture-feature.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

/**
 * Tests here boot a fresh PGlite (WebAssembly Postgres plus migrations: 0.6 s
 * alone, several times that on a busy machine), so tests and hooks in this
 * file get 15 s, not 5 s and 10 s; a hang still goes red (vitest.config.ts).
 */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * Staff sign-in for the command center: an email and password account of one
 * group, a session cookie for the browser, the dev token (an owner of its
 * group) kept for the CLI. Each account change is a staff command, an
 * owner's (fnb-pos docs/spec/staff-roles.md R9). Driven through `app.request`.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const otherGroup = GroupId.parse('0192a1b2-0000-7000-8000-000000000002');
const staffId = FIXTURE_OWNER;
const TOKEN = 'dev-token-0123456789abcdef';
const EMAIL = 'ops@ngj.example';
const PASSWORD = 'correct horse battery staple';
/** The dev token's staff: an owner of `groupId` by configuration (the runtime's `devOwner`). */
const owner: Actor = { kind: 'staff', staffId, role: 'owner' };

let now = '2026-10-19T02:00:00.000Z';
let cloud: Cloud;

beforeEach(async () => {
  now = '2026-10-19T02:00:00.000Z';
  cloud = await buildCloud({
    registry,
    identityKeySecret: new TextEncoder().encode('auth-test-secret'),
    staffDevToken: { token: TOKEN, staffId, groupId },
    clock: () => Instant.parse(now),
    // These tests are about accounts and sessions; the hashing test below runs at the real cost.
    passwordCost: { N: 2 ** 10, r: 8, p: 1 },
  });
  await cloud.store.groups.open(otherGroup, Instant.parse(now));
});
afterEach(async () => {
  await cloud.close();
});

const json = (body: unknown, headers: Record<string, string> = {}) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
const signIn = (email: string, password: string) => cloud.app.request('/api/auth/sign-in', json({ email, password }));
const GUESTBOOK_COMMANDS = ['guestbook/request-visit', 'guestbook/admit-guest', 'guestbook/strike-guest'];
const GUESTBOOK_LISTS = ['guestbook/visits', 'guestbook/visit-asks', 'guestbook/guests', 'till/scans'];
/** The staff feature's account commands and its list, as the session names them: read from the registry's staff list, so this file names no feature. */
const staffJoin = registry.staffAccounts();
if (staffJoin === undefined) throw new Error('the fixture registry has no staff list');
const staffFeature = registry.commandKind(staffJoin.commands.add.kind)?.feature.name ?? '';
const STAFF_COMMANDS = [staffJoin.commands.add, staffJoin.commands.resetPassword].map((command) => `${staffFeature}/${cliName(command.kind)}`);
const STAFF_LIST = `${staffFeature}/${staffJoin.projection.name}`;
const cookieOf = (response: Response) => /^(makan_staff=[^;]*)/.exec(response.headers.get('set-cookie') ?? '')?.[1] ?? '';

describe('password hashing', { timeout: 30_000 }, () => {
  it('scrypt with a fresh salt: the same password hashes differently and verifies; a wrong one does not', async () => {
    const a = await hashPassword(PASSWORD, PASSWORD_COST);
    const b = await hashPassword(PASSWORD, PASSWORD_COST);
    expect(a).toMatch(/^scrypt\$131072\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain(PASSWORD);
    const read = readHash(a);
    if (read === null) throw new Error('hashPassword wrote a hash readHash cannot read');
    expect(read.cost).toEqual(PASSWORD_COST);
    expect(await verifyPassword(read, PASSWORD)).toBe(true);
    expect(await verifyPassword(read, `${PASSWORD}!`)).toBe(false);
    expect(readHash('not a hash')).toBeNull();
  });
});

describe('staff accounts', () => {
  it('adds an account with a normalised email; refuses a taken email, a short password and a malformed email', async () => {
    const added = await cloud.staff.add({ email: '  Ops@NGJ.example ', password: PASSWORD, groupId, role: 'owner', outletIds: [], by: owner });
    expect(added).toMatchObject({ outcome: 'added', email: EMAIL, groupId, role: 'owner' });
    expect(await cloud.staff.add({ email: EMAIL, password: PASSWORD, groupId, role: 'owner', outletIds: [], by: owner })).toEqual({ outcome: 'refused', refusal: 'email taken' });
    expect(await cloud.staff.add({ email: 'b@ngj.example', password: 'short', groupId, role: 'owner', outletIds: [], by: owner })).toMatchObject({ outcome: 'invalid', issues: [{ path: 'password' }] });
    expect(await cloud.staff.add({ email: 'not-an-email', password: PASSWORD, groupId, role: 'owner', outletIds: [], by: owner })).toMatchObject({ outcome: 'invalid', issues: [{ path: 'email' }] });
  });

  it('passwords need 12 characters, except on MAKAN_ENV=local, where the demo login `makan-demo` (10) is allowed and 8 is the floor', async () => {
    expect(await cloud.staff.add({ email: 'demo@ngj.local', password: 'makan-demo', groupId, role: 'owner', outletIds: [], by: owner })).toEqual({
      outcome: 'invalid',
      issues: [{ path: 'password', message: 'at least 12 characters' }],
    });
    const local = await buildCloud({ environment: 'local', identityKeySecret: new TextEncoder().encode('auth-test-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    expect(await local.staff.addFirstOwner({ email: 'demo@ngj.local', password: 'makan-demo', groupId })).toMatchObject({ outcome: 'added' });
    expect(await local.staff.signIn('demo@ngj.local', 'makan-demo', 'in-process')).toMatchObject({ email: 'demo@ngj.local', groupId });
    expect(await local.staff.addFirstOwner({ email: 'short@ngj.local', password: 'seven77', groupId })).toEqual({
      outcome: 'invalid',
      issues: [{ path: 'password', message: 'at least 8 characters' }],
    });
    await local.close();
  });

  it('the staff-accounts route adds an account for an owner of the group only, and the role is always named', async () => {
    const route = `/api/g/${groupId}/staff-accounts`;
    const asOwner = await cloud.app.request(route, json({ email: EMAIL, password: PASSWORD, role: 'owner' }, { authorization: `Bearer ${TOKEN}` }));
    expect(asOwner.status).toBe(201);
    expect(await asOwner.json()).toMatchObject({ outcome: 'added', email: EMAIL, groupId, role: 'owner' });
    const noRole = await cloud.app.request(route, json({ email: 'x@ngj.example', password: PASSWORD }, { authorization: `Bearer ${TOKEN}` }));
    expect(noRole.status).toBe(400);
    expect(await noRole.json()).toMatchObject({ outcome: 'invalid', issues: [{ path: 'role' }] });
    expect((await cloud.app.request(route, json({ email: 'x@ngj.example', password: PASSWORD, role: 'cashier' }, { authorization: `Bearer ${TOKEN}` }))).status).toBe(400);
    expect((await cloud.app.request(route, json({ email: 'x@ngj.example', password: PASSWORD, role: 'owner' }))).status).toBe(403);
    expect((await cloud.app.request(route, json({ email: 'x@ngj.example', password: PASSWORD, role: 'owner' }, { authorization: 'Bearer nope' }))).status).toBe(401);
    expect((await cloud.app.request(`/api/g/${otherGroup}/staff-accounts`, json({ email: 'x@ngj.example', password: PASSWORD, role: 'owner' }, { authorization: `Bearer ${TOKEN}` }))).status).toBe(401);
    expect((await cloud.app.request(route, json({ email: EMAIL, password: PASSWORD, role: 'owner' }, { authorization: `Bearer ${TOKEN}` }))).status).toBe(409);
  });

  it('a body that is not JSON, or not an object of strings, is invalid before anything reads it', async () => {
    const route = `/api/g/${groupId}/staff-accounts`;
    const notJson = await cloud.app.request(route, { method: 'POST', body: 'email=x', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` } });
    expect(notJson.status).toBe(400);
    expect((await cloud.app.request(route, json({ email: 42, password: PASSWORD, role: 'owner' }, { authorization: `Bearer ${TOKEN}` }))).status).toBe(400);
    expect((await cloud.app.request('/api/auth/sign-in', json({ email: ['x'], password: PASSWORD }))).status).toBe(401);
  });
});

describe('setting a staff password', () => {
  const NEW_PASSWORD = 'a new password, long enough';
  const route = `/api/g/${groupId}/staff-accounts/password`;
  const asOwner = { authorization: `Bearer ${TOKEN}` };

  beforeEach(async () => {
    await cloud.staff.add({ email: EMAIL, password: PASSWORD, groupId, role: 'owner', outletIds: [], by: owner });
  });

  it('an owner of the group sets a new password: the old one fails, the new one signs in, and the answer holds no password', async () => {
    const response = await cloud.app.request(route, json({ email: 'OPS@ngj.example', password: NEW_PASSWORD }, asOwner));
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ outcome: 'password set', staffId: expect.any(String) as string, email: EMAIL, groupId });
    expect(body).not.toContain(NEW_PASSWORD);
    expect((await signIn(EMAIL, PASSWORD)).status).toBe(401);
    expect((await signIn(EMAIL, NEW_PASSWORD)).status).toBe(200);
  });

  it('ends the account\'s sessions, so a browser signed in with the old password is signed out', async () => {
    const cookie = cookieOf(await signIn(EMAIL, PASSWORD));
    expect((await cloud.app.request('/api/auth/session', { headers: { cookie } })).status).toBe(200);
    expect((await cloud.app.request(route, json({ email: EMAIL, password: NEW_PASSWORD }, asOwner))).status).toBe(200);
    expect((await cloud.app.request('/api/auth/session', { headers: { cookie } })).status).toBe(401);
    expect((await cloud.app.request(`/api/g/${groupId}/guestbook/show/guests`, { headers: { cookie } })).status).toBe(403);
  });

  it("another group's account is untouched, and the refusal is the one an unknown email gets", async () => {
    await cloud.staff.addFirstOwner({ email: 'theirs@ngj.example', password: PASSWORD, groupId: otherGroup });
    const theirs = await cloud.app.request(route, json({ email: 'theirs@ngj.example', password: NEW_PASSWORD }, asOwner));
    const nobody = await cloud.app.request(route, json({ email: 'nobody@ngj.example', password: NEW_PASSWORD }, asOwner));
    expect(theirs.status).toBe(404);
    expect(nobody.status).toBe(404);
    expect(await theirs.json()).toEqual({ outcome: 'refused', refusal: 'no such staff account in this group' });
    expect(await nobody.json()).toEqual({ outcome: 'refused', refusal: 'no such staff account in this group' });
    expect((await signIn('theirs@ngj.example', PASSWORD)).status).toBe(200);
    expect((await signIn('theirs@ngj.example', NEW_PASSWORD)).status).toBe(401);
  });

  it('takes the rules add takes: an owner of the group only (an outlet manager is held by the staff feature tests), and the same minimum length', async () => {
    expect((await cloud.app.request(route, json({ email: EMAIL, password: NEW_PASSWORD }))).status).toBe(403);
    expect((await cloud.app.request(route, json({ email: EMAIL, password: NEW_PASSWORD }, { authorization: 'Bearer nope' }))).status).toBe(401);
    expect((await cloud.app.request(`/api/g/${otherGroup}/staff-accounts/password`, json({ email: EMAIL, password: NEW_PASSWORD }, asOwner))).status).toBe(401);
    const short = await cloud.app.request(route, json({ email: EMAIL, password: 'too short' }, asOwner));
    expect(short.status).toBe(400);
    expect(await short.json()).toEqual({ outcome: 'invalid', issues: [{ path: 'password', message: 'at least 12 characters' }] });
    expect((await signIn(EMAIL, PASSWORD)).status).toBe(200);
  });
});

describe('sign-in and the session cookie', () => {
  beforeEach(async () => {
    await cloud.staff.add({ email: EMAIL, password: PASSWORD, groupId, role: 'owner', outletIds: [], by: owner });
  });

  it('a right password sets an httpOnly, SameSite=Strict, Secure session cookie; the session names the staff and the group', async () => {
    const response = await signIn('OPS@ngj.example', PASSWORD);
    expect(response.status).toBe(200);
    const answered = { staffId: expect.any(String) as string, email: EMAIL, groupId, role: 'owner', outletIds: [], stockLocationIds: [], environment: 'test', features: registry.features.map((feature) => feature.name), commands: expect.arrayContaining([...GUESTBOOK_COMMANDS, ...STAFF_COMMANDS]) as string[], lists: expect.arrayContaining([...GUESTBOOK_LISTS, STAFF_LIST]) as string[] };
    expect(await response.json()).toEqual({ staff: answered });
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/^makan_staff=[A-Za-z0-9_-]{43};/);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('Path=/');
    const session = await cloud.app.request('/api/auth/session', { headers: { cookie: cookieOf(response) } });
    expect(await session.json()).toEqual({ staff: answered });
  });

  it('a wrong password and an unknown email get the same 401 answer and no cookie', async () => {
    const wrong = await signIn(EMAIL, 'wrong password, long enough');
    const unknown = await signIn('nobody@ngj.example', PASSWORD);
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
    expect(wrong.headers.get('set-cookie')).toBeNull();
    expect((await cloud.app.request('/api/auth/session')).status).toBe(401);
  });

  it('the cookie makes the browser a staff actor of its group: staff projections read; elsewhere it is a customer', async () => {
    const cookie = cookieOf(await signIn(EMAIL, PASSWORD));
    expect((await cloud.app.request(`/api/g/${groupId}/guestbook/show/guests`, { headers: { cookie } })).status).toBe(200);
    expect((await cloud.app.request(`/api/g/${otherGroup}/guestbook/show/guests`, { headers: { cookie } })).status).toBe(403);
    const publicElsewhere = await cloud.app.request(`/api/g/${otherGroup}/guestbook/request-visit`, json({ phone: '+60123456789', tag: 'poster-a' }, { cookie }));
    expect(publicElsewhere.status).toBe(200);
  });

  it('sign-out ends the session; an expired or unknown cookie is a customer, so the public page still works', async () => {
    const cookie = cookieOf(await signIn(EMAIL, PASSWORD));
    const out = await cloud.app.request('/api/auth/sign-out', { method: 'POST', headers: { 'content-type': 'application/json', cookie } });
    expect(out.status).toBe(200);
    expect(out.headers.get('set-cookie')).toMatch(/^makan_staff=;.*Max-Age=0/);
    expect((await cloud.app.request('/api/auth/session', { headers: { cookie } })).status).toBe(401);
    expect((await cloud.app.request(`/api/g/${groupId}/guestbook/show/guests`, { headers: { cookie } })).status).toBe(403);
    const publicPage = await cloud.app.request(`/api/g/${groupId}/guestbook/request-visit`, json({ phone: '+60123456789', tag: 'poster-a' }, { cookie }));
    expect(publicPage.status).toBe(200);

    const fresh = cookieOf(await signIn(EMAIL, PASSWORD));
    now = '2026-10-19T14:00:01.000Z'; // 12 hours and a second later
    expect((await cloud.app.request('/api/auth/session', { headers: { cookie: fresh } })).status).toBe(401);
  });

  it('the dev token stays an owner of its group for the CLI', async () => {
    expect((await cloud.app.request(`/api/g/${groupId}/guestbook/show/guests`, { headers: { authorization: `Bearer ${TOKEN}` } })).status).toBe(200);
  });

  it('a cloud with insecure cookies (local http on a LAN address) leaves Secure off', async () => {
    const local = await buildCloud({ identityKeySecret: new TextEncoder().encode('x'), secureCookies: false, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    await local.staff.addFirstOwner({ email: EMAIL, password: PASSWORD, groupId });
    const response = await local.app.request('/api/auth/sign-in', json({ email: EMAIL, password: PASSWORD }));
    expect(response.headers.get('set-cookie')).not.toContain('Secure');
    await local.close();
  });
});

describe('the fixture owner is an owner only where a dev token names it (audit CLD-02)', () => {
  const STAFF_DEV_ID = StaffId.parse('0192a1b2-0000-7000-8000-00000000d001');
  const clouds = [
    ['a cloud with no staff dev token', undefined],
    ['a cloud whose dev token acts as another STAFF_DEV_ID', { token: TOKEN, staffId: STAFF_DEV_ID, groupId }],
  ] as const;

  it.each(clouds)('%s gives the fixture owner no access: it reads and issues nothing', async (_, staffDevToken) => {
    const real = await buildCloud({ registry, identityKeySecret: new TextEncoder().encode('auth-test-secret'), ...(staffDevToken !== undefined && { staffDevToken }), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    try {
      await real.store.groups.open(groupId, Instant.parse(now));
      expect(await real.runtime.staffAccess(groupId, FIXTURE_OWNER)).toBeNull();
      expect(await real.runtime.execute(groupId, owner, { kind: 'strike guest', body: { guestId: groupId } })).toEqual({ outcome: 'not allowed', actorKind: 'staff' });
      expect(await real.runtime.query(groupId, owner, 'guestbook', 'guests', {})).toEqual({ outcome: 'not allowed', actorKind: 'staff' });
    } finally {
      await real.close();
    }
  });

  it('the cloud whose dev token names it makes it an owner, so the refusals above are its absence', async () => {
    expect(await cloud.runtime.staffAccess(groupId, FIXTURE_OWNER)).toEqual({ role: 'owner' });
    expect(await cloud.runtime.query(groupId, owner, 'guestbook', 'guests', {})).toMatchObject({ outcome: 'rows' });
  });
});
