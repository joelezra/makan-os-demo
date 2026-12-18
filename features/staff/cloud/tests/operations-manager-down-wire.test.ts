import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GroupId, Instant, StaffId, cliName, type OutletId, type StoredEvent } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { ownedGroup, type SignedInAccount } from '@makan/cloud/testing';
import { BusinessDayCloseOrdered, CloseBusinessDay } from '../../../business-day/domain/index.ts';
import { BindStation, SetBrand, SetOutlet } from '../../../organisation/domain/index.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c4471');
const PASSWORD = 'a password long enough for staff';
const AT = '2026-11-12T14:00:00.000Z';
const KIOSK_LOGIN = 'down-wire-km-kiosk-login-0000000000';
const JSON_BODY = { 'content-type': 'application/json' };
const ROLES_EVERY_INSTALLED_KIOSK_PARSES = ['owner', 'outlet-manager', 'manager', 'cashier'];

let cloud: Cloud;
let owner: SignedInAccount;
let kmTest: OutletId;

const post = (path: string, body: unknown, headers: Record<string, string>) => cloud.app.request(`/api/g/${groupId}/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { ...JSON_BODY, ...headers } });
const stream = (): Promise<readonly StoredEvent[]> => cloud.store.readStream(groupId, 0, 10_000);
const routeOf = (command: { readonly kind: string }) => {
  const found = cloud.registry.commandKind(command.kind);
  if (found === undefined) throw new Error(`the registry has no command '${command.kind}'`);
  return `${found.feature.name}/${cliName(command.kind)}`;
};
const PulledAsSent = z.object({ events: z.array(z.object({ kind: z.string(), actor: z.record(z.string(), z.unknown()) }).loose()) }).loose();
const kioskPulls = async () => {
  const answer = await post('station/sync', { after: 0, copy: '', reads: cloud.registry.downReads() }, { station: KIOSK_LOGIN });
  expect(answer.status, 'the kiosk pulls with its login').toBe(200);
  return PulledAsSent.parse(await answer.json()).events;
};

async function anOperationsManagerClosesKmTestsDay(): Promise<StaffId> {
  const added = await post('staff-accounts', { email: 'ops@kampongmala.example', password: PASSWORD, role: 'operations-manager' }, owner.headers);
  const answer = z.object({ outcome: z.string(), staffId: z.string().optional() }).loose().parse(await added.json());
  expect([added.status, answer.outcome], 'B1: an owner adds an operations manager').toEqual([201, 'added']);
  const signed = await cloud.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email: 'ops@kampongmala.example', password: PASSWORD }), headers: JSON_BODY });
  const cookie = /^(makan_staff=[^;]+)/.exec(signed.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const closed = await post(routeOf(CloseBusinessDay), { outletId: kmTest, businessDay: '2026-11-12', reason: 'Short staffed' }, { cookie });
  expect(z.object({ result: z.object({ outcome: z.string() }).loose() }).parse(await closed.json()).result.outcome, 'B3: the operations manager closes the day').toBe('accepted');
  return StaffId.parse(answer.staffId);
}

beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('operations-manager-down-wire-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 }, clock: () => Instant.parse(AT) });
  ({ owner, outletIds: [kmTest] } = await ownedGroup(cloud, { groupId, owner: { email: 'owner@kampongmala.example', password: PASSWORD }, brand: 'KampongMala', outlets: ['KM Test'], commands: { setBrand: SetBrand, setOutlet: SetOutlet } }));
  const bound = await cloud.runtime.execute(groupId, owner.actor, { kind: BindStation.kind, body: { stationId: 'km-kiosk-1', outletId: kmTest, name: 'KM kiosk', role: 'unattended', token: KIOSK_LOGIN } });
  if (bound.outcome !== 'accepted') throw new Error(`binding the kiosk was answered ${JSON.stringify(bound)}`);
});
afterEach(async () => {
  await cloud.close();
});

describe('plan 445 step 2: what a kiosk pulls after an operations manager acts', () => {
  it("F6: the kiosk's pull carries the operations manager's event with a staff actor that names no role, and no pulled staff actor names a role outside owner, outlet-manager, manager, cashier", async () => {
    const opsId = await anOperationsManagerClosesKmTestsDay();
    const pulled = await kioskPulls();
    const theirs = pulled.filter((event) => event.kind === BusinessDayCloseOrdered.kind);
    expect(theirs.map((event) => event.actor)).toEqual([{ kind: 'staff', staffId: opsId }]);
    const rolesSent = [...new Set(pulled.filter((event) => event.actor['kind'] === 'staff' && 'role' in event.actor).map((event) => event.actor['role']))];
    expect(rolesSent.filter((role) => !ROLES_EVERY_INSTALLED_KIOSK_PARSES.includes(String(role)))).toEqual([]);
  });

  it("F6: an owner's event still goes down naming role owner, and the cloud's own log keeps the operations manager's role", async () => {
    const opsId = await anOperationsManagerClosesKmTestsDay();
    const pulled = await kioskPulls();
    expect(pulled.some((event) => event.actor['kind'] === 'staff' && event.actor['role'] === 'owner')).toBe(true);
    const logged = (await stream()).filter((event) => event.kind === BusinessDayCloseOrdered.kind).map((event) => event.actor);
    expect(logged).toEqual([{ kind: 'staff', staffId: opsId, role: 'operations-manager' }]);
    expect(pulled.filter((event) => event.kind === BusinessDayCloseOrdered.kind).map((event) => 'role' in event.actor)).toEqual([false]);
  });
});
