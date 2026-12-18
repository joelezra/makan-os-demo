import { defineChecks, kindsOf, payloadOf, type CheckContext } from '@makan/cli/kit';
import { aCashierStation } from '../../organisation/checks/index.ts';
import { feature as organisation } from '../../organisation/domain/index.ts';
import { feature as crm } from '../domain/index.ts';
import { challengeOf, codeFor, onJoining, profile, settingsInForce } from './sign-up.check.ts';

type T = CheckContext<typeof crm>;
const customer = { kind: 'customer' } as const;
const bowl = { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 30 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;

async function memberWithPass(t: T, extra: { readonly invite?: string } = {}) {
  const phone = t.freshPhone();
  const pass = `pass-invite-${phone.replace(/\D/g, '')}-00000000000000000`;
  const { noticeVersion } = await settingsInForce(t);
  const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'invite' }, customer));
  const joined = await t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: true } }, pass, ...extra }, customer);
  return { joined, memberId: String(payloadOf(joined, 'member joined')['memberId']), pass };
}

export const inviteChecks = defineChecks(crm, (check) => [
  check("invite a friend: the friend joins with the member's invite code, and their first redemption earns the member the referral voucher", { writes: true }, async (t) => {
    const offerId = String(payloadOf(await t.run('publish offer', { name: 'Check referral bowl', terms: bowl }), 'offer published')['offerId']);
    const campaign = { name: 'Check referral', distribution: { kind: 'referral', rewardsPerInviter: 10 }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const set = await t.run('set campaign', { offerIds: [offerId], campaign });
    const ours = set.outcome === 'accepted';
    if (!ours) t.expect(set).toBeRefused('referral campaign open');
    if (ours) t.expect((await t.show('open-referral'))[0]).toEqual({ referral: { campaignId: payloadOf(set, 'campaign set')['campaignId'], to: 'inviter', trigger: 'on first redemption', from: '2026-01-01', until: null } });

    const inviter = await memberWithPass(t);
    const [code] = await t.show('invites', {}, { pass: inviter.pass });
    t.expect(code).toMatchObject({ memberId: inviter.memberId, friendsJoined: 0 });
    const inviteCode = String(code?.['inviteCode']);
    t.expect((await t.show('invite-codes', { inviteCode }))[0]).toMatchObject({ memberId: inviter.memberId });
    const friend = await onJoining(t, () => memberWithPass(t, { invite: inviteCode }));
    t.expect(payloadOf(friend.joined, 'member referred')).toEqual({ memberId: friend.memberId, inviterId: inviter.memberId });

    const at = { station: 'check-invite-cashier-token-00000000000' };
    await aCashierStation(t.alongside(organisation), at.station);
    const identificationId = String(payloadOf(await t.run('identify member', { pass: friend.pass }, at), 'member identified')['identificationId']);
    const opening = String(((await t.show('vouchers', {}, { pass: friend.pass }))[0] ?? {})['voucherId']);
    const redeemed = await t.run('redeem voucher', { identificationId, voucherId: opening }, at);
    t.expect(kindsOf(redeemed).slice(0, 2)).toEqual(['voucher redeemed', 'referral qualified']);
    t.expect((await t.show('invites', {}, { pass: inviter.pass }))[0]).toMatchObject({ friendsJoined: 1, friendsQualified: 1 });
    if (ours) {
      const campaignId = String(payloadOf(set, 'campaign set')['campaignId']);
      t.expect(payloadOf(redeemed, 'voucher issued')).toMatchObject({ memberId: inviter.memberId, campaignId, why: { kind: 'referral', friendId: friend.memberId } });
      t.expect((await t.show('invites', {}, { pass: inviter.pass }))[0]).toMatchObject({ rewards: 1 });
      await t.run('end campaign', { campaignId });
      t.expect((await t.show('open-referral'))[0]).toEqual({ referral: null });
    }
    await t.run('archive offer', { offerId });
  }),
]);
