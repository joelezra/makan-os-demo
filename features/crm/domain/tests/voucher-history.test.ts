import { describe, expect, it } from 'vitest';
import { rebuild } from '@makan/contracts';
import { CardHistoryRow, CardStep, VoucherHistoryRow, VoucherStep, cardHistory, cardKeyOf, voucherReferenceOf, voucherHistory } from '../projections.ts';
import { b2, signUpFixtureStream, v1, v2, v4 } from './fixtures.ts';

describe('the given vouchers list (crm.voucher-history)', () => {
  it("a voucher's reference is eight Crockford characters from its id: the same id gives the same reference, another id another", () => {
    expect(voucherReferenceOf(v1)).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(voucherReferenceOf(v1)).toBe(voucherReferenceOf(v1));
    expect(voucherReferenceOf(v1)).not.toBe(voucherReferenceOf(v2));
  });

  it('a step names its kind and when; a kiosk redeem holds its receipt and discount, a counter redeem neither', () => {
    const at = '2026-10-19T12:00:00.000+08:00';
    expect(VoucherStep.parse({ kind: 'redeemed', at, outletId: v1, stationId: null, receiptNumber: null, discountSen: null, again: false })).toMatchObject({ kind: 'redeemed', receiptNumber: null });
    expect(() => VoucherStep.parse({ kind: 'given', at })).toThrow();
    expect(CardStep.parse({ kind: 'hold lapsed', at, stationId: 'trx-kiosk-1', draftId: v1 })).toMatchObject({ kind: 'hold lapsed' });
    expect(() => CardStep.parse({ kind: 'redeemed', at, outletId: v1, stationId: 'trx-kiosk-1', receiptNumber: null, discountSen: 0, again: false })).toThrow();
  });

  it("every voucher and every card a station held has a history row, by voucher id and by print run and serial", () => {
    const vouchers = rebuild(voucherHistory, signUpFixtureStream());
    expect(VoucherHistoryRow.parse(vouchers.get(v4))).toMatchObject({ voucherId: v4 });
    const cards = rebuild(cardHistory, signUpFixtureStream());
    expect(CardHistoryRow.parse(cards.get(cardKeyOf({ printRunId: b2, serial: 2 })))).toMatchObject({ printRunId: b2, serial: 2 });
  });
});
