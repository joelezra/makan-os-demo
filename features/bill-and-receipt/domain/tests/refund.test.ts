import { describe, expect, it } from 'vitest';
import { replayRefund, type RefundableBill, type RefundableLine } from '../refund.values.ts';

const bowl: RefundableLine = { lineId: 'bowl', kind: 'weighed', quantity: 486, value: 3402, refundedQuantity: 0, refundedAmount: 0 };
const teas: RefundableLine = { lineId: 'teas', kind: 'count', quantity: 3, value: 1000, refundedQuantity: 0, refundedAmount: 0 };
const bill = (collected: number, lines: readonly RefundableLine[], refunded = 0): RefundableBill => ({ collected, refunded, lines });

describe('replayRefund', () => {
  it('refunds a weighed bowl whole at its figure on the bill, and refuses part of its weight', () => {
    expect(replayRefund(bill(4400, [bowl, teas]), [{ lineId: 'bowl', quantity: 486 }])).toEqual({ fault: null, lines: [{ lineId: 'bowl', quantity: 486, amount: 3402 }], amount: 3402 });
    expect(replayRefund(bill(4400, [bowl, teas]), [{ lineId: 'bowl', quantity: 200 }])).toEqual({ fault: 'part of a weighed bowl', lineId: 'bowl' });
    expect(replayRefund(bill(4400, [bowl, teas]), [{ lineId: 'bowl', quantity: 487 }])).toEqual({ fault: 'part of a weighed bowl', lineId: 'bowl' });
  });

  it('refunds a count by its share rounded down, and the last of a line takes what is left of it', () => {
    const first = replayRefund(bill(4400, [bowl, teas]), [{ lineId: 'teas', quantity: 1 }]);
    expect(first).toEqual({ fault: null, lines: [{ lineId: 'teas', quantity: 1, amount: 333 }], amount: 333 });
    const after = bill(4400, [bowl, { ...teas, refundedQuantity: 1, refundedAmount: 333 }], 333);
    expect(replayRefund(after, [{ lineId: 'teas', quantity: 2 }])).toEqual({ fault: null, lines: [{ lineId: 'teas', quantity: 2, amount: 667 }], amount: 667 });
    expect(replayRefund(after, [{ lineId: 'teas', quantity: 3 }])).toEqual({ fault: 'more than the line holds', lineId: 'teas' });
  });

  it("pays back all that is left of what the bill collected on its last line, its rounding included, and never more", () => {
    const roundedUp = replayRefund(bill(4404, [bowl, { ...teas, refundedQuantity: 3, refundedAmount: 1000 }], 1000), [{ lineId: 'bowl', quantity: 486 }]);
    expect(roundedUp).toMatchObject({ fault: null, amount: 3404 });
    const roundedDown = replayRefund(bill(4400, [bowl, { ...teas, refundedQuantity: 3, refundedAmount: 1000 }], 1000), [{ lineId: 'bowl', quantity: 486 }]);
    expect(roundedDown).toMatchObject({ fault: null, amount: 3400 });
    const free: RefundableLine = { lineId: 'free', kind: 'count', quantity: 1, value: 0, refundedQuantity: 0, refundedAmount: 0 };
    expect(replayRefund(bill(3400, [bowl, free]), [{ lineId: 'bowl', quantity: 486 }])).toMatchObject({ fault: null, amount: 3400 });
  });

  it('refuses a line the bill does not hold, one named twice, and one already refunded', () => {
    expect(replayRefund(bill(4400, [bowl, teas]), [{ lineId: 'soup', quantity: 1 }])).toEqual({ fault: 'unknown line', lineId: 'soup' });
    expect(replayRefund(bill(4400, [bowl, teas]), [{ lineId: 'teas', quantity: 1 }, { lineId: 'teas', quantity: 1 }])).toEqual({ fault: 'line named twice', lineId: 'teas' });
    expect(replayRefund(bill(4400, [{ ...bowl, refundedQuantity: 486, refundedAmount: 3402 }, teas], 3402), [{ lineId: 'bowl', quantity: 486 }])).toEqual({ fault: 'line already refunded', lineId: 'bowl' });
  });
});
