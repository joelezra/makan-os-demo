import { defineChecks, kindsOf, payloadOf, type CheckContext } from '@makan/cli/kit';
import { feature as crm } from '../domain/index.ts';
import { challengeOf, codeFor, profile, settingsInForce } from './sign-up.check.ts';

type T = CheckContext<typeof crm>;
const customer = { kind: 'customer' } as const;
const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;

async function joinThrough(t: T, source: string) {
  const phone = t.freshPhone();
  const { noticeVersion } = await settingsInForce(t);
  const challengeId = challengeOf(await t.run('start sign-up', { phone, source }, customer));
  return t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: true } } }, customer);
}

export const campaignChecks = defineChecks(crm, (check) => [
  check('the catalogue and a campaign by link: an offer and its revision, a campaign at the current revision, a sign-up through its tag holds its voucher, the next is withheld past the cap; then ended and archived', { writes: true }, async (t) => {
    const source = `check-${t.freshPhone().slice(-8)}`;
    const published = await t.run('publish offer', { name: 'Check RM5 off', terms: rm5 });
    t.expect(kindsOf(published)).toEqual(['offer published']);
    const offerId = String(payloadOf(published, 'offer published')['offerId']);
    const revised = await t.run('publish offer', { offerId, name: 'Check RM5 off', terms: { ...rm5, minSpendSen: 1500 } });
    t.expect(payloadOf(revised, 'offer published')['revision']).toBe(2);
    t.expect((await t.show('offers', { offerId }))[0]).toMatchObject({ revision: 2, archivedAt: null });

    const campaign = { name: 'Check campaign', distribution: { kind: 'by link', source }, entry: { from: '2026-01-01', until: null, window: null }, cap: 1, budgetSen: 1000 } as const;
    const set = await t.run('set campaign', { offerIds: [offerId], campaign });
    const campaignId = String(payloadOf(set, 'campaign set')['campaignId']);
    t.expect(payloadOf(set, 'campaign set')).toMatchObject({ offers: [{ offer: { offerId, revision: 2 }, terms: { minSpendSen: 1500 } }] });
    t.expect((await t.show('campaigns', { campaignId }))[0]).toMatchObject({ revision: 1, endedAt: null });
    const [index] = await t.show('campaign-index');
    t.expect((index?.['bySource'] as Record<string, string> | undefined)?.[source]).toBe(campaignId);

    const first = await joinThrough(t, source);
    const memberId = String(payloadOf(first, 'member joined')['memberId']);
    const issued = (first.outcome === 'accepted' ? first.events : []).filter((e) => e.kind === 'voucher issued').map((e) => e.payload as Record<string, unknown>);
    t.expect(issued.find((v) => v['campaignId'] === campaignId)).toMatchObject({ memberId, why: { kind: 'entered', source } });
    t.expect((await t.show('vouchers', { memberId, campaignId }))[0]).toMatchObject({ status: 'usable', terms: { ...rm5, minSpendSen: 1500 } });

    // A republish moves the unused voucher to the new revision, and the campaign with it.
    const voucherId = String((await t.show('vouchers', { memberId, campaignId }))[0]?.['voucherId']);
    t.expect((await t.show('offer-vouchers', { offerId }))[0]).toMatchObject({ offerId, voucherIds: [voucherId] });
    const moved = await t.run('publish offer', { offerId, name: 'Check RM10 off', terms: { ...rm5, benefit: { kind: 'amount off', sen: 1000 } } });
    t.expect(kindsOf(moved)).toEqual(['offer published', 'campaign set', 'voucher revised', 'offer revised']);
    t.expect(payloadOf(moved, 'offer revised')).toMatchObject({ fromRevision: 2, toRevision: 3, vouchersGiven: 'follow', moved: 1, campaigns: 1 });
    t.expect((await t.show('vouchers', { memberId, campaignId }))[0]).toMatchObject({ voucherId, offer: { offerId, revision: 3 }, terms: { benefit: { sen: 1000 } } });

    const second = await joinThrough(t, source);
    t.expect(payloadOf(second, 'voucher withheld')).toMatchObject({ campaignId, reason: 'campaign full' });
    t.expect(await t.run('set campaign', { offerIds: [offerId], campaign: { ...campaign, name: 'Another' } })).toBeRefused('source in use');

    t.expect(kindsOf(await t.run('end campaign', { campaignId }))).toEqual(['campaign ended']);
    t.expect(await t.run('end campaign', { campaignId })).toBeRefused('campaign ended');
    t.expect(kindsOf(await t.run('archive offer', { offerId }))).toEqual(['offer archived']);
    t.expect(await t.run('set campaign', { offerIds: [offerId], campaign })).toBeRefused('offer archived');
    const [after] = await t.show('campaign-index');
    t.expect((after?.['bySource'] as Record<string, string> | undefined)?.[source]).toBe(undefined);
  }),

  check("placements: one campaign on two posters, each with its own tag; a joiner's source is the placement scanned, a placement's own voucher is what it gives, the campaign counts sign-ups and vouchers per tag, a clashing tag is refused, and ending the campaign frees every tag", { writes: true }, async (t) => {
    const tag = `check-${t.freshPhone().slice(-8)}`;
    const [a, b] = [`${tag}-a`, `${tag}-b`];
    const offerOf = async (name: string, sen: number) => String(payloadOf(await t.run('publish offer', { name, terms: { ...rm5, benefit: { kind: 'amount off', sen } } }), 'offer published')['offerId']);
    const [usual, own] = [await offerOf('Check placement RM5', 500), await offerOf('Check placement RM6', 600)];
    const placements = [
      { name: 'Poster A', source: a },
      { name: 'Poster B', source: b, offer: own },
    ];
    const campaign = { name: 'Check placements', distribution: { kind: 'by link', source: tag, placements }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const set = await t.run('set campaign', { offerIds: [usual, own], campaign });
    const campaignId = String(payloadOf(set, 'campaign set')['campaignId']);
    const [index] = await t.show('campaign-index');
    t.expect(index?.['bySource']).toMatchObject({ [tag]: campaignId, [a]: campaignId, [b]: campaignId });

    const offersGiven = (joined: Awaited<ReturnType<typeof joinThrough>>) => (joined.outcome === 'accepted' ? joined.events : []).filter((e) => e.kind === 'voucher issued').map((e) => (e.payload as { offer: { offerId: string } }).offer.offerId);
    const atA = await joinThrough(t, a);
    t.expect(payloadOf(atA, 'member joined')).toMatchObject({ source: a, campaignId });
    t.expect(offersGiven(atA)).toEqual([usual, own]);
    const atB = await joinThrough(t, b);
    t.expect(payloadOf(atB, 'member joined')).toMatchObject({ source: b, campaignId });
    t.expect(offersGiven(atB)).toEqual([own]);
    t.expect((await t.show('campaign-results', { campaignId }))[0]).toMatchObject({ issued: 3, joinedBySource: { [a]: 1, [b]: 1 }, issuedBySource: { [a]: 2, [b]: 1 } });

    const other = { ...campaign, name: 'Check placements, another' };
    t.expect(await t.run('set campaign', { offerIds: [usual], campaign: { ...other, distribution: { kind: 'by link', source: `${tag}-c`, placements: [{ name: 'Poster A again', source: a }] } } })).toBeRefused('source in use');
    t.expect(await t.run('set campaign', { offerIds: [usual], campaign: { ...other, distribution: { kind: 'by link', source: `${tag}-c`, placements: [{ name: 'One', source: `${tag}-d` }, { name: 'Two', source: `${tag}-d` }] } } })).toBeRefused('source listed twice');
    t.expect(await t.run('set campaign', { offerIds: [usual], campaign: { ...other, distribution: { kind: 'by link', source: `${tag}-c`, placements: [{ name: 'One', source: `${tag}-d`, offer: own }] } } })).toBeRefused('offer not in campaign');

    t.expect(kindsOf(await t.run('end campaign', { campaignId }))).toEqual(['campaign ended']);
    const bySource = ((await t.show('campaign-index'))[0]?.['bySource'] ?? {}) as Record<string, string>;
    t.expect([tag, a, b].filter((one) => one in bySource)).toEqual([]);
  }),

  check("a voucher's own QR: joining through voucher A's QR gives A alone, a member scanning B's QR then gets B, each voucher once; an offer not in the campaign is refused; on a campaign that gives one at random by weight, its weights are kept and a voucher's QR still gives that voucher", { writes: true }, async (t) => {
    const digits = t.freshPhone().replace(/\D/g, '').slice(-8);
    const source = `check-vqr-${digits}`;
    const drawn = `check-vqr-draw-${digits}`;
    const offerOf = async (name: string, sen: number) => String(payloadOf(await t.run('publish offer', { name, terms: { ...rm5, benefit: { kind: 'amount off', sen } } }), 'offer published')['offerId']);
    const [a, b, other] = [await offerOf('Check voucher A', 300), await offerOf('Check voucher B', 400), await offerOf('Check voucher elsewhere', 500)];
    const campaign = { name: 'Check voucher QRs', distribution: { kind: 'by link', source }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [a, b], campaign }), 'campaign set')['campaignId']);
    const randomSet = await t.run('set campaign', { offerIds: [a, b], weights: [3, 1], campaign: { ...campaign, name: 'Check voucher QRs drawn', rule: 'random one', distribution: { kind: 'by link', source: drawn } } });
    const randomId = String(payloadOf(randomSet, 'campaign set')['campaignId']);
    t.expect((await t.show('campaigns', { campaignId: randomId }))[0]).toMatchObject({ offers: [{ offer: { offerId: a }, weight: 3 }, { offer: { offerId: b }, weight: 1 }] });

    const phone = t.freshPhone();
    const pass = { pass: `pass-vqr-${phone.replace(/\D/g, '')}-00000000000000000` };
    const { noticeVersion } = await settingsInForce(t);
    t.expect(await t.run('start sign-up', { phone, source, offer: other }, customer)).toBeRefused('offer not in campaign');
    // Another phone: this one waits 30 s between codes it was sent (Joel, 2026-10-29).
    t.expect(kindsOf(await t.run('start sign-up', { phone: t.freshPhone(), source: drawn, offer: b }, customer))).toEqual(['sign-up code requested']);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source, offer: a, utm: { source: 'table', medium: 'qr', campaign: source } }, customer));
    const joined = await t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: true } }, pass: pass.pass }, customer);
    const memberId = String(payloadOf(joined, 'member joined')['memberId']);
    const given = (joined.outcome === 'accepted' ? joined.events : []).filter((e) => e.kind === 'voucher issued' && (e.payload as Record<string, unknown>)['campaignId'] === campaignId);
    t.expect(given.map((e) => ((e.payload as { offer: { offerId: string } }).offer.offerId))).toEqual([a]);
    t.expect(given[0]?.payload).toMatchObject({ memberId, why: { kind: 'entered', source, utm: { source: 'table', medium: 'qr', campaign: source } } });

    const second = await t.run('enter campaign', { source, offer: b }, pass);
    t.expect(kindsOf(second)).toEqual(['voucher issued']);
    t.expect(payloadOf(second, 'voucher issued')).toMatchObject({ memberId, campaignId, offer: { offerId: b }, why: { kind: 'entered', source } });
    t.expect(await t.run('enter campaign', { source, offer: a }, pass)).toBeRefused('already entered');
    t.expect(await t.run('enter campaign', { source }, pass)).toBeRefused('already entered');
    t.expect(await t.run('enter campaign', { source, offer: other }, pass)).toBeRefused('offer not in campaign');
    t.expect(payloadOf(await t.run('enter campaign', { source: drawn, offer: b }, pass), 'voucher issued')).toMatchObject({ campaignId: randomId, offer: { offerId: b } });
    t.expect((await t.show('campaign-results', { campaignId }))[0]).toMatchObject({ issued: 2, issuedByOffer: { [a]: 1, [b]: 1 } });

    for (const id of [campaignId, randomId]) await t.run('end campaign', { campaignId: id });
    for (const id of [a, b, other]) await t.run('archive offer', { offerId: id });
  }),

  check("one voucher per member, whichever QR: on a campaign set to it, a member who took voucher A by its own QR is refused at B's QR and at A's again, and signing in through B's QR gives nothing and says it was withheld 'already entered'; the campaign link counts the same take", { writes: true }, async (t) => {
    const source = `check-one-${t.freshPhone().replace(/\D/g, '').slice(-8)}`;
    const offerOf = async (name: string) => String(payloadOf(await t.run('publish offer', { name, terms: { ...rm5, benefit: { kind: 'amount off', sen: 1000 } } }), 'offer published')['offerId']);
    const [a, b] = [await offerOf('Check one per member A'), await offerOf('Check one per member B')];
    const campaign = { name: 'Check one per member', distribution: { kind: 'by link', source }, onePerMember: true, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [a, b], campaign }), 'campaign set')['campaignId']);
    t.expect((await t.show('campaigns', { campaignId }))[0]).toMatchObject({ campaign: { onePerMember: true } });

    const phone = t.freshPhone();
    const pass = { pass: `pass-one-${phone.replace(/\D/g, '')}-000000000000000000` };
    const { noticeVersion } = await settingsInForce(t);
    const consent = { noticeVersion, channels: { whatsapp: false, sms: true } };
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source, offer: a }, customer));
    const sent = await codeFor(t, phone);
    const joined = await t.run('join', { ...profile, challengeId, code: sent.code, consent, pass: pass.pass }, customer);
    const memberId = String(payloadOf(joined, 'member joined')['memberId']);
    t.expect(payloadOf(joined, 'voucher issued')).toMatchObject({ memberId, campaignId, offer: { offerId: a } });

    t.expect(await t.run('enter campaign', { source, offer: b }, pass)).toBeRefused('already entered');
    t.expect(await t.run('enter campaign', { source, offer: a }, pass)).toBeRefused('already entered');
    t.expect(await t.run('enter campaign', { source }, pass)).toBeRefused('already entered');

    const again = challengeOf(await t.run('start sign-up', { phone, source, offer: b }, customer));
    const { code } = await codeFor(t, phone, sent);
    const signedIn = await t.run('sign in member', { challengeId: again, code, pass: `pass-two-${phone.replace(/\D/g, '')}-000000000000000000` }, customer);
    t.expect(kindsOf(signedIn)).toEqual(['member pass issued', 'voucher withheld']);
    t.expect(payloadOf(signedIn, 'voucher withheld')).toMatchObject({ campaignId, memberId, reason: 'already entered' });
    t.expect((await t.show('vouchers', { memberId, campaignId })).map((row) => (row['offer'] as { offerId: string }).offerId)).toEqual([a]);
    t.expect((await t.show('campaign-results', { campaignId }))[0]).toMatchObject({ issued: 1, issuedByOffer: { [a]: 1 } });

    await t.run('end campaign', { campaignId });
    for (const id of [a, b]) await t.run('archive offer', { offerId: id });
  }),

  check('how many to issue: an offer set to 1 is given once, then the campaign link gives only the other offer, its own QR is withheld as full, and once both are out the campaign is full', { writes: true }, async (t) => {
    const source = `check-qty-${t.freshPhone().replace(/\D/g, '').slice(-8)}`;
    const offerOf = async (name: string, sen: number) => String(payloadOf(await t.run('publish offer', { name, terms: { ...rm5, benefit: { kind: 'amount off', sen } } }), 'offer published')['offerId']);
    const [meal, rm3] = [await offerOf('Check free meal', 1500), await offerOf('Check RM3 off', 300)];
    const campaign = { name: 'Check how many to issue', distribution: { kind: 'by link', source }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [meal, rm3], quantities: [1, 2], campaign }), 'campaign set')['campaignId']);
    t.expect((await t.show('campaigns', { campaignId }))[0]).toMatchObject({ offers: [{ offer: { offerId: meal }, quantity: 1 }, { offer: { offerId: rm3 }, quantity: 2 }] });
    const offersGiven = (answer: Awaited<ReturnType<typeof joinThrough>>) =>
      (answer.outcome === 'accepted' ? answer.events : []).filter((e) => e.kind === 'voucher issued' && (e.payload as Record<string, unknown>)['campaignId'] === campaignId).map((e) => (e.payload as { offer: { offerId: string } }).offer.offerId);

    t.expect(offersGiven(await joinThrough(t, source))).toEqual([meal, rm3]);
    t.expect(offersGiven(await joinThrough(t, source))).toEqual([rm3]);
    t.expect(payloadOf(await joinThrough(t, source), 'voucher withheld')).toMatchObject({ campaignId, reason: 'campaign full' });
    t.expect((await t.show('campaign-results', { campaignId }))[0]).toMatchObject({ issued: 3, issuedByOffer: { [meal]: 1, [rm3]: 2 } });

    await t.run('end campaign', { campaignId });
    for (const id of [meal, rm3]) await t.run('archive offer', { offerId: id });
  }),
]);
