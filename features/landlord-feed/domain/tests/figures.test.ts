import { describe, expect, it } from 'vitest';
import { projectionContract } from '@makan/contracts/testing';
import { splitAcrossTenders } from '../figures.ts';
import { landlordDays } from '../index.ts';
import { grossTurnoverOf } from '../turnover.ts';
import { dayOf, storedBills } from './bills.ts';

describe('splitAcrossTenders', () => {
  it("gives an equal remainder to the earlier tender, as the money engine's allocate does", () => {
    expect(splitAcrossTenders(15, [2, 6, 4, 12])).toEqual([1, 4, 3, 7]);
  });

  it('splits a negative total by its size and keeps the sign', () => {
    expect(splitAcrossTenders(-2, [500, 4500])).toEqual([0, -2]);
    expect(splitAcrossTenders(-2, [500, 1500])).toEqual([-1, -1]);
    expect(splitAcrossTenders(-3, [1, 1])).toEqual([-2, -1]);
  });

  it('gives everything to the first tender when no tender paid anything', () => {
    expect(splitAcrossTenders(5, [0, 0])).toEqual([5, 0]);
    expect(splitAcrossTenders(-2, [0, 0])).toEqual([-2, 0]);
  });

  it('refuses a split across no tender, so a total never vanishes', () => {
    expect(() => splitAcrossTenders(5, [])).toThrow(/nothing to split across/);
  });

  it('refuses a total that is not a whole number of sen, even when no tender paid anything', () => {
    expect(() => splitAcrossTenders(7.5, [0, 0])).toThrow(/not a whole number of sen/);
    expect(() => splitAcrossTenders(Number.NaN, [0, 0])).toThrow(/not a whole number of sen/);
  });
});

describe('grossTurnoverOf', () => {
  const parts = { netSales: 10_000, tax: 600, serviceCharge: 1_000, rounding: -2 };
  it('reads the rung for tax, the switches for service charge and rounding', () => {
    expect(grossTurnoverOf(parts, { from: 'net sales', serviceCharge: 'in', rounding: 'out', refunds: 'deduct' })).toBe(11_000);
    expect(grossTurnoverOf(parts, { from: 'net sales', serviceCharge: 'out', rounding: 'out', refunds: 'deduct' })).toBe(10_000);
    expect(grossTurnoverOf(parts, { from: 'total sales', serviceCharge: 'in', rounding: 'out', refunds: 'deduct' })).toBe(11_600);
    expect(grossTurnoverOf(parts, { from: 'collected', serviceCharge: 'in', rounding: 'in', refunds: 'keep' })).toBe(11_598);
  });
});

describe('the landlord days fold', () => {
  it('puts each bill in its station and clock hour, by the scheme the rail named', () => {
    const day = dayOf([
      { at: '2026-12-02T12:10:00+08:00', payer: { wallet: 'TNGWALLET' }, netSales: 1_250 },
      { at: '2026-12-02T12:40:00+08:00', payer: { card: 'visa' }, netSales: 2_000 },
      { at: '2026-12-02T19:05:00+08:00', payer: { wallet: 'GRABPAY' }, netSales: 999 },
    ]);
    expect(day).toMatchObject({ businessDay: '2026-12-02', awaiting: [] });
    const [kiosk] = day.stations;
    expect(kiosk?.hours.map((hour) => [hour.hour, hour.bills])).toEqual([[12, 2], [19, 1]]);
    expect(kiosk?.hours[0]?.tenders.map((tender) => [tender.scheme, tender.netSales])).toEqual([
      [{ kind: 'card', scheme: 'visa' }, 2_000],
      [{ kind: 'wallet', walletName: 'TNGWALLET' }, 1_250],
    ]);
    // 9.99 is collected as 10.00: the rounding is kept apart from net sales.
    expect(kiosk?.hours[1]?.tenders).toEqual([{ scheme: { kind: 'wallet', walletName: 'GRABPAY' }, amount: 1_000, netSales: 999, tax: 0, serviceCharge: 0, rounding: 1 }]);
  });

  it('splits a bill paid partly by cashback across both tenders, each figure summing to the bill', () => {
    const day = dayOf([{ at: '2026-12-02T13:00:00+08:00', payer: { card: 'mastercard' }, netSales: 4_717, tax: 283, serviceCharge: 472, cashback: 1_000 }]);
    const [hour] = day.stations[0]?.hours ?? [];
    expect(hour).toMatchObject({ bills: 1, tax: 283, serviceCharge: 472 });
    const tenders = hour?.tenders ?? [];
    expect(tenders.map((tender) => tender.scheme.kind)).toEqual(['card', 'cashback']);
    expect(tenders.map((tender) => tender.amount)).toEqual([4_470, 1_000]);
    for (const figure of ['netSales', 'tax', 'serviceCharge', 'rounding'] as const) expect(tenders.reduce((sum, tender) => sum + tender[figure], 0)).toBe({ netSales: 4_717, tax: 283, serviceCharge: 472, rounding: -2 }[figure]);
  });

  it("splits a tie between cashback and the card by the money engine's rule: the earlier tender, cashback, takes the sen", () => {
    // RM 4.00 paid RM 1.00 by cashback and RM 3.00 by card: net sales 3.98 and tax 0.02 each leave one sen on an equal remainder.
    const day = dayOf([{ at: '2026-12-02T13:00:00+08:00', payer: { card: 'visa' }, netSales: 398, tax: 2, cashback: 100 }]);
    const tenders = day.stations[0]?.hours[0]?.tenders ?? [];
    expect(tenders.map((tender) => [tender.scheme.kind, tender.amount, tender.netSales, tender.tax])).toEqual([
      ['card', 300, 298, 1],
      ['cashback', 100, 100, 1],
    ]);
  });

  it('leaves a bill of RM 0.00 out: it is no receipt for a landlord', () => {
    const day = dayOf([
      { at: '2026-12-02T12:00:00+08:00', payer: { card: 'visa' }, netSales: 1_000 },
      { at: '2026-12-02T12:30:00+08:00', payer: 'cashback', netSales: 0 },
    ]);
    expect(day.stations[0]?.hours[0]?.bills).toBe(1);
  });

  it('keeps the clock hour of the event time in the business day it belongs to, past midnight too', () => {
    const day = dayOf([{ at: '2026-12-03T02:30:00+08:00', payer: { card: 'amex' }, netSales: 1_000, businessDay: { date: '2026-12-02', reportingHour: 4 } }]);
    expect(day).toMatchObject({ businessDay: '2026-12-02', stations: [{ stationId: 'u1', hours: [{ hour: 2, bills: 1 }] }] });
  });

  it('rebuilds from the log to what it folded commit by commit', () => {
    const stream = storedBills([
      { at: '2026-12-02T10:05:00+08:00', payer: { card: 'unknown' }, netSales: 1_234, station: 'u2' },
      { at: '2026-12-02T10:15:00+08:00', payer: { wallet: 'TNGWALLET' }, netSales: 2_345, cashback: 500 },
      { at: '2026-12-02T23:59:00+08:00', payer: 'cashback', netSales: 800 },
    ]);
    projectionContract(landlordDays, stream);
  });
});
