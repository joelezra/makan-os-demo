import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { mediaKeyOf, recordIdOf, rebuild, type AnyProjection, type CommandId, type GroupId } from '@makan/contracts';
import { fixtureStream, given, memoryRecords } from '@makan/contracts/testing';
import { mediaStoreEmulator } from '../../../../seams/media-store/emulator/index.ts';
import { OutletSet, feature as org, outlets, stations } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { stockItems, stockLocations } from '../setup.ts';
import { WasteEntryFile, fileWasteProcess, photoFileOf, wasteEntryFileOf, wasteFolderOf } from '../waste-filing.ts';
import { wasteNights, wasteRecords } from '../waste.ts';
import { wasteQuantityTyped } from '../waste.values.ts';
import { ids, stockInStream } from './stock-in-fixture.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const commandId = '0192a1b2-0000-7000-8000-0000000c0001';
const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const pavilion = '0192a1b2-0000-7000-8000-00000000c003';
const brandId = '0192a1b2-0000-7000-8000-00000000b001';
const owner = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2027-01-13T22:30:00+08:00' };
const trxPhone = 'stock-trx';
const pavilionPhone = 'stock-pavilion';
const phone = (stationId: string) => ({ actor: { kind: 'device', stationId }, at: '2027-01-13T22:10:00+08:00' });
const stationSet = stations.consumes.find((event) => event.kind.startsWith('station'))?.kind ?? '';
const outletLegalEntitySet = outlets.consumes.find((event) => event.kind !== OutletSet.kind)?.kind;
const photo = (n: number) => `0192a1b2-0000-7000-8000-0000000f000${String(n)}.jpg`;
const wasteId = recordIdOf(commandId as CommandId);

const opened = [
  { kind: OutletSet.kind, payload: { outletId: ids.trxOutlet, brandId, name: 'TRX', reportingHour: 4 } },
  { kind: outletLegalEntitySet, payload: { outletId: ids.trxOutlet, legalEntityId: ids.entity, from: '2027-01-01' } },
  { kind: 'stock location added', payload: { stockLocationId: ids.trx, place: { kind: 'outlet', outletId: ids.trxOutlet }, name: 'KM TRX', address: 'TRX, Kuala Lumpur' } },
  { kind: 'stock location added', payload: { stockLocationId: pavilion, place: { kind: 'warehouse', legalEntityId: ids.entity }, name: 'Central kitchen', address: 'Shah Alam' } },
  { kind: 'stock item added', payload: { stockItemId: ids.beef, code: '119', name: 'Beef slices', baseUnit: 'gram', category: 'self-serve-counter', packSizes: [], lotTracked: false, sourceIds: {} } },
  { kind: 'stock item added', payload: { stockItemId: ids.drink, code: 'S1', name: 'Canned soya drink', baseUnit: 'piece', category: 'drinks-and-add-ons', packSizes: [{ name: 'carton', baseUnits: 24 }], lotTracked: false, sourceIds: {} } },
  { kind: 'stock item added', payload: { stockItemId: ids.chilli, code: 'C1', name: 'Chilli', baseUnit: 'gram', category: 'other', packSizes: [], lotTracked: false, sourceIds: {} } },
  ...stockInStream,
  { kind: stationSet, payload: { stationId: trxPhone, stockLocationId: ids.trx, name: 'TRX stock phone', role: 'stock', stationCode: 'ST' } },
  { kind: stationSet, payload: { stationId: pavilionPhone, stockLocationId: pavilion, name: 'Kitchen stock phone', role: 'stock', stationCode: 'SK' } },
];

const proofOf = (photos: readonly string[]) => photos.map((mediaId) => ({ mediaId, kind: 'photo', shows: 'reading', lineNumber: null }));
const logged = (extra: object = {}) => ({ stockLocationId: ids.trx, stockItemId: ids.beef, baseUnits: 1_000, reason: 'spoiled', proof: proofOf([photo(1), photo(2)]), ...extra });
const byPhone = (events: readonly object[], stationId: string, body: object) => given(feature, groupId, org).events(events as never).when({ kind: 'record waste', body, commandId }, phone(stationId)).decision;
const asOwner = (events: readonly object[], kind: string, body: object) => given(feature, groupId, org).events(events as never).when({ kind, body, commandId: '0192a1b2-0000-7000-8000-0000000c0002' }, owner).decision;
const kindsOf = (decision: ReturnType<typeof byPhone>) => (decision.outcome === 'accepted' ? decision.events.map((event) => event.kind) : decision.refusal);

const recorded = (() => {
  const decision = byPhone(opened, trxPhone, logged());
  if (decision.outcome !== 'accepted') throw new Error(`fixture refused: ${decision.refusal}`);
  return [...opened, ...decision.events.map((event) => ({ kind: event.kind, payload: event.payload }))];
})();

