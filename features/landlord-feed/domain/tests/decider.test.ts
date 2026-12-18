import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { recordIdOf, type CommandId } from '@makan/contracts';
import { FIXTURE_OWNER, fixtureStream, given, projectionContract, type FixtureEvent } from '@makan/contracts/testing';
import { OutletSet, StationBound, feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { SetLandlordSalesFeed } from '../commands.ts';

const GROUP = '0192a1b2-0000-7000-8000-000000000001';
const TRX_OUTLET = '0192a1b2-0000-7000-8000-0000000000c1';
const ANNEX = '0192a1b2-0000-7000-8000-0000000000c2';
const BRAND = '0192a1b2-0000-7000-8000-0000000000b1';
const LANDLORD = '0192a1b2-0000-7000-8000-0000000000d1';
const SET_COMMAND = '0192a1b2-0000-7000-8000-0000000000e1';
const owner = { actor: { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' }, at: '2026-12-04T10:00:00+08:00' };

const TRX_CODES = {
  cards: { visa: 'visa', mastercard: 'mastercard', amex: 'amex', diners: 'othersamount', mydebit: 'othersamount', jcb: 'othersamount', unionpay: 'othersamount', unknown: 'othersamount' },
  wallets: [{ walletName: 'TNGWALLET', code: 'tng' }],
  anyOtherWallet: 'othersamount',
  cashback: 'othersamount',
};
const SELECTION = { from: 'net sales', serviceCharge: 'in', rounding: 'out', refunds: 'deduct' };
const setLandlord = (body: object) => ({ kind: 'set landlord', body: { name: 'TRX', protocol: 'tangent', tenderCodes: TRX_CODES, grossTurnover: SELECTION, ...body }, commandId: SET_COMMAND });
const TERMS = { landlordId: LANDLORD, name: 'TRX', protocol: 'tangent', tenderCodes: TRX_CODES, grossTurnover: SELECTION, sendAt: '01:00', deadline: { hoursAfterDayEnds: 24 }, windowDays: 7, correctionDays: 30 };

/** A kiosk bound to an outlet by a token, as organisation records it. */
const kioskAt = (stationId: string, outletId: string, stationCode: string): FixtureEvent => ({
  kind: StationBound.kind,
  payload: { stationId, outletId, name: stationId, stationCode, role: 'unattended', claimHash: null, series: 1, previous: null, legacyTokenHash: 'b'.repeat(64) },
});

const outlets: FixtureEvent[] = [
  { kind: OutletSet.kind, payload: { outletId: TRX_OUTLET, brandId: BRAND, name: 'TRX', reportingHour: 4 } },
  { kind: OutletSet.kind, payload: { outletId: ANNEX, brandId: BRAND, name: 'TRX annexe', reportingHour: 4 } },
  kioskAt('u1', TRX_OUTLET, 'A'),
  kioskAt('u2', TRX_OUTLET, 'C'),
  kioskAt('u9', ANNEX, 'B'),
];
const trxDay = { date: '2026-12-04', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 };
const landlordSet: FixtureEvent = { kind: 'landlord set', payload: TERMS };
const feedSet = (outletId: string, machineId: string): FixtureEvent => ({ kind: 'landlord sales feed set', payload: { landlordId: LANDLORD, machines: { kind: 'outlet', machineId }, fromDay: '2026-12-01' }, outlet: { outletId, businessDay: trxDay } });
const decide = (events: readonly FixtureEvent[], command: { kind: string; body: unknown }) => given(feature, GROUP, organisation).events(events).when(command, owner);

describe('set landlord', () => {
  it('sets a landlord with a code for every tender scheme, with the defaults TRX gave', () => {
    const landlordId = recordIdOf(SET_COMMAND as CommandId);
    expect(decide([], setLandlord({}))).toAccept([{ kind: 'landlord set', payload: { ...TERMS, landlordId } }]);
  });

  it('refuses a tender scheme with no code, by its name', () => {
    const without = (object: object, left: string) => Object.fromEntries(Object.entries(object).filter(([key]) => key !== left));
    const noMyDebit = decide([], setLandlord({ tenderCodes: { ...TRX_CODES, cards: without(TRX_CODES.cards, 'mydebit') } }));
    expect(noMyDebit).toRefuse('tender code missing');
    expect(noMyDebit.decision).toMatchObject({ detail: { scheme: 'mydebit' } });
    const noCashback = decide([], setLandlord({ tenderCodes: without(TRX_CODES, 'cashback') }));
    expect(noCashback.decision).toMatchObject({ outcome: 'refused', refusal: 'tender code missing', detail: { scheme: 'cashback' } });
    const noOtherWallet = decide([], setLandlord({ tenderCodes: without(TRX_CODES, 'anyOtherWallet') }));
    expect(noOtherWallet.decision).toMatchObject({ outcome: 'refused', refusal: 'tender code missing', detail: { scheme: 'any other wallet' } });
  });

  it("changes a landlord's terms, and refuses one the group does not have", () => {
    expect(decide([landlordSet], setLandlord({ landlordId: LANDLORD, windowDays: 5, sendAt: '02:30' }))).toAccept([{ kind: 'landlord set', payload: { ...TERMS, windowDays: 5, sendAt: '02:30' } }]);
    expect(decide([], setLandlord({ landlordId: LANDLORD }))).toRefuse('unknown landlord');
  });
});

describe('set landlord sales feed', () => {
  const feed = (body: object) => ({ kind: 'set landlord sales feed', body: { outletId: TRX_OUTLET, landlordId: LANDLORD, machines: { kind: 'outlet', machineId: '50100023' }, fromDay: '2026-12-01', ...body } });

  it("gives the outlet its machine id, stamped with the outlet's business day", () => {
    const decided = decide([...outlets, landlordSet], feed({}));
    expect(decided).toAccept([{ kind: 'landlord sales feed set', payload: { landlordId: LANDLORD, machines: { kind: 'outlet', machineId: '50100023' }, fromDay: '2026-12-01' } }]);
    const [event] = (decided.decision as { events: readonly { outletId?: string; businessDay?: unknown }[] }).events;
    expect(event).toMatchObject({ outletId: TRX_OUTLET, businessDay: trxDay });
  });

  it('refuses an outlet or landlord the group does not have', () => {
    expect(decide([landlordSet], feed({}))).toRefuse('unknown outlet');
    expect(decide(outlets, feed({}))).toRefuse('unknown landlord');
  });

  it("refuses a machine id not in the landlord's form", () => {
    expect(decide([...outlets, landlordSet], feed({ machines: { kind: 'outlet', machineId: '5010002' } }))).toRefuse("machine id not in the landlord's form");
  });

  it("refuses a machine id another outlet's feed of the landlord holds, and frees it for the days after that feed's last day", () => {
    const annexHolds = [...outlets, landlordSet, feedSet(ANNEX, '50100023')];
    expect(decide(annexHolds, feed({}))).toRefuse('machine id taken');
    const ended: FixtureEvent = { kind: 'landlord sales feed ended', payload: { lastDay: '2026-12-31', reason: 'Moved out' }, outlet: { outletId: ANNEX, businessDay: trxDay } };
    expect(decide([...annexHolds, ended], feed({}))).toRefuse('machine id taken');
    expect(decide([...annexHolds, ended], feed({ fromDay: '2026-12-31' }))).toRefuse('machine id taken');
    expect(decide([...annexHolds, ended], feed({ fromDay: '2027-01-01' }))).toAccept([{ kind: 'landlord sales feed set', payload: { landlordId: LANDLORD, machines: { kind: 'outlet', machineId: '50100023' }, fromDay: '2027-01-01' } }]);
    // Its own feed again (a new start day) is no clash.
    expect(decide([...outlets, landlordSet, feedSet(TRX_OUTLET, '50100023')], feed({ fromDay: '2026-12-05' }))).toAccept([{ kind: 'landlord sales feed set', payload: { landlordId: LANDLORD, machines: { kind: 'outlet', machineId: '50100023' }, fromDay: '2026-12-05' } }]);
  });

  it("per station: every station is the outlet's, and every machine id is one station's", () => {
    const perStation = (stations: readonly object[]) => feed({ machines: { kind: 'per station', stations, defaultMachineId: '50100031' } });
    expect(decide([...outlets, landlordSet], perStation([{ stationId: 'u1', machineId: '50100031' }]))).toAccept([{ kind: 'landlord sales feed set', payload: { landlordId: LANDLORD, machines: { kind: 'per station', stations: [{ stationId: 'u1', machineId: '50100031' }], defaultMachineId: '50100031' }, fromDay: '2026-12-01' } }]);
    expect(decide([...outlets, landlordSet], perStation([{ stationId: 'u9', machineId: '50100031' }]))).toRefuse('station not at outlet');
    expect(decide([...outlets, landlordSet], perStation([{ stationId: 'u7', machineId: '50100031' }]))).toRefuse('station not at outlet');
    expect(decide([...outlets, landlordSet], perStation([{ stationId: 'u1', machineId: '50100031' }, { stationId: 'u2', machineId: '50100031' }]))).toRefuse('machine id taken');
  });

  it('per station: a station is listed once, so its sales go under one machine id', () => {
    const stations = [{ stationId: 'u1', machineId: '50100031' }, { stationId: 'u1', machineId: '50100032' }];
    expect(SetLandlordSalesFeed.schema.safeParse(feed({ machines: { kind: 'per station', stations, defaultMachineId: '50100031' } }).body).success).toBe(false);
    expect(SetLandlordSalesFeed.schema.safeParse(feed({ machines: { kind: 'per station', stations: [stations[0], { stationId: 'u2', machineId: '50100032' }], defaultMachineId: '50100031' } }).body).success).toBe(true);
  });
});

describe('end landlord sales feed', () => {
  const end = (reason: string) => ({ kind: 'end landlord sales feed', body: { outletId: TRX_OUTLET, lastDay: '2026-12-31', reason } });

  it('ends the feed after its last day, with the reason trimmed', () => {
    expect(decide([...outlets, landlordSet, feedSet(TRX_OUTLET, '50100023')], end('  The outlet left the mall '))).toAccept([{ kind: 'landlord sales feed ended', payload: { lastDay: '2026-12-31', reason: 'The outlet left the mall' } }]);
  });

  it('refuses an outlet with no feed, or one already ended, and a blank reason', () => {
    expect(decide([...outlets, landlordSet], end('Moved'))).toRefuse('no feed');
    const ended: FixtureEvent = { kind: 'landlord sales feed ended', payload: { lastDay: '2026-12-31', reason: 'Moved' }, outlet: { outletId: TRX_OUTLET, businessDay: trxDay } };
    expect(decide([...outlets, landlordSet, feedSet(TRX_OUTLET, '50100023'), ended], end('Moved'))).toRefuse('no feed');
    expect(decide([...outlets, landlordSet, feedSet(TRX_OUTLET, '50100023')], end('   '))).toRefuse('reason required');
  });
});

describe('landlord-feed projections', () => {
  it('landlords and landlord-sales-feeds: incremental equals rebuilt', () => {
    const stream = fixtureStream(feature, GROUP, [landlordSet, { kind: 'landlord set', payload: { ...TERMS, windowDays: 5 } }, feedSet(TRX_OUTLET, '50100023'), feedSet(ANNEX, '50100024'), { kind: 'landlord sales feed ended', payload: { lastDay: '2026-12-31', reason: 'Moved' }, outlet: { outletId: ANNEX, businessDay: trxDay } }]);
    for (const projection of feature.projections.filter((p) => p.name !== 'landlord-days')) projectionContract(projection, stream);
  });
});
