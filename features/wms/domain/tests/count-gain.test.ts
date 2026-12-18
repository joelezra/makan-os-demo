import { describe, expect, it } from 'vitest';
import { gain } from '../ledger.ts';

describe('wms stock a count finds', () => {
  it('above zero, is worth the weighted average held before', () => {
    expect(gain({ baseUnits: 4, valueSen: 1_000 }, 2, { baseUnits: 9, valueSen: 9 })).toBe(500);
  });

  it('where nothing was held, is worth what was counted at the last known average, or nothing with none known', () => {
    expect(gain({ baseUnits: 0, valueSen: 0 }, 6, { baseUnits: 4, valueSen: 1_000 })).toBe(1_500);
    expect(gain({ baseUnits: 0, valueSen: 0 }, 6, undefined)).toBe(0);
  });

  it('below zero, brings the value back to nothing and adds what was counted at the last known average', () => {
    expect(gain({ baseUnits: -10, valueSen: -2_500 }, 16, { baseUnits: 4, valueSen: 1_000 })).toBe(4_000);
    expect(gain({ baseUnits: -10, valueSen: 0 }, 10, undefined)).toBe(0);
  });
});
