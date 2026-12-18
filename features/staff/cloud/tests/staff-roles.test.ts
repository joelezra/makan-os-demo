import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GroupId, Instant, StaffId, cliName, type AnyCommandKind, type OutletId, type StoredEvent } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { ownedGroup, signedIn, type SignedInAccount } from '@makan/cloud/testing';
import { CloseBusinessDay } from '../../../business-day/domain/index.ts';
import { member } from '../../../crm/domain/index.ts';
import { BindStation, SetBrand, SetOutlet } from '../../../organisation/domain/index.ts';
import { AddStaff, EndStaff, ResetStaffPassword, StaffAdded, staffList } from '../../domain/index.ts';

/**
 * Staff roles over the cloud's HTTP surface (fnb-pos docs/spec/staff-roles.md
 * section 6): signed in as a role, driven the way the command center drives
 * it, asserting the status, the answer and that no event was written. The
 * staff recipes (features/staff/checks/recipes.ts) prove the rest of section
 * 6 through the CLI: 6.2 to 6.4, Q3, 6.5, 6.7, the outcomes of 6.9, 6.10,
 * 6.11, 6.13 and 6.14. The migration's cases (6.15, 6.16, 6.19, 6.20) are
 * packages/cloud/tests/staff-roles.test.ts, and 6.6, every command against
 * every role, is packages/cloud/tests/access-table.test.ts.
 */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c5001');
const PASSWORD = 'a password long enough for staff';
const COUNTER_TOKEN = 'staff-roles-km-counter-token-000000';
const AT = '2026-11-12T14:00:00.000Z';
const NEWCOMER = StaffId.parse('0192a1b2-0000-7000-8000-0000000c5103');

let cloud: Cloud;
let owner: SignedInAccount;
let manager: SignedInAccount;
let kmTest: OutletId;
let outletB: OutletId;

