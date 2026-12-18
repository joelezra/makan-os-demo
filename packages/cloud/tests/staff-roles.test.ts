import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Actor, GroupId, Instant, StaffId, StaffSession, type Registry } from '@makan/contracts';
import { registry as product } from '@makan/domain';
import { MIGRATION_PROCESS, carryStaffOver } from '../src/auth/carry-staff-over.ts';
import { hashPassword } from '../src/auth/staff-accounts.ts';
import { idMinter } from '../src/ids.ts';
import { buildCloud, type Cloud } from '../src/main.ts';
import { groupRuntime } from '../src/runtime/group-runtime.ts';
import { MIGRATIONS, pgStore, pgliteSql, type Sql } from '../src/store/pg-store.ts';

/**
 * The staff-roles migration (fnb-pos docs/spec/staff-roles.md section 4) on
 * seeded data only: a store taken to the migration before it (13), sign-in
 * accounts written as the old command center wrote them, then a cloud
 * started on it, as a deploy starts the new revision. Migration 16 makes each
 * manager an owner, ends each cashier and marks every account; the start then
 * records each marked account in the staff list by the system actor `migration`
 * (auth/carry-staff-over.ts). The event kinds are read from the registry's
 * staff list, so this file names no feature. The HTTP cases of section 6
 * are features/staff/cloud/tests/staff-roles.test.ts.
 */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const PASSWORD = 'a password long enough for the old accounts';
const COST = { N: 2 ** 10, r: 8, p: 1 };
const kampongMala = GroupId.parse('0192a1b2-0000-7000-8000-0000000c0001');
const cashiersOnly = GroupId.parse('0192a1b2-0000-7000-8000-0000000c0002');
const joel = StaffId.parse('0192a1b2-0000-7000-8000-0000000c1001');
const aina = StaffId.parse('0192a1b2-0000-7000-8000-0000000c1002');
const till = StaffId.parse('0192a1b2-0000-7000-8000-0000000c1003');
const lone = StaffId.parse('0192a1b2-0000-7000-8000-0000000c1004');
const CREATED = '2026-11-01T02:00:00.000Z';

/** The staff list's join and the two event kinds carrying an account over writes: added, then ended for a cashier. */
function staffKinds(registry: Registry) {
  const staffList = registry.staffAccounts();
  if (staffList === undefined) throw new Error('the product registry has no staff list');
  const carryOver = staffList.commands.carryOver.kind;
  const [added, ended] = registry.commandKind(carryOver)?.feature.commands[carryOver]?.emits ?? [];
  if (added === undefined || ended === undefined) throw new Error('carrying staff over emits no added and ended kinds');
  return { staffList, added, ended };
}
const { staffList, added, ended } = staffKinds(product);

type OldAccount = { readonly staffId: StaffId; readonly email: string; readonly groupId: GroupId; readonly role: 'manager' | 'cashier' };
const KAMPONG_MALA: readonly OldAccount[] = [
  { staffId: joel, email: 'joel@kampongmala.example', groupId: kampongMala, role: 'manager' },
  { staffId: aina, email: 'aina@kampongmala.example', groupId: kampongMala, role: 'manager' },
  { staffId: till, email: 'till@kampongmala.example', groupId: kampongMala, role: 'cashier' },
];

let dir: string;
let cloud: Cloud | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'staff-roles-migration-'));
});
afterEach(async () => {
  await cloud?.close();
  cloud = undefined;
  rmSync(dir, { recursive: true, force: true });
});

/** A store at migration 13, as live was before this deploy, holding `accounts` and a session for each. */
async function seeded(accounts: readonly OldAccount[]): Promise<void> {
  const sql = await pgliteSql(dir);
  try {
    await sql.exec('create table if not exists schema_migrations (version int primary key, applied_at timestamptz not null default now())');
    for (const migration of MIGRATIONS.filter((m) => m.version < 15)) {
      await sql.exec(readFileSync(new URL(`../src/store/${migration.file}`, import.meta.url), 'utf8'));
      await sql.query('insert into schema_migrations (version) values ($1::int)', [migration.version]);
    }
    const passwordHash = await hashPassword(PASSWORD, COST);
    for (const account of accounts) {
      await sql.query('insert into staff_accounts (staff_id, email, password_hash, group_id, created_at, role) values ($1, $2, $3, $4, $5, $6)', [account.staffId, account.email, passwordHash, account.groupId, CREATED, account.role]);
      await sql.query("insert into staff_sessions (token_hash, staff_id, expires_at, created_at) values ($1, $2, now() + interval '1 day', now())", [`session-of-${account.staffId}`, account.staffId]);
    }
  } finally {
    await sql.end();
  }
}

