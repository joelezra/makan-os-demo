import { defineChecks, eventsOf, kindsOf, payloadOf } from '@makan/cli/kit';
import { MARKETS } from '@makan/contracts';
import { feature as organisation } from '../../organisation/domain/index.ts';
import { aCashierStation, aKiosk, groupMarket } from '../../organisation/checks/index.ts';
import { feature as crm } from '../domain/index.ts';
import { challengeOf, codeFor, onJoining, profile, settingsInForce } from './sign-up.check.ts';

const customer = { kind: 'customer' } as const;
const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;

export const redeemChecks = defineChecks(crm, (check) => [
  check("a kiosk identifies a member by their QR itself, through its own station login, and learns the member's number; a station that is not a kiosk, and an unknown pass, are refused", { writes: true }, async (t) => {
    const kioskToken = 'check-identify-kiosk-token-0000000000';
    const { stationId, outletId } = await aKiosk(t.alongside(organisation), kioskToken);
    const itself = { station: kioskToken, actor: customer };
    const phone = t.freshPhone();
    const member = { pass: `pass-kiosk-${phone.replace(/\D/g, '')}-00000000000000000` };
    const { noticeVersion } = await settingsInForce(t);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const joined = await onJoining(t, async () => t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: false } }, pass: member.pass }, customer));
    const memberId = String(payloadOf(joined, 'member joined')['memberId']);
    const memberNumber = (await t.show('members', { memberId }))[0]?.['memberNumber'];

    const identified = payloadOf(await t.run('identify member', { pass: member.pass }, itself), 'member identified');
    t.expect(identified).toMatchObject({ memberId, memberNumber, stationId });
    t.expect((await t.show('identifications', { identificationId: String(identified['identificationId']) }))[0]).toMatchObject({ memberId, outletId, stationId });
    t.expect(await t.run('identify member', { pass: 'pass-nobody-holds-this-000000000000' }, itself)).toBeRefused('unknown member pass');

    // A scan for a draft binds the identification to this kiosk and that draft (kiosk-vouchers section 4), and the kiosk reads that member's vouchers by it.
    const draftId = '01a20000-0000-7000-8000-0000000d1d01';
    const forDraft = payloadOf(await t.run('identify member', { pass: member.pass, draftId }, itself), 'member identified');
    t.expect(forDraft).toMatchObject({ memberId, stationId, draftId });
    t.expect(identified).toMatchObject({ draftId: null });
    const identificationId = String(forDraft['identificationId']);
    t.expect((await t.show('identifications', { identificationId }))[0]).toMatchObject({ draftId });
    const [wallet] = await t.show('member-vouchers', { identificationId }, itself);
    t.expect(wallet).toMatchObject({ memberId, stationId, identificationId, draftId });
    t.expect(wallet?.['vouchers']).toMatchObject([{ terms: { benefit: { kind: 'free grams', grams: 100 } }, hold: null }]);

    const cashierToken = 'check-identify-not-kiosk-token-000000';
    await aCashierStation(t.alongside(organisation), cashierToken);
    t.expect(await t.run('identify member', { pass: member.pass }, { station: cashierToken, actor: customer })).toBeRefused('not at an unattended station');
  }),

  check('identify a member by their QR at a cashier station and redeem a voucher once, recording the station and the staff; a second in the visit, a used one, a revoked one, and either away from a cashier station are refused', { writes: true }, async (t) => {
    const at = { station: 'check-redeem-cashier-token-000000000000' };
    const { stationId, outletId } = await aCashierStation(t.alongside(organisation), at.station);

    const phone = t.freshPhone();
    const digits = phone.replace(/\D/g, '');
    const member = { pass: `pass-redeem-${digits}-0000000000000000` };
    const { noticeVersion } = await settingsInForce(t);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const joined = await onJoining(t, async () => t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: true } }, pass: member.pass }, customer));
    const memberId = String(payloadOf(joined, 'member joined')['memberId']);
    const opening = String(payloadOf(joined, 'voucher issued')['voucherId']);

    t.expect(await t.run('identify member', { pass: member.pass })).toBeRefused('not at a cashier station');
    t.expect(await t.run('identify member', { pass: 'pass-nobody-holds-this-000000000000' }, at)).toBeRefused('unknown member pass');
    const identified = await t.run('identify member', { pass: member.pass }, at);
    const identificationId = String(payloadOf(identified, 'member identified')['identificationId']);
    t.expect((await t.show('identifications', { identificationId }))[0]).toMatchObject({ memberId, outletId, stationId, voucherId: null });

    t.expect(await t.run('redeem voucher', { identificationId, voucherId: opening })).toBeRefused('not at a cashier station');
    t.expect(kindsOf(await t.run('redeem voucher', { identificationId, voucherId: opening }, at))).toEqual(['voucher redeemed']);
    t.expect((await t.show('vouchers', { voucherId: opening }))[0]).toMatchObject({ status: 'redeemed', redeemed: { outletId, stationId, identificationId } });

    const source = `check-${digits.slice(-8)}`;
    const offerId = String(payloadOf(await t.run('publish offer', { name: 'Check redeem offer', terms: rm5 }), 'offer published')['offerId']);
    const campaign = { name: 'Check redeem campaign', distribution: { kind: 'by link', source }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [offerId], campaign }), 'campaign set')['campaignId']);
    const second = String(payloadOf(await t.run('enter campaign', { source }, member), 'voucher issued')['voucherId']);
    t.expect(await t.run('redeem voucher', { identificationId, voucherId: second }, at)).toBeRefused('one voucher per visit');

    const again = String(payloadOf(await t.run('identify member', { pass: member.pass }, at), 'member identified')['identificationId']);
    t.expect(await t.run('redeem voucher', { identificationId: again, voucherId: opening }, at)).toBeRefused('already redeemed');
    t.expect(kindsOf(await t.run('revoke voucher', { voucherId: second, reason: 'issued in error' }))).toEqual(['voucher revoked']);
    t.expect(await t.run('redeem voucher', { identificationId: again, voucherId: second }, at)).toBeRefused('revoked');
    t.expect(await t.run('revoke voucher', { voucherId: second, reason: 'abuse' })).toBeRefused('revoked');

    await t.run('end campaign', { campaignId });
    await t.run('archive offer', { offerId });
  }),
  check("at an outlet in another country than the group's, a member is identified and redeems on that outlet's business day, in its zone; at an outlet of the group's country, in the group's", { writes: true }, async (t) => {
    const org = t.alongside(organisation);
    const group = await groupMarket(org);
    const abroad = group === 'SG' ? 'MY' : 'SG';
    const away = { station: 'check-abroad-cashier-token-00000000000' };
    const home = { station: 'check-home-cashier-token-0000000000000' };
    await aCashierStation(org, away.station, abroad);
    await aCashierStation(org, home.station);

    const phone = t.freshPhone();
    const member = { pass: `pass-abroad-${phone.replace(/\D/g, '')}-0000000000000000` };
    const { noticeVersion } = await settingsInForce(t);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const joined = await onJoining(t, async () => t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: false } }, pass: member.pass }, customer));
    const voucherId = String(payloadOf(joined, 'voucher issued')['voucherId']);

    const zoneOf = (outcome: Parameters<typeof eventsOf>[0]) => eventsOf(outcome).map((event) => (event as { readonly businessDay?: { readonly timezone: string } }).businessDay?.timezone);
    const there = await t.run('identify member', { pass: member.pass }, away);
    t.expect(zoneOf(there)).toEqual([MARKETS[abroad].timezone]);
    const identificationId = String(payloadOf(there, 'member identified')['identificationId']);
    t.expect((await t.show('identifications', { identificationId }))[0]).toMatchObject({ businessDay: { timezone: MARKETS[abroad].timezone } });
    t.expect(zoneOf(await t.run('redeem voucher', { identificationId, voucherId }, away))).toEqual([MARKETS[abroad].timezone]);
    t.expect(zoneOf(await t.run('identify member', { pass: member.pass }, home))).toEqual([MARKETS[group].timezone]);
  }),

  check('a voucher for some outlets redeems only at those: at another it is refused, naming where it is good', { writes: true }, async (t) => {
    const trx = { station: 'outlets-trx-check-token-00000000000000' };
    const klcc = { station: 'outlklcc-check-token-00000000000000000' };
    const { outletId } = await aCashierStation(t.alongside(organisation), trx.station);
    await aCashierStation(t.alongside(organisation), klcc.station);

    const phone = t.freshPhone();
    const member = { pass: `pass-outlets-${phone.replace(/\D/g, '')}-000000000000000` };
    const source = `check-at-${phone.slice(-8)}`;
    const terms = { ...rm5, outlets: [{ outletId, name: 'Kampong Mala TRX' }] };
    const offerId = String(payloadOf(await t.run('publish offer', { name: 'Check TRX only', terms }), 'offer published')['offerId']);
    const campaign = { name: 'Check TRX only', distribution: { kind: 'by link', source }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [offerId], campaign }), 'campaign set')['campaignId']);
    const { noticeVersion } = await settingsInForce(t);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source }, customer));
    const joined = await t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: false } }, pass: member.pass }, customer);
    const voucherId = String(payloadOf(joined, 'voucher issued')['voucherId']);

    const elsewhere = String(payloadOf(await t.run('identify member', { pass: member.pass }, klcc), 'member identified')['identificationId']);
    t.expect(await t.run('redeem voucher', { identificationId: elsewhere, voucherId }, klcc)).toBeRefused('another outlet');
    const here = String(payloadOf(await t.run('identify member', { pass: member.pass }, trx), 'member identified')['identificationId']);
    t.expect(kindsOf(await t.run('redeem voucher', { identificationId: here, voucherId }, trx))).toEqual(['voucher redeemed']);

    await t.run('end campaign', { campaignId });
    await t.run('archive offer', { offerId });
  }),
]);
