import { describe, it } from 'vitest';
import { fixtureStream, projectionContract } from '@makan/contracts/testing';
import { feature } from '../index.ts';

/** Every projection rebuilds to what it maintained incrementally, over a stream that touches every kind it consumes. */
describe('template projections', () => {
  const stream = fixtureStream(feature, '0192a1b2-0000-7000-8000-000000000001', [
    { kind: 'template tally added', payload: { step: 2, total: 2 } },
    { kind: 'template tally added', payload: { step: 3, total: 5 } },
  ]);
  for (const projection of feature.projections) {
    it(`${projection.name}: incremental equals rebuilt`, () => {
      projectionContract(projection, stream);
    });
  }
});
