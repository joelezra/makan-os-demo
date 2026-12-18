import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ACCOUNT_ROLES, GroupId, Instant, StockLocationId, cliName, type AccountRole } from '@makan/contracts';
import { registry } from '@makan/domain';
import { buildCloud, type Cloud } from '../src/main.ts';
import { accessTable, ownedGroup, signedIn, type RoleAccess, type SignedInAccount } from './testing.ts';

/**
 * The access table (testing.ts `accessTable`) held over the cloud's HTTP
 * surface: every command of the registry, posted with an empty body by each
 * account role, meets the staff gate the table derives from its declaration,
 * and a session offers a page exactly the commands its role is admitted to.
 *
 * Catches, on a line naming the route and the role: a command that gains or
 * loses a role anywhere but its declaration (mayIssue, the runtime's gate, the
 * HTTP layer, the session's list), since the table reads the declared
 * `actorKinds` and `staff` gate itself; a refusal answered with the wrong
 * status or body (staff-roles 6.6: 403 `not allowed`, 409 `owner only`); a
 * turned-away row that writes an event; a new staff command that takes an
 * empty body (an admitted post of it writes, so the count is pinned); a table
 * emptied or shrunk below its floors.
 *
 * Cannot catch: a role changed in a declaration, in defineCommand's default
 * gate (kit/command.ts) or in OWNER_ONLY (staff-access.ts), since the table is
 * read off the same declarations the runtime is; that shows only in the PR's
 * diff. Nor an outlet manager's outlet scope: an empty body names no outlet,
 * so an admitted row may be answered `refused` for its outlet (`outside your
 * outlets`, `decided at the station`) or its body, and counts as admitted;
 * the isolation tests and the staff recipes hold that.
 */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c6001');
const warehouse = StockLocationId.parse('0192a1b2-0000-7000-8000-0000000c6002');
const PASSWORD = 'a password long enough for staff';
const table = accessTable(registry);
const outlets = registry.outlets();
if (outlets === undefined) throw new Error('the product registry sets up no outlets');

let cloud: Cloud;
let as: Record<AccountRole, SignedInAccount>;

beforeAll(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('access-table-test-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 }, clock: () => Instant.parse('2026-11-12T14:00:00.000Z') });
  const { owner, outletIds } = await ownedGroup(cloud, { groupId, owner: { email: 'owner@kampongmala.example', password: PASSWORD }, brand: 'KampongMala', outlets: ['KM Test'], commands: outlets });
  const manager = await signedIn(cloud, { email: 'km@kampongmala.example', password: PASSWORD, groupId, role: 'outlet-manager', outletIds, by: owner.actor });
  const operations = await signedIn(cloud, { email: 'ops@kampongmala.example', password: PASSWORD, groupId, role: 'operations-manager', by: owner.actor });
  const warehouseManager = await signedIn(cloud, { email: 'wh@kampongmala.example', password: PASSWORD, groupId, role: 'warehouse-manager', stockLocationIds: [warehouse], by: owner.actor });
  as = { owner, 'operations-manager': operations, 'outlet-manager': manager, 'warehouse-manager': warehouseManager };
});
afterAll(async () => {
  await cloud.close();
});

/** The staff commands an empty body is a whole command for (a setting left out is taken off): admitted, the post writes. */
const takesEmpty: ReadonlySet<string> = new Set(
  registry.features.flatMap((feature) => Object.entries(feature.commands).flatMap(([kind, { command }]) => (command.actorKinds.some((actor) => actor === 'staff') && command.schema.safeParse({}).success ? [`${feature.name}/${cliName(kind)}`] : []))),
);

const Answer = z.object({ result: z.object({ outcome: z.string(), refusal: z.string().optional() }).loose() });

/** The whole answer to a role the staff gate turns away, before its body is read (staff-roles 6.6). */
const TURNED_AWAY: Readonly<Record<Exclude<RoleAccess, 'admitted'>, { readonly status: number; readonly result: object }>> = {
  'not allowed': { status: 403, result: { outcome: 'not allowed', actorKind: 'staff' } },
  'owner only': { status: 409, result: { outcome: 'refused', refusal: 'owner only' } },
};

/**
 * What an answer says of the staff gate: turned away (as `TURNED_AWAY`), or
 * let through to the outlet, body and decider, whose answer is accepted,
 * invalid, or any refusal but `owner only` (an outlet or a business refusal,
 * which the gate did not make). Anything else (unknown command, 401) is
 * itself, and fails the row.
 */
function gateOf(answer: z.infer<typeof Answer>['result']): string {
  if (answer.outcome === 'refused' && answer.refusal === 'owner only') return 'owner only';
  if (answer.outcome === 'accepted' || answer.outcome === 'invalid' || answer.outcome === 'refused') return 'admitted';
  return answer.outcome;
}

describe('the access table', () => {
  it('has a row per command and role, and keeps its owner-only commands (338 rows, 79 owner-only on 8 Dec 2026)', () => {
    const admittedBy = (role: AccountRole): ReadonlySet<string> => new Set(table.filter((row) => row.role === role && row.access === 'admitted').map((row) => row.route));
    const managerAdmitted = admittedBy('outlet-manager');
    expect(table.length).toBeGreaterThan(300);
    expect([...admittedBy('owner')].filter((route) => !managerAdmitted.has(route)).length).toBeGreaterThan(60);
  });

  it('three staff commands take an empty body (a setting left out is taken off): a new one is named here, since an admitted post of it writes', () => {
    expect([...takesEmpty].sort()).toHaveLength(3);
  });

  it.each(table)('$route as $role: $access', async ({ route, role, access }) => {
    const before = (await cloud.store.readStream(groupId, 0, 10_000)).length;
    const response = await cloud.app.request(`/api/g/${groupId}/${route}`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json', ...as[role].headers } });
    const { result } = Answer.parse(await response.json());
    if (access === 'admitted') expect({ route, role, gate: gateOf(result) }).toEqual({ route, role, gate: access });
    else expect({ route, role, status: response.status, result }).toEqual({ route, role, ...TURNED_AWAY[access] });
    const wrote = (await cloud.store.readStream(groupId, 0, 10_000)).length > before;
    expect({ route, role, wrote }).toEqual({ route, role, wrote: access === 'admitted' && takesEmpty.has(route) });
  });

  it.each(ACCOUNT_ROLES)('%s: the session offers a page exactly the commands the table admits', async (role) => {
    const { staff } = z.object({ staff: z.object({ commands: z.array(z.string()) }) }).parse(await (await cloud.app.request('/api/auth/session', { headers: as[role].headers })).json());
    const admitted = table.filter((row) => row.role === role && row.access === 'admitted').map((row) => row.route);
    expect({ role, offered: [...staff.commands].sort() }).toEqual({ role, offered: [...admitted].sort() });
  });
});
