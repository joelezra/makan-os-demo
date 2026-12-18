import { describe, expect, expectTypeOf, it } from 'vitest';
import type { MenuItemId } from '@makan/contracts';
import { BillIssued } from '../tender-events.ts';

const id = (n: number) => `0192a1b2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

const stored = {
  billId: id(1),
  draftId: id(2),
  receipt: { number: 'A-20261118-0001', stationId: 'u1', businessDate: '2026-11-18', counter: 1 },
  service: { buzzer: 12, clips: [31], dining: 'dine in' },
  lines: [
    { lineId: id(3), itemId: id(4), name: 'Signature mala', quantity: { kind: 'weighed', netGrams: 486, senPer100g: 700 }, menuAmount: 3402, discountedValue: 3220, taxRateBp: 0, tax: 0 },
    { lineId: id(5), itemId: id(6), name: 'Iced lemon tea', quantity: { kind: 'count', count: 1, unitPrice: 350 }, menuAmount: 350, discountedValue: 332, taxRateBp: 0, tax: 0 },
  ],
  discounts: [],
  totals: { menuAmount: 3752, discounts: 200, netSales: 3552, tax: 0, totalSales: 3552, rounding: -2, collected: 3550 },
  tenders: { cashback: null, rail: { attemptId: id(7), paidBy: 'card', amount: 3550 } },
  steps: { startedAt: '2026-11-18T12:00:00+08:00', paymentStartedAt: '2026-11-18T12:05:00+08:00', paymentConfirmedAt: '2026-11-18T12:05:10+08:00' },
};

describe("a bill line's item", () => {
  it('a bill issued as stored before its lines named a menu item still parses, each line keeping the same item id, now a menu item id', () => {
    const bill = BillIssued.payload.parse(stored);
    expect(bill.lines.map((line) => line.itemId)).toEqual([id(4), id(6)]);
    expectTypeOf(bill.lines[0]?.itemId).toEqualTypeOf<MenuItemId | undefined>();
  });

  it('a line whose item is no id is still refused', () => {
    expect(BillIssued.payload.safeParse({ ...stored, lines: [{ ...stored.lines[0], itemId: 'mala' }] }).success).toBe(false);
  });
});
