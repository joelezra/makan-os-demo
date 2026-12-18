import { defineChecks, kindsOf, payloadOf } from '@makan/cli/kit';
import { feature as crm } from '../domain/index.ts';
import { challengeOf, codeFor, profile, settingsInForce } from './sign-up.check.ts';

const customer = { kind: 'customer' } as const;
const free = (grams: number) => ({ benefit: { kind: 'free grams', grams }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 30 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] }) as const;

export const cardChecks = defineChecks(crm, (check) => [
  check('a print run of cards for a campaign by card: each card claimed once with its range\'s reward, a voided one refused, the ranges counted', { writes: true }, async (t) => {
    const offerIds = await Promise.all([100, 150].map(async (grams) => String(payloadOf(await t.run('publish offer', { name: `Check free ${String(grams)} g`, terms: free(grams) }), 'offer published')['offerId'])));
    const campaign = { name: 'Check cards', distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds, campaign }), 'campaign set')['campaignId']);
    const secret = `check-card-secret-${t.freshPhone().slice(-8)}-000000000000`;
    const made = payloadOf(await t.run('print cards', { campaignId, prefix: 'CHK-', digits: 3, ranges: offerIds.map((offerId) => ({ count: 2, offerId })), secret }), 'cards printed');
    const printRunId = String(made['printRunId']);
    const cards = made['cards'] as readonly { serial: number; code: string }[];
    t.expect(cards.map((card) => card.serial)).toEqual([1, 2, 3, 4]);
    t.expect(await t.show('cash-card-results', { printRunId })).toEqual([]);

    const phone = t.freshPhone();
    const { noticeVersion } = await settingsInForce(t);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const joined = await t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: true } }, printRun: printRunId, card: cards[2]?.code ?? '' }, customer);
    t.expect(kindsOf(joined)).toEqual(['member joined', 'consent recorded', 'voucher issued', 'card claimed']);
    t.expect(payloadOf(joined, 'voucher issued')).toMatchObject({ campaignId, offer: { offerId: offerIds[1] }, card: { printRunId, serial: 3 } });

    t.expect(kindsOf(await t.run('void cards', { printRunId, firstSerial: 4, lastSerial: 4 }))).toEqual(['cards voided']);
    t.expect((await t.show('print-runs', { printRunId }))[0]).toMatchObject({ ranges: [{ from: 1, to: 2, claimed: 0, voided: 0 }, { from: 3, to: 4, claimed: 1, voided: 1 }] });
    t.expect(await t.run('void cards', { printRunId, firstSerial: 4, lastSerial: 9 })).toBeRefused('outside the print run');

    await t.run('end campaign', { campaignId });
    t.expect(await t.run('print cards', { campaignId, prefix: 'CHK-', digits: 3, ranges: [{ count: 1, offerId: offerIds[0] ?? '' }], secret })).toBeRefused('campaign ended');
    for (const offerId of offerIds) await t.run('archive offer', { offerId });
  }),

  check('opening the join page with a card records it scanned, once a minute; an unknown or voided code and a shared link record nothing; the card keeps scan, code asked for and claim in order', { writes: true }, async (t) => {
    const offerId = String(payloadOf(await t.run('publish offer', { name: 'Check scan 120 g', terms: free(120) }), 'offer published')['offerId']);
    const campaign = { name: 'Check scans', distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [offerId], campaign }), 'campaign set')['campaignId']);
    const secret = `check-scan-secret-${t.freshPhone().slice(-8)}-000000000000`;
    const made = payloadOf(await t.run('print cards', { campaignId, prefix: 'SCN-', digits: 3, ranges: [{ count: 3, offerId }], secret }), 'cards printed');
    const printRunId = String(made['printRunId']);
    const [first, , third] = made['cards'] as readonly { serial: number; code: string }[];
    const open = (card: string) => t.run('open join page', { source: 'km-trx', printRun: printRunId, card }, customer);

    // Deferred (R-022): the answer carries no event; the scan reaches the print run once the dispatcher appends it.
    t.expect(kindsOf(await open(first?.code ?? ''))).toEqual([]);
    t.expect(kindsOf(await open(first?.code ?? ''))).toEqual([]);
    t.expect(await open('0000000000')).toBeRefused('unknown card');
    await t.run('void cards', { printRunId, firstSerial: 3, lastSerial: 3 });
    t.expect(await open(third?.code ?? '')).toBeRefused('card void');
    t.expect(kindsOf(await t.run('open join page', { source: 'km-trx' }, customer))).toEqual([]);

    const phone = t.freshPhone();
    const { noticeVersion } = await settingsInForce(t);
    const asked = await t.run('start sign-up', { phone, source: 'km-trx', printRun: printRunId, card: first?.code ?? '' }, customer);
    t.expect(payloadOf(asked, 'sign-up code requested')['card']).toEqual({ printRunId, serial: 1 });
    await t.run('join', { ...profile, challengeId: challengeOf(asked), code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: true } }, printRun: printRunId, card: first?.code ?? '' }, customer);

    const [run] = await t.show('print-runs', { printRunId });
    t.expect(run).toMatchObject({ ranges: [{ scanned: 1, claimed: 1, voided: 1 }] });
    const card = (run?.['cards'] as Readonly<Record<string, { scans: number; firstScannedAt: string; codeRequestedAt: string; claimedAt: string }>>)[first?.code ?? ''];
    // One a minute: the two opens span one minute, or two when they cross a minute's edge.
    const scans = card?.scans ?? 0;
    t.expect(scans >= 1 && scans <= 2).toBe(true);
    const times = [card?.firstScannedAt, card?.codeRequestedAt, card?.claimedAt].map((at) => Date.parse(at ?? ''));
    t.expect(times.every((at, i) => !Number.isNaN(at) && (i === 0 || at >= (times[i - 1] ?? 0)))).toBe(true);
    await t.run('end campaign', { campaignId });
    await t.run('archive offer', { offerId });
  }),

  check('a flood of join page opens (a card, a made-up code, a shared link) holds up no sign-up: the code is asked for and the join completes in the middle of it, and the card is scanned once a minute', { writes: true }, async (t) => {
    const offerId = String(payloadOf(await t.run('publish offer', { name: 'Check flood 110 g', terms: free(110) }), 'offer published')['offerId']);
    const campaign = { name: 'Check flood', distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [offerId], campaign }), 'campaign set')['campaignId']);
    const made = payloadOf(await t.run('print cards', { campaignId, prefix: 'FLD-', digits: 3, ranges: [{ count: 2, offerId }], secret: `check-flood-secret-${t.freshPhone().slice(-8)}-00000000000` }), 'cards printed');
    const printRunId = String(made['printRunId']);
    const [card, joining] = made['cards'] as readonly { serial: number; code: string }[];
    const flood = Array.from({ length: 120 }, (_, i) =>
      t.run('open join page', i % 3 === 0 ? { source: 'km-trx', printRun: printRunId, card: card?.code ?? '' } : i % 3 === 1 ? { source: 'km-trx', printRun: printRunId, card: '0000000000' } : { source: 'km-hoarding' }, customer),
    );
    const phone = t.freshPhone();
    const { noticeVersion } = await settingsInForce(t);
    const signUp = (async () => {
      const asked = await t.run('start sign-up', { phone, source: 'km-trx', printRun: printRunId, card: joining?.code ?? '' }, customer);
      return t.run('join', { ...profile, challengeId: challengeOf(asked), code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: true } }, printRun: printRunId, card: joining?.code ?? '' }, customer);
    })();
    const [joined, ...opens] = await Promise.all([signUp, ...flood]);
    t.expect(kindsOf(joined)).toEqual(['member joined', 'consent recorded', 'voucher issued', 'card claimed']);
    t.expect(opens.filter((answer) => answer.outcome === 'refused').length).toBe(40);
    t.expect(opens.filter((answer) => answer.outcome === 'accepted').length).toBe(80);
    await t.run('open join page', { source: 'km-trx' }, customer);
    const [run] = await t.show('print-runs', { printRunId });
    const scans = (run?.['cards'] as Readonly<Record<string, { scans: number }>>)[card?.code ?? '']?.scans ?? 0;
    // One a minute: the flood spans one minute, or two when it crosses a minute's edge.
    t.expect(scans >= 1 && scans <= 2).toBe(true);
    await t.run('end campaign', { campaignId });
    await t.run('archive offer', { offerId });
  }),
  check('a print run of cash voucher cards: the cloud makes the codes and answers them once, the run keeps only their keyed hashes with its days and the order types its cards work for, no code of it claims anything, and a serial range is voided', { writes: true }, async (t) => {
    const amount = { benefit: { kind: 'amount off', sen: 5000 }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;
    const offerId = String(payloadOf(await t.run('publish offer', { name: 'Check RM50 card', terms: amount }), 'offer published')['offerId']);
    const soupId = String(payloadOf(await t.run('publish offer', { name: 'Check card soup', terms: { ...amount, benefit: { kind: 'free item', item: 'Soup' } } }), 'offer published')['offerId']);
    const campaign = { name: 'Check cash cards', distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [offerId, soupId], campaign }), 'campaign set')['campaignId']);
    const run = { campaignId, prefix: 'CHK-CV-', digits: 3, ranges: [{ count: 3, offerId }], kind: 'cash voucher card' as const, lastDay: '2099-12-31', orderTypes: ['dine in' as const] };
    // Keys a caller sends in the cloud's field are thrown away: the run holds the cloud's own.
    const theirs = ['a', 'b', 'c'].map((seed) => seed.repeat(64));
    const answer = await t.run('print cards', { ...run, codes: { keyId: 1, keys: theirs } });
    const made = payloadOf(answer, 'cards printed');
    const printRunId = String(made['printRunId']);
    const cashCards = made['cashCards'] as readonly { serial: number; codeKey: string }[];
    t.expect(made).toMatchObject({ kind: 'cash voucher card', lastDay: '2099-12-31', orderTypes: ['dine in'], cards: [] });
    t.expect(cashCards.map((card) => card.serial)).toEqual([1, 2, 3]);
    t.expect(cashCards.some((card) => theirs.includes(card.codeKey))).toBe(false);
    const codes = (answer as { readonly minted?: readonly string[] }).minted ?? [];
    t.expect(codes.length).toBe(3);
    t.expect(codes.every((code) => /^[0-9A-HJKMNP-TV-Z]{10}$/.test(code))).toBe(true);
    // The event and the row hold no code, in any spelling.
    const [row] = await t.show('print-runs', { printRunId });
    t.expect(row).toMatchObject({ kind: 'cash voucher card', lastDay: '2099-12-31', orderTypes: ['dine in'], cards: {}, cashCards: [{ serial: 1, voidedAt: null }, { serial: 2, voidedAt: null }, { serial: 3, voidedAt: null }] });
    const kept = JSON.stringify([made, row]).toUpperCase();
    t.expect(codes.some((code) => kept.includes(code))).toBe(false);
    // A cash voucher card is no claim card: its code signs nobody up and records no scan.
    t.expect(await t.run('open join page', { source: 'km-trx', printRun: printRunId, card: codes[0] ?? '' }, customer)).toBeRefused('unknown card');
    const asked = await t.run('start sign-up', { phone: t.freshPhone(), source: 'km-trx', printRun: printRunId, card: codes[0] ?? '' }, customer);
    t.expect(payloadOf(asked, 'sign-up code requested')['card']).toBe(null);
    // The days must be able to work, and the voucher is a fixed amount.
    t.expect(await t.run('print cards', { ...run, lastDay: '2020-01-01' })).toBeRefused('last day passed');
    t.expect(await t.run('print cards', { ...run, firstDay: '2099-12-31', lastDay: '2099-12-30' })).toBeRefused('last day before first day');
    t.expect(await t.run('print cards', { ...run, ranges: [{ count: 1, offerId: soupId }] })).toBeRefused('not a fixed amount');
    t.expect(kindsOf(await t.run('void cards', { printRunId, firstSerial: 2, lastSerial: 3 }))).toEqual(['cards voided']);
    t.expect((await t.show('print-runs', { printRunId }))[0]).toMatchObject({ ranges: [{ from: 1, to: 3, voided: 2 }] });
    await t.run('end campaign', { campaignId });
    await t.run('archive offer', { offerId });
    await t.run('archive offer', { offerId: soupId });
  }),
]);
