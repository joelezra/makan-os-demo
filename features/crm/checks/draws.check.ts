import { defineChecks, kindsOf, payloadOf } from '@makan/cli/kit';
import { feature as organisation } from '../../organisation/domain/index.ts';
import { aVoucherStation } from '../../organisation/checks/index.ts';
import { feature as crm } from '../domain/index.ts';
import { challengeOf, codeFor, profile, settingsInForce } from './sign-up.check.ts';

const customer = { kind: 'customer' } as const;
const terms = (sen: number) => ({ benefit: { kind: 'amount off', sen }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] }) as const;

export const drawChecks = defineChecks(crm, (check) => [
  check('a voucher station draws one of a random-one campaign\'s offers per press; a stranger claims it by joining, once; the member cannot claim another draw of the campaign', { writes: true }, async (t) => {
    const token = `check-voucher-0000000000000000-${t.freshPhone().slice(-8)}`;
    const { stationId, outletId } = await aVoucherStation(t.alongside(organisation), token);
    const offerIds = await Promise.all([200, 300].map(async (sen) => String(payloadOf(await t.run('publish offer', { name: `Check RM${String(sen / 100)} off`, terms: terms(sen) }), 'offer published')['offerId'])));
    const campaign = { name: 'Check lucky draw', distribution: { kind: 'by draw' }, rule: 'random one', entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds, campaign }), 'campaign set')['campaignId']);
    t.expect(kindsOf(await t.run('set voucher station', { stationId, campaignId }))).toEqual(['voucher station set']);
    const at = { station: token, actor: customer };
    t.expect(await t.show('voucher-stations', {}, at)).toMatchObject([{ stationId, campaignId }]);

    const draw = async () => payloadOf(await t.run('make draw', {}, at), 'draw made');
    const first = await draw();
    t.expect(offerIds.includes(String((first['offerIds'] as readonly string[])[0]))).toBe(true);
    t.expect((await t.show('draws', { drawId: first['drawId'] }))[0]).toMatchObject({ campaignId, stationId, outletId, claimedBy: null });

    const phone = t.freshPhone();
    const pass = `pass-draw-${phone.replace(/\D/g, '')}-00000000000000000`;
    const { noticeVersion } = await settingsInForce(t);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const joined = await t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: true } }, pass, draw: String(first['drawId']) }, customer);
    t.expect(kindsOf(joined)).toEqual(['member joined', 'consent recorded', 'voucher issued', 'draw claimed', 'member pass issued']);
    t.expect(payloadOf(joined, 'voucher issued')).toMatchObject({ campaignId, offer: { offerId: (first['offerIds'] as readonly string[])[0] }, drawId: first['drawId'] });

    const second = await draw();
    t.expect(await t.run('enter campaign', { draw: String(second['drawId']) }, { pass })).toBeRefused('already entered');
    t.expect(await t.run('enter campaign', { draw: String(first['drawId']) }, { pass })).toBeRefused('already entered');

    await t.run('end campaign', { campaignId });
    t.expect(await t.run('make draw', {}, at)).toBeRefused('campaign ended');
    for (const offerId of offerIds) await t.run('archive offer', { offerId });
  }),
]);