/** The new revision starting on the seeded store: it migrates, then carries the accounts over. */
const SECRET = new TextEncoder().encode('staff-roles-migration-test-secret');
const clock = () => Instant.parse('2026-11-20T02:00:00.000Z');
const started = () => buildCloud({ dataDir: dir, identityKeySecret: SECRET, passwordCost: COST, clock });

/** What the seeded store holds, read straight from its tables. */
async function held(sql: Sql) {
  return {
    accounts: await sql.query<{ staff_id: string; role: string; ended: boolean }>('select staff_id, role, ended_at is not null as ended from staff_accounts order by staff_id'),
    sessions: (await sql.query<{ staff_id: string }>('select staff_id from staff_sessions order by staff_id')).map((row) => row.staff_id),
  };
}
/** The seeded store's tables as before migration 16, read with no cloud open on it: `ended_at` is a column of 16. */
async function tablesBefore() {
  const sql = await pgliteSql(dir);
  try {
    return {
      accounts: await sql.query<{ staff_id: string; role: string }>('select staff_id, role from staff_accounts order by staff_id'),
      endedAt: (await sql.query<{ n: number }>("select count(*)::int as n from information_schema.columns where table_name = 'staff_accounts' and column_name = 'ended_at'"))[0]?.n,
      sessions: (await sql.query<{ staff_id: string }>('select staff_id from staff_sessions order by staff_id')).map((row) => row.staff_id),
      versions: (await sql.query<{ version: number }>('select version from schema_migrations order by version')).map((row) => row.version),
      events: (await sql.query<{ n: number }>('select count(*)::int as n from events'))[0]?.n,
    };
  } finally {
    await sql.end();
  }
}

const signIn = (on: Cloud, email: string) => on.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email, password: PASSWORD }), headers: { 'content-type': 'application/json' } });

