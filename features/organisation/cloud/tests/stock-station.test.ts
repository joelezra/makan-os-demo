import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, stationLoginHash } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, type Cloud } from '@makan/cloud';
import { ORGANISATION } from '../../domain/values.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c2001');
const STAFF = 'stock-station-staff-token-00000000000';
const PHONE = 'w1-phone-login-made-at-set-up-000000';
const STATION = 'w1';
const WAREHOUSE = '0192a1b2-0000-7000-8000-00000000c001';
const CLAIM_HASH = 'c'.repeat(64);
const now = '2026-12-12T04:00:00.000Z';

let cloud: Cloud;

interface Answer {
  readonly result: { readonly outcome: string; readonly refusal?: string };
}
const asOwner = async (name: string, body: unknown): Promise<Answer> =>
  (await (await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', authorization: `Bearer ${STAFF}` } })).json()) as Answer;
const pull = (login: string) => cloud.app.request(`/api/g/${groupId}/station/sync`, { method: 'POST', body: JSON.stringify({ after: 0, copy: '', reads: {} }), headers: { 'content-type': 'application/json', station: login } });

beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('stock-station-test-secret'), staffDevToken: { token: STAFF, staffId: FIXTURE_OWNER, groupId }, clock: () => Instant.parse(now), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  expect((await asOwner('set-station', { stationId: STATION, stockLocationId: WAREHOUSE, name: 'Warehouse phone', role: 'stock', stationCode: 'W' })).result.outcome).toBe('accepted');
  expect((await asOwner(ORGANISATION.bindStation, { stationId: STATION, stockLocationId: WAREHOUSE, claimHash: CLAIM_HASH })).result.outcome).toBe('accepted');
  const taken = await cloud.runtime.execute(groupId, { kind: 'system', process: 'station claim' }, { kind: 'take series', body: { stationId: STATION, series: 1, loginHash: stationLoginHash(PHONE) } });
  expect(taken.outcome).toBe('accepted');
});
afterEach(async () => {
  await cloud.close();
});

describe('a stock station, in a group with no outlets', () => {
  it('signs in with the login it took its series with, and pulls bound to no outlet', async () => {
    expect(await cloud.stationOf(groupId, PHONE)).toBe(STATION);
    const answer = await pull(PHONE);
    expect(answer.status).toBe(200);
    expect(((await answer.json()) as { readonly binding: unknown }).binding).toEqual({ stationId: STATION, outletId: null });
  });

  it('stops signing in and pulling at once when it is unbound', async () => {
    const unbound = await asOwner('unbind-station', { stationId: STATION, stockLocationId: WAREHOUSE, reason: 'The phone was lost in the warehouse' });
    expect(unbound.result.outcome).toBe('accepted');
    expect(await cloud.stationOf(groupId, PHONE)).toBeNull();
    expect((await pull(PHONE)).status).toBe(401);
  });
});
