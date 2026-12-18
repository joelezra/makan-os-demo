import { describe, expect, it } from 'vitest';
import { amountOf, gapOf, render, type TangentDay, type TangentHour } from '../formats/tangent-saleshourly-2.6.ts';
import { ACCEPTED_SAMPLE, SAMPLE_HOURS } from './accepted-sample.ts';

const sampleHours: readonly TangentHour[] = SAMPLE_HOURS.map(([hour, receipts, discount, cash, tng, visa, mastercard, amex, othersamount]) => ({
  hour,
  receipts,
  grossTurnover: cash + tng + visa + mastercard + amex + othersamount,
  tax: 0,
  discount,
  serviceCharge: 0,
  pax: 0,
  tenders: { cash, tng, visa, mastercard, amex, othersamount },
}));

const sampleDay: TangentDay = { businessDay: '2026-12-02', batchId: 1, grossTurnover: sampleHours.reduce((sum, hour) => sum + hour.grossTurnover, 0), hours: sampleHours };
const MACHINE = '50100023';

describe('tangent-saleshourly-2.6', () => {
  it('renders the sample TRX staging accepted, byte for byte', () => {
    const rendered = render({ machineId: MACHINE, taxRegistered: false, days: [sampleDay] });
    expect(rendered).toMatchObject({ format: 'tangent-saleshourly-2.6', contentType: 'application/json', rows: 24, days: ['2026-12-02'], blocked: [] });
    expect(rendered.body).toBe(ACCEPTED_SAMPLE);
    expect(sampleDay.grossTurnover).toBe(598_107);
  });

  it('carries every day of the window whole, 24 rows each, in the order given', () => {
    const days = ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'].map((businessDay, index) => ({ ...sampleDay, businessDay, batchId: index + 1 }));
    const rendered = render({ machineId: MACHINE, taxRegistered: false, days });
    expect(rendered.rows).toBe(168);
    expect(rendered.days).toEqual(days.map((day) => day.businessDay));
    expect(rendered.body?.match(/"hour":"00"/g)).toHaveLength(7);
    expect(rendered.body).toContain('"batchid":"7","date":"20261202","hour":"23"');
  });

  it('writes every amount with two decimals, a negative with its sign, SST registration as Y or N', () => {
    expect([0, 5, 50, 13_706, -5, -1_234].map(amountOf)).toEqual(['0.00', '0.05', '0.50', '137.06', '-0.05', '-12.34']);
    const one = render({ machineId: MACHINE, taxRegistered: true, days: [{ businessDay: '2026-12-02', batchId: 3, grossTurnover: 1000, hours: [{ hour: 9, receipts: 1, grossTurnover: 1000, tax: 60, discount: 0, serviceCharge: 0, pax: 0, tenders: { visa: 1000 } }] }] });
    expect(one.body).toContain('{"sale":{"machineid":"50100023","batchid":"3","date":"20261202","hour":"09","receiptcount":"1","gto":"10.00","gst":"0.60","discount":"0.00","servicecharge":"0.00","noofpax":"0","cash":"0.00","tng":"0.00","visa":"10.00","mastercard":"0.00","amex":"0.00","voucher":"0.00","othersamount":"0.00","gstregistered":"Y"}}');
  });

  describe('the checks Tangent does not make: a day that fails is held with its gap, never sent', () => {
    const hour = (changes: Partial<TangentHour>): TangentHour => ({ hour: 12, receipts: 1, grossTurnover: 1000, tax: 0, discount: 0, serviceCharge: 0, pax: 0, tenders: { visa: 1000 }, ...changes });
    const day = (hours: readonly TangentHour[], changes: Partial<TangentDay> = {}): TangentDay => ({ businessDay: '2026-12-02', batchId: 1, grossTurnover: hours.reduce((sum, h) => sum + h.grossTurnover, 0), hours, ...changes });

    it('a negative gross turnover', () => {
      expect(gapOf(day([hour({ grossTurnover: -500, tenders: { visa: -500 } })]), MACHINE)).toBe('negative gross turnover');
    });

    it('tender columns that do not sum to the hour, or hours that do not sum to the day', () => {
      expect(gapOf(day([hour({ tenders: { visa: 600, tng: 300 } })]), MACHINE)).toBe('tenders do not sum');
      expect(gapOf(day([hour({})], { grossTurnover: 999 }), MACHINE)).toBe('tenders do not sum');
    });

    it('what Tangent would misread: a machine id not of 8 digits, a batch id below 1, an hour twice or past 23, a fraction of a sen', () => {
      expect(gapOf(day([hour({})]), 'TRX-1')).toBe('not in format');
      expect(gapOf(day([hour({})], { batchId: 0 }), MACHINE)).toBe('not in format');
      expect(gapOf(day([hour({}), hour({})]), MACHINE)).toBe('not in format');
      expect(gapOf(day([hour({ hour: 24 })]), MACHINE)).toBe('not in format');
      expect(gapOf(day([hour({ grossTurnover: 10.5, tenders: { visa: 10.5 } })]), MACHINE)).toBe('not in format');
      expect(gapOf(day([hour({})], { businessDay: '20261202' }), MACHINE)).toBe('not in format');
    });

    it('a blocked day stays out of the body; the others go', () => {
      const good = day([hour({})], { businessDay: '2026-12-01' });
      const bad = day([hour({ tenders: { visa: 1 } })]);
      const rendered = render({ machineId: MACHINE, taxRegistered: false, days: [good, bad] });
      expect(rendered.blocked).toEqual([{ businessDay: '2026-12-02', gap: 'tenders do not sum' }]);
      expect(rendered.days).toEqual(['2026-12-01']);
      expect(rendered.rows).toBe(24);
      expect(render({ machineId: MACHINE, taxRegistered: false, days: [bad] })).toMatchObject({ body: null, rows: 0 });
    });

    it("over Tangent's 128 KB, every day is held over size", () => {
      const month = Array.from({ length: 20 }, (_, index) => ({ ...sampleDay, businessDay: `2026-11-${String(index + 1).padStart(2, '0')}`, batchId: index + 1 }));
      const rendered = render({ machineId: MACHINE, taxRegistered: false, days: month });
      expect(rendered.body).toBeNull();
      expect(rendered.blocked).toHaveLength(20);
      expect(new Set(rendered.blocked.map((held) => held.gap))).toEqual(new Set(['over size']));
    });
  });
});
