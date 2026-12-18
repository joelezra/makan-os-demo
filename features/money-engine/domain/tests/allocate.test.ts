import { sen } from '@makan/contracts/client';
import { describe, expect, it } from 'vitest';
import { allocate } from '../values.ts';

// fnb-pos docs/spec/money-engine.md rule 2: pro rata, largest remainder, an equal remainder to the earlier line.

const split = (total: number, weights: readonly number[]) => allocate(sen(total), weights.map(sen));

describe('allocate', () => {
  it('3.1 splits 500 over 1000, 1000, 1001 as 167, 166, 167: the tie goes to the earlier line', () => {
    expect(split(500, [1000, 1000, 1001])).toEqual([167, 166, 167]);
  });

  it("splits YGF's tax 283 over 3036, 990, 690 as 182, 60, 41", () => {
    expect(split(283, [3036, 990, 690])).toEqual([182, 60, 41]);
  });

  it('gives an equal split its leftover sen from the first line on', () => {
    expect(split(124, [1, 1, 1])).toEqual([42, 41, 41]);
    expect(split(2000, [1, 1, 1])).toEqual([667, 667, 666]);
  });

  it('gives a zero weight nothing and always sums to the total', () => {
    const shares = split(146, [1890, 0, 300, 250]);
    expect(shares).toEqual([113, 0, 18, 15]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(146);
  });

  it('allocates zero as zeros, even over zero weights', () => {
    expect(split(0, [0, 0])).toEqual([0, 0]);
  });

  it('throws on a total to split over weights that are all zero, or a negative input: a defect', () => {
    expect(() => split(5, [0, 0])).toThrow(RangeError);
    expect(() => split(-5, [1])).toThrow(RangeError);
    expect(() => split(5, [1, -1])).toThrow(RangeError);
  });
});
