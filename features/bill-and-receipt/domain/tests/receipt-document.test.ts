import { describe, expect, it } from 'vitest';
import { TaxIdentitySnapshot } from '@makan/contracts';
import { BillIssued } from '../tender-events.ts';
import { Payer } from '../tender-commands.ts';
import { receiptDocument, ringgit } from '../receipt-document.ts';
import { printReceipt } from '../receipt-effect.ts';

const id = (n: number) => `0192a1b2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

/** Bill A of the recipes: 486 g of Signature mala (RM34.02) and an iced lemon tea (RM3.50), RM2.00 off, rounded down 2 sen, paid by card. */
const bill = BillIssued.payload.parse({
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
});
const visa = Payer.parse({ kind: 'card', scheme: 'visa', schemeName: 'VISA', last4: '4242' });
const snapshot = TaxIdentitySnapshot.parse({
  legalEntityId: id(10),
  legalEntityName: 'KM Test Sdn. Bhd.',
  ssmNumber: '202601000131',
  oldSsmNumber: '1478761-A',
  tin: 'C1000000310',
  sstRegistration: null,
  brandId: id(11),
  outletId: id(12),
});
const print = { bill, snapshot, payer: visa, copy: false, possibleDuplicate: false, trading: 'live' } as const;

describe('the receipt document', () => {
  it('prints the buzzer big on top, who issued the bill, the receipt number, each line, the discount, the totals with tax, and the card by its type and last 4', () => {
    expect(receiptDocument(print)).toEqual({
      kind: 'receipt',
      trading: 'live',
      lines: [
        { kind: 'text', text: 'Buzzer 12', size: 'huge' },
        { kind: 'text', text: 'KM Test Sdn. Bhd.', size: 'normal' },
        { kind: 'pair', left: 'SSM No.', right: '202601000131 (1478761-A)' },
        { kind: 'pair', left: 'TIN', right: 'C1000000310' },
        { kind: 'pair', left: 'Receipt no.', right: 'A-20261118-0001' },
        { kind: 'pair', left: 'Date', right: '2026-11-18' },
        { kind: 'text', text: 'Dine in', size: 'normal' },
        { kind: 'rule' },
        { kind: 'pair', left: 'Signature mala', right: 'RM34.02' },
        { kind: 'text', text: '486 g at RM3.50/50g', size: 'normal' },
        { kind: 'pair', left: 'Iced lemon tea x1', right: 'RM3.50' },
        { kind: 'rule' },
        { kind: 'pair', left: 'Subtotal', right: 'RM37.52' },
        { kind: 'pair', left: 'Discount', right: '-RM2.00' },
        { kind: 'pair', left: 'Tax', right: 'RM0.00' },
        { kind: 'pair', left: 'Rounding', right: '-RM0.02' },
        { kind: 'pair', left: 'Total', right: 'RM35.50' },
        { kind: 'rule' },
        { kind: 'pair', left: 'VISA **** 4242', right: 'RM35.50' },
      ],
    });
  });

  it('carries two numbers only: the buzzer big as the first line, the receipt number labelled "Receipt no." under it, and no order, invoice or clip number', () => {
    for (const each of [print, { ...print, copy: true }, { ...print, possibleDuplicate: true }]) {
      const lines = receiptDocument(each).lines;
      expect(lines[0]).toEqual({ kind: 'text', text: 'Buzzer 12', size: 'huge' });
      expect(lines).toContainEqual({ kind: 'pair', left: 'Receipt no.', right: 'A-20261118-0001' });
      const words = lines.flatMap((line) => (line.kind === 'text' ? [line.text] : line.kind === 'pair' ? [line.left, line.right] : []));
      expect(words.filter((word) => /order|invoice|clip/i.test(word))).toEqual([]);
      expect(words.filter((word) => /\b31\b/.test(word))).toEqual([]);
      expect(words).not.toContain('Receipt');
    }
  });

  it('a copy is the first print with one COPY line under the buzzer: the same receipt number and figures', () => {
    const first = receiptDocument(print).lines;
    const copy = receiptDocument({ ...print, copy: true }).lines;
    expect(copy[1]).toEqual({ kind: 'text', text: 'COPY', size: 'large' });
    expect(copy.filter((_, index) => index !== 1)).toEqual(first);
  });

  it('a print retried after the station stopped mid-print says POSSIBLE DUPLICATE', () => {
    expect(receiptDocument({ ...print, possibleDuplicate: true }).lines).toContainEqual({ kind: 'text', text: 'POSSIBLE DUPLICATE', size: 'large' });
    expect(receiptDocument(print).lines).not.toContainEqual(expect.objectContaining({ text: 'POSSIBLE DUPLICATE' }));
  });

  it('holds no card digit but the last 4', () => {
    const printed = JSON.stringify(receiptDocument(print));
    expect(printed.match(/\d{4,}/g)).toEqual(['202601000131', '1478761', '1000000310', '20261118', '0001', '2026', '4242']);
  });

  it("prints the SST number only when the bill's copy holds one, and the SSM number alone when it holds no older form", () => {
    const issuer = (held: Partial<TaxIdentitySnapshot>) => receiptDocument({ ...print, snapshot: { ...snapshot, ...held } }).lines.slice(1, 5);
    expect(issuer({ sstRegistration: 'W10-2611-32000031' })).toEqual([
      { kind: 'text', text: 'KM Test Sdn. Bhd.', size: 'normal' },
      { kind: 'pair', left: 'SSM No.', right: '202601000131 (1478761-A)' },
      { kind: 'pair', left: 'TIN', right: 'C1000000310' },
      { kind: 'pair', left: 'SST No.', right: 'W10-2611-32000031' },
    ]);
    expect(issuer({ oldSsmNumber: null })).toContainEqual({ kind: 'pair', left: 'SSM No.', right: '202601000131' });
    expect(issuer({})).not.toContainEqual(expect.objectContaining({ left: 'SST No.' }));
  });

  it('a bill no rail paid prints its cashback and no card', () => {
    const cashbackOnly = BillIssued.payload.parse({ ...bill, tenders: { cashback: { amount: 3550, holdId: id(8) }, rail: null } });
    expect(receiptDocument({ ...print, bill: cashbackOnly, payer: null }).lines.at(-1)).toEqual({ kind: 'pair', left: 'Cashback', right: 'RM35.50' });
  });

  it("states a weighed line's tariff per 50 g under it, rounded half up where the menu's per 100 g is odd; a count line has none", () => {
    const at = (senPer100g: number) => {
      const odd = BillIssued.payload.parse({ ...bill, lines: [{ ...bill.lines[0], quantity: { kind: 'weighed', netGrams: 486, senPer100g } }] });
      return receiptDocument({ ...print, bill: odd }).lines.filter((line) => line.kind === 'text' && line.text.includes('/50g'));
    };
    expect(at(385)).toEqual([{ kind: 'text', text: '486 g at RM1.93/50g', size: 'normal' }]);
    expect(at(701)).toEqual([{ kind: 'text', text: '486 g at RM3.51/50g', size: 'normal' }]);
    expect(at(700)).toEqual([{ kind: 'text', text: '486 g at RM3.50/50g', size: 'normal' }]);
    expect(receiptDocument(print).lines).toContainEqual({ kind: 'pair', left: 'Iced lemon tea x1', right: 'RM3.50' });
  });

  it('money is sen in ringgit, by integer math', () => {
    expect([0, 5, 50, 350, 123_456, -2, -200].map(ringgit)).toEqual(['RM0.00', 'RM0.05', 'RM0.50', 'RM3.50', 'RM1234.56', '-RM0.02', '-RM2.00']);
  });
});

describe('the receipt effect gives up', () => {
  const asked = { eventId: id(9), kind: 'receipt reprint asked', payload: { billId: bill.billId, receiptNumber: bill.receipt.number } } as never;
  const why = (lastRetry: string | null) => printReceipt.fallback(asked, lastRetry)[0]?.body;

  it('records the copy not printed with the printer state it last met, or gave up when it met none of them', () => {
    expect(why('paper out')).toEqual({ billId: bill.billId, receiptNumber: bill.receipt.number, copy: true, why: 'paper out' });
    expect(why('offline')).toMatchObject({ why: 'offline' });
    expect(why('the printer did not answer')).toMatchObject({ why: 'gave up' });
    expect(why(null)).toMatchObject({ why: 'gave up' });
  });
});