describe('staff roles: the migration (section 4)', () => {
  it('6.16: two managers become owners with an added event each; a cashier is ended with added (cashier) then ended, all by `migration`', async () => {
    await seeded(KAMPONG_MALA);
    cloud = await started();
    const events = await cloud.store.readStream(kampongMala, 0, 100);
    expect(events.map((event) => [event.kind, event.payload])).toEqual([
      [added, { staffId: joel, role: 'owner', outletIds: [] }],
      [added, { staffId: aina, role: 'owner', outletIds: [] }],
      [added, { staffId: till, role: 'cashier', outletIds: [] }],
      [ended, { staffId: till }],
    ]);
    expect(events.map((event) => event.actor)).toEqual(events.map(() => ({ kind: 'system', process: MIGRATION_PROCESS })));
    for (const staffId of [joel, aina]) expect(await cloud.runtime.staffAccess(kampongMala, staffId)).toEqual({ role: 'owner' });
    expect(await cloud.runtime.staffAccess(kampongMala, till)).toBeNull();
    expect(await cloud.store.projections.get(staffList.projection, kampongMala, till)).toMatchObject({ staffId: till, role: 'cashier', endedAt: '2026-11-20T02:00:00.000Z' });
  });

  it("6.15: an owner signs in as before; the cashier's session is gone, and its sign-in gets the same answer as an unknown email", async () => {
    await seeded(KAMPONG_MALA);
    cloud = await started();
    expect((await signIn(cloud, 'joel@kampongmala.example')).status).toBe(200);
    const cashier = await signIn(cloud, 'till@kampongmala.example');
    const unknown = await signIn(cloud, 'nobody@kampongmala.example');
    expect([cashier.status, await cashier.text(), cashier.headers.get('set-cookie')]).toEqual([unknown.status, await unknown.text(), unknown.headers.get('set-cookie')]);
    expect(cashier.status).toBe(401);
  });

  it('a start that runs again carries nobody twice: each command id is derived from its account', async () => {
    await seeded(KAMPONG_MALA);
    cloud = await started();
    await cloud.close();
    cloud = await started();
    expect(await cloud.store.readStream(kampongMala, 0, 100)).toHaveLength(4);
  });

  it('two instances starting at once carry each account over exactly once', async () => {
    await seeded(KAMPONG_MALA);
    const sql = await pgliteSql(dir);
    try {
      const store = pgStore(sql, { clock, identityKeySecret: SECRET, registry: product });
      await store.migrate();
      const instance = () => {
        const ids = idMinter();
        return carryStaffOver({ store, runtime: groupRuntime({ store, registry: product, ids, clock }), registry: product, ids, clock });
      };
      await Promise.all([instance(), instance()]);
      const events = await store.readStream(kampongMala, 0, 100);
      expect(events.map((event) => [event.kind, event.payload])).toEqual([
        [added, { staffId: joel, role: 'owner', outletIds: [] }],
        [added, { staffId: aina, role: 'owner', outletIds: [] }],
        [added, { staffId: till, role: 'cashier', outletIds: [] }],
        [ended, { staffId: till }],
      ]);
      expect(await store.staff.toCarryOver()).toEqual([]);
    } finally {
      await sql.end();
    }
  });

  it("an account whose credentials were written but whose `add staff` never committed (a crash between them) is neither carried over nor refused at the next start", async () => {
    await seeded(KAMPONG_MALA);
    cloud = await started();
    const passwordHash = await hashPassword(PASSWORD, COST);
    const orphans = [
      { staffId: lone, email: 'lone@kampongmala.example', role: 'outlet-manager' },
      { staffId: StaffId.parse('0192a1b2-0000-7000-8000-0000000c1005'), email: 'new-owner@kampongmala.example', role: 'owner' },
    ];
    for (const orphan of orphans) expect(await cloud.store.staff.insert({ ...orphan, passwordHash, groupId: kampongMala, createdAt: clock() })).toBe('inserted');
    await cloud.close();
    cloud = await started();
    expect(await cloud.store.readStream(kampongMala, 0, 100)).toHaveLength(4);
    for (const orphan of orphans) expect(await cloud.store.projections.get(staffList.projection, kampongMala, orphan.staffId)).toBeUndefined();
    await cloud.close();
    cloud = undefined;
    const sql = await pgliteSql(dir);
    try {
      expect((await held(sql)).accounts.filter((account) => orphans.some((orphan) => orphan.staffId === account.staff_id))).toEqual([
        { staff_id: lone, role: 'outlet-manager', ended: false },
        { staff_id: '0192a1b2-0000-7000-8000-0000000c1005', role: 'owner', ended: false },
      ]);
    } finally {
      await sql.end();
    }
  });

  it('6.19: a group whose only accounts are cashiers stops the migration, named by id; no account changes and no event is written in any group', async () => {
    await seeded([...KAMPONG_MALA, { staffId: lone, email: 'lone@other.example', groupId: cashiersOnly, role: 'cashier' }]);
    await expect(started()).rejects.toThrow(`staff roles: group ${cashiersOnly} would have no owner; give it a manager account first`);
    expect(await tablesBefore()).toEqual({
      accounts: [
        { staff_id: joel, role: 'manager' },
        { staff_id: aina, role: 'manager' },
        { staff_id: till, role: 'cashier' },
        { staff_id: lone, role: 'cashier' },
      ],
      endedAt: 0,
      sessions: [joel, aina, till, lone],
      versions: MIGRATIONS.filter((m) => m.version < 15).map((m) => m.version),
      events: 0,
    });
  });

  it('6.20: after the migration no row holds `manager`, and inserting one fails the check constraint, as does a cashier not ended', async () => {
    await seeded(KAMPONG_MALA);
    cloud = await started();
    await cloud.close();
    cloud = undefined;
    const sql = await pgliteSql(dir);
    try {
      const { accounts, sessions } = await held(sql);
      expect(accounts).toEqual([
        { staff_id: joel, role: 'owner', ended: false },
        { staff_id: aina, role: 'owner', ended: false },
        { staff_id: till, role: 'cashier', ended: true },
      ]);
      expect(sessions).toEqual([joel, aina]);
      const insert = (role: string) =>
        sql.query('insert into staff_accounts (staff_id, email, password_hash, group_id, created_at, role) values ($1, $2, $3, $4, $5, $6)', [lone, 'new@kampongmala.example', 'x', kampongMala, CREATED, role]);
      await expect(insert('manager')).rejects.toThrow(/staff_accounts_role_check/);
      await expect(insert('cashier')).rejects.toThrow(/staff_accounts_role_check/);
    } finally {
      await sql.end();
    }
  });

  it('6.20: a session naming `manager` or `cashier` does not parse; an actor logged by a manager before roles changed still reads', () => {
    for (const role of ['manager', 'cashier']) expect(StaffSession.safeParse({ staffId: joel, groupId: kampongMala, role }).success).toBe(false);
    expect(Actor.parse({ kind: 'staff', staffId: joel, role: 'manager' })).toEqual({ kind: 'staff', staffId: joel, role: 'manager' });
    expect(Actor.parse({ kind: 'staff', staffId: joel })).toEqual({ kind: 'staff', staffId: joel, role: 'manager' });
  });
});
