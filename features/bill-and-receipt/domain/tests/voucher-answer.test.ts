import { describe, expect, it } from 'vitest';
import { CrmTold, voucherAnswerKey } from '../commands.ts';

const draft = '0192a1b2-0000-7000-8000-0000000d0001';
const voucher = { kind: 'voucher', voucherId: '0192a1b2-0000-7000-8000-0000000a0c10' } as const;
const card = { kind: 'card', printRunId: '0192a1b2-0000-7000-8000-0000000c0001', serial: 42 } as const;

describe('what the kiosk records of CRM\'s answer', () => {
  it('keys one record per draft, what was told and the voucher or card, so a send repeated after a restart is a replay', () => {
    expect(voucherAnswerKey(draft, { kind: 'given back', discount: voucher })).toBe(voucherAnswerKey(draft, { kind: 'given back', discount: { ...voucher } }));
    const keys = [voucherAnswerKey(draft, { kind: 'given back', discount: voucher }), voucherAnswerKey(draft, { kind: 'given back', discount: card }), voucherAnswerKey(draft, { kind: 'redeemed', discount: { ...voucher, offer: { offerId: '0192a1b2-0000-7000-8000-0000000a0f10', revision: 1 } } }), voucherAnswerKey('0192a1b2-0000-7000-8000-0000000d0002', { kind: 'given back', discount: voucher })];
    expect(new Set(keys).size).toBe(4);
  });

  it('never records a redeem as unanswered: the kiosk asks until CRM answers; a give-back may give up', () => {
    const redeem = { kind: 'redeemed', discount: { ...voucher, offer: { offerId: '0192a1b2-0000-7000-8000-0000000a0f10', revision: 1 } }, receiptNumber: 'U1-20261118-0001', discountSen: 700 };
    expect(CrmTold.safeParse({ ...redeem, answer: { outcome: 'no answer' } }).success).toBe(false);
    expect(CrmTold.safeParse({ ...redeem, answer: { outcome: 'refused', refusal: 'used' } }).success).toBe(true);
    expect(CrmTold.safeParse({ kind: 'given back', discount: voucher, answer: { outcome: 'no answer' } }).success).toBe(true);
  });
});
