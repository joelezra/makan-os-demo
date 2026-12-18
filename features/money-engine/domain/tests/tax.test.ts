import { describe, expect, it } from 'vitest';
import { MONEY_RULES_VERSION, priceBill } from '../values.ts';
import { bill, bowl, item, pick, priced, workedLines, ygfLines } from './bill-fixtures.ts';

// fnb-pos docs/spec/money-engine.md, slice 2: tax and bill rounding.

describe('tax at bill level, allocated to lines', () => {
  it('2.1 reproduces YGF invoice 66978 to the sen', () => {
    const money = priced(bill(ygfLines));
    expect(pick(money, 'menuAmount')).toEqual([3036, 990, 690]);
    expect(money.taxClasses).toEqual([{ taxClass: 'service tax 6', rateBp: 600, taxableBase: 4716, tax: 283 }]);
    expect(pick(money, 'tax')).toEqual([182, 60, 41]);
    expect(money.totals).toEqual({ menuAmount: 4716, discounts: 0, netSales: 4716, serviceCharge: 0, tax: 283, totalSales: 4999, rounding: 1, collected: 5000 });
    expect(money.tenders).toEqual({ cashback: 0, due: 5000 });
    expect(money.version).toBe(MONEY_RULES_VERSION);
  });

  it('2.2 taxes the RestoSuite bill 165, not 167 per line, split 44, 50, 28, 43', () => {
    const money = priced(bill([item('l1', 725), item('l2', 825), item('l3', 475), item('l4', 725)]));
    expect(money.totals.tax).toBe(165);
    expect(pick(money, 'tax')).toEqual([44, 50, 28, 43]);
    expect(money.totals.totalSales).toBe(2915);
    expect(money.totals.rounding).toBe(0);
    expect(money.totals.collected).toBe(2915);
  });

  it('2.3 splits the same bill as bowl and soup lines 32, 12, 38, 12, 16, 12, 31, 12: per bowl with its soup 44, 50, 28, 43', () => {
    const lines = [132, 157, 69, 132].flatMap((grams, i) => [bowl(`b${String(i)}`, grams, 398), item(`s${String(i)}`, 200, { parentLineId: `b${String(i)}` })]);
    const money = priced(bill(lines));
    expect(pick(money, 'menuAmount')).toEqual([525, 200, 625, 200, 275, 200, 525, 200]);
    const tax = pick(money, 'tax');
    expect(tax).toEqual([32, 12, 38, 12, 16, 12, 31, 12]);
    expect([0, 2, 4, 6].map((i) => (tax[i] ?? 0) + (tax[i + 1] ?? 0))).toEqual([44, 50, 28, 43]);
  });

  it('2.4 taxes each class once: 4716 at 6% is 283, 1750 at 8% is 140', () => {
    const money = priced(bill(workedLines));
    expect(money.taxClasses).toEqual([
      { taxClass: 'service tax 6', rateBp: 600, taxableBase: 4716, tax: 283 },
      { taxClass: 'service tax 8', rateBp: 800, taxableBase: 1750, tax: 140 },
    ]);
    expect(pick(money, 'tax')).toEqual([182, 60, 41, 140]);
  });

  it('2.5 an entity that is not registered prints no tax: total sales 4716, collected 4715', () => {
    const money = priced(bill(ygfLines, { tax: { registered: false, display: 'exclusive' } }));
    expect(money.taxClasses).toEqual([]);
    expect(pick(money, 'tax')).toEqual([0, 0, 0]);
    expect(money.totals).toMatchObject({ tax: 0, totalSales: 4716, rounding: -1, collected: 4715 });
  });

  it('2.6 rounds the bill total to the nearest 5 sen: 4997, 4998, 4999, 5002, 5003 collect 4995, 5000, 5000, 5000, 5005', () => {
    const collected = [4997, 4998, 4999, 5002, 5003].map((total) => priced(bill([item('x', total)], { tax: { registered: false, display: 'exclusive' } })).totals.collected);
    expect(collected).toEqual([4995, 5000, 5000, 5000, 5005]);
  });

  it('stores each line figure so the bill recomputes from it: taxable amount is the discounted value outside the charge', () => {
    const money = priced(bill(ygfLines));
    expect(pick(money, 'discountedValue')).toEqual([3036, 990, 690]);
    expect(pick(money, 'taxableAmount')).toEqual([3036, 990, 690]);
    expect(pick(money, 'serviceChargeShare')).toEqual([0, 0, 0]);
  });

  it('passes a line refusal through: a weighed line priced at zero refuses the bill', () => {
    expect(priceBill(bill([bowl('b', 350, 0)]))).toEqual({ refused: 'weighed line has no tariff', lineId: 'b' });
  });

  it('refuses a bill with two lines of one id, and a child whose parent is not on the bill', () => {
    expect(priceBill(bill([item('a', 100), item('a', 200)]))).toEqual({ refused: 'duplicate line', lineId: 'a' });
    expect(priceBill(bill([item('a', 100, { parentLineId: 'nope' })]))).toEqual({ refused: 'unknown line', lineId: 'nope' });
  });
});
