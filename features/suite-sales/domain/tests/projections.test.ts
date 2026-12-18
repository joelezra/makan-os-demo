import { describe, expect, it } from 'vitest';
import { rebuild } from '@makan/contracts';
import { projectionContract } from '@makan/contracts/testing';
import { outletBusinessDayKey, outletBusinessDaySales, projections } from '../projections.ts';
import { baseId, bowlA, issuedA, issuedB, outletId, refunded, teaA, teaId } from './fixtures.ts';

const stream = [issuedA, issuedB, refunded('2026-11-18', [{ lineId: bowlA, quantity: 100 }]), refunded('2026-11-19', [{ lineId: teaA, quantity: 1 }], 1)];

describe('suite-sales projections', () => {
  for (const projection of projections) {
    it(`${projection.name}: incremental equals rebuilt`, () => {
      projectionContract(projection, stream);
    });
  }

  it("a bowl folds once, as grams of its soup base: the soup's fixed amount on the same bill is never a second sale", () => {
    const day = rebuild(outletBusinessDaySales, stream).get(outletBusinessDayKey(outletId, '2026-11-18'));
    expect(day?.sold).toEqual([
      { menuItemId: baseId, sold: { kind: 'grams', grams: 800 } },
      { menuItemId: teaId, sold: { kind: 'count', count: 1 } },
    ]);
  });

  it('a refund changes nothing: it moves no stock, so the day keeps what its bills sold', () => {
    const days = rebuild(outletBusinessDaySales, stream);
    expect(days).toEqual(rebuild(outletBusinessDaySales, [issuedA, issuedB]));
    expect(days.has(outletBusinessDayKey(outletId, '2026-11-19'))).toBe(false);
  });
});
