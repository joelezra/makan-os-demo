import { sen } from '@makan/contracts/client';
import { describe, expect, it } from 'vitest';
import { refund, type BillMoney, type RefundMoney, type RefundPick } from '../values.ts';
import { bill, bowl, item, priced, workedLines, ygfLines } from './bill-fixtures.ts';

// fnb-pos docs/spec/money-engine.md, slice 6: a refund replays the bill's stored figures.

function refunded(money: BillMoney, already: readonly RefundMoney[], pick: RefundPick): RefundMoney {
  const result = refund(money, already, pick);
  if ('refused' in result) throw new Error(`refused: ${result.refused}`);
  return result;
}

const worked = priced(
  bill(workedLines, {
    discounts: [{ discountId: 'd', scope: 'bill', eligibleLineIds: ['broth', 'lamb', 'tea', 'beer'], benefit: { kind: 'percent', rateBp: 1000, cap: null } }],
    serviceCharge: { rateBp: 1000, taxBase: 'outside' },
  }),
);
const ygf = priced(bill(ygfLines));
const resto = [item('l1', 725), item('l2', 825), item('l3', 475), item('l4', 725)];

describe('refund', () => {
  it('6.1 refunds the ADR lamb line from its stored figures: 891 + 89 + 54 = 1034, collected falls 6780 to 5746', () => {
    const back = refunded(worked, [], [{ lineId: 'lamb' }]);
    expect(back.lines).toEqual([{ lineId: 'lamb', units: 1, discountedValue: 891, serviceChargeShare: 89, tax: 54, total: 1034 }]);
    expect(back).toMatchObject({ rounding: 0, total: 1034, tenders: { cashback: 0, due: 1034 } });
    expect(worked.totals.collected - back.total).toBe(5746);
  });

  it('6.2 refunds the RestoSuite 0.157 kg bowl at 875 (RestoSuite returned 873), as one line or as the bowl with its soup', () => {
    expect(refunded(priced(bill(resto)), [], [{ lineId: 'l2' }]).total).toBe(875);
    const lines = [132, 157, 69, 132].flatMap((grams, i) => [bowl(`b${String(i)}`, grams, 398), item(`s${String(i)}`, 200, { parentLineId: `b${String(i)}` })]);
    const back = refunded(priced(bill(lines)), [], [{ lineId: 'b1' }]);
    expect(back.lines.map((l) => [l.lineId, l.total])).toEqual([
      ['b1', 663],
      ['s1', 212],
    ]);
    expect(back.total).toBe(875);
  });

  it('a child picked with its parent whole is covered by the parent and refunds once with it, in either order', () => {
    const lines = [132, 157, 69, 132].flatMap((grams, i) => [bowl(`b${String(i)}`, grams, 398), item(`s${String(i)}`, 200, { parentLineId: `b${String(i)}` })]);
    const money = priced(bill(lines));
    const alone = refunded(money, [], [{ lineId: 'b1' }]);
    expect(alone.total).toBe(875);
    expect(refunded(money, [], [{ lineId: 'b1' }, { lineId: 's1' }])).toEqual(alone);
    expect(refunded(money, [], [{ lineId: 's1' }, { lineId: 'b1' }])).toEqual(alone);
    expect(() => refund(money, [], [{ lineId: 'b1' }, { lineId: 's1' }, { lineId: 's1' }])).toThrow(RangeError);
    expect(() => refund(money, [], [{ lineId: 's1' }, { lineId: 's1' }])).toThrow(RangeError);
  });

  it('6.3 refunds a count line unit by unit, first unit first: 732, 731, then 731 with the bill rounding, 732; all three are what was collected', () => {
    const teas = priced(bill([item('tea', 690, {}, 3)]));
    expect(teas.totals).toMatchObject({ tax: 124, totalSales: 2194, rounding: 1, collected: 2195 });
    const first = refunded(teas, [], [{ lineId: 'tea', units: 1 }]);
    const second = refunded(teas, [first], [{ lineId: 'tea', units: 1 }]);
    const third = refunded(teas, [first, second], [{ lineId: 'tea', units: 1 }]);
    expect([first.total, second.total, third.total]).toEqual([732, 731, 732]);
    expect(third.rounding).toBe(1);
    expect(first.total + second.total + third.total).toBe(teas.totals.collected);
  });

  it('6.4 a full refund carries the bill rounding: 5000, of which rounding 1', () => {
    const back = refunded(ygf, [], [{ lineId: 's01' }, { lineId: 'p03' }, { lineId: 'cp01' }]);
    expect(back).toMatchObject({ rounding: 1, total: 5000 });
  });

  it('6.5 the rounding goes back on the refund that completes the bill: 1050, then 3950', () => {
    const first = refunded(ygf, [], [{ lineId: 'p03' }]);
    const rest = refunded(ygf, [first], [{ lineId: 's01' }, { lineId: 'cp01' }]);
    expect([first.total, rest.total, rest.rounding]).toEqual([1050, 3950, 1]);
  });

  it('6.6 refuses a line already refunded', () => {
    const first = refunded(worked, [], [{ lineId: 'lamb' }]);
    expect(refund(worked, [first], [{ lineId: 'lamb' }])).toEqual({ refused: 'already refunded', lineId: 'lamb' });
    const teas = priced(bill([item('tea', 690, {}, 3)]));
    const two = refunded(teas, [], [{ lineId: 'tea', units: 2 }]);
    expect(refund(teas, [two], [{ lineId: 'tea', units: 2 }])).toEqual({ refused: 'already refunded', lineId: 'tea' });
    expect(refunded(teas, [two], [{ lineId: 'tea' }]).lines[0]?.units).toBe(1);
  });

  it('6.7 refuses part of a weighed line, and a line not on the bill', () => {
    expect(refund(ygf, [], [{ lineId: 's01', units: 1 }])).toEqual({ refused: 'part of a weighed line', lineId: 's01' });
    expect(refund(ygf, [], [{ lineId: 'nope' }])).toEqual({ refused: 'unknown line', lineId: 'nope' });
  });

  it('6.8 splits a refund on a part-cashback bill pro rata: 875 is 771 to the card and 104 to cashback, and the last refund settles both exactly', () => {
    const paid = priced(bill(resto, { cashback: sen(347) }));
    const first = refunded(paid, [], [{ lineId: 'l2' }]);
    expect(first.tenders).toEqual({ due: 771, cashback: 104 });
    const rest = refunded(paid, [first], [{ lineId: 'l1' }, { lineId: 'l3' }, { lineId: 'l4' }]);
    expect(rest.tenders).toEqual({ due: 2568 - 771, cashback: 347 - 104 });
  });

  it('refunds a voucher bill at what was paid, never at the menu amount', () => {
    const paid = priced(bill([bowl('b', 230, 450)], { discounts: [{ discountId: 'v1', scope: 'line', lineId: 'b', benefit: { kind: 'free grams', grams: 100 } }] }));
    expect(refunded(paid, [], [{ lineId: 'b' }]).total).toBe(620);
  });

  it("rule 13 refinement for negative rounding, ruled by Joel 2026-11-06: no refund returns more than was collected, and a free line refunded last returns 0", () => {
    const money = priced(
      bill([item('a', 1002), item('b', 500)], {
        tax: { registered: false, display: 'exclusive' },
        discounts: [{ discountId: 'v1', scope: 'line', lineId: 'b', benefit: { kind: 'free item' } }],
      }),
    );
    expect(money.totals).toMatchObject({ rounding: -2, collected: 1000 });
    const first = refunded(money, [], [{ lineId: 'a' }]);
    expect(first).toMatchObject({ total: 1000, rounding: -2 });
    const last = refunded(money, [first], [{ lineId: 'b' }]);
    expect(last).toMatchObject({ total: 0, rounding: 0 });
    expect(first.total + last.total).toBe(money.totals.collected);
  });

  it('splits the running refunded total over the tenders, so no tender gets back a negative amount or more than it paid', () => {
    const money = priced(bill([item('w', 6), item('x', 6), item('y', 6), item('z', 2)], { tax: { registered: false, display: 'exclusive' }, cashback: sen(18) }));
    expect(money.tenders).toMatchObject({ due: 2, cashback: 18 });
    const backs: RefundMoney[] = [];
    for (const lineId of ['w', 'x', 'y', 'z']) backs.push(refunded(money, backs, [{ lineId }]));
    for (const back of backs) {
      expect(back.tenders.due).toBeGreaterThanOrEqual(0);
      expect(back.tenders.cashback).toBeGreaterThanOrEqual(0);
    }
    expect(backs.reduce((a, b) => a + b.tenders.due, 0)).toBe(2);
    expect(backs.reduce((a, b) => a + b.tenders.cashback, 0)).toBe(18);
  });

  it('throws on an empty pick, or a line picked twice: a defect', () => {
    expect(() => refund(ygf, [], [])).toThrow(RangeError);
    expect(() => refund(ygf, [], [{ lineId: 'p03' }, { lineId: 'p03' }])).toThrow(RangeError);
  });
});
