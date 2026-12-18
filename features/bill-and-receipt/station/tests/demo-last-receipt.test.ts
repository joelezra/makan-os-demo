import { describe, expect, it } from 'vitest';
import { lastIssued } from '../demo.tsx';

type Issued = Parameters<typeof lastIssued>[0] extends Iterable<infer R> ? R : never;

const issued = (businessDate: string, counter: number): Issued => {
  const receiptNumber = `A-${businessDate.replaceAll('-', '')}-${String(counter).padStart(4, '0')}`;
  return { billId: receiptNumber, receiptNumber, bill: { receipt: { number: receiptNumber, businessDate, counter } }, printed: true, copies: 0 } as unknown as Issued;
};

describe("the demo panel's last receipt", () => {
  it('is the one issued last by business day and counter, not by the receipt number as text: 10000 comes after 9999', () => {
    expect(lastIssued([issued('2026-12-06', 9_999), issued('2026-12-06', 10_000)])?.receiptNumber).toBe('A-20261206-10000');
    expect(lastIssued([issued('2026-12-07', 1), issued('2026-12-06', 10_000)])?.receiptNumber).toBe('A-20261207-0001');
    expect(lastIssued([])).toBeUndefined();
  });
});
