import { defineChecks, kindsOf, payloadOf, type CheckContext } from '@makan/cli/kit';
import { aCashierStation } from '../../organisation/checks/index.ts';
import { feature as organisation } from '../../organisation/domain/index.ts';
import { feature as crm } from '../domain/index.ts';
import { challengeOf, codeFor, profile, settingsInForce } from './sign-up.check.ts';

type T = CheckContext<typeof crm>;
const customer = { kind: 'customer' } as const;
const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 14 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;

async function regularAt(t: T, at: { readonly station: string }) {
  const phone = t.freshPhone();
  const pass = `pass-audience-${phone.replace(/\D/g, '')}-000000000000000`;
  const { noticeVersion } = await settingsInForce(t);
  const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
  const joined = await t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: true, sms: false } }, pass }, customer);
  await t.run('identify member', { pass }, at);
  return { pass, memberId: String(payloadOf(joined, 'member joined')['memberId']) };
}

export const audienceChecks = defineChecks(crm, (check) => [
  check('a campaign to a segment: each member the rule chooses gets a personalised voucher or is held back, recorded with the rule; a visit after counts for lift', { writes: true }, async (t) => {
    // A station, so an outlet, of this run alone: on a kept emulator an earlier run's members also visited a fixed one, and the segment would choose them too.
    const at = { station: `check-aud${t.freshPhone().replace(/\D/g, '')}-cashier-token-000000` };
    const { outletId } = await aCashierStation(t.alongside(organisation), at.station);
    const members = [await regularAt(t, at), await regularAt(t, at)];
    const rule = { kind: 'visits outlet', outletId } as const;
    const segmentId = String(payloadOf(await t.run('define segment', { name: 'Check regulars of one outlet', rule }), 'segment defined')['segmentId']);
    t.expect((await t.show('segments', { segmentId }))[0]).toMatchObject({ rule, revision: 1 });
    const [activity] = await t.show('member-activity', { memberId: members[0]?.memberId });
    t.expect(activity).toMatchObject({ visitsByOutlet: { [outletId]: 1 } });

    const offerId = String(payloadOf(await t.run('publish offer', { name: 'Check audience offer', terms: rm5 }), 'offer published')['offerId']);
    const campaign = { name: 'Check audience', distribution: { kind: 'to audience', segmentId, holdoutPercent: 50, personalise: { maxSen: 1000 }, send: null }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [offerId], campaign }), 'campaign set')['campaignId']);
    const runId = String(payloadOf(await t.run('start campaign run', { campaignId }), 'campaign run started')['runId']);
    const results = await t.eventually(async () => {
      const [run] = await t.show('campaign-runs', { runId });
      if (typeof run?.['finishedAt'] !== 'string') throw new Error('the run has not finished');
      return (await t.show('campaign-results', { campaignId }))[0];
    });
    t.expect(Number(results?.['treated']) + Number(results?.['holdout'])).toBe(2);
    for (const member of members) {
      const [voucher] = await t.show('vouchers', { campaignId }, member);
      if (voucher !== undefined) t.expect(voucher).toMatchObject({ why: { kind: 'audience', runId, segmentId, rule }, personalisation: { policy: { name: 'rules' } } });
    }
    const identified = await t.run('identify member', { pass: members[0]?.pass ?? '' }, at);
    t.expect(kindsOf(identified)).toEqual(['member identified', 'visit attributed']);
    const after = (await t.show('campaign-results', { campaignId }))[0];
    t.expect(Number(after?.['treatedVisited']) + Number(after?.['holdoutVisited'])).toBe(1);
    t.expect(await t.run('start campaign run', { campaignId: offerId })).toBeRefused('unknown campaign');

    await t.run('end campaign', { campaignId });
    await t.run('archive offer', { offerId });
  }),
]);
