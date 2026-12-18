import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant } from '@makan/contracts';
import { buildCloud, type Cloud } from '../src/main.ts';
import { pgliteSql } from '../src/store/pg-store.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c4461');
const PASSWORD = 'a password long enough for staff';
const JSON_BODY = { 'content-type': 'application/json' };

let dir: string;
let cloud: Cloud | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'operations-manager-store-'));
});
afterEach(async () => {
  await cloud?.close();
  cloud = undefined;
  rmSync(dir, { recursive: true, force: true });
});

describe('plan 445 step 2: the accounts table', () => {
  it('F4: on the migrated store an owner adds an operations manager (201) and the row holds the role; a row with role `manager` still fails the role check', async () => {
    cloud = await buildCloud({ dataDir: dir, identityKeySecret: new TextEncoder().encode('operations-manager-store-test-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 }, clock: () => Instant.parse('2026-12-10T02:00:00.000Z') });
    const first = await cloud.staff.addFirstOwner({ email: 'owner@kampongmala.example', password: PASSWORD, groupId });
    expect(first.outcome).toBe('added');
    const signed = await cloud.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email: 'owner@kampongmala.example', password: PASSWORD }), headers: JSON_BODY });
    const cookie = /^(makan_staff=[^;]+)/.exec(signed.headers.get('set-cookie') ?? '')?.[1] ?? '';
    const added = await cloud.app.request(`/api/g/${groupId}/staff-accounts`, { method: 'POST', body: JSON.stringify({ email: 'ops@kampongmala.example', password: PASSWORD, role: 'operations-manager' }), headers: { ...JSON_BODY, cookie } });
    expect(added.status).toBe(201);
    await cloud.close();
    cloud = undefined;
    const sql = await pgliteSql(dir);
    try {
      expect(await sql.query<{ role: string }>("select role from staff_accounts where email = 'ops@kampongmala.example'")).toEqual([{ role: 'operations-manager' }]);
      const stale = sql.query('insert into staff_accounts (staff_id, email, password_hash, group_id, created_at, role) values ($1, $2, $3, $4, now(), $5)', ['0192a1b2-0000-7000-8000-0000000c4469', 'stale@kampongmala.example', 'x', groupId, 'manager']);
      await expect(stale).rejects.toThrow(/staff_accounts_role_check/);
    } finally {
      await sql.end();
    }
  });
});
