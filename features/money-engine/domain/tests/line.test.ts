import { sen } from '@makan/contracts/client';
import { describe, expect, it } from 'vitest';
import { lineAmount, subtotal, type LineAmount, type LineInput } from '../values.ts';

// fnb-pos docs/spec/money-engine.md, slice 1. Every expected value is the spec's.

const weighed = (lineId: string, netGrams: number, senPer100g: number, minimumCharge: number | null = null, parentLineId: string | null = null): LineInput => ({
  lineId,
  parentLineId,
  quantity: { kind: 'weighed', netGrams, senPer100g: sen(senPer100g), minimumCharge: minimumCharge === null ? null : sen(minimumCharge) },
});
const count = (lineId: string, n: number, unitPrice: number, parentLineId: string | null = null): LineInput => ({
  lineId,
  parentLineId,
  quantity: { kind: 'count', count: n, unitPrice: sen(unitPrice) },
});

function priced(line: LineInput): LineAmount {
  const result = lineAmount(line);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}

describe('line amount', () => {
  it('1.1 rounds a weighed line half-up once: 437 g at 690 per 100 g is 3015 (3015.3)', () => {
    expect(priced(weighed('a', 437, 690))).toEqual({ lineId: 'a', menuAmount: 3015, weighedAmount: 3015, minimumChargeApplied: false });
  });

  it('1.2 prices the YGF bowl: 440 g at 690 per 100 g is 3036', () => {
    expect(priced(weighed('a', 440, 690)).menuAmount).toBe(3036);
  });

  it('1.3 prices the RestoSuite weigh dialog: 432 g at 398 per 100 g (RM39.80/kg) is 1719 (1719.36)', () => {
    expect(priced(weighed('a', 432, 398)).menuAmount).toBe(1719);
  });

  it('1.4 charges the minimum when the weighed amount is below it, and keeps the weighed amount', () => {
    expect(priced(weighed('a', 150, 690, 1200))).toEqual({ lineId: 'a', menuAmount: 1200, weighedAmount: 1035, minimumChargeApplied: true });
  });

  it('1.5 charges the weighed amount when it reaches the minimum', () => {
    expect(priced(weighed('a', 440, 690, 1200))).toEqual({ lineId: 'a', menuAmount: 3036, weighedAmount: 3036, minimumChargeApplied: false });
  });

  it('1.6 multiplies a count line: 2 x 690 is 1380', () => {
    expect(priced(count('a', 2, 690))).toEqual({ lineId: 'a', menuAmount: 1380, weighedAmount: null, minimumChargeApplied: false });
  });

  it('1.7 charges a combo bowl by its own weight: parent 190, child 350 g at 398 per 100 g is 1393, subtotal 1583', () => {
    const parent = priced(count('combo', 1, 190));
    const bowl = priced(weighed('bowl', 350, 398, null, 'combo'));
    expect(bowl.menuAmount).toBe(1393);
    expect(subtotal([parent, bowl])).toBe(1583);
  });

  it('1.8 refuses a weighed line priced at zero, the RestoSuite RM0/kg combo bowl', () => {
    expect(lineAmount(weighed('bowl', 350, 0, null, 'combo'))).toEqual({ refused: 'weighed line has no tariff', lineId: 'bowl' });
  });

  it('1.9 sums the YGF lines to a subtotal of 4716', () => {
    expect(subtotal([priced(weighed('s01', 440, 690)), priced(count('p03', 1, 990)), priced(count('cp01', 1, 690))])).toBe(4716);
  });

  it('1.10 rebuilds the RestoSuite bowls with their soup: 525, 625, 275, 525 and a subtotal of 2750', () => {
    const lines = [132, 157, 69, 132].flatMap((grams, i) => [weighed(`bowl${String(i)}`, grams, 398), count(`soup${String(i)}`, 1, 200, `bowl${String(i)}`)]);
    const amounts = lines.map(priced);
    expect(amounts.filter((a) => a.weighedAmount !== null).map((a) => a.menuAmount)).toEqual([525, 625, 275, 525]);
    expect(subtotal(amounts)).toBe(2750);
  });

  it('prices whatever grams the scale gave, never snapping them', () => {
    expect(priced(weighed('a', 1, 690)).menuAmount).toBe(7);
    expect(priced(weighed('a', 0, 690)).menuAmount).toBe(0);
  });

  it('rounds an exact half up: 50 g at 1 sen per 100 g is 1 (0.5)', () => {
    expect(priced(weighed('a', 50, 1)).menuAmount).toBe(1);
    expect(priced(weighed('a', 49, 1)).menuAmount).toBe(0);
  });

  it('throws on a quantity that is not a whole non-negative number: a defect, never a price', () => {
    expect(() => lineAmount(weighed('a', 43.7, 690))).toThrow(RangeError);
    expect(() => lineAmount(count('a', -1, 690))).toThrow(RangeError);
  });

  it('the subtotal of no lines is 0', () => {
    expect(subtotal([])).toBe(0);
  });
});

describe('sen', () => {
  it('takes only safe integers', () => {
    expect(sen(-2)).toBe(-2);
    expect(() => sen(1.5)).toThrow(RangeError);
    expect(() => sen(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
  });
});
