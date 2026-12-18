import { sen, type Sen } from '@makan/contracts/client';

/**
 * The two operations every money rule is built from (fnb-pos
 * docs/spec/money-engine.md rules 1 and 2, ADR 0002 rules 1 and 2). Integers
 * only: no floating point value ever stands for money.
 */

/** A whole number of something (grams, units) that is not negative; anything else is a defect. */
export function whole(n: number, what: string): number {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${what} must be a whole number that is not negative: ${String(n)}`);
  return n;
}

/**
 * `numerator / denominator` rounded half-up to a whole number of sen, on
 * non-negative integers: `floor((2n + d) / 2d)`, exact in integer arithmetic.
 * The only rounding rule the engine has (rule 1).
 */
export function halfUp(numerator: number, denominator: number): Sen {
  whole(numerator, 'a half-up numerator');
  if (!Number.isSafeInteger(denominator) || denominator <= 0) throw new RangeError(`a half-up denominator must be a positive whole number: ${String(denominator)}`);
  const doubled = 2 * numerator + denominator;
  if (!Number.isSafeInteger(doubled)) throw new RangeError('amount out of the safe integer range');
  return sen(Math.floor(doubled / (2 * denominator)));
}

/**
 * Rule 2, the one allocation rule: `total` split over `weights` pro rata, each share
 * `floor(total x weight / sum)`, then the sen left over one each to the largest dropped
 * remainders, an equal remainder going to the earlier line. It never rounds: the shares
 * always sum to `total`. Zero splits into zeros; anything else over weights that are all
 * zero is a defect the caller should have refused.
 */
export function allocate(total: Sen, weights: readonly Sen[]): Sen[] {
  whole(total, 'an amount to allocate');
  weights.forEach((weight) => whole(weight, 'an allocation weight'));
  if (total === 0) return weights.map(() => sen(0));
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) throw new RangeError('nothing to allocate over: every weight is zero');
  const products = weights.map((weight) => {
    const product = total * weight;
    if (!Number.isSafeInteger(product)) throw new RangeError('amount out of the safe integer range');
    return product;
  });
  const shares = products.map((product) => Math.floor(product / sum));
  const order = products.map((product, index) => ({ index, remainder: product - (shares[index] ?? 0) * sum })).sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  let left = total - shares.reduce((a, b) => a + b, 0);
  for (const { index } of order) {
    if (left === 0) break;
    shares[index] = (shares[index] ?? 0) + 1;
    left -= 1;
  }
  return shares.map(sen);
}
