import { describe, expect, it } from 'vitest';
import { GroupId, StationId, type AnyProjection } from '@makan/contracts';
import { stationPairing } from '../pairing.ts';
import { market, outlets, stations } from '../projections.ts';

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c2201');
const warehouse = '0192a1b2-0000-7000-8000-00000000c001';
const outletId = '0192a1b2-0000-7000-8000-0000000de301';
const at = '2026-12-12T04:00:00.000Z';
const stationRow = { series: 2, seenSeries: null, claimHash: null, claimedAt: null, loginHash: null, uploadOnly: [], boundAt: at, unboundAt: null, stationCode: null };

const reading = (rows: ReadonlyMap<AnyProjection, Readonly<Record<string, object>>>) => (projection: AnyProjection, key: string) => Promise.resolve(rows.get(projection)?.[key]);

describe('the binding a claim answers', () => {
  it('names a stock phone by its stock location and the name the stock locations keep, with no outlet or reporting hour', async () => {
    const read = reading(new Map([[stations, { w1: { ...stationRow, stationId: 'w1', stockLocationId: warehouse, name: 'Warehouse phone', role: 'stock' } }]]));
    expect(await stationPairing.bindingOf(groupId, StationId.parse('w1'), read, (id) => Promise.resolve(id === warehouse ? 'Shah Alam warehouse' : undefined))).toEqual({
      groupId,
      stationId: 'w1',
      stationName: 'Warehouse phone',
      stationCode: null,
      series: 2,
      market: 'MY',
      kind: 'stock',
      stockLocationId: warehouse,
      stockLocationName: 'Shah Alam warehouse',
    });
    expect(await stationPairing.bindingOf(groupId, StationId.parse('w1'), read, () => Promise.resolve(undefined))).toBeUndefined();
  });

  it("names a kiosk by its outlet, its outlet's market over the group's, and a test outlet's first epoch", async () => {
    const read = reading(
      new Map<AnyProjection, Record<string, object>>([
        [stations, { k1: { ...stationRow, stationId: 'k1', outletId, name: 'Kiosk 1', role: 'unattended', stationCode: 'A' } }],
        [outlets, { [outletId]: { outletId, name: 'KM Test', reportingHour: 4, market: 'SG', trading: 'test' } }],
        [market, { group: { market: 'MY', setAt: at } }],
      ]),
    );
    expect(await stationPairing.bindingOf(groupId, StationId.parse('k1'), read, () => Promise.resolve(undefined))).toMatchObject({ kind: 'unattended', outletId, outletName: 'KM Test', market: 'SG', trading: { mode: 'test', epoch: 1 }, reportingHour: 4, stationCode: 'A' });
  });

  it('answers nothing for a station never bound, or one a scan never binds (a cashier)', async () => {
    const read = reading(new Map([[stations, { c1: { ...stationRow, stationId: 'c1', outletId, name: 'Counter', role: 'cashier' }, n1: { ...stationRow, series: null, stationId: 'n1', outletId, name: 'New', role: 'kds' } }]]));
    expect(await stationPairing.bindingOf(groupId, StationId.parse('c1'), read, () => Promise.resolve(undefined))).toBeUndefined();
    expect(await stationPairing.bindingOf(groupId, StationId.parse('n1'), read, () => Promise.resolve(undefined))).toBeUndefined();
  });
});
