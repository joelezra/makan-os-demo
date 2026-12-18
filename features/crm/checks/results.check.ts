import { defineChecks, kindsOf, payloadOf, type CheckContext } from '@makan/cli/kit';
import { aCashierStation } from '../../organisation/checks/index.ts';
import { feature as organisation } from '../../organisation/domain/index.ts';
import { feature as crm } from '../domain/index.ts';
import { challengeOf, codeFor, profile, settingsInForce } from './sign-up.check.ts';

type T = CheckContext<typeof crm>;
const customer = { kind: 'customer' } as const;
const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;

async function joinThrough(t: T, source: string) {
  const phone = t.freshPhone();
  const pass = `pass-results-${phone.replace(/\D/g, '')}-0000000000000000`;
  const { noticeVersion } = await settingsInForce(t);
  const challengeId = challengeOf(await t.run('start sign-up', { phone, source }, customer));
  const joined = await t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: true } }, pass }, customer);
  return { phone, pass, memberId: String(payloadOf(joined, 'member joined')['memberId']), joined };
}

async function aCampaign(t: T, source: string) {
  const offerId = String(payloadOf(await t.run('publish offer', { name: 'Check results offer', terms: rm5 }), 'offer published')['offerId']);
  const campaign = { name: 'Check results', distribution: { kind: 'by link', source }, entry: { from: '2026-01-01', until: null, window: null }, cap: 2, budgetSen: null } as const;
  return { offerId, campaignId: String(payloadOf(await t.run('set campaign', { offerIds: [offerId], campaign }), 'campaign set')['campaignId']) };
}

export const resultsChecks = defineChecks(crm, (check) => [
  check('campaign results count each step of the voucher life, and staff find a member by phone with their vouchers', { writes: true }, async (t) => {
    const source = `check-${t.freshPhone().slice(-8)}`;
    const { offerId, campaignId } = await aCampaign(t, source);
    const first = await joinThrough(t, source);
    const second = await joinThrough(t, source);
    await joinThrough(t, source);
    const firstVoucher = String(((await t.show('vouchers', { campaignId }, first))[0] ?? {})['voucherId']);
    const secondVoucher = String(((await t.show('vouchers', { campaignId }, second))[0] ?? {})['voucherId']);
    t.expect(kindsOf(await t.run('view voucher', { voucherId: firstVoucher }, first))).toEqual(['voucher viewed']);
    const at = { station: 'check-results-cashier-token-0000000000' };
    await aCashierStation(t.alongside(organisation), at.station);
    const identificationId = String(payloadOf(await t.run('identify member', { pass: first.pass }, at), 'member identified')['identificationId']);
    t.expect(kindsOf(await t.run('redeem voucher', { identificationId, voucherId: firstVoucher }, at))).toEqual(['voucher redeemed']);
    t.expect(kindsOf(await t.run('revoke voucher', { voucherId: secondVoucher, reason: 'issued in error' }))).toEqual(['voucher revoked']);

    t.expect((await t.show('campaign-results', { campaignId }))[0]).toMatchObject({ issued: 2, withheld: { 'campaign full': 1 }, viewed: 1, redeemed: 1, revoked: 1, lapsedUnused: 0, faceSenIssued: 1000, faceSenRedeemed: 500 });
    const [secondRow] = await t.show('vouchers', { voucherId: secondVoucher });
    const lastDay = String(secondRow?.['expiresAt']).slice(0, 10);
    t.expect(((await t.show('lapse-calendar', { date: lastDay }))[0]?.['voucherIds'] as string[] | undefined)?.includes(secondVoucher)).toBe(true);

    t.expect((await t.show('members', { phone: first.phone }))[0]).toMatchObject({ memberId: first.memberId, redeemed: 1 });
    t.expect(await t.show('members', { phone: '+60 12 000 0000' })).toEqual([]);

    await t.run('end campaign', { campaignId });
    await t.run('archive offer', { offerId });
  }),

  check('the lapse schedule leaves a voucher that is still good untouched', { writes: true, schedules: true }, async (t) => {
    const source = `check-${t.freshPhone().slice(-8)}`;
    const { offerId, campaignId } = await aCampaign(t, source);
    const member = await joinThrough(t, source);
    await t.tick('lapse-vouchers');
    t.expect((await t.show('vouchers', { campaignId }, member))[0]).toMatchObject({ status: 'usable', lapsedAt: null });
    await t.run('end campaign', { campaignId });
    await t.run('archive offer', { offerId });
  }),
]);
