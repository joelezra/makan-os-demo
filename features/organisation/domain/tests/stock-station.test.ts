import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { EventId, Sequence, StationStream } from '@makan/contracts';
import { feature } from '../index.ts';
import { keptAsideIdOf } from '../commands.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const b1 = '0192a1b2-0000-7000-8000-00000000b001';
const o1 = '0192a1b2-0000-7000-8000-00000000a001';
const warehouse = '0192a1b2-0000-7000-8000-00000000c001';
const otherWarehouse = '0192a1b2-0000-7000-8000-00000000c002';
const owner = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2026-12-12T10:00:00+08:00' };
const operationsManager = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000ac', role: 'operations-manager' }, access: { role: 'operations-manager' } as const, at: owner.at };
const outletManager = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000ab', role: 'outlet-manager' }, access: { role: 'outlet-manager', outletIds: [o1] } as const, at: owner.at };
const system = { actor: { kind: 'system', process: 'station ingest' }, at: owner.at };

const claimHash = 'c'.repeat(64);
const loginHash = 'd'.repeat(64);
const reason = 'The phone was lost in the warehouse';

const setPhone = { kind: 'set station', body: { stationId: 'w1', stockLocationId: warehouse, name: 'Warehouse phone', role: 'stock', stationCode: 'W' } };
const phoneSet = { kind: 'station set', payload: { stationId: 'w1', stockLocationId: warehouse, name: 'Warehouse phone', role: 'stock', stationCode: 'W' } };
const scanPhone = { kind: 'bind station', body: { stationId: 'w1', stockLocationId: warehouse, claimHash } };
const phoneBound = { kind: 'station bound', payload: { stationId: 'w1', stockLocationId: warehouse, name: 'Warehouse phone', stationCode: 'W', role: 'stock', claimHash, series: 1, previous: null, legacyTokenHash: null } };
const phoneTaken = { kind: 'series taken', payload: { stationId: 'w1', stockLocationId: warehouse, series: 1, claimHash, holdsPrevious: null, loginHash } };
const unbindPhone = (body: Record<string, unknown> = {}) => ({ kind: 'unbind station', body: { stationId: 'w1', stockLocationId: warehouse, reason, ...body } });
const phoneUnbound = { kind: 'station unbound', payload: { stationId: 'w1', stockLocationId: warehouse, series: 1, reason } };

const brandSet = { kind: 'brand set', payload: { brandId: b1, name: 'Kampong Mala' } };
const outletSet = { kind: 'outlet set', payload: { outletId: o1, brandId: b1, name: 'TRX', reportingHour: 4 } };
const kioskSet = { kind: 'station set', payload: { stationId: 'u1', outletId: o1, name: 'Kiosk 1', role: 'unattended', stationCode: 'A' } };

