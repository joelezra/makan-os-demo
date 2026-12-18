import { createHash, createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, type Actor, type AnyFeature, type Registry } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { idMinter } from '../src/ids.ts';
import { groupRuntime, type GroupRuntime, type Outcome } from '../src/runtime/group-runtime.ts';
import { pgStore, pgliteSql, type Sql } from '../src/store/pg-store.ts';
import type { Store } from '../src/store/store.ts';
import { cloakroom, withCloakroom as registry } from './fixture-cloakroom.ts';
import { otherGroupId } from './fixture-feature.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staff: Actor = { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' };
const identityKeySecret = new TextEncoder().encode('keyed-secrets-test-identity-secret');
const now = '2026-11-13T02:00:00.000Z' as Instant;
const clock = () => now;
const ids = idMinter();

let sql: Sql;
let store: Store;
let runtime: GroupRuntime;

beforeEach(async () => {
  sql = await pgliteSql();
  store = pgStore(sql, { clock, identityKeySecret, registry });
  await store.migrate();
  await store.groups.open(groupId, now);
  await store.groups.open(otherGroupId, now);
  runtime = groupRuntime({ store, registry, ids, clock, devOwner: { groupId, staffId: FIXTURE_OWNER } });
});
afterEach(async () => {
  await sql.end();
});

const leave = (body: Record<string, unknown>) => runtime.execute(groupId, staff, { kind: 'leave coat', body });
const keyGot = (outcome: Outcome): unknown => {
  if (outcome.outcome !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(outcome)}`);
  return (outcome.events[0]?.payload as { readonly pinKey?: unknown } | undefined)?.pinKey;
};
const keyed = (group: string, pin: string) => createHmac('sha256', identityKeySecret).update(`keyed secret\n${group}\ncoat pin\n${pin}`).digest('hex');

describe('GroupRuntime with keyed secrets (kit/keyed-secret.ts), on the cloakroom fixture\'s leave coat', () => {
  it('hands the decider the keyed hash of the PIN, under the group and the purpose, never the PIN', async () => {
    expect(keyGot(await leave({ pin: '4821' }))).toBe(keyed(groupId, '4821'));
    expect(store.keyedSecret(otherGroupId, 'coat pin', '4821')).toBe(keyed(otherGroupId, '4821'));
    expect(keyed(groupId, '4821')).not.toBe(keyed(otherGroupId, '4821'));
    expect(store.keyedSecret(groupId, 'crew pin', '4821')).not.toBe(keyed(groupId, '4821'));
  });

  it('throws away a key a caller sends in the field the cloud fills', async () => {
    const theirs = 'ab'.repeat(32);
    expect(keyGot(await leave({ pinKey: theirs }))).toBeNull();
    expect(keyGot(await leave({ pin: '4821', pinKey: theirs }))).toBe(keyed(groupId, '4821'));
  });

  it('leaves a PIN that does not fit for the schema to refuse, keyed by nothing', async () => {
    expect(await leave({ pin: 'abcd' })).toMatchObject({ outcome: 'invalid' });
    expect(await leave({ pin: 4821 })).toMatchObject({ outcome: 'invalid' });
  });

  it('keeps no PIN anywhere: not in an event, an outcome row or a projection row, in clear or as a plain hash', async () => {
    await leave({ pin: '4821' });
    await leave({ pin: '9364' });
    const tables = await sql.query<{ name: string }>("select table_name as name from information_schema.tables where table_schema = 'public' order by 1");
    const stored = (await Promise.all(tables.map(async ({ name }) => (await sql.query<{ line: string }>(`select t::text as line from "${name}" t`)).map((row) => row.line).join('\n')))).join('\n');
    expect(stored).toContain('coat left');
    for (const pin of ['4821', '9364']) {
      expect(stored).not.toContain(`"${pin}"`);
      expect(stored).not.toContain(createHash('sha256').update(pin).digest('hex'));
    }
    expect(JSON.stringify(await runtime.outcomes(groupId, staff, {}))).not.toMatch(/4821|9364/);
  });

  it('does not start when a command keys a secret into a field its schema lacks', () => {
    const lacking: AnyFeature = { ...cloakroom, keyedSecrets: (cloakroom.keyedSecrets ?? []).map((secret) => ({ ...secret, into: 'coatKey' })) };
    const unchecked: Registry = { ...registry, features: registry.features.map((feature) => (feature === cloakroom ? lacking : feature)) };
    expect(() => groupRuntime({ store, registry: unchecked, ids, clock, devOwner: { groupId, staffId: FIXTURE_OWNER } })).toThrow(/'leave coat' names 'coatKey' for the cloud to fill or empty/);
  });
});
