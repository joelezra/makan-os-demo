import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, stationLoginHash } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, type Cloud } from '@makan/cloud';
import { ownedGroup, signedIn, type SignedInAccount } from '@makan/cloud/testing';
import { SetBrand, SetLegalEntity, SetOutlet, SetOutletLegalEntity, TakeSeries } from '../../../organisation/domain/index.ts';
import { ORGANISATION } from '../../../organisation/domain/values.ts';
import { feature } from '../../domain/index.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c3001');
const STAFF = 'waste-photo-staff-token-000000000000000';
const PHONE = 'trx-phone-login-made-at-set-up-0000000';
const STATION = 'trx-stock';
const LOCATION = '0192a1b2-0000-7000-8000-00000000c001';
const CLAIM_HASH = 'd'.repeat(64);
const SLOT = 'waste-photo';

const png = () => {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, 1200);
  new DataView(bytes.buffer).setUint32(20, 1600);
  return bytes;
};

let cloud: Cloud;

const asOwner = async (name: string, body: unknown) =>
  ((await (await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', authorization: `Bearer ${STAFF}` } })).json()) as { result: { outcome: string } }).result.outcome;
const upload = (headers: Record<string, string>) => cloud.app.request(`/api/g/${groupId}/${feature.name}/media/${SLOT}`, { method: 'POST', headers: { 'content-type': 'image/png', ...headers }, body: png() });
const read = (mediaId: string, headers: Record<string, string>) => cloud.app.request(`/api/g/${groupId}/${feature.name}/media/${mediaId}`, { headers });

beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('waste-photo-test-secret'), staffDevToken: { token: STAFF, staffId: FIXTURE_OWNER, groupId }, clock: () => Instant.parse('2026-12-19T14:00:00.000Z'), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  expect(await asOwner(ORGANISATION.setStation, { stationId: STATION, stockLocationId: LOCATION, name: 'TRX stock phone', role: 'stock', stationCode: 'S' })).toBe('accepted');
  expect(await asOwner(ORGANISATION.bindStation, { stationId: STATION, stockLocationId: LOCATION, claimHash: CLAIM_HASH })).toBe('accepted');
  const taken = await cloud.runtime.execute(groupId, { kind: 'system', process: 'station claim' }, { kind: TakeSeries.kind, body: { stationId: STATION, series: 1, loginHash: stationLoginHash(PHONE) } });
  expect(taken.outcome).toBe('accepted');
});
afterEach(async () => {
  await cloud.close();
});

describe('the waste photo slot', () => {
  it('takes a photo from the stock phone, which a manager reads back and the phone does not', async () => {
    const answer = await upload({ station: PHONE });
    expect(answer.status).toBe(201);
    const { mediaId } = (await answer.json()) as { mediaId: string };
    expect(mediaId).toMatch(/\.png$/);
    expect([200, 302]).toContain((await read(mediaId, { authorization: `Bearer ${STAFF}` })).status);
    expect((await read(mediaId, { station: PHONE })).status).toBe(403);
  });

  it('takes nothing from a login no station holds', async () => {
    expect((await upload({ station: 'no-station-holds-this-login-00000000000' })).status).toBe(401);
  });
});

describe("who reads a waste record's photos", () => {
  const scoped = GroupId.parse('0192a1b2-0000-7000-8000-0000000c3002');
  const PASSWORD = 'a password long enough for staff';
  let owner: SignedInAccount;
  let trxManager: SignedInAccount;
  let pavilionManager: SignedInAccount;
  let operations: SignedInAccount;
  let onRecord: string;
  let onNoRecord: string;

  const run = async (by: SignedInAccount, kind: string, body: unknown) => {
    const answer = await cloud.runtime.execute(scoped, by.actor, { kind, body });
    if (answer.outcome !== 'accepted') throw new Error(`${kind} was answered ${JSON.stringify(answer)}`);
    return answer.events[0]?.payload as Record<string, string>;
  };
  const photoBy = async (by: SignedInAccount) => {
    const answer = await cloud.app.request(`/api/g/${scoped}/${feature.name}/media/${SLOT}`, { method: 'POST', headers: { 'content-type': 'image/png', ...by.headers }, body: png() });
    expect(answer.status).toBe(201);
    return ((await answer.json()) as { mediaId: string }).mediaId;
  };
  const readAs = (by: SignedInAccount, mediaId: string) => cloud.app.request(`/api/g/${scoped}/${feature.name}/media/${mediaId}`, { headers: by.headers });

  beforeEach(async () => {
    const [trx, pavilion] = await ownedGroup(cloud, { groupId: scoped, owner: { email: 'owner@kampongmala.example', password: PASSWORD }, brand: 'KampongMala', outlets: ['TRX', 'Pavilion'], commands: { setBrand: SetBrand, setOutlet: SetOutlet } }).then(({ owner: signed, outletIds }) => {
      owner = signed;
      return outletIds;
    });
    const { legalEntityId } = await run(owner, SetLegalEntity.kind, {
      registeredName: 'KM Demo Sdn. Bhd.',
      ssmNumber: '202601000123',
      oldSsmNumber: null,
      tin: 'C1000000000',
      sst: null,
      msicCode: '56101',
      businessActivity: 'Restaurant',
      address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' },
      contactNumber: '+60123450100',
    });
    for (const outletId of [trx, pavilion]) await run(owner, SetOutletLegalEntity.kind, { outletId, legalEntityId });
    const { stockLocationId } = await run(owner, 'add outlet stock location', { outletId: trx, name: 'KM TRX', address: 'TRX, Kuala Lumpur' });
    const { stockItemId } = await run(owner, 'add stock item', { code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter' });
    await run(owner, 'record opening balance', { stockLocationId, lines: [{ stockItemId, baseUnits: 5_000, costSen: 15_000 }] });
    onRecord = await photoBy(owner);
    onNoRecord = await photoBy(owner);
    await run(owner, 'record waste', { stockLocationId, stockItemId, baseUnits: 1_000, reason: 'spoiled', proof: [{ mediaId: onRecord, kind: 'photo', shows: 'reading', lineNumber: null }] });
    trxManager = await signedIn(cloud, { email: 'trx@kampongmala.example', password: PASSWORD, groupId: scoped, role: 'outlet-manager', outletIds: [trx], by: owner.actor });
    pavilionManager = await signedIn(cloud, { email: 'pavilion@kampongmala.example', password: PASSWORD, groupId: scoped, role: 'outlet-manager', outletIds: [pavilion], by: owner.actor });
    operations = await signedIn(cloud, { email: 'ops@kampongmala.example', password: PASSWORD, groupId: scoped, role: 'operations-manager', by: owner.actor });
  });

  it("lets the managers of the photo's stock location read it, and refuses another outlet's manager", async () => {
    expect([200, 302]).toContain((await readAs(trxManager, onRecord)).status);
    expect([200, 302]).toContain((await readAs(operations, onRecord)).status);
    expect([200, 302]).toContain((await readAs(owner, onRecord)).status);
    expect((await readAs(pavilionManager, onRecord)).status).toBe(403);
  });

  it('keeps a photo no waste record names to the owner', async () => {
    expect((await readAs(trxManager, onNoRecord)).status).toBe(403);
    expect((await readAs(pavilionManager, onNoRecord)).status).toBe(403);
    expect([200, 302]).toContain((await readAs(owner, onNoRecord)).status);
  });
});