describe('wms waste on the stock phone and its night sign-off', () => {
  it('takes waste from the stock phone at its own stock location with its photos on the scale as proof, leaving stock at once, and refuses it at another', () => {
    const decision = byPhone(opened, trxPhone, logged());
    expect(kindsOf(decision)).toEqual(['waste recorded', 'gps reading recorded']);
    expect(decision.outcome === 'accepted' ? decision.events[0]?.payload : null).toMatchObject({
      movementId: wasteId,
      stockLocationId: ids.trx,
      reason: 'spoiled',
      day: '2027-01-13',
      proof: [{ mediaId: photo(1), kind: 'photo', shows: 'reading' }, { mediaId: photo(2), kind: 'photo', shows: 'reading' }],
      lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnits: 1_000, costSen: 3_050 }],
    });
    expect(kindsOf(byPhone(opened, pavilionPhone, logged()))).toBe('another stock location');
    expect(kindsOf(byPhone(opened, trxPhone, logged({ reason: 'dropped-in-river' })))).toBe('unknown waste reason');
  });

  it('signs off a waste record as logged, once, and only at its own stock location', () => {
    expect(asOwner(recorded, 'sign off waste', { stockLocationId: ids.trx, movementId: wasteId, revision: 1 })).toMatchObject({ outcome: 'accepted', events: [{ kind: 'waste signed off', payload: { movementId: wasteId, stockLocationId: ids.trx, day: '2027-01-13', correctionId: null } }] });
    expect(asOwner(recorded, 'sign off waste', { stockLocationId: ids.trx, movementId: nowhere, revision: 1 })).toMatchObject({ outcome: 'refused', refusal: 'unknown waste' });
    expect(asOwner(recorded, 'sign off waste', { stockLocationId: pavilion, movementId: wasteId, revision: 1 })).toMatchObject({ outcome: 'refused', refusal: 'unknown waste' });
    const signed = [...recorded, { kind: 'waste signed off', payload: { movementId: wasteId, stockLocationId: ids.trx, day: '2027-01-13', correctionId: null } }];
    expect(asOwner(signed, 'sign off waste', { stockLocationId: ids.trx, movementId: wasteId, revision: 2 })).toMatchObject({ outcome: 'refused', refusal: 'waste signed off already' });
  });

  it('corrects the quantity as it signs off, the original kept, and refuses a correction that changes nothing', () => {
    const decision = asOwner(recorded, 'sign off waste', { stockLocationId: ids.trx, movementId: wasteId, revision: 1, baseUnits: 800, reason: 'Scale read with the tray on' });
    expect(kindsOf(decision)).toEqual(['stock movement corrected', 'waste signed off']);
    expect(decision.outcome === 'accepted' ? decision.events[0]?.payload : null).toMatchObject({ correctsMovementId: wasteId, correctsMovementKind: 'waste', reason: 'Scale read with the tray on' });
    expect(asOwner(recorded, 'sign off waste', { stockLocationId: ids.trx, movementId: wasteId, revision: 1, baseUnits: 1_000, reason: 'Same' })).toMatchObject({ outcome: 'refused', refusal: 'correction changes nothing' });
    expect(() => asOwner(recorded, 'sign off waste', { stockLocationId: ids.trx, movementId: wasteId, revision: 1, baseUnits: 800 })).toThrow();

    const afterwards = [...recorded, ...(decision.outcome === 'accepted' ? decision.events.map((event) => ({ kind: event.kind, payload: event.payload })) : [])];
    const stream = fixtureStream(feature, groupId, afterwards as never, org);
    const row = rebuild(wasteRecords, stream).get(wasteId);
    expect(row).toMatchObject({ baseUnits: 800, logged: { baseUnits: 1_000, costSen: 3_050 }, photos: [photo(1), photo(2)], corrections: [{ baseUnits: 800, reason: 'Scale read with the tray on' }] });
    expect(row?.signedOff).not.toBeNull();
    expect(rebuild(wasteNights, stream).get(`2027-01-13 ${ids.trx}`)).toMatchObject({ stockLocationId: ids.trx, day: '2027-01-13', logged: 1, signedOff: 1 });
  });

  it('reopens a signed-off waste record corrected afterwards, keeping the earlier sign-off, so a manager signs it off again', () => {
    const signed = [...recorded, { kind: 'waste signed off', payload: { movementId: wasteId, stockLocationId: ids.trx, day: '2027-01-13', correctionId: null } }];
    const correct = { movementId: wasteId, reason: 'Recounted the bin', lines: [{ lineNumber: 1, baseUnits: 700 }] };
    expect(kindsOf(asOwner(recorded, 'correct stock movement', correct))).toEqual(['stock movement corrected']);
    const decision = asOwner(signed, 'correct stock movement', correct);
    expect(kindsOf(decision)).toEqual(['stock movement corrected', 'waste sign-off reopened']);
    const events = decision.outcome === 'accepted' ? decision.events.map((event) => ({ kind: event.kind, payload: event.payload })) : [];
    const correctionId = (events[0]?.payload as { movementId: string } | undefined)?.movementId;
    expect(events[1]?.payload).toEqual({ movementId: wasteId, stockLocationId: ids.trx, day: '2027-01-13', correctionId });

    const reopened = [...signed, ...events];
    const stream = fixtureStream(feature, groupId, reopened as never, org);
    expect(rebuild(wasteRecords, stream).get(wasteId)).toMatchObject({ baseUnits: 700, signedOff: null, earlierSignOffs: [{ reopenedBy: correctionId }] });
    expect(rebuild(wasteNights, stream).get(`2027-01-13 ${ids.trx}`)).toMatchObject({ logged: 1, signedOff: 0 });
    expect(kindsOf(asOwner(reopened, 'sign off waste', { stockLocationId: ids.trx, movementId: wasteId, revision: 4 }))).toEqual(['waste signed off']);
  });

  it('refuses a sign-off made on an older view of the waste, so a stale form or a second submit never takes stock off again', () => {
    const signed = [...recorded, { kind: 'waste signed off', payload: { movementId: wasteId, stockLocationId: ids.trx, day: '2027-01-13', correctionId: null } }];
    const decision = asOwner(signed, 'correct stock movement', { movementId: wasteId, reason: 'Recounted the bin', lines: [{ lineNumber: 1, baseUnits: 500 }] });
    const reopened = [...signed, ...(decision.outcome === 'accepted' ? decision.events.map((event) => ({ kind: event.kind, payload: event.payload })) : [])];
    const stream = fixtureStream(feature, groupId, reopened as never, org);
    expect(rebuild(wasteRecords, stream).get(wasteId)).toMatchObject({ baseUnits: 500, signedOff: null, revision: 4 });
    expect(rebuild(wasteRecords, fixtureStream(feature, groupId, recorded as never, org)).get(wasteId)).toMatchObject({ revision: 1 });
    const stale = { stockLocationId: ids.trx, movementId: wasteId, baseUnits: 800, reason: 'Scale read with the tray on' };
    expect(asOwner(reopened, 'sign off waste', { ...stale, revision: 1 })).toMatchObject({ outcome: 'refused', refusal: 'waste changed since reviewed', detail: { movementId: wasteId, revision: 4 } });
    expect(asOwner(reopened, 'sign off waste', { stockLocationId: ids.trx, movementId: wasteId, revision: 2 })).toMatchObject({ outcome: 'refused', refusal: 'waste changed since reviewed' });
    expect(kindsOf(asOwner(reopened, 'sign off waste', { ...stale, revision: 4 }))).toEqual(['stock movement corrected', 'waste signed off']);
  });

  it('corrects waste to nothing as it signs off, and takes a typed quantity of zero', () => {
    expect(kindsOf(asOwner(recorded, 'sign off waste', { stockLocationId: ids.trx, movementId: wasteId, revision: 1, baseUnits: 0, reason: 'Nothing was thrown away' }))).toEqual(['stock movement corrected', 'waste signed off']);
    expect(['0', ' 12 ', '1.5', '', '-1', 'ten'].map(wasteQuantityTyped)).toEqual([0, 12, null, null, null, null]);
  });

  it("tells a test location's nights from a live one's", () => {
    const [waste] = recorded.slice(opened.length) as { kind: string; payload: Record<string, unknown> }[];
    const atTest = { kind: 'waste recorded', payload: { ...waste?.payload, movementId: nowhere, stockLocationId: pavilion, outletId: null, trading: 'test', proof: [] } };
    const stream = fixtureStream(feature, groupId, [...recorded, atTest] as never, org);
    expect(rebuild(wasteNights, stream).get(`2027-01-13 ${ids.trx}`)).toMatchObject({ trading: 'live' });
    expect(rebuild(wasteNights, stream).get(`2027-01-13 ${pavilion}`)).toMatchObject({ trading: 'test' });
  });

  it('records whether a waste record was filed, for waste the group has only', () => {
    const filed = given(feature, groupId, org).events(recorded as never).when({ kind: 'record waste filing', body: { movementId: wasteId, outcome: { status: 'filed', photos: 2 } }, commandId }, { actor: { kind: 'system', process: 'file-waste' }, at: owner.at }).decision;
    expect(filed).toMatchObject({ outcome: 'accepted', events: [{ kind: 'waste filing recorded', payload: { movementId: wasteId, outcome: { status: 'filed', photos: 2 } } }] });
    const none = given(feature, groupId, org).events(recorded as never).when({ kind: 'record waste filing', body: { movementId: nowhere, outcome: { status: 'not filed', fault: 'store failed' } }, commandId }, { actor: { kind: 'system', process: 'file-waste' }, at: owner.at }).decision;
    expect(none).toMatchObject({ outcome: 'refused', refusal: 'unknown waste' });
  });
});

