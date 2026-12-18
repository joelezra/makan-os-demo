import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, buildRegistry, claimHashOf, pairingSecretOf, stationLoginHash, type Actor } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, type Cloud } from '@makan/cloud';
import { feature as organisation } from '../../domain/index.ts';
import { ORGANISATION } from '../../domain/values.ts';
import { anOutlet } from './an-outlet.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c2101');
const STAFF = 'station-claim-staff-token-0000000000';
const owner: Actor = { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' };
const secret = pairingSecretOf(new Uint8Array(32).fill(7));
const stranger = pairingSecretOf(new Uint8Array(32).fill(9));
const login = stationLoginHash('k1-login-made-at-the-claim-0000000000');
const scannedAt = '2026-12-12T04:00:00.000Z';

let now = scannedAt;
let cloud: Cloud;
let outletId: string;

const claim = async (body: object): Promise<{ readonly status: number; readonly answer: unknown }> => {
  const response = await cloud.app.request('/api/station/claim', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  return { status: response.status, answer: await response.json() };
};
const asOwner = async (name: string, body: unknown) =>
  ((await (await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', authorization: `Bearer ${STAFF}` } })).json()) as { readonly result: { readonly outcome: string } }).result.outcome;

beforeEach(async () => {
  now = scannedAt;
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('station-claim-test-secret'), staffDevToken: { token: STAFF, staffId: FIXTURE_OWNER, groupId }, clock: () => Instant.parse(now), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  outletId = await anOutlet(cloud, groupId, owner, 'KM TRX');
  expect(await asOwner('set-station', { stationId: 'k1', outletId, name: 'Kiosk 1', role: 'unattended', stationCode: 'A' })).toBe('accepted');
});
afterEach(async () => {
  await cloud.close();
});

describe('a device claims its binding', () => {
  it('waits while no scan holds its pairing QR, as for a secret nobody made', async () => {
    expect(await claim({ secret, loginHash: login })).toEqual({ status: 200, answer: { claim: 'waiting' } });
    expect(await claim({ secret: stranger, loginHash: login })).toEqual({ status: 200, answer: { claim: 'waiting' } });
  });

  it('is answered its binding once scanned, signs in with the login it claimed with, and is answered the same when it asks again', async () => {
    expect(await asOwner(ORGANISATION.bindStation, { stationId: 'k1', outletId, claimHash: claimHashOf(secret) })).toBe('accepted');
    const bound = { claim: 'bound', binding: { groupId, stationId: 'k1', stationName: 'Kiosk 1', stationCode: 'A', series: 1, market: 'MY', kind: 'unattended', outletId, outletName: 'KM TRX', trading: { mode: 'live' }, reportingHour: 0 } };
    expect(await claim({ secret, loginHash: login })).toEqual({ status: 200, answer: bound });
    expect(await claim({ secret, loginHash: login })).toEqual({ status: 200, answer: bound });
    expect(await cloud.stationOf(groupId, 'k1-login-made-at-the-claim-0000000000')).toBe('k1');
  });

  it('refuses another login for a QR already claimed, and a scan older than 15 minutes', async () => {
    expect(await asOwner(ORGANISATION.bindStation, { stationId: 'k1', outletId, claimHash: claimHashOf(secret) })).toBe('accepted');
    expect((await claim({ secret, loginHash: login })).status).toBe(200);
    expect(await claim({ secret, loginHash: stationLoginHash('another-device-login-00000000000000000') })).toEqual({ status: 200, answer: { claim: 'pairing QR not valid' } });
    expect(await asOwner(ORGANISATION.bindStation, { stationId: 'k1', outletId, claimHash: claimHashOf(stranger) })).toBe('accepted');
    now = '2026-12-12T04:15:01.000Z';
    expect(await claim({ secret: stranger, loginHash: login })).toEqual({ status: 200, answer: { claim: 'pairing QR not valid' } });
  });

  it('in an edition with no stock location names, a stock phone is not valid and takes nothing, so it can be scanned again', async () => {
    await cloud.close();
    cloud = await buildCloud({ registry: buildRegistry([organisation]), identityKeySecret: new TextEncoder().encode('station-claim-test-secret'), staffDevToken: { token: STAFF, staffId: FIXTURE_OWNER, groupId }, clock: () => Instant.parse(now), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    const stockLocationId = '0192a1b2-0000-7000-8000-0000000c2199';
    expect(await asOwner('set-station', { stationId: 'stock-1', stockLocationId, name: 'Stock phone', role: 'stock', stationCode: 'S' })).toBe('accepted');
    expect(await asOwner(ORGANISATION.bindStation, { stationId: 'stock-1', stockLocationId, claimHash: claimHashOf(secret) })).toBe('accepted');
    expect(await claim({ secret, loginHash: login })).toEqual({ status: 200, answer: { claim: 'pairing QR not valid' } });
    expect(await claim({ secret, loginHash: login })).toEqual({ status: 200, answer: { claim: 'pairing QR not valid' } });
    expect(await cloud.stationOf(groupId, 'k1-login-made-at-the-claim-0000000000')).toBeNull();
  });

  it('answers a body that is no claim with 400', async () => {
    expect((await claim({ secret: 'short', loginHash: login })).status).toBe(400);
  });
});
