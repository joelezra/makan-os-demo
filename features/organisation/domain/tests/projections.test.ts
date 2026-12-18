import { describe, expect, it } from 'vitest';
import { EventId, GROUP_ROW, Sequence, StationStream, rebuild } from '@makan/contracts';
import { fixtureStream, projectionContract } from '@makan/contracts/testing';
import { feature } from '../index.ts';
import { StationBound } from '../events.ts';
import { keptAsideIdOf } from '../commands.ts';
import { heldStreams, keptAsideEvents, legalEntities, outletLegalEntities, outlets, pairingHolders, ssmNumberHolders, stationCodes, stationLogins, stations } from '../projections.ts';

const legalEntity = { registeredName: 'KM Demo Sdn. Bhd.', ssmNumber: '202601000123', oldSsmNumber: null, tin: 'C1000000000', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' } };
const sst = { number: 'W10-2701-32000001', from: '2027-01-01', until: null };

describe('organisation projections', () => {
  const stream = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
    { kind: 'group named', payload: { name: 'NGJ' } },
    { kind: 'market set', payload: { market: 'SG' } },
    { kind: 'brand set', payload: { brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'Kampong Mala' } },
    { kind: 'brand set', payload: { brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'Kampong Mala', mark: 'KM', logoUrl: 'https://example.com/km.png' } },
    { kind: 'brand set', payload: { brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'Kampong Mala', mark: 'KM', logoUrl: 'https://example.com/km.png', squareLogoUrl: 'https://example.com/km-square.png' } },
    { kind: 'group named', payload: { name: 'NGJ Group' } },
    { kind: 'group named', payload: { name: 'NGJ Group', logoUrl: 'https://example.com/ngj.png', squareLogoUrl: 'https://example.com/ngj-square.png' } },
    { kind: 'outlet set', payload: { outletId: '0192a1b2-0000-7000-8000-00000000a001', brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX', reportingHour: 4 } },
    { kind: 'outlet set', payload: { outletId: '0192a1b2-0000-7000-8000-00000000a001', brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX', reportingHour: 5 } },
    { kind: 'outlet set', payload: { outletId: '0192a1b2-0000-7000-8000-00000000a002', brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'Bangsar', reportingHour: 4, market: 'MY' } },
    { kind: 'station bound', payload: StationBound.upcast[1]?.({ stationId: 'trx-front', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Front cashier', role: 'cashier', tokenHash: '0'.repeat(64) }) },
    { kind: 'station bound', payload: StationBound.upcast[1]?.({ stationId: 'trx-front', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Front cashier', role: 'voucher', tokenHash: '1'.repeat(64) }) },
    { kind: 'station set', payload: { stationId: 'u1', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Kiosk 1', role: 'unattended', stationCode: 'A' } },
    { kind: 'station set', payload: { stationId: 'u5', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Kiosk 5', role: 'unattended', stationCode: 'E' } },
    { kind: 'station bound', payload: { stationId: 'u1', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Kiosk 1', stationCode: 'A', role: 'unattended', claimHash: 'c'.repeat(64), series: 1, previous: null, legacyTokenHash: null } },
    { kind: 'series taken', payload: { stationId: 'u1', outletId: '0192a1b2-0000-7000-8000-00000000a001', series: 1, claimHash: 'c'.repeat(64), holdsPrevious: null, loginHash: 'd1'.repeat(32) } },
    { kind: 'station bound', payload: { stationId: 'u1', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Kiosk 1', stationCode: 'A', role: 'unattended', claimHash: 'c'.repeat(64), series: 2, previous: { series: 1, loginHash: 'd1'.repeat(32), uploadUntil: '2026-11-27T00:00:00.000Z' }, legacyTokenHash: null } },
    { kind: 'series passed', at: '2026-11-21T03:00:00.000Z', payload: { stationId: 'u1', series: 2, claimHash: 'c'.repeat(64), seenSeries: 4 } },
    { kind: 'station renamed', payload: { stationId: 'u1', name: 'Front kiosk' } },
    { kind: 'station set', payload: { stationId: 'u6', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Kiosk 6', role: 'unattended', stationCode: 'F' } },
    { kind: 'station bound', payload: { stationId: 'u6', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Kiosk 6', stationCode: 'F', role: 'unattended', claimHash: 'e'.repeat(64), series: 1, previous: null, legacyTokenHash: null } },
    { kind: 'station unbound', at: '2026-11-22T00:00:00.000Z', payload: { stationId: 'u6', outletId: '0192a1b2-0000-7000-8000-00000000a001', series: 1, reason: 'The kiosk was stolen overnight' } },
    { kind: 'host added', payload: { host: 'member.kampongmalamy.com' } },
    { kind: 'host added', payload: { host: 'order.kampongmalamy.com' } },
    { kind: 'host removed', payload: { host: 'order.kampongmalamy.com' } },
    { kind: 'edition set', payload: { edition: 'WMS alone' } },
    { kind: 'edition set', payload: { edition: 'suite' } },
    { kind: 'group closing set', payload: { closeStyle: 'fixed' } },
    { kind: 'outlet closing set', payload: { outletId: '0192a1b2-0000-7000-8000-00000000a001', closeStyle: 'flexible' } },
    { kind: 'outlet closing set', payload: { outletId: '0192a1b2-0000-7000-8000-00000000a002', closeStyle: 'fixed' } },
    { kind: 'outlet closing set', payload: { outletId: '0192a1b2-0000-7000-8000-00000000a001', closeStyle: 'group' } },
    { kind: 'stream events kept aside', payload: { keptAsideId: '0192a1b2-0000-7000-8000-0000000ca5e1', stationId: 'trx-front', stream: 'trx-front@1', fromSequence: 5, throughSequence: 6, eventIds: ['0192a1b2-0000-7000-8000-00000000dead', '0192a1b2-0000-7000-8000-00000000beef'], why: 'does not fit', money: { sen: 1850, currency: 'MYR' }, shelvedOn: '2026-11-20', soldOn: '2026-11-19' } },
    { kind: 'stream events kept aside', payload: { keptAsideId: '0192a1b2-0000-7000-8000-0000000ca5e2', stationId: 'trx-front', stream: 'trx-front@1', fromSequence: 9, throughSequence: 9, eventIds: ['0192a1b2-0000-7000-8000-00000000f00d'], why: 'after conflict', money: null, shelvedOn: '2026-11-21', soldOn: null } },
    { kind: 'stream events kept aside', payload: { keptAsideId: '0192a1b2-0000-7000-8000-0000000ca5e2', stationId: 'trx-front', stream: 'trx-front@1', fromSequence: 9, throughSequence: 9, eventIds: ['0192a1b2-0000-7000-8000-00000000f00d'], why: 'after conflict', money: null, shelvedOn: '2026-11-22', soldOn: null } },
    { kind: 'stream held back', payload: { stationId: 'trx-front', stream: 'trx-front@1', sequence: 12, keptAsideToday: 3, shelvedOn: '2026-11-21' } },
    { kind: 'held stream resumed', payload: { stationId: 'trx-front', stream: 'trx-front@1', reason: 'The outlet stamp is fixed now' } },
    { kind: 'media slot set', payload: { feature: 'organisation', slot: 'site-logo', before: null, after: '01a10000-0000-7000-8000-000000000c01.png' } },
    { kind: 'media slot set', payload: { feature: 'organisation', slot: 'site-logo', before: '01a10000-0000-7000-8000-000000000c01.png', after: null } },
    { kind: 'media slot set', payload: { feature: 'shop', slot: 'badge', before: null, after: '01a10000-0000-7000-8000-000000000c02.webp' } },
    { kind: 'legal entity set', payload: { legalEntityId: '0192a1b2-0000-7000-8000-00000000e001', ...legalEntity, from: '2026-12-08', contactNumberChanged: false } },
    { kind: 'legal entity set', at: '2026-12-10T07:00:00.000Z', payload: { legalEntityId: '0192a1b2-0000-7000-8000-00000000e001', ...legalEntity, sst, from: '2026-12-11', contactNumberChanged: false } },
    { kind: 'legal entity set', at: '2026-12-10T08:00:00.000Z', payload: { legalEntityId: '0192a1b2-0000-7000-8000-00000000e002', ...legalEntity, ssmNumber: '202601000124', from: '2026-12-10', contactNumberChanged: false } },
    { kind: 'legal entity set', at: '2026-12-10T09:00:00.000Z', payload: { legalEntityId: '0192a1b2-0000-7000-8000-00000000e001', ...legalEntity, ssmNumber: '202601000125', oldSsmNumber: '1478758-K', sst, from: '2026-12-11', contactNumberChanged: false } },
    { kind: 'outlet legal entity set', at: '2026-12-08T02:00:00.000Z', payload: { outletId: '0192a1b2-0000-7000-8000-00000000a001', legalEntityId: '0192a1b2-0000-7000-8000-00000000e001', from: '2026-12-08' } },
    { kind: 'outlet set', payload: { outletId: '0192a1b2-0000-7000-8000-00000000a001', brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX Mall', reportingHour: 5 } },
  ]);
  for (const projection of feature.projections) {
    it(`${projection.name}: incremental equals rebuilt`, () => {
      projectionContract(projection, stream);
    });
  }

  it('outlets: added at its first set, set at its last', () => {
    const outlet = { outletId: '0192a1b2-0000-7000-8000-00000000a001', brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX', reportingHour: 4 };
    const rows = rebuild(outlets, fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
      { kind: 'outlet set', at: '2026-03-01T02:00:00.000Z', payload: outlet },
      { kind: 'outlet set', at: '2026-06-01T02:00:00.000Z', payload: { ...outlet, name: 'TRX Mall' } },
    ]));
    expect(rows.get(outlet.outletId)).toMatchObject({ name: 'TRX Mall', addedAt: '2026-03-01T02:00:00.000Z', setAt: '2026-06-01T02:00:00.000Z' });
  });

  it('outlets: the legal entity an outlet trades under stays when the outlet is set again', () => {
    const rows = rebuild(outlets, stream);
    expect(rows.get('0192a1b2-0000-7000-8000-00000000a001')).toMatchObject({ name: 'TRX Mall', legalEntity: { versions: [{ from: '2026-12-08', legalEntityId: '0192a1b2-0000-7000-8000-00000000e001' }], setBy: null, setAt: '2026-12-08T02:00:00.000Z' } });
    expect(rows.get('0192a1b2-0000-7000-8000-00000000a002')?.legalEntity).toBeUndefined();
  });

  it('legal-entities: each version from its business day, a later one replacing those dated on or after it, and who set it last when', () => {
    const rows = rebuild(legalEntities, stream);
    expect(rows.get('0192a1b2-0000-7000-8000-00000000e001')).toEqual({
      legalEntityId: '0192a1b2-0000-7000-8000-00000000e001',
      versions: [
        { from: '2026-12-08', values: legalEntity, contactNumberChanged: false },
        { from: '2026-12-11', values: { ...legalEntity, ssmNumber: '202601000125', oldSsmNumber: '1478758-K', sst }, contactNumberChanged: false },
      ],
      setBy: null,
      setAt: '2026-12-10T09:00:00.000Z',
    });
  });

  it('ssm-number-holders: each legal entity with both forms of its SSM number, by version', () => {
    const rows = rebuild(ssmNumberHolders, stream);
    expect(rows.get(GROUP_ROW)).toEqual({
      holders: [
        { legalEntityId: '0192a1b2-0000-7000-8000-00000000e001', versions: [{ from: '2026-12-08', ssmNumber: '202601000123', oldSsmNumber: null }, { from: '2026-12-11', ssmNumber: '202601000125', oldSsmNumber: '1478758-K' }] },
        { legalEntityId: '0192a1b2-0000-7000-8000-00000000e002', versions: [{ from: '2026-12-10', ssmNumber: '202601000124', oldSsmNumber: null }] },
      ],
    });
  });

  it("outlet-legal-entities: each outlet's reporting hour and market, and the legal entities it trades under, kept when the outlet is set again", () => {
    const outlet = rebuild(outletLegalEntities, stream).get(GROUP_ROW)?.outlets.find((row) => row.outletId === '0192a1b2-0000-7000-8000-00000000a001');
    expect(outlet).toEqual({ outletId: '0192a1b2-0000-7000-8000-00000000a001', reportingHour: 5, versions: [{ from: '2026-12-08', legalEntityId: '0192a1b2-0000-7000-8000-00000000e001' }] });
  });

  it("an outlet's versions: a move replaces those dated on or after it, and a move back to the one in force before it cancels the one waiting", () => {
    const [o1, e1, e2, e3] = ['0192a1b2-0000-7000-8000-00000000a001', '0192a1b2-0000-7000-8000-00000000e001', '0192a1b2-0000-7000-8000-00000000e002', '0192a1b2-0000-7000-8000-00000000e003'];
    const moved = (legalEntityId: string, from: string) => ({ kind: 'outlet legal entity set', payload: { outletId: o1, legalEntityId, from } });
    const versionsAfter = (moves: readonly ReturnType<typeof moved>[]) =>
      rebuild(outletLegalEntities, fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [{ kind: 'outlet set', payload: { outletId: o1, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX', reportingHour: 5 } }, ...moves])).get(GROUP_ROW)?.outlets[0]?.versions;
    expect(versionsAfter([moved(e1, '2026-12-08'), moved(e2, '2026-12-09'), moved(e1, '2026-12-09')])).toEqual([{ from: '2026-12-08', legalEntityId: e1 }]);
    expect(versionsAfter([moved(e1, '2026-12-08'), moved(e2, '2026-12-09'), moved(e3, '2026-12-10')])).toEqual([{ from: '2026-12-08', legalEntityId: e1 }, { from: '2026-12-09', legalEntityId: e2 }, { from: '2026-12-10', legalEntityId: e3 }]);
    expect(versionsAfter([moved(e2, '2026-12-11'), moved(e3, '2026-12-05')])).toEqual([{ from: '2026-12-05', legalEntityId: e3 }]);
  });

  it('stations: the highest series and seen series, the current login, the closed series whose login may still upload, and a rename', () => {
    const rows = rebuild(stations, stream);
    expect(rows.get('u1')).toMatchObject({ name: 'Front kiosk', series: 2, seenSeries: 4, stationCode: 'A', loginHash: null, uploadOnly: [{ series: 1, loginHash: 'd1'.repeat(32), uploadUntil: '2026-11-27T00:00:00.000Z' }] });
    // A passed series is spent like a taken one, with no login, so a second take of it is refused.
    expect(rows.get('u1')?.claimedAt).toBe('2026-11-21T03:00:00.000Z');
    // A v1 bind reads as series 1 with no closed series: v1 rebinds replaced the token at once, so none was left to upload.
    expect(rows.get('trx-front')).toMatchObject({ role: 'voucher', series: 1, stationCode: null, uploadOnly: [] });
    // Set in the command center, never scanned: "not set up".
    expect(rows.get('u5')).toMatchObject({ stationCode: 'E', series: null, seenSeries: null, loginHash: null, boundAt: null });
  });

  it('stations: a bind drops the closed series past their upload time and keeps the rest, so two resets in 7 days cut neither off early', () => {
    const bound = (series: number, previous: unknown, at: string) => ({ kind: 'station bound', at, payload: { stationId: 'u9', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Kiosk 9', stationCode: 'B', role: 'unattended', claimHash: 'c'.repeat(64), series, previous, legacyTokenHash: null } });
    const taken = (series: number, hash: string, at: string) => ({ kind: 'series taken', at, payload: { stationId: 'u9', outletId: '0192a1b2-0000-7000-8000-00000000a001', series, claimHash: 'c'.repeat(64), holdsPrevious: null, loginHash: hash.repeat(64) } });
    const rows = rebuild(stations, fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
      { kind: 'outlet set', payload: { outletId: '0192a1b2-0000-7000-8000-00000000a001', brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX', reportingHour: 4 } },
      bound(1, null, '2026-11-01T00:00:00.000Z'),
      taken(1, 'a', '2026-11-01T01:00:00.000Z'),
      bound(2, { series: 1, loginHash: 'a'.repeat(64), uploadUntil: '2026-11-09T00:00:00.000Z' }, '2026-11-02T00:00:00.000Z'),
      taken(2, 'b', '2026-11-02T01:00:00.000Z'),
      bound(3, { series: 2, loginHash: 'b'.repeat(64), uploadUntil: '2026-11-10T00:00:00.000Z' }, '2026-11-03T00:00:00.000Z'),
      bound(4, { series: 3, loginHash: null, uploadUntil: '2026-11-19T00:00:00.000Z' }, '2026-11-12T00:00:00.000Z'),
    ]));
    // On 3 Nov both closed series may still upload; by 12 Nov both are past their 7 days, and a never-taken series leaves no login.
    expect(rows.get('u9')).toMatchObject({ series: 4, uploadOnly: [] });
  });

  it('stations: an unbind cuts the current login and every upload-only login at once and keeps the series; the next bind starts past it and gives the cut login no 7 days', () => {
    const bound = (series: number, previous: unknown, at: string) => ({ kind: 'station bound', at, payload: { stationId: 'u7', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Kiosk 7', stationCode: 'G', role: 'unattended', claimHash: 'c'.repeat(64), series, previous, legacyTokenHash: null } });
    const taken = (series: number, hash: string, at: string) => ({ kind: 'series taken', at, payload: { stationId: 'u7', outletId: '0192a1b2-0000-7000-8000-00000000a001', series, claimHash: 'c'.repeat(64), holdsPrevious: null, loginHash: hash.repeat(64) } });
    const events = [
      { kind: 'outlet set', payload: { outletId: '0192a1b2-0000-7000-8000-00000000a001', brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX', reportingHour: 4 } },
      bound(1, null, '2026-11-01T00:00:00.000Z'),
      taken(1, 'a', '2026-11-01T01:00:00.000Z'),
      bound(2, { series: 1, loginHash: 'a'.repeat(64), uploadUntil: '2026-11-09T00:00:00.000Z' }, '2026-11-02T00:00:00.000Z'),
      taken(2, 'b', '2026-11-02T01:00:00.000Z'),
      { kind: 'station unbound', at: '2026-11-03T00:00:00.000Z', payload: { stationId: 'u7', outletId: '0192a1b2-0000-7000-8000-00000000a001', series: 2, reason: 'The kiosk was stolen overnight' } },
    ];
    expect(rebuild(stations, fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', events)).get('u7')).toMatchObject({ series: 2, loginHash: null, uploadOnly: [], unboundAt: '2026-11-03T00:00:00.000Z' });
    const rebound = rebuild(stations, fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [...events, bound(3, { series: 2, loginHash: null, uploadUntil: '2026-11-11T00:00:00.000Z' }, '2026-11-04T00:00:00.000Z')]));
    expect(rebound.get('u7')).toMatchObject({ series: 3, loginHash: null, uploadOnly: [], unboundAt: null });
  });

  it('station-logins: a v1 or token bind gives a legacy login at once, a taken series a scanned login, each with its series', () => {
    const rows = rebuild(stationLogins, stream);
    expect(rows.get('0'.repeat(64))).toEqual({ loginHash: '0'.repeat(64), form: 'legacy', stationId: 'trx-front', outletId: '0192a1b2-0000-7000-8000-00000000a001', series: 1 });
    expect(rows.get('d1'.repeat(32))).toEqual({ loginHash: 'd1'.repeat(32), form: 'login', stationId: 'u1', outletId: '0192a1b2-0000-7000-8000-00000000a001', series: 1 });
  });

  it('station-codes: the letters each station of an outlet holds, an unbound one too', () => {
    expect(rebuild(stationCodes, stream).get('0192a1b2-0000-7000-8000-00000000a001')).toEqual({ outletId: '0192a1b2-0000-7000-8000-00000000a001', codes: [{ stationCode: 'E', stationId: 'u5' }, { stationCode: 'A', stationId: 'u1' }, { stationCode: 'F', stationId: 'u6' }] });
  });

  it('pairing-holders: a scanned pairing QR names its group, station and series; a take or a passed take spends it', () => {
    // Series 2's take was passed (seen series 4): the QR is spent.
    expect(rebuild(pairingHolders, stream).get('c'.repeat(64))).toMatchObject({ groupId: '0192a1b2-0000-7000-8000-000000000001', stationId: 'u1', series: 2, taken: true });
    const taken = rebuild(pairingHolders, fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
      { kind: 'station bound', payload: { stationId: 'u1', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Kiosk 1', stationCode: 'A', role: 'unattended', claimHash: 'c'.repeat(64), series: 1, previous: null, legacyTokenHash: null } },
      { kind: 'series taken', payload: { stationId: 'u1', outletId: '0192a1b2-0000-7000-8000-00000000a001', series: 1, claimHash: 'c'.repeat(64), holdsPrevious: null, loginHash: 'd1'.repeat(32) } },
    ]));
    expect(taken.get('c'.repeat(64))).toMatchObject({ series: 1, taken: true });
  });

  it('pairing-holders: a QR whose scan an unbind cut is held by the next station it is scanned onto', () => {
    const rescanned = rebuild(pairingHolders, fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
      { kind: 'station bound', payload: { stationId: 'u6', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Kiosk 6', stationCode: 'F', role: 'unattended', claimHash: 'e'.repeat(64), series: 1, previous: null, legacyTokenHash: null } },
      { kind: 'station unbound', payload: { stationId: 'u6', outletId: '0192a1b2-0000-7000-8000-00000000a001', series: 1, reason: 'Scanned the wrong device onto u6' } },
      { kind: 'station bound', payload: { stationId: 'u5', outletId: '0192a1b2-0000-7000-8000-00000000a001', name: 'Kiosk 5', stationCode: 'E', role: 'unattended', claimHash: 'e'.repeat(64), series: 1, previous: null, legacyTokenHash: null } },
    ]));
    expect(rescanned.get('e'.repeat(64))).toMatchObject({ stationId: 'u5', series: 1, taken: false });
  });

  it('pairing-holders: a QR whose scan a later scan of its station replaced is held by the next station it is scanned onto', () => {
    const bound = (stationId: string, stationCode: string, claimHash: string, series: number) => ({ kind: 'station bound', payload: { stationId, outletId: '0192a1b2-0000-7000-8000-00000000a001', name: stationId, stationCode, role: 'unattended', claimHash, series, previous: series === 1 ? null : { series: series - 1, loginHash: null, uploadUntil: '2026-11-27T00:00:00.000Z' }, legacyTokenHash: null } });
    const rows = rebuild(pairingHolders, fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [bound('u6', 'F', 'e'.repeat(64), 1), bound('u6', 'F', 'f'.repeat(64), 2), bound('u5', 'E', 'e'.repeat(64), 1)]));
    expect(rows.get('e'.repeat(64))).toMatchObject({ stationId: 'u5', series: 1, taken: false });
    expect(rows.get('f'.repeat(64))).toMatchObject({ stationId: 'u6', series: 2, taken: false });
  });
  it('kept-aside-events: one row per kept-aside append, the first record standing', () => {
    const rows = rebuild(keptAsideEvents, stream);
    expect(rows.get('0192a1b2-0000-7000-8000-0000000ca5e1')).toMatchObject({ fromSequence: 5, throughSequence: 6, why: 'does not fit', money: { sen: 1850, currency: 'MYR' }, shelvedOn: '2026-11-20', soldOn: '2026-11-19' });
    expect(rows.get('0192a1b2-0000-7000-8000-0000000ca5e2')).toMatchObject({ why: 'after conflict', money: null, shelvedOn: '2026-11-21', soldOn: null });
  });

  it("held-streams: the count of appends kept aside starts again on the outlet's next business day, and a resume ends the stop", () => {
    const rows = rebuild(heldStreams, stream);
    expect(rows.get('trx-front@1')).toMatchObject({ held: false, heldAt: null, keptAsideToday: 0, shelvedOn: '2026-11-21' });
  });

  it('held-streams: only an append that does not fit counts, by the business day it was kept aside on', () => {
    const aside = (n: number, why: string, shelvedOn: string) => ({
      kind: 'stream events kept aside',
      payload: { keptAsideId: `0192a1b2-0000-7000-8000-0000000ca${String(600 + n)}`, stationId: 'u1', stream: 'u1@1', fromSequence: n, throughSequence: n, eventIds: [`0192a1b2-0000-7000-8000-00000000f${String(100 + n)}`], why, money: null, shelvedOn, soldOn: null },
    });
    const countAfter = (events: readonly ReturnType<typeof aside>[]) => rebuild(heldStreams, fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [...events])).get('u1@1');
    const first = aside(1, 'does not fit', '2026-11-20');
    const second = aside(2, 'does not fit', '2026-11-20');
    expect(countAfter([first, second])).toMatchObject({ keptAsideToday: 2, shelvedOn: '2026-11-20' });
    // The next business day starts the count again.
    expect(countAfter([first, second, aside(3, 'does not fit', '2026-11-21')])).toMatchObject({ keptAsideToday: 1, shelvedOn: '2026-11-21' });
    // A clash's appends are kept aside but never count toward the stop.
    expect(countAfter([first, aside(2, 'after conflict', '2026-11-20'), aside(3, 'sequence conflict', '2026-11-20')])).toMatchObject({ keptAsideToday: 1 });
  });

  it('kept-aside id: the same append sent again gets the same id; another append at the same sequence gets another', () => {
    const at = (first: string) => keptAsideIdOf(StationStream.parse('u1@1'), Sequence.parse(6), EventId.parse(first));
    expect(at('0192a1b2-0000-7000-8000-00000000dead')).toBe(at('0192a1b2-0000-7000-8000-00000000dead'));
    expect(at('0192a1b2-0000-7000-8000-00000000dead')).not.toBe(at('0192a1b2-0000-7000-8000-00000000beef'));
    expect(at('0192a1b2-0000-7000-8000-00000000dead')).not.toBe(keptAsideIdOf(StationStream.parse('u1@2'), Sequence.parse(6), EventId.parse('0192a1b2-0000-7000-8000-00000000dead')));
  });
});
