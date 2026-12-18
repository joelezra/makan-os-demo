import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACROSS_GROUPS, GroupId, Instant } from '@makan/contracts';
import { buildCloud, fromProcessEnv, type Cloud } from '@makan/cloud';
import { feature as organisation, hostHolders } from '../../domain/index.ts';
import { ORGANISATION } from '../../domain/values.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * A host of a domain of its own is one group's: host-holders, the directory
 * that says which, is kept across groups, so a second group adding it is
 * refused, and nobody reads it, since it names other groups. Only our ops
 * add or remove one, with OPS_TOKEN.
 */
const kampongMala = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const another = GroupId.parse('0192a1b2-0000-7000-8000-000000000002');
const staffId = FIXTURE_OWNER;
const OPS_TOKEN = 'ops-token-for-tests-0000000000000000';
const STAFF_TOKEN = 'staff-token-for-tests-00000000000000';
const HOST = 'member.kampongmalamy.com';

let cloud: Cloud;

beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('hosts-test-secret'), staffDevToken: { token: STAFF_TOKEN, staffId, groupId: kampongMala }, opsToken: OPS_TOKEN, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  for (const group of [kampongMala, another]) await cloud.store.groups.open(group, Instant.parse('2026-10-29T12:00:00.000Z'));
});
afterEach(async () => {
  await cloud.close();
});

