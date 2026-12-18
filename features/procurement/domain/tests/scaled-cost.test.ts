import { describe, expect, it } from 'vitest';
import { scaledCost } from '../order.ts';

describe("an agreed change scales a line's expected cost to its new quantity", () => {
  it('keeps whole sen when the quantity divides evenly', () => {
    expect(scaledCost(52_800, 480, 240)).toBe(26_400);
  });

  it('rounds half a sen up and less than half down', () => {
    expect(scaledCost(1_001, 2, 1)).toBe(501);
    expect(scaledCost(1_000, 3, 1)).toBe(333);
    expect(scaledCost(1_000, 3, 2)).toBe(667);
  });

  it('scales up as well as down, and holds past 2^53 in the product', () => {
    expect(scaledCost(100, 10, 15)).toBe(150);
    expect(scaledCost(999_999_999, 9_999_999, 9_999_998)).toBe(999_999_899);
  });
});
