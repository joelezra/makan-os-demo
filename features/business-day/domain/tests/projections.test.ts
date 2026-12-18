import { describe, it } from 'vitest';
import { fixtureStream, projectionContract } from '@makan/contracts/testing';
import { OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';

/** Every projection rebuilds to what it maintained incrementally, over a stream that touches every kind it consumes. */
describe('business-day projections', () => {
  const outletId = '0192a1b2-0000-7000-8000-0000000de301';
  const staffId = '0192a1b2-0000-7000-8000-0000000ca5e2';
  const day12 = { date: '2026-11-12', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };
  const cloud = { outlet: { outletId, businessDay: day12 } };
  const u1 = { ...cloud, station: 'u1' };
  const order = { manager: staffId, orderedAt: '2026-11-12T22:00:00+08:00' };
  const outletSet = (reportingHour: number, at: string) => ({ kind: OutletSet.kind, payload: { outletId, brandId: '0192a1b2-0000-7000-8000-0000000b0001', name: 'KM Test', reportingHour, trading: 'test' }, at });
  const stream = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
    outletSet(0, '2026-11-01T09:00:00+08:00'),
    outletSet(0, '2026-11-05T09:00:00+08:00'),
    outletSet(4, '2026-11-12T23:59:50+08:00'),
    { kind: 'business day opened', payload: { businessDay: '2026-11-12', reportingHour: 0, endsAt: '2026-11-13T00:00:00.000+08:00', hours: null, previous: null }, ...u1 },
    { kind: 'business day close ordered', payload: { orderId: '0192a1b2-0000-7000-8000-0000000000c1', businessDay: '2026-11-12', reason: 'Ran out of soup base', closingTime: null, early: true }, ...cloud },
    { kind: 'business day closed', payload: { businessDay: '2026-11-12', by: 'manager', order: '0192a1b2-0000-7000-8000-0000000000c1', reason: 'Ran out of soup base', orderSequence: 2, effectiveAt: '2026-11-12T22:00:30+08:00', ...order }, ...u1 },
    { kind: 'business day reopen ordered', payload: { orderId: '0192a1b2-0000-7000-8000-0000000000c2', businessDay: '2026-11-12', reason: 'Base delivered' }, ...cloud },
    { kind: 'business day reopened', payload: { businessDay: '2026-11-12', order: '0192a1b2-0000-7000-8000-0000000000c2', reason: 'Base delivered', orderSequence: 4, ...order }, ...u1 },
    { kind: 'business day order ignored', payload: { businessDay: '2026-11-12', kind: 'reopen', order: '0192a1b2-0000-7000-8000-0000000000c2', orderSequence: 4, orderReason: 'Base delivered', reason: 'not closed', ...order }, ...u1 },
  ], organisation);
  for (const projection of feature.projections) {
    it(`${projection.name}: incremental equals rebuilt`, () => {
      projectionContract(projection, stream);
    });
  }
});
