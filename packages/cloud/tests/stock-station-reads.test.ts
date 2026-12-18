import { describe, expect, it } from 'vitest';
import { stockStationMayRead } from '../src/runtime/group-runtime.ts';

describe('what a stock station may read', () => {
  const pavilion = '0192a1b2-0000-7000-8000-00000000c003';
  const trx = '0192a1b2-0000-7000-8000-00000000c001';

  it('reads a list kept whole for stock stations, and nothing from a station with no stock location', () => {
    expect(stockStationMayRead('all', pavilion, {})).toBe(true);
    expect(stockStationMayRead('all', undefined, {})).toBe(false);
    expect(stockStationMayRead(undefined, pavilion, { stockLocationId: pavilion })).toBe(false);
  });

  it('reads a per-location list only when the query names its own stock location in one of the declared fields', () => {
    const reads = { oneOf: ['fromStockLocationId', 'toStockLocationId'] } as const;
    expect(stockStationMayRead(reads, pavilion, { toStockLocationId: pavilion })).toBe(true);
    expect(stockStationMayRead(reads, pavilion, { fromStockLocationId: pavilion })).toBe(true);
    expect(stockStationMayRead(reads, pavilion, { toStockLocationId: trx })).toBe(false);
    expect(stockStationMayRead(reads, pavilion, {})).toBe(false);
    expect(stockStationMayRead(reads, pavilion, { stockLocationId: pavilion })).toBe(false);
  });
});
