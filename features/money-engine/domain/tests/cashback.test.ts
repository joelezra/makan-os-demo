import { sen } from '@makan/contracts/client';
import { describe, expect, it } from 'vitest';
import { priceBill } from '../values.ts';
import { bill, item, priced, ygfLines } from './bill-fixtures.ts';

// fnb-pos docs/spec/money-engine.md, slice 5: cashback is a tender after tax and rounding.

const resto = [item('l1', 725), item('l2', 825), item('l3', 475), item('l4', 725)];

describe('cashback tender', () => {
  it('5.1 pays part of the RestoSuite bill: every figure as without it, cashback 347, due 2568', () => {
    const without = priced(bill(resto));
    const money = priced(bill(resto, { cashback: sen(347) }));
    expect({ ...money, tenders: without.tenders }).toEqual(without);
    expect(money.tenders).toEqual({ cashback: 347, due: 2568 });
  });

  it('5.2 pays the whole YGF bill: due 0', () => {
    expect(priced(bill(ygfLines, { cashback: sen(5000) })).tenders).toEqual({ cashback: 5000, due: 0 });
  });

  it('5.3 refuses more cashback than the bill collects, after rounding', () => {
    expect(priceBill(bill(ygfLines, { cashback: sen(5001) }))).toEqual({ refused: 'cashback exceeds the bill' });
  });

  it('rounds the total once before cashback: the card pays the exact remainder, unrounded', () => {
    expect(priced(bill(ygfLines, { cashback: sen(1) })).tenders).toEqual({ cashback: 1, due: 4999 });
  });

  it('throws on negative cashback: a defect', () => {
    expect(() => priceBill(bill(ygfLines, { cashback: sen(-1) }))).toThrow(RangeError);
  });
});
