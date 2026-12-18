/**
 * The buckets campaign-results counts redemptions in, by minutes from issue
 * to use: each bound is a bucket's upper end, inclusive, and a use past the
 * last falls in no bound's bucket but `REDEEMED_LATER`. Fixed, so a row stays
 * bounded however many vouchers a campaign gives; the median read from them
 * is the bucket the middle use falls in, not an exact count of minutes.
 */
export const REDEEM_MINUTE_BOUNDS = [15, 30, 60, 120, 240, 480, 1440, 2880, 4320, 10080, 20160, 43200] as const;

/** The bucket of uses later than the last bound (30 days). */
export const REDEEMED_LATER = 'later';

/** The key of the bucket `minutes` falls in: its bound, written as a whole number, or REDEEMED_LATER. */
export function redeemBucketOf(minutes: number): string {
  const bound = REDEEM_MINUTE_BOUNDS.find((upper) => minutes <= upper);
  return bound === undefined ? REDEEMED_LATER : String(bound);
}

/**
 * The bucket the middle use falls in, as its upper bound in minutes (null
 * past the last bound, or with no use counted): "used within this long" for
 * half the uses or more.
 */
export function medianRedeemBound(within: Readonly<Record<string, number>>): { readonly bound: number | null } | null {
  const keys = [...REDEEM_MINUTE_BOUNDS.map(String), REDEEMED_LATER];
  const total = keys.reduce((sum, key) => sum + (within[key] ?? 0), 0);
  if (total === 0) return null;
  let seen = 0;
  for (const key of keys) {
    seen += within[key] ?? 0;
    if (seen * 2 >= total) return { bound: key === REDEEMED_LATER ? null : Number(key) };
  }
  return { bound: null };
}
