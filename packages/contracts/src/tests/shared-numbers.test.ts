import { describe, expect, it } from 'vitest';
import { ReceiptNumber, TokenNumber } from '../index.ts';

describe('the receipt and token numbers every lane reads a bill by', () => {
  it('takes a receipt number as the kiosk prints it, series and all, and refuses the bare counter, a short date or lower case', () => {
    expect(ReceiptNumber.safeParse('A-20261118-0001').success).toBe(true);
    expect(ReceiptNumber.safeParse('A2-20261118-000123').success).toBe(true);
    expect(ReceiptNumber.safeParse('1').success).toBe(false);
    expect(ReceiptNumber.safeParse('A-2026118-0001').success).toBe(false);
    expect(ReceiptNumber.safeParse('a-20261118-0001').success).toBe(false);
  });

  it('takes a buzzer or clip number from 1 to 999, whole', () => {
    expect([1, 999].map((n) => TokenNumber.safeParse(n).success)).toEqual([true, true]);
    expect([0, 1000, 1.5].map((n) => TokenNumber.safeParse(n).success)).toEqual([false, false, false]);
  });
});