/** The command's route, `<feature>/<cli name>`, as the command center posts to it. */
const routeOf = (command: AnyCommandKind) => {
  const found = cloud.registry.commandKind(command.kind);
  if (found === undefined) throw new Error(`the registry has no command '${command.kind}'`);
  return `${found.feature.name}/${cliName(command.kind)}`;
};
const listOf = (projection: { readonly name: string }) => {
  const feature = cloud.registry.features.find((candidate) => candidate.projections.some((held) => held.name === projection.name));
  if (feature === undefined) throw new Error(`the registry has no list '${projection.name}'`);
  return `${feature.name}/${projection.name}`;
};
/** The list's read route, `<feature>/show/<list>`. */
const showOf = (projection: { readonly name: string }) => listOf(projection).replace('/', '/show/');
const post = (path: string, body: unknown, headers: Record<string, string>) => cloud.app.request(`/api/g/${groupId}/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
const get = (path: string, headers: Record<string, string>) => cloud.app.request(`/api/g/${groupId}/${path}`, { headers });
const stream = (): Promise<readonly StoredEvent[]> => cloud.store.readStream(groupId, 0, 10_000);
const session = (account: SignedInAccount) => cloud.app.request('/api/auth/session', { headers: account.headers });

beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('staff-roles-http-test-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 }, clock: () => Instant.parse(AT) });
  ({ owner, outletIds: [kmTest, outletB] } = await ownedGroup(cloud, { groupId, owner: { email: 'owner@kampongmala.example', password: PASSWORD }, brand: 'KampongMala', outlets: ['KM Test', 'Outlet B'], commands: { setBrand: SetBrand, setOutlet: SetOutlet } }));
  manager = await signedIn(cloud, { email: 'km@kampongmala.example', password: PASSWORD, groupId, role: 'outlet-manager', outletIds: [kmTest], by: owner.actor });
});
afterEach(async () => {
  await cloud.close();
});

describe('staff roles over HTTP', () => {
  it("an outlet manager's session lists only what their role may do, at their outlets; an owner's list or command is refused, and so is adding staff", async () => {
    const { staff } = z.object({ staff: z.object({ role: z.string(), outletIds: z.array(z.string()), commands: z.array(z.string()), lists: z.array(z.string()) }) }).parse(await (await session(manager)).json());
    expect(staff).toMatchObject({ role: 'outlet-manager', outletIds: [kmTest] });
    expect(staff.commands).toContain(routeOf(CloseBusinessDay));
    expect(staff.commands).not.toContain(routeOf(AddStaff));
    expect(staff.lists).not.toContain(listOf(staffList));
    expect(staff.lists).not.toContain(listOf(member));
    expect((await get(showOf(staffList), manager.headers)).status).toBe(403);
    const added = await post('staff-accounts', { email: 'x@kampongmala.example', password: PASSWORD, role: 'owner' }, manager.headers);
    expect([added.status, await added.json()]).toEqual([409, { outcome: 'refused', refusal: 'owner only' }]);
    for (const email of ['km@kampongmala.example', 'owner@kampongmala.example']) {
      const password = await post('staff-accounts/password', { email, password: `new ${PASSWORD}` }, manager.headers);
      expect([email, password.status, await password.json()]).toEqual([email, 409, { outcome: 'refused', refusal: 'owner only' }]);
    }
  });

  it("isolation: an outlet manager at their own outlet's counter issuing a command that names Outlet B is refused `outside your outlets`: the station never widens their outlets", async () => {
    const bound = await cloud.runtime.execute(groupId, owner.actor, { kind: BindStation.kind, body: { stationId: 'km-counter-1', outletId: kmTest, name: 'KM counter', role: 'cashier', token: COUNTER_TOKEN } });
    expect(bound.outcome).toBe('accepted');
    const before = (await stream()).length;
    const atCounter = { ...manager.headers, station: COUNTER_TOKEN };
    const closeB = await post(routeOf(CloseBusinessDay), { outletId: outletB, businessDay: '2026-11-12', reason: 'Short staffed' }, atCounter);
    expect([closeB.status, z.object({ result: z.unknown() }).parse(await closeB.json()).result]).toEqual([409, expect.objectContaining({ outcome: 'refused', refusal: 'outside your outlets' })]);
    expect((await stream()).length).toBe(before);
    const closeKm = await post(routeOf(CloseBusinessDay), { outletId: kmTest, businessDay: '2026-11-12', reason: 'Short staffed' }, atCounter);
    expect(z.object({ result: z.object({ outcome: z.string() }) }).parse(await closeKm.json()).result.outcome).toBe('accepted');
  });

  it("a refusal at the staff gate is logged under the role the staff list holds, never the one the caller named", async () => {
    if (manager.actor.kind !== 'staff') throw new Error('the manager signs in as staff');
    const managerId = manager.actor.staffId;
    const claimsOwner = { ...manager.actor, role: 'owner' as const };
    const outside = await cloud.runtime.execute(groupId, claimsOwner, { kind: CloseBusinessDay.kind, body: { outletId: outletB, businessDay: '2026-11-12', reason: 'Short staffed' } });
    expect(outside).toMatchObject({ outcome: 'refused', refusal: 'outside your outlets' });
    const ownerOnly = await cloud.runtime.execute(groupId, claimsOwner, { kind: AddStaff.kind, body: { staffId: NEWCOMER, role: 'outlet-manager', outletIds: [kmTest] } });
    expect(ownerOnly).toEqual({ outcome: 'not allowed', actorKind: 'staff' });
    const Rows = z.object({ rows: z.array(z.object({ kind: z.string(), actor: z.object({ staffId: z.string().optional(), role: z.string().optional() }).nullable() }).loose()) });
    const logged = Rows.parse(await cloud.runtime.outcomes(groupId, owner.actor, {})).rows.filter((row) => row.actor?.staffId === managerId);
    expect(logged.map((row) => [row.kind, row.actor?.role])).toEqual(expect.arrayContaining([[CloseBusinessDay.kind, 'outlet-manager'], [AddStaff.kind, 'outlet-manager']]));
    expect(logged.filter((row) => row.actor?.role !== 'outlet-manager')).toEqual([]);
  });

  it('6.8: an outlet manager listing members is refused; a lookup by phone is answered', async () => {
    const members = showOf(member);
    expect((await get(members, manager.headers)).status).toBe(403);
    const lookup = await get(`${members}?phone=${encodeURIComponent('+60123456789')}`, manager.headers);
    expect([lookup.status, z.object({ result: z.unknown() }).parse(await lookup.json()).result]).toEqual([200, { outcome: 'rows', rows: [] }]);
    expect((await get(members, owner.headers)).status).toBe(200);
  });

  it('isolation (6.9): an outlet manager reading the command outcomes or the rejections is refused; the owner reads both', async () => {
    for (const log of ['outcomes', 'rejections']) {
      expect([log, (await get(log, manager.headers)).status]).toEqual([log, 403]);
      expect([log, (await get(log, owner.headers)).status]).toEqual([log, 200]);
    }
  });

  it("6.12: a password reset and an ended account each end the account's sessions; no staff event holds an email or a password", async () => {
    const other = await signedIn(cloud, { email: 'b@kampongmala.example', password: PASSWORD, groupId, role: 'outlet-manager', outletIds: [outletB], by: owner.actor });
    expect((await session(manager)).status).toBe(200);
    const reset = await post('staff-accounts/password', { email: 'km@kampongmala.example', password: `new ${PASSWORD}` }, owner.headers);
    expect(reset.status).toBe(200);
    expect((await session(manager)).status).toBe(401);
    expect((await post(routeOf(EndStaff), { staffId: other.staffId }, owner.headers)).status).toBe(200);
    expect((await session(other)).status).toBe(401);
    expect((await cloud.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email: 'b@kampongmala.example', password: PASSWORD }), headers: { 'content-type': 'application/json' } })).status).toBe(401);
    const staffKinds = new Set(Object.keys(cloud.registry.commandKind(AddStaff.kind)?.feature.events ?? {}));
    const staffEvents = (await stream()).filter((event) => staffKinds.has(event.kind));
    expect(staffEvents.map((event) => event.kind)).toEqual(expect.arrayContaining([StaffAdded.kind]));
    expect(staffEvents.map((event) => event.kind)).toContain(cloud.registry.commandKind(ResetStaffPassword.kind)?.feature.commands[ResetStaffPassword.kind]?.emits[0]);
    for (const event of staffEvents) {
      const written = JSON.stringify(event.payload);
      expect(written).not.toMatch(/@|password/i);
      expect(written).not.toContain(PASSWORD);
    }
  });

  it('isolation (6.14): an owner setting an outlet of another group on an outlet manager is refused, and no event is written', async () => {
    const otherGroup = GroupId.parse('0192a1b2-0000-7000-8000-0000000c5002');
    const {
      outletIds: [outletId],
    } = await ownedGroup(cloud, { groupId: otherGroup, owner: { email: 'owner@other.example', password: PASSWORD }, brand: 'Other', outlets: ['Theirs'], commands: { setBrand: SetBrand, setOutlet: SetOutlet } });
    const before = (await stream()).length;
    const added = await post('staff-accounts', { email: 'sneak@kampongmala.example', password: PASSWORD, role: 'outlet-manager', outletIds: [outletId] }, owner.headers);
    expect([added.status, await added.json()]).toEqual([409, { outcome: 'refused', refusal: 'unknown outlet' }]);
    expect((await stream()).length).toBe(before);
    expect((await cloud.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email: 'sneak@kampongmala.example', password: PASSWORD }), headers: { 'content-type': 'application/json' } })).status).toBe(401);
  });
});
