import { describe, expect, it } from 'vitest';
import type { TenderCodeMap } from '../events.ts';
import { landlordSample, submissionsOf } from '../index.ts';
import { batchIdOf, tenderCodeOf } from '../submission.ts';
import { ACCEPTED_SAMPLE, SAMPLE_HOURS } from './accepted-sample.ts';
import { dayOf, type FabricatedBill, type Payer } from './bills.ts';

/** TRX's tender codes and gross turnover (design 2026-12-03). */
const TRX_CODES: TenderCodeMap = {
  cards: { visa: 'visa', mastercard: 'mastercard', amex: 'amex', diners: 'othersamount', mydebit: 'othersamount', jcb: 'othersamount', unionpay: 'othersamount', unknown: 'othersamount' },
  wallets: [{ walletName: 'TNGWALLET' as never, code: 'tng' }],
  anyOtherWallet: 'othersamount',
  cashback: 'othersamount',
};
const TRX = { tenderCodes: TRX_CODES, grossTurnover: { from: 'net sales', serviceCharge: 'in', rounding: 'out', refunds: 'deduct' } } as const;
const FEED = { machines: { kind: 'outlet', machineId: '50100023' as never }, fromDay: '2026-11-26' } as const;
/** No unattended station: pax stays 0 (the accepted sample predates the pax ruling and sends 0). */
const CASHIER_ONLY = { unattended: new Set<string>() };

describe('tender codes', () => {
  it("map every tender scheme: a card by its scheme, a named wallet by name in capitals, any other wallet, cashback", () => {
    expect(tenderCodeOf({ kind: 'card', scheme: 'visa' }, TRX_CODES)).toBe('visa');
    expect(tenderCodeOf({ kind: 'card', scheme: 'mydebit' }, TRX_CODES)).toBe('othersamount');
    expect(tenderCodeOf({ kind: 'wallet', walletName: 'tngwallet' }, TRX_CODES)).toBe('tng');
    expect(tenderCodeOf({ kind: 'wallet', walletName: 'GRABPAY' }, TRX_CODES)).toBe('othersamount');
    expect(tenderCodeOf({ kind: 'wallet', walletName: null }, TRX_CODES)).toBe('othersamount');
    expect(tenderCodeOf({ kind: 'cashback' }, TRX_CODES)).toBe('othersamount');
  });
});

