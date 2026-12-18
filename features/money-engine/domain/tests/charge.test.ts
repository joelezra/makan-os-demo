import { describe, expect, it } from 'vitest';
import { priceBill, type BillInput, type DiscountInput } from '../values.ts';
import { bill, item, pick, priced, workedLines } from './bill-fixtures.ts';

// fnb-pos docs/spec/money-engine.md, slice 4: service charge and inclusive display.

const tenPercentOff: DiscountInput = { discountId: 'd', scope: 'bill', eligibleLineIds: ['broth', 'lamb', 'tea', 'beer'], benefit: { kind: 'percent', rateBp: 1000, cap: null } };
const worked = (taxBase: 'outside' | 'inside'): BillInput => bill(workedLines, { discounts: [tenPercentOff], serviceCharge: { rateBp: 1000, taxBase } });

describe('service charge', () => {
  it('4.1 prices the ADR worked bill end to end with the charge outside the tax base: collected 6780', () => {
    const money = priced(worked('outside'));
    expect(money.serviceCharge).toBe(582);
    expect(pick(money, 'serviceChargeShare')).toEqual([273, 89, 62, 158]);
    expect(pick(money, 'taxableAmount')).toEqual([2732, 891, 621, 1575]);
    expect(money.taxClasses).toEqual([
      { taxClass: 'service tax 6', rateBp: 600, taxableBase: 4244, tax: 255 },
      { taxClass: 'service tax 8', rateBp: 800, taxableBase: 1575, tax: 126 },
    ]);
    expect(pick(money, 'tax')).toEqual([164, 54, 37, 126]);
    expect(money.totals).toEqual({ menuAmount: 6466, discounts: 647, netSales: 5819, serviceCharge: 582, tax: 381, totalSales: 6782, rounding: -2, collected: 6780 });
  });

  it('4.2 puts the charge inside the tax base when the entity says so: tax 419, total sales 6820, 38 sen more', () => {
    const money = priced(worked('inside'));
    expect(money.taxClasses.map((c) => [c.taxableBase, c.tax])).toEqual([
      [4668, 280],
      [1733, 139],
    ]);
    expect(pick(money, 'taxableAmount')).toEqual([3005, 980, 683, 1733]);
    expect(money.totals).toMatchObject({ tax: 419, totalSales: 6820, rounding: 0, collected: 6820 });
  });

  it('charges only the lines it applies to', () => {
    const money = priced(bill([item('food', 1000), item('merch', 2000, { serviceCharge: false })], { serviceCharge: { rateBp: 1000, taxBase: 'outside' } }));
    expect(money.serviceCharge).toBe(100);
    expect(pick(money, 'serviceChargeShare')).toEqual([100, 0]);
  });

  it('charges nothing when no charged line has value left', () => {
    const money = priced(bill([item('merch', 2000, { serviceCharge: false })], { serviceCharge: { rateBp: 1000, taxBase: 'outside' } }));
    expect(money.serviceCharge).toBe(0);
  });
});

describe('inclusive display', () => {
  const inclusive = (over: Partial<BillInput> = {}) => bill([item('a', 3218), item('b', 1049), item('c', 731)], { tax: { registered: true, display: 'inclusive' }, ...over });

  it('4.3 takes the tax out of the inclusive subtotal: 4998 holds tax 283, net 4715, line taxes 182, 60, 41', () => {
    const money = priced(inclusive());
    expect(money.taxClasses).toEqual([{ taxClass: 'service tax 6', rateBp: 600, taxableBase: 4715, tax: 283 }]);
    expect(pick(money, 'tax')).toEqual([182, 60, 41]);
    expect(pick(money, 'taxableAmount')).toEqual([3036, 989, 690]);
    expect(money.totals).toEqual({ menuAmount: 4998, discounts: 0, netSales: 4715, serviceCharge: 0, tax: 283, totalSales: 4998, rounding: 2, collected: 5000 });
  });

  it('4.4 refuses inclusive display with a service charge until it is ruled', () => {
    expect(priceBill(inclusive({ serviceCharge: { rateBp: 1000, taxBase: 'outside' } }))).toEqual({ refused: 'inclusive display with a service charge' });
  });

  it('an inclusive entity that is not registered takes no tax out', () => {
    const money = priced(inclusive({ tax: { registered: false, display: 'inclusive' } }));
    expect(money.totals).toMatchObject({ netSales: 4998, tax: 0, totalSales: 4998 });
  });
});
