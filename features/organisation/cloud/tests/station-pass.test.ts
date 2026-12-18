import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, buildRegistry } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, pgStore, pgliteSql, type Cloud } from '@makan/cloud';
import { stationTokenHash } from '../../domain/index.ts';
import { ORGANISATION } from '../../domain/values.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * A station bound before `station bound` v2 holds only its token: the cloud
 * kept its hash on a v1 event. Its login is that token read as series 1
 * (D-026 shape addendum 5), so a station that was signing in before this
 * change still signs in after it, once the cloud folds the log again under
 * the new projections, as a deploy does.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const outletId = '0192a1b2-0000-7000-8000-00000000a001';
const STAFF_TOKEN = 'staff-token-for-tests-00000000000000';
const V1_TOKEN = 'trx-front-token-bound-with-v1-000000';
/** The token of a second v1 bind of the same station: v1 rebinds replaced the token at once. */
const V1_REBIND_TOKEN = 'trx-front-token-rebound-with-v1-0000';
const AT = '2026-11-01T02:00:00.000Z';

let dataDir: string;
let cloud: Cloud;

/** A cloud that ran before this change: the group's log holds an outlet and the `station bound` v1 of each token, in order, and no organisation projection is built yet. */
async function logOfBefore(tokens: readonly string[]): Promise<void> {
  const sql = await pgliteSql(dataDir);
  try {
    await pgStore(sql, { clock: () => Instant.parse(AT), identityKeySecret: new TextEncoder().encode('station-pass-secret'), registry: buildRegistry([]) }).migrate();
    const owner = JSON.stringify({ kind: 'staff', staffId: FIXTURE_OWNER });
    await sql.query(
      `insert into events (event_id, stream_id, sequence, kind, kind_version, command_id, group_id, actor, event_time, payload)
        values ('0192a1b2-0000-7000-8000-0000000000e0', $1::text, 1, 'outlet set', 1, '0192a1b2-0000-7000-8000-0000000000c0', $1::uuid, $2::jsonb, $3::timestamptz, $4::jsonb)`,
      [groupId, owner, AT, JSON.stringify({ outletId, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX', reportingHour: 4 })],
    );
    for (const [i, token] of tokens.entries()) {
      await sql.query(
        `insert into events (event_id, stream_id, sequence, kind, kind_version, command_id, group_id, actor, event_time, payload)
          values ($5::uuid, $1::text, $6::int, 'station bound', 1, $7::uuid, $1::uuid, $2::jsonb, $3::timestamptz, $4::jsonb)`,
        [groupId, owner, AT, JSON.stringify({ stationId: 'trx-front', outletId, name: 'Front cashier', role: 'cashier', tokenHash: stationTokenHash(token) }), `0192a1b2-0000-7000-8000-0000000000e${String(i + 1)}`, i + 2, `0192a1b2-0000-7000-8000-0000000000c${String(i + 1)}`],
      );
    }
    await sql.query('insert into stream_heads (stream_id, head) values ($1, $2)', [groupId, tokens.length + 1]);
  } finally {
    await sql.end();
  }
}

/** Boots this cloud on a log a cloud before this change left, as a deploy does. */
async function bootOn(tokens: readonly string[]): Promise<void> {
  dataDir = mkdtempSync(join(tmpdir(), 'makan-station-pass-'));
  await logOfBefore(tokens);
  cloud = await buildCloud({ dataDir, identityKeySecret: new TextEncoder().encode('station-pass-secret'), staffDevToken: { token: STAFF_TOKEN, staffId: FIXTURE_OWNER, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  await cloud.store.groups.open(groupId, Instant.parse(AT));
}
afterEach(async () => {
  await cloud.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const bind = async (body: Record<string, unknown>) => {
  const response = await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/${ORGANISATION.bindStation}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${STAFF_TOKEN}` },
  });
  return ((await response.json()) as { readonly result: { readonly outcome: string } }).result.outcome;
};

describe('a station bound with v1 keeps signing in', () => {
  it('signs in with its v1 token after the change, and stops once it is bound again with a new token', async () => {
    await bootOn([V1_TOKEN]);
    expect(await cloud.stationOf(groupId, V1_TOKEN)).toBe('trx-front');
    expect(await cloud.stationOf(groupId, 'a-token-nobody-was-ever-given-00000')).toBeNull();
    const second = 'trx-front-token-bound-with-v2-000000';
    expect(await bind({ stationId: 'trx-front', outletId, name: 'Front cashier', role: 'cashier', token: second })).toBe('accepted');
    expect(await cloud.stationOf(groupId, second)).toBe('trx-front');
    // The v1 token's series is closed: it may still upload that series' sales, but it signs in as nothing.
    expect(await cloud.stationOf(groupId, V1_TOKEN)).toBeNull();
  });

  it('of two v1 binds, only the later token signs in: both read as series 1, and the earlier was replaced at once', async () => {
    await bootOn([V1_TOKEN, V1_REBIND_TOKEN]);
    expect(await cloud.stationOf(groupId, V1_REBIND_TOKEN)).toBe('trx-front');
    expect(await cloud.stationOf(groupId, V1_TOKEN)).toBeNull();
  });
});
