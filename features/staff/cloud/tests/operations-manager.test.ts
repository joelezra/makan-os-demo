import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GroupId, Instant, StaffId, cliName, type OutletId, type StoredEvent } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { ownedGroup, signedIn, type SignedInAccount } from '@makan/cloud/testing';
import { CloseBusinessDay } from '../../../business-day/domain/index.ts';
import { ExportMembers, feature as crm, member } from '../../../crm/domain/index.ts';
import { BrandSet, SetBrand, SetOutlet, outlets } from '../../../organisation/domain/index.ts';
import { AddStaff, EndStaff, ResetStaffPassword, StaffAdded, staffList } from '../../domain/index.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c4451');
const PASSWORD = 'a password long enough for staff';
const AT = '2026-11-12T14:00:00.000Z';
const OPS_EMAIL = 'ops@kampongmala.example';
const OTHER_OPS_EMAIL = 'ops2@kampongmala.example';
const HIRE_EMAIL = 'hire@kampongmala.example';
const NEW_PASSWORD = 'another password long enough for staff';
const OWNER_ONLY = { outcome: 'refused', refusal: 'owner only' };
const NEWCOMER = StaffId.parse('0192a1b2-0000-7000-8000-0000000c4459');
const EXPORT_ID = '0192a1b2-0000-7000-8000-0000000c44e0';
const JSON_BODY = { 'content-type': 'application/json' };

let cloud: Cloud;
let owner: SignedInAccount;
let manager: SignedInAccount;
let kmTest: OutletId;
let outletB: OutletId;

type Kind = { readonly kind: string };
const SetStaffRole: Kind = { kind: 'set staff role' };
const SetStaffOutlets: Kind = { kind: 'set staff outlets' };

