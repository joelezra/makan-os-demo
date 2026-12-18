import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GroupId, Instant, StaffId, StockLocationId } from '@makan/contracts';
import { registry } from '@makan/domain';
import { buildCloud, type Cloud } from '../src/main.ts';
import { endStaffKind, ownedGroup, signedIn, type SignedInAccount } from './testing.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c7001');
const otherGroupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c7002');
const warehouse = StockLocationId.parse('0192a1b2-0000-7000-8000-0000000c7003');
const PASSWORD = 'a password long enough for staff';
const NOW = Instant.parse('2026-12-12T09:00:00.000Z');
const outlets = registry.outlets();
if (outlets === undefined) throw new Error('the product registry sets up no outlets');

const Listed = z.object({ accounts: z.array(z.object({ staffId: StaffId, email: z.string(), endedAt: Instant.nullable() }).strict()) }).strict();
const byId = (a: { readonly staffId: string }, b: { readonly staffId: string }) => a.staffId.localeCompare(b.staffId);

let cloud: Cloud;
let owner: SignedInAccount;
let operations: SignedInAccount;
let outletManager: SignedInAccount;
let warehouseManager: SignedInAccount;
let otherOwner: SignedInAccount;
let leaver: SignedInAccount;

const list = (account: SignedInAccount, group: GroupId = groupId) => cloud.app.request(`/api/g/${group}/staff-accounts`, { headers: account.headers });

beforeAll(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('staff-accounts-list-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 }, clock: () => NOW });
  const group = await ownedGroup(cloud, { groupId, owner: { email: 'owner@kampongmala.example', password: PASSWORD }, brand: 'KampongMala', outlets: ['KM Test'], commands: outlets });
  owner = group.owner;
  operations = await signedIn(cloud, { email: 'ops@kampongmala.example', password: PASSWORD, groupId, role: 'operations-manager', by: owner.actor });
  outletManager = await signedIn(cloud, { email: 'km@kampongmala.example', password: PASSWORD, groupId, role: 'outlet-manager', outletIds: group.outletIds, by: owner.actor });
  warehouseManager = await signedIn(cloud, { email: 'wh@kampongmala.example', password: PASSWORD, groupId, role: 'warehouse-manager', stockLocationIds: [warehouse], by: owner.actor });
  leaver = await signedIn(cloud, { email: 'leaver@kampongmala.example', password: PASSWORD, groupId, role: 'operations-manager', by: owner.actor });
  const ended = await cloud.runtime.execute(groupId, owner.actor, { kind: endStaffKind(cloud), body: { staffId: leaver.staffId } });
  if (ended.outcome !== 'accepted') throw new Error(`ending the leaver was answered ${JSON.stringify(ended)}`);
  otherOwner = (await ownedGroup(cloud, { groupId: otherGroupId, owner: { email: 'owner@othergroup.example', password: PASSWORD }, brand: 'Other', outlets: ['Other Test'], commands: outlets })).owner;
});
afterAll(async () => {
  await cloud.close();
});

describe('GET /api/g/:groupId/staff-accounts, the one answer an account email leaves in', () => {
  it.each(['owner', 'operations manager'] as const)('an %s reads every account of their group with its email, ended ones marked with when they ended, never another group', async (who) => {
    const response = await list(who === 'owner' ? owner : operations);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect([...Listed.parse(await response.json()).accounts].sort(byId)).toEqual(
      [
        { staffId: owner.staffId, email: 'owner@kampongmala.example', endedAt: null },
        { staffId: operations.staffId, email: 'ops@kampongmala.example', endedAt: null },
        { staffId: outletManager.staffId, email: 'km@kampongmala.example', endedAt: null },
        { staffId: warehouseManager.staffId, email: 'wh@kampongmala.example', endedAt: null },
        { staffId: leaver.staffId, email: 'leaver@kampongmala.example', endedAt: NOW },
      ].sort(byId),
    );
  });

  it.each(['outlet manager', 'warehouse manager'] as const)('an %s is turned away and reads no email', async (who) => {
    const response = await list(who === 'outlet manager' ? outletManager : warehouseManager);
    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ outcome: 'not allowed', actorKind: 'staff' });
    expect(body).not.toContain('@');
  });

  it("another group's owner reads only their own group, and is turned away at this group's address", async () => {
    expect(Listed.parse(await (await list(otherOwner, otherGroupId)).json()).accounts).toEqual([{ staffId: otherOwner.staffId, email: 'owner@othergroup.example', endedAt: null }]);
    const across = await list(otherOwner);
    expect(across.status).toBe(403);
    expect(await across.text()).not.toContain('kampongmala');
  });

  it('no session reads nothing', async () => {
    const response = await cloud.app.request(`/api/g/${groupId}/staff-accounts`);
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain('@');
  });

  it('the list passes the per-address limit', async () => {
    const limited = await buildCloud({ identityKeySecret: new TextEncoder().encode('staff-accounts-limit-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 }, clock: () => NOW, rateLimits: { 'auth/staff-accounts': { max: 1, windowMs: 60_000 } } });
    try {
      const { owner: limitedOwner } = await ownedGroup(limited, { groupId, owner: { email: 'owner@kampongmala.example', password: PASSWORD }, brand: 'KampongMala', outlets: ['KM Test'], commands: outlets });
      const read = () => limited.app.request(`/api/g/${groupId}/staff-accounts`, { headers: limitedOwner.headers });
      expect((await read()).status).toBe(200);
      const second = await read();
      expect(second.status).toBe(429);
      expect(await second.text()).not.toContain('@');
    } finally {
      await limited.close();
    }
  });
});
