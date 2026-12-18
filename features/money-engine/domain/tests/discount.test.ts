import { sen } from '@makan/contracts/client';
import { describe, expect, it } from 'vitest';
import { priceBill, type DiscountInput } from '../values.ts';
import { bill, bowl, item, pick, priced, workedLines } from './bill-fixtures.ts';

// fnb-pos docs/spec/money-engine.md, slice 3: discounts. A voucher is a discount before tax.

const freeGrams = (lineId: string, grams: number): DiscountInput => ({ discountId: 'v1', scope: 'line', lineId, benefit: { kind: 'free grams', grams } });
const allLines = ['broth', 'lamb', 'tea', 'beer'];

describe('line discounts', () => {
  it('3.2 takes a free 100 g voucher off a 230 g bowl at 450 per 100 g: 1035 less 450 is 585, tax 35, collected 620', () => {
    const money = priced(bill([bowl('b', 230, 450)], { discounts: [freeGrams('b', 100)] }));
    expect(money.discounts).toEqual([{ discountId: 'v1', faceValue: 450, amount: 450, capped: 'no' }]);
    expect(money.lines[0]).toMatchObject({ menuAmount: 1035, discountShares: [{ discountId: 'v1', amount: 450 }], discountedValue: 585, taxableAmount: 585, tax: 35 });
    expect(money.totals).toMatchObject({ menuAmount: 1035, discounts: 450, netSales: 585, tax: 35, totalSales: 620, collected: 620 });
  });

  it('3.3 caps the voucher at an 80 g bowl and charges the drink in full: collected 730', () => {
    const money = priced(bill([bowl('b', 80, 450), item('drink', 690)], { discounts: [freeGrams('b', 100)] }));
    expect(money.discounts).toEqual([{ discountId: 'v1', faceValue: 450, amount: 360, capped: 'at line' }]);
    expect(pick(money, 'discountedValue')).toEqual([0, 690]);
    expect(pick(money, 'tax')).toEqual([0, 41]);
    expect(money.totals).toMatchObject({ totalSales: 731, rounding: -1, collected: 730 });
  });

  it('3.4 prices the kiosk example: net 2440, tax 146 split 113, 18, 15, collected 2585', () => {
    const money = priced(bill([bowl('b', 520, 450), item('dry pot', 300, { parentLineId: 'b' }), item('noodles', 250, { parentLineId: 'b' })], { discounts: [freeGrams('b', 100)] }));
    expect(pick(money, 'discountedValue')).toEqual([1890, 300, 250]);
    expect(pick(money, 'tax')).toEqual([113, 18, 15]);
    expect(money.totals).toMatchObject({ netSales: 2440, tax: 146, totalSales: 2586, rounding: -1, collected: 2585 });
  });

  it('3.7 gives a free item its whole line: the drink is 0 and the bowl alone is taxed, 140', () => {
    const money = priced(bill([bowl('b', 520, 450), item('drink', 690)], { discounts: [{ discountId: 'v1', scope: 'line', lineId: 'drink', benefit: { kind: 'free item' } }] }));
    expect(money.discounts).toEqual([{ discountId: 'v1', faceValue: 690, amount: 690, capped: 'no' }]);
    expect(pick(money, 'discountedValue')).toEqual([2340, 0]);
    expect(money.totals.tax).toBe(140);
  });

  it('gives a free item one unit of its line, not the whole line: two drinks at 690, one free, tax on the charged one, 41, collected 730', () => {
    const money = priced(bill([item('drink', 690, {}, 2)], { discounts: [{ discountId: 'v1', scope: 'line', lineId: 'drink', benefit: { kind: 'free item' } }] }));
    expect(money.discounts).toEqual([{ discountId: 'v1', faceValue: 690, amount: 690, capped: 'no' }]);
    expect(pick(money, 'discountedValue')).toEqual([690]);
    expect(money.totals).toMatchObject({ tax: 41, rounding: -1, collected: 730 });
  });

  it('a free unit after an amount off: 880 left, the free unit takes 690, 190 charged', () => {
    const money = priced(
      bill([item('drink', 690, {}, 2)], {
        discounts: [
          { discountId: 'm', scope: 'line', lineId: 'drink', benefit: { kind: 'amount', amount: sen(500) } },
          { discountId: 'v1', scope: 'line', lineId: 'drink', benefit: { kind: 'free item' } },
        ],
      }),
    );
    expect(money.discounts).toContainEqual({ discountId: 'v1', faceValue: 690, amount: 690, capped: 'no' });
    expect(pick(money, 'discountedValue')).toEqual([190]);
  });

  it('caps a free item at what is left: 300 off one drink at 690 leaves 390, the free unit gives 390', () => {
    const money = priced(
      bill([item('drink', 690)], {
        discounts: [
          { discountId: 'm', scope: 'line', lineId: 'drink', benefit: { kind: 'amount', amount: sen(300) } },
          { discountId: 'v1', scope: 'line', lineId: 'drink', benefit: { kind: 'free item' } },
        ],
      }),
    );
    expect(money.discounts).toContainEqual({ discountId: 'v1', faceValue: 690, amount: 390, capped: 'at line' });
    expect(pick(money, 'discountedValue')).toEqual([0]);
  });

  it('takes an amount off a line, and caps one larger than what is left of it at the line: the line is 0, the face is kept', () => {
    const amount = (n: number): DiscountInput => ({ discountId: 'm', scope: 'line', lineId: 'drink', benefit: { kind: 'amount', amount: sen(n) } });
    expect(priced(bill([item('drink', 690)], { discounts: [amount(200)] })).lines[0]?.discountedValue).toBe(490);
    const capped = priced(bill([item('drink', 690)], { discounts: [amount(1000)] }));
    expect(capped.discounts).toEqual([{ discountId: 'm', faceValue: 1000, amount: 690, capped: 'at line' }]);
    expect(capped.totals).toMatchObject({ netSales: 0, tax: 0, collected: 0 });
  });

  it('refuses free grams on a line that is not weighed, and a discount on a line not on the bill', () => {
    expect(priceBill(bill([item('drink', 690)], { discounts: [freeGrams('drink', 100)] }))).toEqual({ refused: 'free grams on a line that is not weighed', discountId: 'v1', lineId: 'drink' });
    expect(priceBill(bill([item('drink', 690)], { discounts: [freeGrams('nope', 100)] }))).toEqual({ refused: 'unknown line', lineId: 'nope' });
  });
});

