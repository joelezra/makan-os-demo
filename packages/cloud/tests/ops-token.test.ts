import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, cliName } from '@makan/contracts';
import { registry } from '@makan/domain';
import { buildCloud, type Cloud } from '../src/main.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * OPS_TOKEN: our ops issue the commands declared `ops` (a group's hosts) on a
 * deployed cloud with `Authorization: Ops <token>`, which the cloud takes as
 * the system actor (process `ops`) there and nowhere else. Run over the real
 * registry, so a command added later is covered without touching this file;
 * the host journey itself is features/organisation/cloud/tests/hosts.test.ts.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staffId = FIXTURE_OWNER;
const OPS_TOKEN = 'ops-token-for-tests-0000000000000000';
const STAFF_TOKEN = 'staff-token-for-tests-00000000000000';
const ops = { authorization: `Ops ${OPS_TOKEN}` };

let cloud: Cloud;

beforeEach(async () => {
  cloud = await buildCloud({
    registry,
    identityKeySecret: new TextEncoder().encode('ops-test-secret'),
    staffDevToken: { token: STAFF_TOKEN, staffId, groupId },
    opsToken: OPS_TOKEN,
    passwordCost: { N: 2 ** 10, r: 8, p: 1 },
  });
  await cloud.store.groups.open(groupId, Instant.parse('2026-10-29T12:00:00.000Z'));
});
afterEach(async () => {
  await cloud.close();
});

/** The first owner's command is ops' only through the first-owner route, which writes its credentials too. */
const firstOwnerKind = registry.staffAccounts()?.commands.addFirstOwner.kind;
const routedOps = () => registry.features.flatMap((feature) => Object.entries(feature.commands).flatMap(([kind, entry]) => (entry.command.ops === true && kind !== firstOwnerKind ? [{ feature: feature.name, kind }] : [])));

const post = async (feature: string, kind: string, body: unknown, headers: Record<string, string>) => {
  const response = await cloud.app.request(`/api/g/${groupId}/${feature}/${cliName(kind)}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
  return { status: response.status, body: (await response.json()) as { readonly result: { readonly outcome: string; readonly refusal?: string } } };
};

describe('the ops token', () => {
  it('reaches the commands declared ops: its route is authenticated, so the body is what answers', async () => {
    const opsCommands = routedOps();
    expect(opsCommands.length).toBeGreaterThan(0);
    for (const { feature, kind } of opsCommands) expect((await post(feature, kind, {}, ops)).body.result.outcome).toBe('invalid');
  });

  it('is refused on every other command of every feature, before its body is read', async () => {
    const others = registry.features.flatMap((feature) => Object.entries(feature.commands).filter(([kind, entry]) => entry.command.ops !== true || kind === firstOwnerKind).map(([kind]) => kind).map((kind) => ({ feature: feature.name, kind })));
    expect(others.length).toBeGreaterThan(10);
    for (const { feature, kind } of others) {
      const answer = await post(feature, kind, {}, ops);
      expect({ feature, kind, status: answer.status, outcome: answer.body.result.outcome }).toEqual({ feature, kind, status: 401, outcome: 'unauthenticated' });
    }
  });

  it('is refused on every projection read', async () => {
    for (const feature of registry.features) {
      for (const projection of feature.projections) {
        const response = await cloud.app.request(`/api/g/${groupId}/${feature.name}/show/${projection.name}`, { headers: ops });
        expect({ feature: feature.name, projection: projection.name, status: response.status }).toEqual({ feature: feature.name, projection: projection.name, status: 401 });
      }
    }
  });

  it('a wrong token, or one on another group\'s path than a cloud without OPS_TOKEN, gets nothing', async () => {
    const [first] = routedOps();
    if (first === undefined) throw new Error('no ops command');
    expect((await post(first.feature, first.kind, {}, { authorization: 'Ops not-the-ops-token-000000000000000' })).status).toBe(401);
    const without = await buildCloud({ registry, identityKeySecret: new TextEncoder().encode('ops-test-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    await without.store.groups.open(groupId, Instant.parse('2026-10-29T12:00:00.000Z'));
    const response = await without.app.request(`/api/g/${groupId}/${first.feature}/${cliName(first.kind)}`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json', ...ops } });
    expect(response.status).toBe(401);
    await without.close();
  });

  it('adds a first owner only through the first-owner route: its command is no route of the ops token, so no owner without a sign-in is added', async () => {
    const fresh = GroupId.parse('0192a1b2-0000-7000-8000-0000000000f3');
    const staffList = registry.staffAccounts();
    if (staffList === undefined || firstOwnerKind === undefined) throw new Error('the product registry has no staff list');
    const owner = registry.commandKind(firstOwnerKind)?.feature.name;
    if (owner === undefined) throw new Error('the first-owner command has no feature');
    await cloud.store.groups.open(fresh, Instant.parse('2026-10-29T12:00:00.000Z'));
    const response = await cloud.app.request(`/api/g/${fresh}/${owner}/${cliName(firstOwnerKind)}`, { method: 'POST', body: JSON.stringify({ staffId }), headers: { 'content-type': 'application/json', ...ops } });
    expect(response.status).toBe(401);
    expect(await cloud.store.projections.get(staffList.projection, fresh, staffId)).toBeUndefined();
    expect(await cloud.store.readStream(fresh, 0, 10)).toEqual([]);
  });

  it('opens a new group with its first owner, once (R13, audit CLD-02): the owner signs in; a second first owner is refused, and a staff caller or none gets nothing', async () => {
    const fresh = GroupId.parse('0192a1b2-0000-7000-8000-0000000000f2');
    const firstOwner = (group: GroupId, email: string, headers: Record<string, string>) =>
      cloud.app.request(`/api/g/${group}/staff-accounts/first-owner`, { method: 'POST', body: JSON.stringify({ email, password: 'a first owner password' }), headers: { 'content-type': 'application/json', ...headers } });
    expect(await cloud.store.groups.exists(fresh)).toBe(false);
    const opened = await firstOwner(fresh, 'Owner@New.example', ops);
    expect([opened.status, await opened.json()]).toEqual([201, expect.objectContaining({ outcome: 'added', email: 'owner@new.example', groupId: fresh, role: 'owner' })]);
    expect(await cloud.store.groups.exists(fresh)).toBe(true);
    const signedIn = await cloud.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email: 'owner@new.example', password: 'a first owner password' }), headers: { 'content-type': 'application/json' } });
    expect(signedIn.status).toBe(200);
    const again = await firstOwner(fresh, 'second@new.example', ops);
    expect([again.status, await again.json()]).toEqual([409, { outcome: 'refused', refusal: 'group has an owner' }]);
    expect((await firstOwner(groupId, 'staff@new.example', { authorization: `Bearer ${STAFF_TOKEN}` })).status).toBe(403);
    expect((await firstOwner(fresh, 'nobody@new.example', {})).status).toBe(403);
    expect((await firstOwner(fresh, 'wrong@new.example', { authorization: 'Ops not-the-ops-token-000000000000000' })).status).toBe(401);
  });
});