const routeOf = (command: Kind) => {
  const found = cloud.registry.commandKind(command.kind);
  if (found === undefined) throw new Error(`the registry has no command '${command.kind}'`);
  return `${found.feature.name}/${cliName(command.kind)}`;
};
const listOf = (projection: { readonly name: string }) => {
  const feature = cloud.registry.features.find((candidate) => candidate.projections.some((held) => held.name === projection.name));
  if (feature === undefined) throw new Error(`the registry has no list '${projection.name}'`);
  return `${feature.name}/${projection.name}`;
};
const showOf = (projection: { readonly name: string }) => listOf(projection).replace('/', '/show/');
const post = (path: string, body: unknown, headers: Record<string, string>) => cloud.app.request(`/api/g/${groupId}/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { ...JSON_BODY, ...headers } });
const get = (path: string, headers: Record<string, string>) => cloud.app.request(`/api/g/${groupId}/${path}`, { headers });
const stream = (): Promise<readonly StoredEvent[]> => cloud.store.readStream(groupId, 0, 10_000);
const Session = z.object({ staff: z.object({ staffId: z.string(), role: z.string(), outletIds: z.array(z.string()), commands: z.array(z.string()), lists: z.array(z.string()) }) });
const session = (headers: Record<string, string>) => cloud.app.request('/api/auth/session', { headers });
const Result = z.object({ result: z.object({ outcome: z.string(), refusal: z.string().optional(), rows: z.array(z.record(z.string(), z.unknown())).optional() }).loose() });
const resultOf = async (response: Response) => Result.parse(await response.json()).result;
const signInAs = (email: string, password = PASSWORD) => cloud.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email, password }), headers: JSON_BODY });
const closeDay = (outletId: OutletId, headers: Record<string, string>) => post(routeOf(CloseBusinessDay), { outletId, businessDay: '2026-11-12', reason: 'Short staffed' }, headers);

async function ownerAddsAnOperationsManagerWhoSignsIn(): Promise<{ readonly staffId: StaffId; readonly headers: { readonly cookie: string } }> {
  const added = await post('staff-accounts', { email: OPS_EMAIL, password: PASSWORD, role: 'operations-manager' }, owner.headers);
  const answer = z.object({ outcome: z.string(), staffId: z.string().optional() }).loose().parse(await added.json());
  expect([added.status, answer.outcome], 'B1: an owner adds an operations manager').toEqual([201, 'added']);
  const signed = await signInAs(OPS_EMAIL);
  const cookie = /^(makan_staff=[^;]+)/.exec(signed.headers.get('set-cookie') ?? '')?.[1] ?? '';
  expect([signed.status, cookie !== ''], 'B1: the operations manager signs in').toEqual([200, true]);
  return { staffId: StaffId.parse(answer.staffId), headers: { cookie } };
}

beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('operations-manager-http-test-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 }, clock: () => Instant.parse(AT) });
  ({ owner, outletIds: [kmTest, outletB] } = await ownedGroup(cloud, { groupId, owner: { email: 'owner@kampongmala.example', password: PASSWORD }, brand: 'KampongMala', outlets: ['KM Test', 'Outlet B'], commands: { setBrand: SetBrand, setOutlet: SetOutlet } }));
  manager = await signedIn(cloud, { email: 'km@kampongmala.example', password: PASSWORD, groupId, role: 'outlet-manager', outletIds: [kmTest], by: owner.actor });
});
afterEach(async () => {
  await cloud.close();
});

describe('plan 445 steps 2 and 3: the operations manager over HTTP', () => {
  it('B1: an owner adds an operations manager with no outlets: 201, `staff added` holds the role and no outlet, and their session answers the role with no outlet list', async () => {
    const ops = await ownerAddsAnOperationsManagerWhoSignsIn();
    const added = (await stream()).filter((event) => event.kind === StaffAdded.kind).at(-1);
    expect(added?.payload).toEqual({ staffId: ops.staffId, role: 'operations-manager', outletIds: [] });
    expect(added?.actor).toMatchObject({ kind: 'staff', role: 'owner' });
    const { staff } = Session.parse(await (await session(ops.headers)).json());
    expect(staff).toMatchObject({ staffId: ops.staffId, role: 'operations-manager', outletIds: [] });
  });

  it('B2: an operations manager added with an outlet is refused `operations manager holds every outlet`: 409, no event, no sign-in', async () => {
    const before = (await stream()).length;
    const added = await post('staff-accounts', { email: OPS_EMAIL, password: PASSWORD, role: 'operations-manager', outletIds: [kmTest] }, owner.headers);
    expect([added.status, await added.json()]).toEqual([409, { outcome: 'refused', refusal: 'operations manager holds every outlet' }]);
    expect((await stream()).length).toBe(before);
    expect((await signInAs(OPS_EMAIL)).status).toBe(401);
  });

  it("B3: an operations manager closes the day of either outlet, and of an outlet the owner adds after their account; an outlet manager's close of another outlet is still refused", async () => {
    const ops = await ownerAddsAnOperationsManagerWhoSignsIn();
    for (const outletId of [kmTest, outletB]) expect([outletId, (await resultOf(await closeDay(outletId, ops.headers))).outcome]).toEqual([outletId, 'accepted']);
    const brandId = z.object({ brandId: z.string() }).parse((await stream()).find((event) => event.kind === BrandSet.kind)?.payload).brandId;
    const later = await cloud.runtime.execute(groupId, owner.actor, { kind: SetOutlet.kind, body: { brandId, name: 'Outlet C', reportingHour: 0 } });
    const outletC = z.object({ outletId: z.string() }).parse(later.outcome === 'accepted' ? later.events[0]?.payload : undefined).outletId as OutletId;
    expect((await resultOf(await closeDay(outletC, ops.headers))).outcome).toBe('accepted');
    const outside = await closeDay(outletC, manager.headers);
    expect([outside.status, await resultOf(outside)]).toEqual([409, expect.objectContaining({ outcome: 'refused', refusal: 'outside your outlets' })]);
  });

  it('B4: an operations manager reads the rows of every outlet of a list an outlet manager reads by outlet, and a list an outlet manager reads by key answers their lookup by phone', async () => {
    const ops = await ownerAddsAnOperationsManagerWhoSignsIn();
    const { staff } = Session.parse(await (await session(ops.headers)).json());
    expect(staff.lists).toContain(listOf(outlets));
    const rows = (await resultOf(await get(showOf(outlets), ops.headers))).rows ?? [];
    expect(rows.map((row) => row['outletId']).sort()).toEqual([kmTest, outletB].sort());
    const own = (await resultOf(await get(showOf(outlets), manager.headers))).rows ?? [];
    expect(own.map((row) => row['outletId'])).toEqual([kmTest]);
    const members = showOf(member);
    const lookup = await get(`${members}?phone=${encodeURIComponent('+60123456789')}`, ops.headers);
    expect([lookup.status, await resultOf(lookup)]).toEqual([200, { outcome: 'rows', rows: [] }]);
  });

  it('B5: an operations manager adds an outlet manager on the account route, sets their outlets, resets their password and ends them, and reads the staff list; the logs stay the owner\'s', async () => {
    const ops = await ownerAddsAnOperationsManagerWhoSignsIn();
    const { staff } = Session.parse(await (await session(ops.headers)).json());
    for (const command of [AddStaff, SetStaffRole, SetStaffOutlets, ResetStaffPassword, EndStaff]) expect(staff.commands).toContain(routeOf(command));
    const added = await post('staff-accounts', { email: HIRE_EMAIL, password: PASSWORD, role: 'outlet-manager', outletIds: [kmTest] }, ops.headers);
    const hire = z.object({ outcome: z.string(), staffId: z.string().optional() }).loose().parse(await added.json());
    expect([added.status, hire.outcome]).toEqual([201, 'added']);
    const logged = (await stream()).filter((event) => event.kind === StaffAdded.kind).at(-1);
    expect([logged?.payload, logged?.actor]).toEqual([{ staffId: hire.staffId, role: 'outlet-manager', outletIds: [kmTest] }, { kind: 'staff', staffId: ops.staffId, role: 'operations-manager' }]);
    expect((await signInAs(HIRE_EMAIL)).status).toBe(200);
    expect((await resultOf(await post(routeOf(SetStaffOutlets), { staffId: hire.staffId, outletIds: [kmTest, outletB] }, ops.headers))).outcome).toBe('accepted');
    expect((await resultOf(await post(routeOf(SetStaffRole), { staffId: hire.staffId, role: 'outlet-manager', outletIds: [outletB] }, ops.headers))).outcome).toBe('accepted');
    const reset = await post('staff-accounts/password', { email: HIRE_EMAIL, password: NEW_PASSWORD }, ops.headers);
    expect([reset.status, z.object({ outcome: z.string() }).loose().parse(await reset.json()).outcome]).toEqual([200, 'password set']);
    expect([(await signInAs(HIRE_EMAIL)).status, (await signInAs(HIRE_EMAIL, NEW_PASSWORD)).status]).toEqual([401, 200]);
    expect(staff.lists).toContain(listOf(staffList));
    const rows = (await resultOf(await get(showOf(staffList), ops.headers))).rows ?? [];
    expect(rows.map((row) => row['staffId']).sort()).toEqual([owner.staffId, manager.staffId, ops.staffId, hire.staffId].map(String).sort());
    expect((await resultOf(await post(routeOf(EndStaff), { staffId: hire.staffId }, ops.headers))).outcome).toBe('accepted');
    expect((await signInAs(HIRE_EMAIL, NEW_PASSWORD)).status).toBe(401);
    for (const read of ['outcomes', 'rejections']) expect([read, (await get(read, ops.headers)).status]).toEqual([read, 403]);
  });

  it("B5: an outlet manager still changes no account: each staff command is 403 `not allowed`, each account route 409 `owner only`, the staff list 403", async () => {
    await ownerAddsAnOperationsManagerWhoSignsIn();
    const before = (await stream()).length;
    for (const [command, body] of [[AddStaff, { staffId: NEWCOMER, role: 'outlet-manager', outletIds: [kmTest] }], [EndStaff, { staffId: manager.staffId }]] as const) {
      const answer = await post(routeOf(command), body, manager.headers);
      expect([command.kind, answer.status, await resultOf(answer)]).toEqual([command.kind, 403, { outcome: 'not allowed', actorKind: 'staff' }]);
    }
    const account = await post('staff-accounts', { email: HIRE_EMAIL, password: PASSWORD, role: 'outlet-manager', outletIds: [kmTest] }, manager.headers);
    expect([account.status, await account.json()]).toEqual([409, OWNER_ONLY]);
    const password = await post('staff-accounts/password', { email: OPS_EMAIL, password: NEW_PASSWORD }, manager.headers);
    expect([password.status, await password.json()]).toEqual([409, OWNER_ONLY]);
    expect((await get(showOf(staffList), manager.headers)).status).toBe(403);
    expect((await stream()).length).toBe(before);
  });

  it('B7: a role change holds from the next request with no sign-out: made an outlet manager of KM Test, their close of Outlet B is refused `outside your outlets`; made an operations manager again, it is accepted', async () => {
    const ops = await ownerAddsAnOperationsManagerWhoSignsIn();
    const demoted = await post(routeOf(SetStaffRole), { staffId: ops.staffId, role: 'outlet-manager', outletIds: [kmTest] }, owner.headers);
    expect((await resultOf(demoted)).outcome).toBe('accepted');
    const outside = await closeDay(outletB, ops.headers);
    expect([outside.status, await resultOf(outside)]).toEqual([409, expect.objectContaining({ outcome: 'refused', refusal: 'outside your outlets' })]);
    expect(Session.parse(await (await session(ops.headers)).json()).staff).toMatchObject({ role: 'outlet-manager', outletIds: [kmTest] });
    const promoted = await post(routeOf(SetStaffRole), { staffId: ops.staffId, role: 'operations-manager' }, owner.headers);
    expect((await resultOf(promoted)).outcome).toBe('accepted');
    expect((await resultOf(await closeDay(outletB, ops.headers))).outcome).toBe('accepted');
  });

  it('F3: an operations manager who adds an owner or an operations manager, by command or on the account route, is refused `owner only`: no event, and the email signs no one in', async () => {
    const ops = await ownerAddsAnOperationsManagerWhoSignsIn();
    const before = (await stream()).length;
    for (const role of ['owner', 'operations-manager']) {
      const byCommand = await post(routeOf(AddStaff), { staffId: NEWCOMER, role }, ops.headers);
      expect([role, byCommand.status, await resultOf(byCommand)]).toEqual([role, 409, expect.objectContaining(OWNER_ONLY)]);
      const onRoute = await post('staff-accounts', { email: HIRE_EMAIL, password: PASSWORD, role }, ops.headers);
      expect([role, onRoute.status, await onRoute.json()]).toEqual([role, 409, OWNER_ONLY]);
      expect((await signInAs(HIRE_EMAIL)).status).toBe(401);
    }
    expect((await stream()).length).toBe(before);
  });

  it('F3: an operations manager who makes themselves or an outlet manager an owner or an operations manager is refused `owner only`, and each keeps their role on the next request', async () => {
    const ops = await ownerAddsAnOperationsManagerWhoSignsIn();
    const before = (await stream()).length;
    for (const staffId of [ops.staffId, manager.staffId]) {
      for (const role of ['owner', 'operations-manager']) {
        const answer = await post(routeOf(SetStaffRole), { staffId, role }, ops.headers);
        expect([staffId, role, answer.status, await resultOf(answer)]).toEqual([staffId, role, 409, expect.objectContaining(OWNER_ONLY)]);
      }
    }
    expect((await stream()).length).toBe(before);
    expect(Session.parse(await (await session(ops.headers)).json()).staff.role).toBe('operations-manager');
    expect(Session.parse(await (await session(manager.headers)).json()).staff.role).toBe('outlet-manager');
  });

  it("F3: an operations manager who ends, demotes or resets the password of the group's only owner, another operations manager or themselves is refused `owner only`: no event, every session and password as before", async () => {
    const ops = await ownerAddsAnOperationsManagerWhoSignsIn();
    const other = await signedIn(cloud, { email: OTHER_OPS_EMAIL, password: PASSWORD, groupId, role: 'operations-manager', by: owner.actor });
    const before = (await stream()).length;
    for (const staffId of [owner.staffId, other.staffId, ops.staffId]) {
      const attempts: readonly (readonly [Kind, object])[] = [
        [EndStaff, { staffId }],
        [SetStaffRole, { staffId, role: 'outlet-manager', outletIds: [kmTest] }],
        [SetStaffOutlets, { staffId, outletIds: [kmTest] }],
        [ResetStaffPassword, { staffId }],
      ];
      for (const [command, body] of attempts) {
        const answer = await post(routeOf(command), body, ops.headers);
        expect([staffId, command.kind, answer.status, await resultOf(answer)]).toEqual([staffId, command.kind, 409, expect.objectContaining(OWNER_ONLY)]);
      }
    }
    for (const email of ['owner@kampongmala.example', OTHER_OPS_EMAIL, OPS_EMAIL]) {
      const reset = await post('staff-accounts/password', { email, password: NEW_PASSWORD }, ops.headers);
      expect([email, reset.status, await reset.json()]).toEqual([email, 409, OWNER_ONLY]);
      expect([email, (await signInAs(email)).status, (await signInAs(email, NEW_PASSWORD)).status]).toEqual([email, 200, 401]);
    }
    expect((await stream()).length).toBe(before);
    for (const held of [owner.headers, other.headers, ops.headers]) expect((await session(held)).status).toBe(200);
  });

  it("F5: an operations manager's member export is one event naming their staff id and role, when, the export id and how many members; an outlet manager's is 403 `not allowed` with no event", async () => {
    const ops = await ownerAddsAnOperationsManagerWhoSignsIn();
    const before = (await stream()).length;
    const body = { memberIds: [NEWCOMER], exportId: EXPORT_ID };
    const refused = await post(routeOf(ExportMembers), body, manager.headers);
    expect([refused.status, await resultOf(refused)]).toEqual([403, { outcome: 'not allowed', actorKind: 'staff' }]);
    expect((await stream()).length).toBe(before);
    expect((await resultOf(await post(routeOf(ExportMembers), body, ops.headers))).outcome).toBe('accepted');
    const emitted = crm.commands[ExportMembers.kind].emits;
    const trail = (await stream()).slice(before).filter((event) => emitted.some((kind) => kind === event.kind));
    expect(trail.map((event) => [event.actor, event.eventTime, event.payload])).toEqual([[{ kind: 'staff', staffId: ops.staffId, role: 'operations-manager' }, AT, { memberIds: [], count: 0, exportId: EXPORT_ID, last: true }]]);
  });

  it('F3: an operations manager whose request names the role `owner` is decided and logged as an operations manager', async () => {
    const ops = await ownerAddsAnOperationsManagerWhoSignsIn();
    const claimsOwner = { kind: 'staff', staffId: ops.staffId, role: 'owner' } as const;
    const refused = await cloud.runtime.execute(groupId, claimsOwner, { kind: AddStaff.kind, body: { staffId: NEWCOMER, role: 'owner' } });
    expect(refused).toMatchObject(OWNER_ONLY);
    const Rows = z.object({ rows: z.array(z.object({ kind: z.string(), actor: z.object({ staffId: z.string().optional(), role: z.string().optional() }).nullable() }).loose()) });
    const logged = Rows.parse(await cloud.runtime.outcomes(groupId, owner.actor, {})).rows.filter((row) => row.actor?.staffId === ops.staffId);
    expect(logged.map((row) => [row.kind, row.actor?.role])).toEqual([[AddStaff.kind, 'operations-manager']]);
  });
});