describe('file-waste', () => {
  const signedOff = [...recorded, { kind: 'waste signed off', payload: { movementId: wasteId, stockLocationId: ids.trx, day: '2027-01-13', correctionId: null } }];
  const stream = fixtureStream(feature, groupId, signedOff as never, org);
  const projections = {
    get: <P extends AnyProjection>(projection: P, _group: GroupId, key: string) => Promise.resolve(rebuild(projection, stream).get(key) as ReturnType<P['apply']> | undefined),
    list: () => Promise.resolve([]),
  };
  const signed = stream.at(-1);
  const folder = wasteFolderOf(groupId, { stockLocationId: ids.trx, day: '2027-01-13', movementId: wasteId });
  const run = async (adapter: ReturnType<typeof mediaStoreEmulator>) => fileWasteProcess.react(signed as Parameters<typeof fileWasteProcess.react>[0], { adapter, records: memoryRecords(), projections });
  const photoIn = async (adapter: ReturnType<typeof mediaStoreEmulator>, mediaId: string) => {
    await adapter.put({ key: mediaKeyOf(groupId, 'wms', mediaId), contentType: 'image/jpeg', body: (async function* () { yield await Promise.resolve(Uint8Array.from([1, 2, 3])); })() });
  };

  it("copies a record's photos into its folder beside entry.json, named in the order taken, and records it filed", async () => {
    const adapter = mediaStoreEmulator();
    await photoIn(adapter, photo(1));
    await photoIn(adapter, photo(2));
    expect(await run(adapter)).toEqual([{ kind: 'record waste filing', body: { movementId: wasteId, outcome: { status: 'filed', photos: 2 } } }]);
    expect(folder).toBe(`${groupId}/wms/stock/${ids.trx}/2027-01-13/waste/${wasteId}`);
    expect(adapter.observed().map((held) => held.key).filter((key) => key.startsWith(folder)).toSorted()).toEqual([`${folder}/entry.json`, `${folder}/photo-1.jpg`, `${folder}/photo-2.jpg`]);
    const read = await adapter.read(`${folder}/entry.json`, { expiresInSeconds: 60 });
    expect(read).not.toBeNull();
  });

  it('records a photo missing, a store that failed and the timeout, writing no entry.json without its photos', async () => {
    const missing = mediaStoreEmulator();
    await photoIn(missing, photo(1));
    expect(await run(missing)).toEqual([{ kind: 'record waste filing', body: { movementId: wasteId, outcome: { status: 'not filed', fault: 'photo missing' } } }]);
    expect(missing.observed().some((held) => held.key === `${folder}/entry.json`)).toBe(false);
    const down = mediaStoreEmulator();
    down.arm('store-down');
    expect(await run(down)).toEqual([{ kind: 'record waste filing', body: { movementId: wasteId, outcome: { status: 'not filed', fault: 'store failed' } } }]);
    expect(fileWasteProcess.fallback(signed as Parameters<typeof fileWasteProcess.fallback>[0])).toEqual([{ kind: 'record waste filing', body: { movementId: wasteId, outcome: { status: 'not filed', fault: 'timed out' } } }]);
  });

  it('writes entry.json as the layout documents it: the record as it stands, its names and every event behind it', () => {
    const row = rebuild(wasteRecords, stream).get(wasteId);
    if (row === undefined) throw new Error('fixture');
    const entry = wasteEntryFileOf(groupId, row, { location: rebuild(stockLocations, stream).get(ids.trx), item: rebuild(stockItems, stream).get(ids.beef), reasons: undefined });
    expect(WasteEntryFile.parse(entry)).toMatchObject({
      layout: 1,
      movementId: wasteId,
      stockLocation: { stockLocationId: ids.trx, name: 'KM TRX' },
      day: '2027-01-13',
      stockItem: { stockItemId: ids.beef, code: '119', name: 'Beef slices' },
      reason: { key: 'spoiled', name: 'Spoiled' },
      photos: [{ file: 'photo-1.jpg', mediaId: photo(1) }, { file: 'photo-2.jpg', mediaId: photo(2) }],
    });
    expect(entry.eventIds).toHaveLength(2);
    expect(photoFileOf('0192a1b2-0000-7000-8000-0000000f0009.webp', 3)).toBe('photo-3.webp');
  });
});
