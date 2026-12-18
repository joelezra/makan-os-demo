import { defineChecks, kindsOf, payloadOf, type CheckContext } from '@makan/cli/kit';
import { aGame, aVisitor } from '../../bowl-weight-game/checks/index.ts';
import { feature as bowlWeightGame } from '../../bowl-weight-game/domain/index.ts';
import { GAME } from '../../bowl-weight-game/domain/values.ts';
import { feature as crm } from '../domain/index.ts';
import { challengeOf, codeFor, profile, settingsInForce } from './sign-up.check.ts';

type T = CheckContext<typeof crm>;
const customer = { kind: 'customer' } as const;
const nickname = { first: 'Spicy', second: 'Bear' } as const;
const tracking = { millis: 18_000, taps: 6, undos: 0 } as const;
const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;

async function aMemberWithPass(t: T): Promise<{ readonly pass: { readonly pass: string }; readonly memberId: string }> {
  const phone = t.freshPhone();
  const pass = { pass: `pass-game-${phone.replace(/\D/g, '')}-`.padEnd(43, '0') };
  const { noticeVersion } = await settingsInForce(t);
  const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
  const joined = await t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: true } }, pass: pass.pass }, customer);
  return { pass, memberId: String(payloadOf(joined, 'member joined')['memberId']) };
}

export const gameRewardChecks = defineChecks(crm, (check) => [
  check("the bowl weight game's rewards: a game campaign's tiers, a guess's reward collected once by a member on the day it was played, up to the rewards a day; practice rounds and far guesses win nothing", { writes: true }, async (t) => {
    const play = t.alongside(bowlWeightGame);
    const { enoki } = await aGame(play);
    const offerOf = async (name: string, sen: number) => String(payloadOf(await t.run('publish offer', { name, terms: { ...rm5, benefit: { kind: 'amount off', sen } } }), 'offer published')['offerId']);
    const [close, near, other] = [await offerOf('Check game spot on', 1000), await offerOf('Check game close', 300), await offerOf('Check game elsewhere', 200)];
    const campaign = { name: 'Check game rewards', distribution: { kind: 'by game' }, limitPerMember: null, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [close, near], campaign }), 'campaign set')['campaignId']);

    t.expect(await t.run('set game rewards', { campaignId: aVisitor(), tiers: [{ withinBp: 200, offerId: close }], rewardsADay: 1 })).toBeRefused('unknown campaign');
    t.expect(await t.run('set game rewards', { campaignId, tiers: [{ withinBp: 200, offerId: other }], rewardsADay: 1 })).toBeRefused('offer not in campaign');
    t.expect(kindsOf(await t.run('set game rewards', { campaignId, tiers: [{ withinBp: 200, offerId: close }, { withinBp: 1500, offerId: near }], rewardsADay: 1 }))).toEqual(['game rewards set']);
    t.expect((await t.show('game-rewards'))[0]).toMatchObject({ campaignId, rewardsADay: 1, tiers: [{ withinBp: 200, offerId: close, name: 'Check game spot on' }, { withinBp: 1500, offerId: near, name: 'Check game close' }] });

    const { pass, memberId } = await aMemberWithPass(t);
    const guess = async (guessGrams: number, round: 'practice' | 'real' = 'real') => {
      const visitorId = aVisitor();
      const guessed = await play.run(GAME.guessBowlWeight, { visitorId, round, picks: [{ menuItemId: enoki, picks: 5 }], guessGrams, nickname, tracking }, customer);
      return { guessId: String(payloadOf(guessed, GAME.bowlWeightGuessed)['guessId']), visitorId };
    };

    t.expect(await t.run('collect game reward', await guess(60, 'practice'), pass)).toBeRefused('no reward');
    t.expect(await t.run('collect game reward', await guess(200), pass)).toBeRefused('no reward');
    t.expect(await t.run('collect game reward', { guessId: aVisitor(), visitorId: aVisitor() }, pass)).toBeRefused('unknown guess');

    const won = await guess(66);
    const { guessId } = won;
    t.expect(await t.run('collect game reward', { guessId, visitorId: aVisitor() }, pass)).toBeRefused('unknown guess');
    const claimed = await t.run('collect game reward', won, pass);
    t.expect(kindsOf(claimed)).toEqual(['voucher issued']);
    t.expect(payloadOf(claimed, 'voucher issued')).toMatchObject({ memberId, campaignId, offer: { offerId: near }, why: { kind: 'game', guessId } });
    t.expect(await t.run('collect game reward', won, pass)).toBeRefused('guess already collected');
    t.expect((await t.show('collected-game-rewards', { guessId }))[0]).toMatchObject({ guessId, memberId, campaignId });
    t.expect((await t.show('game-reward-collectors', { memberId }))[0]).toMatchObject({ memberId, rewards: 1 });

    t.expect(await t.run('collect game reward', await guess(60), pass)).toBeRefused('no rewards left today');

    await t.run('end campaign', { campaignId });
    for (const id of [close, near, other]) await t.run('archive offer', { offerId: id });
  }),
]);