const post = async (groupId: GroupId, command: string, host: string, authorization: string) => {
  const response = await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/${command}`, { method: 'POST', body: JSON.stringify({ host }), headers: { 'content-type': 'application/json', authorization } });
  return { status: response.status, body: (await response.json()) as { readonly result: { readonly outcome: string; readonly refusal?: string } } };
};
const asOps = (groupId: GroupId, command: string, host: string) => post(groupId, command, host, `Ops ${OPS_TOKEN}`);
const holderOf = async (host: string) => (await cloud.store.projections.get(hostHolders, kampongMala, host))?.groupId;

describe('a host is one group\'s', () => {
  it('our ops add and remove a host with OPS_TOKEN; a manager may not', async () => {
    expect(organisation.hostDirectory?.projection).toBe(hostHolders);
    const manager = await post(kampongMala, ORGANISATION.addHost, HOST, `Bearer ${STAFF_TOKEN}`);
    expect(manager.status).toBe(403);
    expect(manager.body.result.outcome).toBe('not allowed');
    expect((await asOps(kampongMala, ORGANISATION.addHost, HOST)).body.result.outcome).toBe('accepted');
    expect((await asOps(kampongMala, ORGANISATION.addHost, HOST)).body.result.outcome).toBe('accepted');
    expect((await asOps(kampongMala, ORGANISATION.removeHost, HOST)).status).toBe(200);
  });

  it('a second group adding a held host is refused host taken; once removed, it may add it', async () => {
    const add = ORGANISATION.addHost;
    const remove = ORGANISATION.removeHost;
    expect((await asOps(kampongMala, add, HOST)).status).toBe(200);
    expect(await holderOf(HOST)).toBe(kampongMala);
    const taken = await asOps(another, add, HOST);
    expect(taken.status).toBe(409);
    expect(taken.body.result.refusal).toBe('host taken');
    expect(await holderOf(HOST)).toBe(kampongMala);
    expect((await asOps(another, remove, HOST)).body.result.refusal).toBe('unknown host');
    expect(await holderOf(HOST)).toBe(kampongMala);
    expect((await asOps(kampongMala, remove, HOST)).status).toBe(200);
    expect(await holderOf(HOST)).toBeNull();
    expect((await asOps(another, add, HOST)).status).toBe(200);
    expect(await holderOf(HOST)).toBe(another);
  });

  it('keeps its rows under the across-groups id, whichever group asks, and no query shows them, not even to a manager', async () => {
    await asOps(kampongMala, ORGANISATION.addHost, HOST);
    expect(await cloud.store.projections.get(hostHolders, another, HOST)).toEqual(await cloud.store.projections.get(hostHolders, ACROSS_GROUPS, HOST));
    const response = await cloud.app.request(`/api/g/${kampongMala}/${ORGANISATION.feature}/show/${hostHolders.name}`, { headers: { authorization: `Bearer ${STAFF_TOKEN}` } });
    expect(response.status).toBe(403);
  });
});

describe('a request on a host held by a group', () => {
  const on = (host: string, path: string, headers: Record<string, string> = {}) => cloud.app.request(`http://${host}${path}`, { headers });

  it('says which group the host is, and none on a product host', async () => {
    await asOps(kampongMala, ORGANISATION.addHost, HOST);
    expect(await (await on(HOST, '/api/host')).json()).toEqual({ groupId: kampongMala });
    expect(await (await on('localhost', '/api/host')).json()).toEqual({ groupId: null });
  });

  it('answers its own group as a customer, and refuses another group, staff credentials, sign-in and the emulator', async () => {
    await asOps(kampongMala, ORGANISATION.addHost, HOST);
    const brands = `${ORGANISATION.feature}/show/${ORGANISATION.brands}`;
    expect((await on(HOST, `/api/g/${kampongMala}/${brands}`)).status).toBe(200);
    expect((await on(HOST, `/api/g/${another}/${brands}`)).status).toBe(404);
    expect((await on(HOST, `/api/g/${kampongMala}/${brands}`, { authorization: `Bearer ${STAFF_TOKEN}` })).status).toBe(404);
    expect((await on(HOST, `/api/g/${kampongMala}/${ORGANISATION.feature}/${ORGANISATION.addHost}`, { authorization: `Ops ${OPS_TOKEN}` })).status).toBe(404);
    expect((await on(HOST, '/api/auth/session')).status).toBe(401);
    expect((await cloud.app.request(`http://${HOST}/api/auth/sign-in`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })).status).toBe(404);
    expect((await on(HOST, `/join/${another}`)).status).toBe(404);
    expect((await on('localhost', `/api/g/${another}/${brands}`)).status).toBe(200);
  });

  it("takes its pages' error reports, which name no group", async () => {
    await asOps(kampongMala, ORGANISATION.addHost, HOST);
    const pageError = { where: 'error', name: 'Error', message: 'a page error', stack: 'Error: a page error\n    at x (/assets/a.js:1:1)', route: '/join/:groupId', release: 'test', trail: [] };
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      expect((await cloud.app.request(`http://${HOST}/api/client-errors`, { method: 'POST', body: JSON.stringify(pageError), headers: { 'content-type': 'application/json' } })).status).toBe(204);
    } finally {
      write.mockRestore();
    }
  });

  it('stops answering once the host is removed, and answers health on any host', async () => {
    await asOps(kampongMala, ORGANISATION.addHost, HOST);
    await asOps(kampongMala, ORGANISATION.removeHost, HOST);
    expect(await (await on(HOST, '/api/host')).json()).toEqual({ groupId: null });
    expect((await on('anything.example', '/api/health')).status).toBe(200);
  });

  it('once PRODUCT_HOSTS names the product, refuses a host no group holds', async () => {
    const strict = await buildCloud({ identityKeySecret: new TextEncoder().encode('hosts-test-secret'), opsToken: OPS_TOKEN, productHosts: ['makan.example'], passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    await strict.store.groups.open(kampongMala, Instant.parse('2026-10-29T12:00:00.000Z'));
    const add = await strict.app.request(`http://makan.example/api/g/${kampongMala}/${ORGANISATION.feature}/${ORGANISATION.addHost}`, { method: 'POST', body: JSON.stringify({ host: HOST }), headers: { 'content-type': 'application/json', authorization: `Ops ${OPS_TOKEN}` } });
    expect(add.status).toBe(200);
    expect((await strict.app.request('http://unknown.example/api/host')).status).toBe(404);
    expect((await strict.app.request('http://MAKAN.example/api/host')).status).toBe(200);
    expect(await (await strict.app.request(`http://${HOST}/api/host`)).json()).toEqual({ groupId: kampongMala });
    expect((await strict.app.request('http://unknown.example/api/health')).status).toBe(200);
    await strict.close();
  });

  it('production lists admin.kampongmalamy.com beside the run.app hosts: staff sign in and work there, member stays customer-only', async () => {
    // What tools/deploy/deploy.sh sets: the service's two run.app hosts, then its STAFF_HOSTS.
    const ADMIN = 'admin.kampongmalamy.com';
    const runHosts = ['makan-staging-144423876113.asia-southeast1.run.app', 'makan-staging-ki4v6cugma-as.a.run.app'];
    const statics = mkdtempSync(join(tmpdir(), 'hosts-statics-'));
    writeFileSync(join(statics, 'index.html'), '<!doctype html><title>command center</title>');
    const parsed = fromProcessEnv({ MAKAN_ENV: 'test', IDENTITY_KEY_SECRET: 'hosts-test-secret-of-32-characters-or-more', PGLITE_DIR: 'memory', STATIC_DIR: statics, OPS_TOKEN, PRODUCT_HOSTS: [...runHosts, ADMIN].join(',') });
    if (!parsed.ok) throw new Error(parsed.problems.join('; '));
    const live = await buildCloud({ ...parsed.config, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    try {
      await live.store.groups.open(kampongMala, Instant.parse('2026-10-29T12:00:00.000Z'));
      const at = (host: string, path: string, init: RequestInit = {}) => live.app.request(`https://${host}${path}`, init);
      const json = (body: unknown, headers: Record<string, string> = {}) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
      expect((await at(ADMIN, `/api/g/${kampongMala}/${ORGANISATION.feature}/${ORGANISATION.addHost}`, json({ host: HOST }, { authorization: `Ops ${OPS_TOKEN}` }))).status).toBe(200);
      const email = 'owner@kampongmala.example';
      const password = 'admin-host-password-1';
      expect(await live.staff.addFirstOwner({ email, password, groupId: kampongMala })).toMatchObject({ outcome: 'added' });
      const staffOnly = `/api/g/${kampongMala}/${ORGANISATION.feature}/show/${ORGANISATION.stations}`;

      // admin: a product host, so everything, as on run.app.
      expect(await (await at(ADMIN, '/api/host')).json()).toEqual({ groupId: null });
      expect((await at(ADMIN, '/sign-in')).status).toBe(200);
      expect((await at(ADMIN, '/api/auth/session')).status).toBe(401);
      const signedIn = await at(ADMIN, '/api/auth/sign-in', json({ email, password }));
      expect(signedIn.status).toBe(200);
      const setCookie = signedIn.headers.get('set-cookie') ?? '';
      expect(setCookie).toMatch(/^makan_staff=[^;]+; Path=\/; .*HttpOnly; SameSite=Strict; Secure$/);
      expect(setCookie).not.toMatch(/domain=/i);
      const cookie = /^(makan_staff=[^;]*)/.exec(setCookie)?.[1] ?? '';
      expect((await at(ADMIN, '/api/auth/session', { headers: { cookie } })).status).toBe(200);
      expect((await at(ADMIN, staffOnly, { headers: { cookie } })).status).toBe(200);
      expect((await at(ADMIN, staffOnly)).status).toBe(403);

      // member: held by the group, so its customer pages and nothing of staff.
      expect(await (await at(HOST, '/api/host')).json()).toEqual({ groupId: kampongMala });
      expect((await at(HOST, '/api/auth/session', { headers: { cookie } })).status).toBe(401);
      expect((await at(HOST, '/api/auth/sign-in', json({ email, password }))).status).toBe(404);
      expect((await at(HOST, `/join/${kampongMala}`)).status).toBe(200);
      expect((await at(HOST, `/join/${another}`)).status).toBe(404);
      // A staff session cookie, hand-sent: refused like a Bearer, so member never answers as staff.
      expect((await at(HOST, staffOnly, { headers: { cookie } })).status).toBe(404);
      expect((await at(HOST, `/api/g/${kampongMala}/${ORGANISATION.feature}/show/${ORGANISATION.brands}`, { headers: { cookie } })).status).toBe(404);
      expect((await at(HOST, `/join/${kampongMala}`, { headers: { cookie } })).status).toBe(404);
      expect((await at(HOST, `/api/g/${kampongMala}/${ORGANISATION.feature}/show/${ORGANISATION.brands}`)).status).toBe(200);
      expect((await at(HOST, staffOnly)).status).toBe(403);

      // Any other host: 404, but health answers for the load balancer.
      expect((await at('kampongmalamy.com', '/sign-in')).status).toBe(404);
      expect((await at('unknown.example', '/api/host')).status).toBe(404);
      expect((await at('unknown.example', '/api/health')).status).toBe(200);
    } finally {
      await live.close();
      rmSync(statics, { recursive: true, force: true });
    }
  });

  it('staging lists both run.app hosts Cloud Run serves it on, and staff work on either', async () => {
    // What tools/deploy/deploy.sh sets: both hostnames of the service's run.googleapis.com/urls.
    const runHosts = ['makan-staging-144423876113.asia-southeast1.run.app', 'makan-staging-ki4v6cugma-as.a.run.app'] as const;
    const parsed = fromProcessEnv({ MAKAN_ENV: 'test', IDENTITY_KEY_SECRET: 'hosts-test-secret-at-least-32-characters', PGLITE_DIR: 'memory', STATIC_DIR: 'none', STAFF_DEV_TOKEN: STAFF_TOKEN, STAFF_DEV_GROUP: kampongMala, STAFF_DEV_ID: staffId, OPS_TOKEN, PRODUCT_HOSTS: runHosts.join(',') });
    if (!parsed.ok) throw new Error(parsed.problems.join('; '));
    const staging = await buildCloud(parsed.config);
    await staging.store.groups.open(kampongMala, Instant.parse('2026-10-29T12:00:00.000Z'));
    const brands = `/api/g/${kampongMala}/${ORGANISATION.feature}/show/${ORGANISATION.brands}`;
    const add = await staging.app.request(`http://${runHosts[0]}/api/g/${kampongMala}/${ORGANISATION.feature}/${ORGANISATION.addHost}`, { method: 'POST', body: JSON.stringify({ host: HOST }), headers: { 'content-type': 'application/json', authorization: `Ops ${OPS_TOKEN}` } });
    expect(add.status).toBe(200);
    for (const host of runHosts) {
      expect(await (await staging.app.request(`http://${host}/api/host`)).json()).toEqual({ groupId: null });
      expect((await staging.app.request(`http://${host}${brands}`, { headers: { authorization: `Bearer ${STAFF_TOKEN}` } })).status).toBe(200);
    }
    expect(await (await staging.app.request(`http://${HOST}/api/host`)).json()).toEqual({ groupId: kampongMala });
    expect((await staging.app.request(`http://${HOST}${brands}`, { headers: { authorization: `Bearer ${STAFF_TOKEN}` } })).status).toBe(404);
    expect((await staging.app.request('http://unknown.example/api/host')).status).toBe(404);
    await staging.close();
  });
});