describe('bill discounts', () => {
  it('3.5 takes 10% off the ADR worked bill: 647 split 304, 99, 69, 175; net 5819', () => {
    const money = priced(bill(workedLines, { discounts: [{ discountId: 'd', scope: 'bill', eligibleLineIds: allLines, benefit: { kind: 'percent', rateBp: 1000, cap: null } }] }));
    expect(money.discounts).toEqual([{ discountId: 'd', faceValue: 647, amount: 647, capped: 'no' }]);
    expect(pick(money, 'discountShares')).toEqual([304, 99, 69, 175].map((amount) => [{ discountId: 'd', amount }]));
    expect(pick(money, 'discountedValue')).toEqual([2732, 891, 621, 1575]);
    expect(money.totals).toMatchObject({ menuAmount: 6466, discounts: 647, netSales: 5819 });
  });

  it('caps a percent at its benefit cap: 647 capped to 500, split 235, 77, 53, 135', () => {
    const money = priced(bill(workedLines, { discounts: [{ discountId: 'd', scope: 'bill', eligibleLineIds: allLines, benefit: { kind: 'percent', rateBp: 1000, cap: sen(500) } }] }));
    expect(money.discounts).toEqual([{ discountId: 'd', faceValue: 647, amount: 500, capped: 'at benefit cap' }]);
    expect(pick(money, 'discountShares').map((shares) => shares[0]?.amount)).toEqual([235, 77, 53, 135]);
  });

  it('weights a bill discount by what is left after line discounts, and leaves ineligible lines alone', () => {
    const money = priced(
      bill([bowl('b', 520, 450), item('drink', 690), item('beer', 1750)], {
        discounts: [freeGrams('b', 100), { discountId: 'd', scope: 'bill', eligibleLineIds: ['b', 'drink'], benefit: { kind: 'percent', rateBp: 1000, cap: null } }],
      }),
    );
    expect(money.discounts.map((d) => d.amount)).toEqual([450, 258]);
    expect(pick(money, 'discountedValue')).toEqual([1890 - 189, 690 - 69, 1750]);
  });

  it('3.6 caps an amount larger than its eligible lines at their value: face 3000, amount 2440, unused 560, every line 0, collected 0 (Joel 2026-11-08: RM 0.00 is the floor)', () => {
    const lines = [bowl('b', 520, 450), item('dry pot', 300, { parentLineId: 'b' }), item('noodles', 250, { parentLineId: 'b' })];
    const money = priced(bill(lines, { discounts: [freeGrams('b', 100), { discountId: 'd', scope: 'bill', eligibleLineIds: ['b', 'dry pot', 'noodles'], benefit: { kind: 'amount', amount: sen(3000) } }] }));
    expect(money.discounts).toContainEqual({ discountId: 'd', faceValue: 3000, amount: 2440, capped: 'at lines' });
    expect(pick(money, 'discountedValue')).toEqual([0, 0, 0]);
    expect(pick(money, 'tax')).toEqual([0, 0, 0]);
    expect(money.totals).toMatchObject({ netSales: 0, tax: 0, totalSales: 0, rounding: 0, collected: 0 });
    expect(money.version).toBe(2);
  });

  it('caps an amount on food-only lines at the food lines and leaves the drink charged', () => {
    const money = priced(bill([bowl('b', 100, 700), item('drink', 690)], { discounts: [{ discountId: 'd', scope: 'bill', eligibleLineIds: ['b'], benefit: { kind: 'amount', amount: sen(1000) } }] }));
    expect(money.discounts).toEqual([{ discountId: 'd', faceValue: 1000, amount: 700, capped: 'at lines' }]);
    expect(pick(money, 'discountedValue')).toEqual([0, 690]);
  });

  it('refuses a discount with nothing left to take from', () => {
    const lines = [bowl('b', 520, 450), item('noodles', 100)];
    expect(priceBill(bill(lines, { discounts: [{ discountId: 'd', scope: 'bill', eligibleLineIds: [], benefit: { kind: 'amount', amount: sen(100) } }] }))).toEqual({ refused: 'no eligible lines', discountId: 'd' });
    expect(priceBill(bill([item('drink', 690)], { discounts: [{ discountId: 'f', scope: 'line', lineId: 'drink', benefit: { kind: 'free item' } }, { discountId: 'd', scope: 'bill', eligibleLineIds: ['drink'], benefit: { kind: 'percent', rateBp: 1000, cap: null } }] }))).toEqual({
      refused: 'no eligible lines',
      discountId: 'd',
    });
  });

  it('applies line discounts before bill discounts whatever the order given', () => {
    const percent: DiscountInput = { discountId: 'd', scope: 'bill', eligibleLineIds: ['b', 'drink'], benefit: { kind: 'percent', rateBp: 1000, cap: null } };
    const lines = [bowl('b', 520, 450), item('drink', 690)];
    expect(priced(bill(lines, { discounts: [percent, freeGrams('b', 100)] })).totals).toEqual(priced(bill(lines, { discounts: [freeGrams('b', 100), percent] })).totals);
  });
});
