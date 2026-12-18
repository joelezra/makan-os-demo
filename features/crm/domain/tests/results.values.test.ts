import { describe, expect, it } from 'vitest';
import { medianRedeemBound, redeemBucketOf } from '../results.values.ts';

describe('the median time to redeem, read from fixed buckets', () => {
  it('puts a use in the first bucket whose bound it does not pass', () => {
    expect(redeemBucketOf(0)).toBe('15');
    expect(redeemBucketOf(90)).toBe('120');
    expect(redeemBucketOf(120)).toBe('120');
    expect(redeemBucketOf(43201)).toBe('later');
  });

  it('answers the bucket the middle use falls in, none for no use, and no bound past the last', () => {
    expect(medianRedeemBound({})).toBeNull();
    expect(medianRedeemBound({ '60': 1, '1440': 1, '4320': 1 })).toEqual({ bound: 1440 });
    expect(medianRedeemBound({ '60': 2, '1440': 2 })).toEqual({ bound: 60 });
    expect(medianRedeemBound({ '15': 1, later: 3 })).toEqual({ bound: null });
  });
});
