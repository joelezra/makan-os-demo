import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { feature } from '../index.ts';
import { isAway, metresBetween } from '../location-check.values.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const commandId = '0192a1b2-0000-7000-8000-0000000c0001';
const trx = '0192a1b2-0000-7000-8000-00000000c002';
const owner = { actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: '2027-01-13T10:00:00+08:00' };
const added = { kind: 'stock location added', payload: { stockLocationId: trx, place: { kind: 'outlet', outletId: '0192a1b2-0000-7000-8000-00000000c0d1' }, name: 'KM TRX', address: 'TRX, Kuala Lumpur' } };
const point = { latitude: 3.142, longitude: 101.7187 };

const when = (events: readonly object[], kind: string, body: object) => given(feature, groupId).events(events as never).when({ kind, body, commandId }, owner);

describe('wms stock station location check', () => {
  it('measures the distance between two points in whole metres, counts a reading away only beyond its own accuracy, and counts one too rough to show it within the distance as away', () => {
    expect(metresBetween(point, point)).toBe(0);
    expect(metresBetween({ latitude: 3.149, longitude: 101.7134 }, { latitude: 3.1493, longitude: 101.7134 })).toBe(33);
    expect(metresBetween({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 })).toBe(111_195);
    expect(isAway(350, 60, 300)).toBe(false);
    expect(isAway(400, 60, 300)).toBe(true);
    expect(isAway(20, 3000, 300)).toBe(true);
    expect(isAway(20, 300, 300)).toBe(false);
  });

  it('sets the check with what it was, the starting flag at 300 m until it is first set, and refuses a distance outside 50 m to 5,000 m', () => {
    expect(when([], 'set stock station location check', { whenAway: 'refuse', withinMetres: 150 })).toAccept([{ kind: 'stock station location check set', payload: { whenAway: 'refuse', withinMetres: 150, was: { whenAway: 'flag', withinMetres: 300 } } }]);
    const set = [{ kind: 'stock station location check set', payload: { whenAway: 'refuse', withinMetres: 150, was: { whenAway: 'flag', withinMetres: 300 } } }];
    expect(when(set, 'set stock station location check', { whenAway: 'flag', withinMetres: 500 })).toAccept([{ kind: 'stock station location check set', payload: { whenAway: 'flag', withinMetres: 500, was: { whenAway: 'refuse', withinMetres: 150 } } }]);
    expect(when([], 'set stock station location check', { whenAway: 'flag', withinMetres: 49 })).toRefuse('distance out of range', { withinMetres: 49, least: 50, most: 5000 });
    expect(when([], 'set stock station location check', { whenAway: 'flag', withinMetres: 5001 })).toRefuse('distance out of range', { withinMetres: 5001, least: 50, most: 5000 });
  });

  it("sets and clears a stock location's map point with what it was, and refuses one the group does not have or has ended", () => {
    expect(when([added], 'set stock location map point', { stockLocationId: trx, mapPoint: point })).toAccept([{ kind: 'stock location map point set', payload: { stockLocationId: trx, mapPoint: point, was: null } }]);
    const mapped = [added, { kind: 'stock location map point set', payload: { stockLocationId: trx, mapPoint: point, was: null } }];
    expect(when(mapped, 'set stock location map point', { stockLocationId: trx, mapPoint: null })).toAccept([{ kind: 'stock location map point set', payload: { stockLocationId: trx, mapPoint: null, was: point } }]);
    expect(when([], 'set stock location map point', { stockLocationId: trx, mapPoint: point })).toRefuse('unknown stock location', { stockLocationId: trx });
    expect(when([added, { kind: 'stock location ended', payload: { stockLocationId: trx } }], 'set stock location map point', { stockLocationId: trx, mapPoint: point })).toRefuse('stock location ended', { stockLocationId: trx });
  });
});
