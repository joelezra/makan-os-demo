import { defineChecks, kindsOf } from '@makan/cli/kit';
import { feature as crm } from '../domain/index.ts';
import { DEFAULT_CRM_SETTINGS } from '../domain/values.ts';
import { settingsInForce } from './sign-up.check.ts';

const someone = '01a20000-0000-7000-8000-0000000d1e01';

/**
 * A member's voucher at the kiosk (fnb-pos docs/spec/kiosk-vouchers.md section 4): the hold
 * window setting and who may send each command. What each command decides is in the crm.voucher-hold recipes (recipes.ts).
 */
export const voucherHoldChecks = defineChecks(crm, (check) => [
  check("the hold window is the group's setting: 330 seconds (5.5 minutes) until it sets its own, and a settings change that leaves it out keeps it", { writes: true }, async (t) => {
    const before = await settingsInForce(t);
    t.expect(DEFAULT_CRM_SETTINGS.voucherHoldSeconds).toBe(330);
    try {
      t.expect(kindsOf(await t.run('change crm settings', { settings: { ...before, voucherHoldSeconds: 600 } }))).toEqual(['crm settings changed']);
      t.expect((await t.show('crm-settings'))[0]).toMatchObject({ settings: { voucherHoldSeconds: 600 } });
      // The page sends the sign-up settings only: the window it leaves out stays as set.
      const { channel, codeTtlMinutes, maxAttempts, noticeVersion } = before;
      t.expect(kindsOf(await t.run('change crm settings', { settings: { channel, codeTtlMinutes, maxAttempts, noticeVersion } }))).toEqual(['crm settings changed']);
      t.expect((await t.show('crm-settings'))[0]).toMatchObject({ settings: { voucherHoldSeconds: 600 } });
    } finally {
      await t.run('change crm settings', { settings: before });
    }
  }),

  // Who may send each is the declaration's (actor kinds); what each decides is in the crm.voucher-hold recipes.
  check("a kiosk's voucher commands are the kiosk's own and the hold sweep the cloud's: staff are not allowed any of them, and the reads behind them answer", { writes: true }, async (t) => {
    t.expect((await t.run('hold voucher', { voucherId: someone, draftId: someone, identificationId: someone, orderType: 'dine in' })).outcome).toBe('not allowed');
    t.expect((await t.run('give voucher back', { voucherId: someone, draftId: someone, reason: 'started over' })).outcome).toBe('not allowed');
    t.expect((await t.run('redeem voucher at payment', { voucherId: someone, draftId: someone, receiptNumber: 'U1-20261118-0001', discountSen: 1000 })).outcome).toBe('not allowed');
    t.expect((await t.run('lapse voucher holds', {})).outcome).toBe('not allowed');
    t.expect((await t.run('keep draft holds', { draftId: someone, paying: false })).outcome).toBe('not allowed');
    t.expect(await t.show('voucher-holds', { voucherId: someone })).toEqual([]);
    t.expect(await t.show('draft-vouchers', { draftId: someone })).toEqual([]);
    t.expect(Array.isArray(await t.show('receipt-vouchers'))).toBe(true);
    t.expect(Array.isArray(await t.show('open-voucher-holds'))).toBe(true);
    t.expect(await t.show('member-vouchers', { identificationId: someone })).toEqual([]);
  }),
]);