describe('organisation: a stock station, bound to one stock location', () => {
  it('is set at a warehouse stock location in a group with no outlets, and bound by the same scan as a kiosk', () => {
    expect(given(feature, groupId).events([]).when(setPhone, owner)).toAccept([phoneSet]);
    expect(given(feature, groupId).events([phoneSet]).when(scanPhone, owner)).toAccept([phoneBound]);
  });

  it('an operations manager sets and binds one too; an outlet manager may not bind it, since it is at no outlet of theirs', () => {
    expect(given(feature, groupId).events([]).when(setPhone, operationsManager)).toAccept([phoneSet]);
    expect(given(feature, groupId).events([phoneSet]).when(scanPhone, operationsManager)).toAccept([phoneBound]);
    expect(given(feature, groupId).events([phoneSet]).when(scanPhone, outletManager)).toRefuse('outside your outlets');
  });

  it('the phone takes its series by the scan and its login, at its stock location', () => {
    const take = { kind: 'take series', body: { stationId: 'w1', series: 1, loginHash } };
    expect(given(feature, groupId).events([phoneSet, phoneBound]).when(take, system)).toAccept([phoneTaken]);
  });

  it('a stock station names a stock location, never an outlet, and a kiosk an outlet, never a stock location', () => {
    expect(() => given(feature, groupId).events([]).when({ kind: 'set station', body: { ...setPhone.body, stockLocationId: undefined, outletId: o1 } }, owner)).toThrow();
    expect(() => given(feature, groupId).events([]).when({ kind: 'set station', body: { ...setPhone.body, outletId: o1 } }, owner)).toThrow();
    expect(() => given(feature, groupId).events([]).when({ kind: 'set station', body: { ...setPhone.body, role: 'unattended' } }, owner)).toThrow();
    expect(() => given(feature, groupId).events([phoneSet]).when({ kind: 'bind station', body: { ...scanPhone.body, outletId: o1 } }, owner)).toThrow();
  });

  it('binds only by a scan: a token bind at a stock location is refused as invalid', () => {
    const tokenBind = { kind: 'bind station', body: { stationId: 'w1', stockLocationId: warehouse, name: 'Warehouse phone', role: 'stock', token: 'w1-phone-token-00000000000000000000' } };
    expect(() => given(feature, groupId).events([phoneSet]).when(tokenBind, owner)).toThrow();
  });

  it('a scan binds only a stock station set at the stock location it names', () => {
    expect(given(feature, groupId).events([]).when(scanPhone, owner)).toRefuse('station not set');
    expect(given(feature, groupId).events([phoneSet]).when({ kind: 'bind station', body: { ...scanPhone.body, stockLocationId: otherWarehouse } }, owner)).toRefuse('station in another stock location');
    expect(given(feature, groupId).events([brandSet, outletSet, kioskSet]).when({ kind: 'bind station', body: { stationId: 'u1', stockLocationId: warehouse, claimHash } }, owner)).toRefuse('station in another stock location');
    expect(given(feature, groupId).events([brandSet, outletSet, phoneSet]).when({ kind: 'bind station', body: { stationId: 'w1', outletId: o1, claimHash } }, owner)).toRefuse('station in another outlet');
  });

  it('stays at the stock location it was set at, and keeps its letters unique there', () => {
    expect(given(feature, groupId).events([phoneSet]).when({ kind: 'set station', body: { ...setPhone.body, stockLocationId: otherWarehouse } }, owner)).toRefuse('station in another stock location');
    expect(given(feature, groupId).events([phoneSet]).when({ kind: 'set station', body: { ...setPhone.body, stationId: 'w2', name: 'Second phone' } }, owner)).toRefuse('station code taken');
    expect(given(feature, groupId).events([phoneSet]).when({ kind: 'set station', body: { ...setPhone.body, stationId: 'w2', stockLocationId: otherWarehouse, name: 'Other phone' } }, owner)).toAccept([
      { kind: 'station set', payload: { ...phoneSet.payload, stationId: 'w2', stockLocationId: otherWarehouse, name: 'Other phone' } },
    ]);
  });

  it('a scan of a pairing QR already spent is refused, as for a kiosk', () => {
    const phone2Set = { kind: 'station set', payload: { ...phoneSet.payload, stationId: 'w2', name: 'Second phone', stationCode: 'X' } };
    expect(given(feature, groupId).events([phoneSet, phone2Set, phoneBound, phoneTaken]).when({ kind: 'bind station', body: { ...scanPhone.body, stationId: 'w2' } }, owner)).toRefuse('pairing QR already used');
  });

  it('is renamed naming its stock location', () => {
    const rename = { kind: 'rename station', body: { stationId: 'w1', stockLocationId: warehouse, name: 'Cold room phone' } };
    expect(given(feature, groupId).events([phoneSet, phoneBound]).when(rename, owner)).toAccept([{ kind: 'station renamed', payload: { stationId: 'w1', name: 'Cold room phone' } }]);
    expect(given(feature, groupId).events([phoneSet, phoneBound]).when({ ...rename, body: { ...rename.body, stockLocationId: otherWarehouse } }, owner)).toRefuse('station in another stock location');
  });

  describe('unbind station', () => {
    it('cuts the phone at once, with the reason, at its stock location', () => {
      expect(given(feature, groupId).events([phoneSet, phoneBound, phoneTaken]).when(unbindPhone(), owner)).toAccept([phoneUnbound]);
    });

    it('cuts a scan no phone claimed yet, and refuses its take from then on', () => {
      expect(given(feature, groupId).events([phoneSet, phoneBound]).when(unbindPhone(), owner)).toAccept([phoneUnbound]);
      expect(given(feature, groupId).events([phoneSet, phoneBound, phoneUnbound]).when({ kind: 'take series', body: { stationId: 'w1', series: 1, loginHash } }, system)).toRefuse('station not bound');
    });

    it('refuses another stock location, an outlet, a short reason and an unknown station', () => {
      const bound = [phoneSet, phoneBound, phoneTaken];
      expect(given(feature, groupId).events(bound).when(unbindPhone({ stockLocationId: otherWarehouse }), owner)).toRefuse('station in another stock location');
      expect(given(feature, groupId).events(bound).when({ kind: 'unbind station', body: { stationId: 'w1', outletId: o1, reason } }, owner)).toRefuse('station in another outlet');
      expect(given(feature, groupId).events(bound).when(unbindPhone({ reason: '  lost   ' }), owner)).toRefuse('reason missing');
      expect(given(feature, groupId).events([]).when(unbindPhone(), owner)).toRefuse('unknown station');
    });

    it('records nothing when no phone holds it, and the next scan starts the series after', () => {
      expect(given(feature, groupId).events([phoneSet]).when(unbindPhone(), owner)).toAccept([]);
      expect(given(feature, groupId).events([phoneSet, phoneBound, phoneTaken, phoneUnbound]).when(unbindPhone(), owner)).toAccept([]);
      const again = { kind: 'bind station', body: { ...scanPhone.body, claimHash: 'e'.repeat(64) } };
      expect(given(feature, groupId).events([phoneSet, phoneBound, phoneTaken, phoneUnbound]).when(again, owner)).toAccept([
        { kind: 'station bound', payload: { ...phoneBound.payload, claimHash: 'e'.repeat(64), series: 2, previous: { series: 1, loginHash: null, uploadUntil: '2026-12-19T02:00:00.000+00:00' } } },
      ]);
    });
  });

  it("keeps a stock phone's append aside on the calendar date in the group's market, since it has no outlet", () => {
    const eventId = '0192a1b2-0000-7000-8000-00000000e001';
    const keep = { kind: 'keep stream events aside', body: { stream: 'w1@1', fromSequence: 1, throughSequence: 1, eventIds: [eventId], why: 'does not fit', money: null, soldOn: null } };
    const late = { ...system, at: '2026-12-12T23:30:00+08:00' };
    expect(given(feature, groupId).events([phoneSet, phoneBound, phoneTaken]).when(keep, late)).toAccept([
      {
        kind: 'stream events kept aside',
        payload: { keptAsideId: keptAsideIdOf(StationStream.parse('w1@1'), Sequence.parse(1), EventId.parse(eventId)), stationId: 'w1', stream: 'w1@1', fromSequence: 1, throughSequence: 1, eventIds: [eventId], why: 'does not fit', money: null, shelvedOn: '2026-12-12', soldOn: null },
      },
    ]);
  });
});