describe('submissions', () => {
  it("the day's hours by tender code, each hour's columns summing to its gross turnover (TRX: net sales with service charge, before SST, without rounding)", () => {
    const day = dayOf([
      { at: '2026-12-02T12:10:00+08:00', payer: { wallet: 'TNGWALLET' }, netSales: 1_250, tax: 75 },
      { at: '2026-12-02T12:40:00+08:00', payer: { card: 'visa' }, netSales: 2_000, serviceCharge: 200, discounts: 300 },
      { at: '2026-12-02T19:05:00+08:00', payer: { wallet: 'GRABPAY' }, netSales: 999 },
    ]);
    expect(submissionsOf(day, TRX, FEED, CASHIER_ONLY)).toEqual([
      {
        machineId: '50100023',
        businessDay: '2026-12-02',
        batchId: 7,
        grossTurnover: 4_449,
        billCount: 3,
        hours: [
          { hour: 12, receipts: 2, grossTurnover: 3_450, tax: 75, discount: 300, serviceCharge: 200, pax: 0, tenders: { tng: 1_250, visa: 2_200 } },
          { hour: 19, receipts: 1, grossTurnover: 999, tax: 0, discount: 0, serviceCharge: 0, pax: 0, tenders: { othersamount: 999 } },
        ],
      },
    ]);
  });

  it("each station's sales under its own machine id, a station given none under the default, and the ids sum to the outlet's day", () => {
    const bills: FabricatedBill[] = [
      { at: '2026-12-02T12:10:00+08:00', payer: { card: 'visa' }, netSales: 1_000, station: 'u1' },
      { at: '2026-12-02T12:20:00+08:00', payer: { card: 'amex' }, netSales: 2_000, station: 'u2' },
      { at: '2026-12-02T13:20:00+08:00', payer: { card: 'mastercard' }, netSales: 4_000, station: 'u3' },
    ];
    const day = dayOf(bills);
    const machines = { kind: 'per station' as const, stations: [{ stationId: 'u1' as never, machineId: '50100031' as never }, { stationId: 'u2' as never, machineId: '50100032' as never }], defaultMachineId: '50100031' as never };
    const perStation = submissionsOf(day, TRX, { fromDay: '2026-12-01', machines }, CASHIER_ONLY);
    expect(perStation.map((submission) => [submission.machineId, submission.grossTurnover, submission.billCount])).toEqual([['50100031', 5_000, 2], ['50100032', 2_000, 1]]);
    const outlet = submissionsOf(day, TRX, { fromDay: '2026-12-01', machines: { kind: 'outlet', machineId: '50100023' as never } }, CASHIER_ONLY);
    expect(outlet[0]?.grossTurnover).toBe(7_000);
    expect(perStation.reduce((sum, submission) => sum + submission.grossTurnover, 0)).toBe(outlet[0]?.grossTurnover);
  });

  it('counts pax 1 per bill at an unattended station, and 0 (not captured) elsewhere', () => {
    const day = dayOf([
      { at: '2026-12-02T12:10:00+08:00', payer: { card: 'visa' }, netSales: 1_000, station: 'u1' },
      { at: '2026-12-02T12:20:00+08:00', payer: { card: 'visa' }, netSales: 1_000, station: 'u1' },
      { at: '2026-12-02T12:30:00+08:00', payer: { card: 'visa' }, netSales: 1_000, station: 'front' },
    ]);
    const [submission] = submissionsOf(day, TRX, FEED, { unattended: new Set(['u1']) });
    expect(submission?.hours).toMatchObject([{ hour: 12, receipts: 3, pax: 2 }]);
  });

  it('numbers the batch by business day from the feed\'s first day, which is 1', () => {
    expect(batchIdOf('2026-12-02', '2026-12-02')).toBe(1);
    expect(batchIdOf('2026-11-26', '2026-12-02')).toBe(7);
    expect(batchIdOf('2026-02-27', '2026-03-01')).toBe(3);
  });
});

describe('a landlord sample from the log', () => {
  /**
   * Bills that fold to the accepted sample's figures: in each hour, one bill per
   * tender column with sales, the largest split until the hour holds its
   * receipts, its discounts on the first. The sample's cash column, which no
   * kiosk tender reaches, is carried by cashback mapped to `cash` here.
   */
  function sampleBills(): FabricatedBill[] {
    const payers: Readonly<Record<string, Payer>> = { cash: 'cashback', tng: { wallet: 'TNGWALLET' }, visa: { card: 'visa' }, mastercard: { card: 'mastercard' }, amex: { card: 'amex' }, othersamount: { wallet: 'GRABPAY' } };
    return SAMPLE_HOURS.flatMap(([hour, receipts, discount, cash, tng, visa, mastercard, amex, othersamount]) => {
      const parts = Object.entries({ cash, tng, visa, mastercard, amex, othersamount }).filter(([, amount]) => amount > 0).map(([code, amount]) => ({ code, amount }));
      while (parts.length < receipts) {
        parts.sort((a, b) => b.amount - a.amount);
        const [largest] = parts.splice(0, 1);
        if (largest === undefined) break;
        const half = Math.floor(largest.amount / 2);
        parts.push({ code: largest.code, amount: half }, { code: largest.code, amount: largest.amount - half });
      }
      return parts.map((part, index) => ({ at: `2026-12-02T${String(hour).padStart(2, '0')}:${String(index % 60).padStart(2, '0')}:00+08:00`, payer: payers[part.code] ?? 'cashback', netSales: part.amount, ...(index === 0 && { discounts: discount }) }));
    });
  }

  it('renders the bytes TRX staging accepted, from bills, never sending them', () => {
    const day = dayOf(sampleBills());
    const samples = landlordSample(day, { ...TRX, tenderCodes: { ...TRX_CODES, cashback: 'cash' } }, { machines: FEED.machines, fromDay: '2026-12-02' }, CASHIER_ONLY, false);
    expect(samples).toHaveLength(1);
    expect(samples[0]).toMatchObject({ machineId: '50100023', rows: 24, blocked: [] });
    expect(samples[0]?.body).toBe(ACCEPTED_SAMPLE);
  });
});
