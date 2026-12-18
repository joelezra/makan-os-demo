import { describe, expect, it } from 'vitest';
import { GROUP_ROW, buildRegistry, rebuild } from '@makan/contracts';
import { fixtureStream, projectionContract, type FixtureEvent, type FixtureOutlet } from '@makan/contracts/testing';
import { feature as crm } from '../index.ts';
import { campaignIndex, billRewardOffers, formerTiers, membershipPictures, programme, programmeRevisions, campaignResults, campaignRuns, campaigns, codeDelivery, printRuns, crmSettings, draws, lapseCalendar, memberActivity, segments, identifications, inviteCodeOf, inviteCodes, invites, member, memberCount, membership, offerImages, offers, signUpCodes, signUps, voucherStations, vouchers, voucherHolds, openVoucherHolds, draftVouchers, receiptVouchers, memberVouchers, receiptKeyOf, cardStates, openCardHolds, cardKeyOf, voucherHistory, cardHistory, voucherReferenceOf } from '../projections.ts';
import { DEFAULT_CRM_SETTINGS } from '../values.ts';
import { CardHeld } from '../events.ts';
import { RedeemCardAtPayment, RedeemVoucherAtPayment } from '../commands.ts';
import { OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { OPENING_CAMPAIGN_ID, b1, c1, c2, d1, eventCampaign, i1, j1, j2, k1, k2, k3, o1, OFFER_PICTURE, r1, s1, sleepers, outlet1, rm5Terms, rm10Terms, groupId, signUpFixtureStream, t, trx, v1, v2, v3, v4, dA, dB, i2, i3, b2, f1, f2, cashbackBill, tierMini, tierBaby, aProgramme, testOutlet } from './fixtures.ts';

/**
 * ADR 0005 A.5: every projection has a rebuild path and a test that the
 * incrementally maintained result equals the rebuilt one. The kit supplies the
 * test once; each feature only supplies a fixture stream that touches every
 * kind the projection consumes, including the event order a real commit
 * produces (joined, consent, voucher in one decision).
 */
describe('crm projections', () => {
  for (const projection of crm.projections) {
    it(`${projection.name}: incremental equals rebuilt, and every consumed kind appears in the fixture`, () => {
      projectionContract(projection, signUpFixtureStream());
    });
  }

  it('sign-ups: a repeat request on the same challenge counts, a send clears the last failure but keeps when it was, a join sets joinedAs', () => {
    const rows = rebuild(signUps, signUpFixtureStream());
    expect(rows.get(c1)).toEqual({ challengeId: c1, source: 'poster-a', startedAt: t('10:00'), codesRequested: 1, codesSent: 1, lastDeliveryFailure: null, lastFailure: null, wrongCodes: 1, joinedAs: j1 });
    expect(rows.get(c2)).toEqual({ challengeId: c2, source: 'poster-b', startedAt: t('12:00'), codesRequested: 2, codesSent: 1, lastDeliveryFailure: null, lastFailure: { reason: 'gateway down', at: t('12:00') }, wrongCodes: 0, joinedAs: j2 });
  });

  it('sign-ups: a failed delivery is the last failure until a send succeeds', () => {
    const stream = signUpFixtureStream();
    const rows = rebuild(signUps, stream.slice(0, stream.findIndex((e) => e.kind === 'sign-up code not delivered') + 1));
    expect(rows.get(c2)).toMatchObject({ codesRequested: 1, codesSent: 0, lastDeliveryFailure: 'gateway down', joinedAs: null });
  });

  it('code-delivery: each request is sending until its outcome; a failed send reads not delivered until the next request is sent', () => {
    const stream = signUpFixtureStream();
    const upTo = (kind: string) => rebuild(codeDelivery, stream.slice(0, stream.findIndex((e) => e.kind === kind) + 1));
    expect(upTo('sign-up code not delivered').get(c2)).toEqual({ challengeId: c2, delivery: 'not delivered' });
    expect(rebuild(codeDelivery, stream).get(c1)).toEqual({ challengeId: c1, delivery: 'sent' });
    expect(rebuild(codeDelivery, stream).get(c2)).toEqual({ challengeId: c2, delivery: 'sent' });
  });

  it('members: one row per member with consent and voucher; a withdrawal turns off its marketing channel only, and says when', () => {
    const rows = rebuild(member, signUpFixtureStream());
    expect(rows.get(j1)).toEqual({
      memberId: j1,
      joinedAt: t('10:03'),
      memberNumber: 100001,
      source: 'poster-a',
      utm: null,
      language: null,
      nameGiven: true,
      birthdayGiven: false,
      consent: { noticeVersion: 'ngj-draft-2026-10', recordedAt: t('10:03'), channels: { whatsapp: false, sms: true }, withdrawnAt: { whatsapp: t('13:00') } },
      vouchers: 2,
      erasedAt: null,
      erased: false,
      entered: [OPENING_CAMPAIGN_ID, k2],
      passIssuedAt: t('10:03'),
      referredBy: null,
      referralQualifiedAt: null,
      redeemed: 2,
      taken: { [OPENING_CAMPAIGN_ID]: { times: 1, lastCommandId: j1, offers: { '01920000-0000-7000-8000-000000000002': 1 } }, [k2]: { times: 1, lastCommandId: '00000000-0000-7000-9000-000000000022', offers: { '01920000-0000-7000-8000-000000000002': 1 } } },
      visitDays: ['2026-10-19'],
      visits: 1,
      lastVisit: { at: t('17:39'), day: '2026-10-19', outletId: outlet1 },
      visitsByOutlet: { [outlet1]: 1 },
    });
    expect(rows.get(j2)).toMatchObject({ vouchers: 2, entered: [OPENING_CAMPAIGN_ID, k1], passIssuedAt: null, referredBy: j1, redeemed: 0, utm: { source: 'mall-poster', medium: 'print', campaign: 'poster-b' } });
    expect(rows.size).toBe(2);
  });

  it('members: an erased member keeps its row by id, marked with when it was erased; the row never held a phone, name or birthday to remove', () => {
    const rows = rebuild(member, signUpFixtureStream());
    expect(rows.get(j2)).toMatchObject({ memberId: j2, source: 'poster-b', erasedAt: t('14:00'), erased: true });
    // Joel, 2026-10-12: an erased member reads as withdrawn on every channel; the notice version and time stay, and the log keeps the consent as proof.
    expect(rows.get(j2)?.consent).toEqual({ noticeVersion: 'ngj-2026-11', recordedAt: t('12:06'), channels: { whatsapp: false, sms: false }, withdrawnAt: {} });
    expect(Object.keys(rows.get(j2) ?? {}).sort()).toEqual(['birthdayGiven', 'consent', 'entered', 'erased', 'erasedAt', 'joinedAt', 'language', 'memberId', 'memberNumber', 'nameGiven', 'passIssuedAt', 'redeemed', 'referralQualifiedAt', 'referredBy', 'source', 'taken', 'utm', 'visitDays', 'visits', 'visitsByOutlet', 'vouchers', 'lastVisit'].sort());
  });

  it('members: visits are business days at a station, the last one with its day and outlet, by outlet; an erasure clears them', () => {
    const orchard = '0192a1b2-0000-7000-8000-00000000a002';
    const at = (outletId: string, date: string) => ({ outletId, businessDay: { date, timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } });
    const identified = (n: number, memberId: string, when: string, outlet: ReturnType<typeof at>) => ({ kind: 'member identified', payload: { identificationId: `0192a1b2-0000-7000-8000-0000000f000${String(n)}`, memberId, memberNumber: null, stationId: null, draftId: null }, at: when, outlet });
    const joined = (memberId: string, when: string) => [
      { kind: 'member joined', payload: { memberId, challengeId: c1, source: 'poster-a', nameGiven: true, birthdayGiven: false }, at: when, commandId: memberId },
      { kind: 'consent recorded', payload: { memberId, noticeVersion: 'ngj-2026-11', channels: { whatsapp: true, sms: false } }, at: when, commandId: memberId },
    ];
    const rows = rebuild(
      member,
      fixtureStream(crm, groupId, [
        ...joined(j1, t('09:00')),
        ...joined(j2, t('09:01')),
        identified(1, j1, t('10:40'), at(outlet1, '2026-10-19')),
        // The same business day at another outlet: no second visit, but the last outlet moves.
        identified(2, j1, t('18:00'), at(orchard, '2026-10-19')),
        identified(3, j1, '2026-10-21T12:00:00+08:00', at(outlet1, '2026-10-21')),
        identified(4, j1, '2026-10-24T19:30:00+08:00', at(orchard, '2026-10-24')),
        identified(5, j1, '2026-10-26T01:30:00+08:00', at(orchard, '2026-10-25')),
        identified(6, j2, t('11:00'), at(outlet1, '2026-10-19')),
        { kind: 'member erased', payload: { memberId: j2 }, at: t('14:00') },
      ] satisfies FixtureEvent[]),
    );
    expect(rows.get(j1)).toMatchObject({
      visitDays: ['2026-10-19', '2026-10-21', '2026-10-24', '2026-10-25'],
      visits: 4,
      lastVisit: { at: '2026-10-26T01:30:00+08:00', day: '2026-10-25', outletId: orchard },
      visitsByOutlet: { [outlet1]: 2, [orchard]: 2 },
    });
    expect(rows.get(j2)).toMatchObject({ visitDays: [], visits: 0, lastVisit: null, visitsByOutlet: {} });
    // A row folded before visits were kept reads as no visits.
    const older = Object.fromEntries(Object.entries(rows.get(j1) ?? {}).filter(([key]) => !['visitDays', 'visits', 'lastVisit', 'visitsByOutlet'].includes(key)));
    expect(member.row.parse(older)).toMatchObject({ visitDays: [], visits: 0, lastVisit: null, visitsByOutlet: {} });
  });

  it('members: visits count the business days member-activity counts, when outlets with different reporting hours make the days arrive out of order', () => {
    const outletA = '0192a1b2-0000-7000-8000-00000000a00a';
    const outletB = '0192a1b2-0000-7000-8000-00000000a00b';
    const atA = { outletId: outletA, businessDay: { date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } };
    const atB = { outletId: outletB, businessDay: { date: '2026-10-20', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } };
    const identified = (n: number, when: string, outlet: FixtureOutlet): FixtureEvent => ({ kind: 'member identified', payload: { identificationId: `0192a1b2-0000-7000-8000-0000000e000${String(n)}`, memberId: j1, memberNumber: null, stationId: null, draftId: null }, at: when, outlet });
    const stream = fixtureStream(crm, groupId, [
      { kind: 'member joined', payload: { memberId: j1, challengeId: c1, source: 'poster-a', nameGiven: true, birthdayGiven: false }, at: '2026-10-19T20:00:00+08:00', commandId: j1 },
      { kind: 'consent recorded', payload: { memberId: j1, noticeVersion: 'ngj-2026-11', channels: { whatsapp: true, sms: false } }, at: '2026-10-19T20:00:00+08:00', commandId: j1 },
      identified(1, '2026-10-20T01:00:00+08:00', atB),
      identified(2, '2026-10-20T02:00:00+08:00', atA),
      identified(3, '2026-10-20T03:00:00+08:00', atB),
    ]);
    const activity = rebuild(memberActivity, stream).get(j1);
    const row = rebuild(member, stream).get(j1);
    expect(activity?.visitDays).toHaveLength(2);
    expect(row).toMatchObject({
      visitDays: ['2026-10-19', '2026-10-20'],
      visits: activity?.visitDays.length,
      lastVisit: { at: '2026-10-20T03:00:00+08:00', day: '2026-10-20', outletId: outletB },
      visitsByOutlet: { [outletA]: 1, [outletB]: 1 },
    });
  });

  it('member-count: bySource and byDate each sum to total, the sign-up history an erasure does not change; erased counts the erased members (Joel, 2026-10-12)', () => {
    const row = rebuild(memberCount, signUpFixtureStream()).get(GROUP_ROW);
    expect(row).toEqual({ total: 2, erased: 1, bySource: { 'poster-a': 1, 'poster-b': 1 }, byDate: { '2026-10-19': 2 }, market: 'MY', lastMemberNumber: 100002, joined: { '2026-10-19': { 'poster-a': 1, 'poster-b': 1 } } });
    expect(Object.values(row?.bySource ?? {}).reduce((a, b) => a + b, 0)).toBe(row?.total);
    expect(Object.values(row?.byDate ?? {}).reduce((a, b) => a + b, 0)).toBe(row?.total);
  });

  it('member-count: joined counts by market date and source together, one entry a date and source however many members; an erasure leaves it (sign-up history)', () => {
    const stream = signUpFixtureStream();
    const beforeErasure = stream.slice(0, stream.findIndex((e) => e.kind === 'member erased'));
    expect(rebuild(memberCount, beforeErasure).get(GROUP_ROW)?.joined).toEqual({ '2026-10-19': { 'poster-a': 1, 'poster-b': 1 } });
    expect(rebuild(memberCount, stream).get(GROUP_ROW)?.joined).toEqual({ '2026-10-19': { 'poster-a': 1, 'poster-b': 1 } });
  });

  it("member-count: a member a test outlet recruited is a member like any other, counted by source and date, and their erasure counts (Joel, 2026-12-12)", () => {
    const [a, b] = ['0192a1b2-0000-7000-8000-00000000d0a1', '0192a1b2-0000-7000-8000-00000000d0a2'];
    const stream = fixtureStream(crm, groupId, [
      { kind: OutletSet.kind, payload: { outletId: testOutlet, brandId: '0192a1b2-0000-7000-8000-00000000a0b1', name: 'KM Test', reportingHour: 4, trading: 'test' }, at: t('09:00') },
      { kind: OutletSet.kind, payload: { outletId: outlet1, brandId: '0192a1b2-0000-7000-8000-00000000a0b1', name: 'TRX', reportingHour: 4 }, at: t('09:00') },
      { kind: 'member joined', payload: { memberId: a, challengeId: c1, memberNumber: 7, source: 'poster-test', outletId: testOutlet, nameGiven: true, birthdayGiven: false }, at: t('10:00'), commandId: a },
      { kind: 'member joined', payload: { memberId: b, challengeId: c2, memberNumber: 8, source: 'poster-trx', outletId: outlet1, nameGiven: true, birthdayGiven: false }, at: t('10:05'), commandId: b },
      { kind: 'member erased', payload: { memberId: a }, at: t('11:00') },
    ], organisation);
    expect(rebuild(memberCount, stream).get(GROUP_ROW)).toEqual({ total: 2, erased: 1, bySource: { 'poster-test': 1, 'poster-trx': 1 }, byDate: { '2026-10-19': 2 }, market: 'MY', lastMemberNumber: 8, joined: { '2026-10-19': { 'poster-test': 1, 'poster-trx': 1 } } });
  });

  it('members: erased is false from the join and true once erased, what the query field erased matches', () => {
    const rows = rebuild(member, signUpFixtureStream());
    expect(rows.get(j1)?.erased).toBe(false);
    expect(rows.get(j2)?.erased).toBe(true);
  });

  it('member-count: byDate is the Malaysian calendar date of the join, so a join at 00:30 in Kuala Lumpur counts on that date', () => {
    const late = signUpFixtureStream().map((event) => (event.kind === 'member joined' && event.commandId === j2 ? { ...event, eventTime: '2026-10-19T16:30:00.000Z' as typeof event.eventTime } : event));
    expect(rebuild(memberCount, late).get(GROUP_ROW)?.byDate).toEqual({ '2026-10-19': 1, '2026-10-20': 1 });
  });

  describe('code-budget', () => {
    const requested = (at: string): FixtureEvent => ({ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null }, at });
    const sent = (at: string): FixtureEvent => ({ kind: 'sign-up code sent', payload: { challengeId: c1, channel: 'sms' }, at });
    const failed = (at: string): FixtureEvent => ({ kind: 'sign-up code not delivered', payload: { challengeId: c1, channel: 'sms', reason: 'gateway down' }, at });
    const budget = (maxCodesPerDay: number, at: string): FixtureEvent => ({ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, maxCodesPerDay } }, at });
    const rowOf = (events: FixtureEvent[]) => rebuild(signUpCodes, fixtureStream(crm, groupId, events, organisation)).get(GROUP_ROW);

    it('counts the codes asked for on the market date, when each request is accepted, whether or not its send has happened yet, and a new date starts again', () => {
      expect(rowOf([requested(t('10:00')), requested(t('10:00')), failed(t('10:00')), sent(t('10:01'))])).toEqual({ market: 'MY', day: '2026-10-19', codes: 2, notDelivered: 1, budget: DEFAULT_CRM_SETTINGS.maxCodesPerDay, pausedOn: null });
      expect(rowOf([requested(t('10:01')), requested(t('23:59')), requested('2026-10-20T00:01:00+08:00')])).toMatchObject({ day: '2026-10-20', codes: 1 });
    });

    it('counts the sends not delivered on the market date, which a later send does not clear, and a new date starts again', () => {
      expect(rowOf([requested(t('10:00')), failed(t('10:00')), requested(t('10:01')), failed(t('10:01')), requested(t('10:02')), sent(t('10:02'))])).toMatchObject({ day: '2026-10-19', codes: 3, notDelivered: 2 });
      expect(rowOf([requested(t('10:00')), failed(t('10:00')), requested('2026-10-20T00:01:00+08:00'), sent('2026-10-20T00:01:00+08:00')])).toMatchObject({ day: '2026-10-20', codes: 1, notDelivered: 0 });
      expect(rowOf([requested(t('23:59')), failed('2026-10-20T00:01:00+08:00')])).toMatchObject({ day: '2026-10-20', codes: 0, notDelivered: 1 });
    });

    it('keeps the budget in force: raising it past the day\'s count clears the warning, lowering it below the count shows it', () => {
      const reached = [budget(2, t('09:00')), requested(t('10:00')), requested(t('10:01')), { kind: 'sign-up codes paused', payload: { day: '2026-10-19', budget: 2 }, at: t('10:01') } satisfies FixtureEvent];
      expect(rowOf(reached)).toMatchObject({ codes: 2, budget: 2, pausedOn: '2026-10-19' });
      const raised = rowOf([...reached, budget(20, t('10:30'))]);
      expect(raised).toMatchObject({ codes: 2, budget: 20 });
      expect((raised?.codes ?? 0) >= (raised?.budget ?? 0)).toBe(false);
      const lowered = rowOf([budget(20, t('09:00')), requested(t('10:00')), requested(t('10:01')), requested(t('10:02')), budget(2, t('10:30'))]);
      expect(lowered).toMatchObject({ codes: 3, budget: 2, pausedOn: null });
      expect((lowered?.codes ?? 0) >= (lowered?.budget ?? 0)).toBe(true);
    });
  });

  it('offers: the current revision of each offer, archived when taken out of the catalogue', () => {
    const rows = rebuild(offers, signUpFixtureStream());
    expect(rows.get(o1)).toEqual({ offerId: o1, name: 'RM10 off lunch', revision: 3, terms: rm10Terms, publishedAt: t('12:50'), archivedAt: t('15:10'), image: OFFER_PICTURE });
  });

  it('bill-reward-offers: a kiosk bill offers its rewards once, and the row says who collected it, at which tier and when', () => {
    expect([...rebuild(billRewardOffers, signUpFixtureStream()).values()]).toMatchObject([{ billId: cashbackBill, outletId: outlet1, businessDate: '2026-10-19', paidSen: 1540, revision: 1, promisedSen: 8, amounts: [{ cashbackSen: 8 }, { cashbackSen: 16 }], test: false, collected: { memberId: j1, tierId: tierMini, cashbackSen: 8, at: t('18:12') } }]);
  });

  it('programme: the one in force, and a ladder for each publish that changed the tiers only', () => {
    expect(rebuild(programme, signUpFixtureStream()).get(GROUP_ROW)).toMatchObject({
      live: { revision: 2, rounding: 'half up' },
      publishedAt: t('18:20'),
      ladders: [{ revision: 1, at: t('18:05'), tiers: [{ tierId: tierMini, fromSpendSen: 0 }, { tierId: tierBaby, fromSpendSen: 1500 }], moved: [] }],
    });
  });

  it('programme-revisions: every version as it was published', () => {
    expect([...rebuild(programmeRevisions, signUpFixtureStream()).values()]).toMatchObject([
      { revision: 1, publishedAt: t('18:05'), programme: aProgramme(1) },
      { revision: 2, publishedAt: t('18:20'), programme: { ...aProgramme(2), rounding: 'half up' } },
    ]);
  });

  describe("the settings a live group's log already holds: points rules set before the programme", () => {
    const badge = '0192a1b2-0000-7000-8000-00000000b001.png';
    const mascot = '0192a1b2-0000-7000-8000-00000000b002.png';
    const points = { pointsPerUnit: 2, senPerPoint: 5, tiers: [{ name: 'Mala Mini', from: 0, badge, cashbackBasisPoints: 50 }, { name: 'Mala Baby', from: 201 }], cashbackIcon: badge, mascot };
    const settings = { ...DEFAULT_CRM_SETTINGS, points };
    const withPoints = (): FixtureEvent[] => [{ kind: 'crm settings changed', payload: { settings }, at: t('09:00') }];

    it('replay whole, keep the pictures, and show the same tiers until the first publish; nothing is earned by them', () => {
      const stream = fixtureStream(crm, groupId, withPoints());
      expect(rebuild(crmSettings, stream).get(GROUP_ROW)?.settings.points).toEqual(points);
      expect(rebuild(membershipPictures, stream).get(GROUP_ROW)).toEqual({ pictures: { cashbackIcon: badge, mascot } });
      expect(rebuild(programme, stream).size).toBe(0);
      expect(rebuild(formerTiers, stream).get(GROUP_ROW)).toEqual({ tiers: [{ tierId: 'former-0', name: { en: 'Mala Mini' }, badge, fromSpendSen: 0, gives: [{ kind: 'cashback', rateBp: 50 }] }, { tierId: 'former-1', name: { en: 'Mala Baby' }, fromSpendSen: 10_050, gives: [] }] });
      expect(rebuild(formerTiers, fixtureStream(crm, groupId, [{ kind: 'crm settings changed', payload: { settings: DEFAULT_CRM_SETTINGS }, at: t('09:00') }])).get(GROUP_ROW)).toEqual({ tiers: null });
    });

    it("the group's own pictures take their place once set", () => {
      const own: FixtureEvent = { kind: 'crm settings changed', payload: { settings: { ...settings, pictures: { mascot: badge } } }, at: t('10:00') };
      expect(rebuild(membershipPictures, fixtureStream(crm, groupId, [...withPoints(), own])).get(GROUP_ROW)).toEqual({ pictures: { mascot: badge } });
    });
  });

  it("offer-images: each offer's picture, by offer", () => {
    expect([...rebuild(offerImages, signUpFixtureStream()).values()]).toEqual([{ offerId: o1, image: OFFER_PICTURE }]);
  });

  it('membership: a member holds their number from the join, or from the backfill when they joined before numbers, and the cashback, spend and tier of the kiosk bills they collected', () => {
    const rows = rebuild(membership, signUpFixtureStream());
    expect(rows.get(j1)).toMatchObject({ memberId: j1, memberNumber: 100001, joinedAt: t('10:03'), cashbackSen: 8, spendSen: 1540, tier: { tierId: tierBaby, revision: 1 } });
    expect(rows.get(j2)).toMatchObject({ memberId: j2, memberNumber: 100002, cashbackSen: 0, spendSen: 0, tier: null });
  });

  it('campaigns: the campaign with the offers it gives, each at its revision with its terms, ended or not', () => {
    const rows = rebuild(campaigns, signUpFixtureStream());
    expect(rows.get(k1)).toEqual({ campaignId: k1, revision: 1, campaign: eventCampaign, offers: [{ offer: { offerId: o1, revision: 2 }, name: 'RM5 off lunch', terms: rm5Terms }], setAt: t('11:20'), endedAt: t('15:00') });
  });

  it('campaign set v1 named one offer and no rule: it reads as a campaign of that one offer, rule all', () => {
    const read = buildRegistry([crm]).eventAsRead('campaign set', 1, { campaignId: k1, revision: 1, campaign: { ...eventCampaign, rule: undefined }, offer: { offerId: o1, revision: 2 }, terms: rm5Terms });
    expect(read?.payload).toEqual({ campaignId: k1, revision: 1, campaign: eventCampaign, offers: [{ offer: { offerId: o1, revision: 2 }, name: 'Opening week', terms: rm5Terms }] });
  });

  it('print-runs: each range counts its cards scanned, claimed and voided, and each card holds its scans, the first code asked for with it and who claimed it', () => {
    expect(rebuild(printRuns, signUpFixtureStream()).get(b1)).toEqual({
      printRunId: b1,
      campaignId: k1,
      prefix: 'KM-TRX-',
      digits: 4,
      ranges: [{ from: 1, to: 2, offerId: o1, label: 'Mala', scanned: 1, claimed: 1, redeemed: 0, voided: 1 }],
      cards: {
        ABCDEFGHJK: { serial: 1, scans: 2, firstScannedAt: t('11:40'), lastScannedAt: t('11:50'), codeRequestedAt: t('12:00'), claimedBy: j2, claimedAt: t('12:20'), voidedAt: null },
        BCDEFGHJKM: { serial: 2, scans: 0, firstScannedAt: null, lastScannedAt: null, codeRequestedAt: null, claimedBy: null, claimedAt: null, voidedAt: t('12:25') },
      },
      kind: 'claim card',
      firstDay: null,
      lastDay: null,
      orderTypes: null,
      cashCards: [],
      heldSerials: [],
      redeemedAgain: 0,
      madeAt: t('11:35'),
    });
  });

  it('voucher-stations and draws: the campaign a voucher station draws from, and each draw with where it was made and who claimed it', () => {
    expect(rebuild(voucherStations, signUpFixtureStream()).get('trx-voucher')).toEqual({ stationId: 'trx-voucher', campaignId: k1, setAt: t('11:25') });
    expect(rebuild(draws, signUpFixtureStream()).get(d1)).toEqual({ drawId: d1, campaignId: k1, stationId: 'trx-voucher', outletId: outlet1, offerIds: [o1], drawnAt: t('11:30'), claimedBy: j2, claimedAt: t('12:06') });
  });

  it('campaign-index: an open campaign counts what it gave and is found by its source tag; an ended one is gone', () => {
    const stream = signUpFixtureStream();
    const open = rebuild(campaignIndex, stream.filter((e) => e.kind !== 'campaign ended')).get(GROUP_ROW);
    expect(open?.bySource).toEqual({ 'km-opening': k1 });
    expect((open?.open as Record<string, unknown> | undefined)?.[k1]).toMatchObject({ issued: 1, faceSenIssued: 1000 });
    expect((open?.open as Record<string, unknown> | undefined)?.[OPENING_CAMPAIGN_ID]).toBeUndefined();
    expect(rebuild(campaignIndex, stream).get(GROUP_ROW)).toEqual({ open: {}, bySource: {}, referral: null });
  });

  it('vouchers: one row per voucher with its campaign, terms as given and why; newest first', () => {
    const rows = rebuild(vouchers, signUpFixtureStream());
    expect([...rows.keys()].sort()).toEqual([v1, v2, v3, v4]);
    expect(rows.get(v3)).toMatchObject({ memberId: j2, campaignId: k1, offer: { offerId: o1, revision: 3 }, terms: rm10Terms, why: { kind: 'drawn', stationId: 'trx-voucher' }, drawId: d1, status: 'revoked', revoked: { at: t('13:30'), reason: 'issued in error' }, expiresAt: '2026-10-26T23:59:59.999+08:00', revisedAt: t('12:50') });
    expect(rows.get(v1)).toMatchObject({ revisedAt: null });
    expect(rows.get(v1)).toMatchObject({ status: 'redeemed', redeemed: { at: t('10:41'), outletId: outlet1, stationId: 'trx-front', identificationId: i1 } });
    expect(rows.get(v1)).toMatchObject({ memberId: j1, campaignId: OPENING_CAMPAIGN_ID, why: { kind: 'joined' }, viewedAt: t('10:30') });
    expect(rows.get(v2)).toMatchObject({ viewedAt: null, status: 'lapsed', lapsedAt: '2026-11-18T05:00:00+08:00' });
  });

  it('an offer published again before vouchers followed revisions (no voucher revised) leaves the voucher as given: history replays the same', () => {
    const stream = signUpFixtureStream().filter((e) => e.kind !== 'voucher revised' && e.kind !== 'offer revised');
    expect(rebuild(vouchers, stream).get(v3)).toMatchObject({ offer: { offerId: o1, revision: 2 }, terms: rm5Terms, expiresAt: '2026-10-25T23:59:59.999+08:00', revisedAt: null });
    expect(rebuild(campaignResults, stream).get(k1)).toMatchObject({ faceSenIssued: 500, faceSenIssuedByOffer: { [o1]: 500 } });
    expect(rebuild(lapseCalendar, stream).get('2026-10-26')).toBeUndefined();
  });

  it('lapse-calendar: a revised voucher is listed at its new last day too, once', () => {
    const rows = rebuild(lapseCalendar, signUpFixtureStream());
    expect(rows.get('2026-10-26')).toEqual({ date: '2026-10-26', voucherIds: [v3] });
    expect(rows.get('2026-10-25')?.voucherIds).toContain(v3);
  });

  it('voucher issued v1, the opening voucher before campaigns, reads as the latest version of the opening campaign with the member id as its voucher id', () => {
    const read = buildRegistry([crm]).eventAsRead('voucher issued', 1, { memberId: j1, voucher: 'opening', expiresAt: '2026-11-18T12:06:00+08:00' });
    expect(read?.event.kindVersion).toBe(5);
    expect(read?.payload).toMatchObject({ voucherId: j1, memberId: j1, campaignId: OPENING_CAMPAIGN_ID, expiresAt: '2026-11-18T12:06:00+08:00', why: { kind: 'joined' } });
  });

  it('voucher issued v2 named no campaign: it reads with the generic word, and keeps the name when it had one', () => {
    const registry = buildRegistry([crm]);
    const v2 = { voucherId: v1, memberId: j1, campaignId: k1, offer: { offerId: k1, revision: 1 }, terms: rm5Terms, validFrom: null, expiresAt: null, why: { kind: 'joined' }, personalisation: null, send: null };
    expect(registry.eventAsRead('voucher issued', 2, v2)?.payload).toMatchObject({ campaignName: 'Voucher' });
    expect(registry.eventAsRead('voucher issued', 2, { ...v2, campaignName: 'Lunch' })?.payload).toMatchObject({ campaignName: 'Lunch' });
  });

  it("a kiosk's voucher hold: a lapsed draft's late redeem takes the voucher from the draft that holds it, and that draft's own redeem is kept as again, never counted as a use", () => {
    const stream = signUpFixtureStream();
    expect(rebuild(voucherHolds, stream).get(v4)).toMatchObject({
      // dA's late redeem lapsed dB's hold; once dB's own redeem landed, it waits on nothing.
      hold: null,
      lapsed: [],
      redeemed: { draftId: dA, stationId: 'trx-kiosk-1', outletId: outlet1, receiptNumber: 'U1-20261019-0001', discountSen: 700 },
      again: [{ draftId: dB, receiptNumber: 'U2-20261019-0001', discountSen: 700 }],
    });
    expect(rebuild(openVoucherHolds, stream).get(GROUP_ROW)).toEqual({ holds: {} });
    expect(rebuild(draftVouchers, stream).get(dA)).toEqual({ draftId: dA, card: { held: null, redeemed: null, lapsed: null }, voucher: { held: null, redeemed: v4, lapsed: null } });
    expect(rebuild(draftVouchers, stream).get(dB)).toEqual({ draftId: dB, card: { held: null, redeemed: null, lapsed: null }, voucher: { held: null, redeemed: v4, lapsed: null } });
    // Before dB's own redeem lands, the lapse dA's redeem raised has already freed dB to hold another voucher; its keep-alive is refused `hold lapsed`.
    const beforeAgain = stream.filter((event) => event.kind !== 'voucher redeemed' || (event.payload as { atPayment: { draftId: string } | null }).atPayment?.draftId !== dB);
    expect(rebuild(draftVouchers, beforeAgain).get(dB)).toEqual({ draftId: dB, card: { held: null, redeemed: null, lapsed: null }, voucher: { held: null, redeemed: null, lapsed: v4 } });
    expect(rebuild(voucherHolds, beforeAgain).get(v4)).toMatchObject({ hold: null, lapsed: [{ draftId: dB }], again: [] });
    expect(rebuild(receiptVouchers, stream).get(receiptKeyOf(outlet1, 'U1-20261019-0001'))).toEqual({ outletId: outlet1, receiptNumber: 'U1-20261019-0001', card: null, voucherId: v4 });
    expect(rebuild(vouchers, stream).get(v4)).toMatchObject({ status: 'redeemed', redeemed: { stationId: 'trx-kiosk-1', identificationId: i2 } });
    // The kiosk that scanned j1 last, by that scan and its draft, reads the vouchers j1 can still use: none left.
    expect(rebuild(memberVouchers, stream).get(j1)).toEqual({ memberId: j1, stationId: 'trx-kiosk-2', identificationId: i3, draftId: dB, vouchers: [] });
  });

  it("a kiosk's voucher hold: a late kiosk redeem after a counter use is kept as again, never as the first use", () => {
    const fixture = signUpFixtureStream();
    const held = fixture.find((event) => event.kind === 'voucher held' && (event.payload as { draftId: string }).draftId === dA);
    const used = fixture.find((event) => event.kind === 'voucher redeemed' && (event.payload as { atPayment: { draftId: string } | null }).atPayment?.draftId === dA);
    if (held === undefined || used === undefined) throw new Error('fixture lost its kiosk hold');
    const atCounter = { ...(used.payload as object), identificationId: i1, stationId: 'trx-front', atPayment: null };
    const late = { ...(used.payload as object), atPayment: { draftId: dA, receiptNumber: 'U1-20261019-0001', discountSen: 700, again: true } };
    const stream = fixtureStream(crm, groupId, [
      { kind: 'voucher held', payload: held.payload, at: t('12:00'), outlet: trx },
      { kind: 'voucher hold lapsed', payload: { voucherId: v4, memberId: j1, draftId: dA, stationId: 'trx-kiosk-1' }, at: t('12:06') },
      { kind: 'voucher redeemed', payload: atCounter, at: t('12:10'), outlet: trx },
      { kind: 'voucher redeemed', payload: late, at: t('12:15'), outlet: trx },
    ]);
    expect(rebuild(voucherHolds, stream).get(v4)).toMatchObject({ hold: null, lapsed: [], redeemed: null, again: [{ draftId: dA, receiptNumber: 'U1-20261019-0001', discountSen: 700, at: t('12:15') }] });
  });

  it('a receipt number stored before the full one was asked for still reads; a redeem at payment names the full one', () => {
    const registry = buildRegistry([crm]);
    const stored = { printRunId: b2, serial: 2, draftId: f1, stationId: 'trx-kiosk-1', receiptNumber: 'U1-000123', offer: { offerId: o1, revision: 3 }, faceSen: 5000, discountSen: 1610, again: false };
    expect(registry.eventAsRead('card redeemed', 1, stored)?.payload).toMatchObject({ receiptNumber: 'U1-000123', campaignId: null, range: null });
    const card = { card: { printRunId: b2, serial: 2 }, draftId: f1, discountSen: 1610 };
    expect(RedeemCardAtPayment.schema.safeParse({ ...card, receiptNumber: 'U1-000123' }).success).toBe(false);
    expect(RedeemCardAtPayment.schema.safeParse({ ...card, receiptNumber: 'U1-20261019-0123' }).success).toBe(true);
    const voucher = { voucherId: v4, draftId: dA, discountSen: 700 };
    expect(RedeemVoucherAtPayment.schema.safeParse({ ...voucher, receiptNumber: 'U1-000123' }).success).toBe(false);
    expect(RedeemVoucherAtPayment.schema.safeParse({ ...voucher, receiptNumber: 'U1-20261019-0001' }).success).toBe(true);
  });

  it('a cash voucher card and a member\'s voucher share the per-draft and per-receipt records, each draft and receipt naming only the kind it used', () => {
    const stream = signUpFixtureStream();
    expect(rebuild(draftVouchers, stream).get(f1)).toEqual({ draftId: f1, card: { held: null, redeemed: { printRunId: b2, serial: 2 }, lapsed: null }, voucher: { held: null, redeemed: null, lapsed: null } });
    // f2's hold lapsed: it holds nothing now and used nothing, so it may take a card or a voucher; its keep-alive is refused `hold lapsed`.
    expect(rebuild(draftVouchers, stream).get(f2)).toEqual({ draftId: f2, card: { held: null, redeemed: null, lapsed: { printRunId: b2, serial: 3 } }, voucher: { held: null, redeemed: null, lapsed: null } });
    expect(rebuild(receiptVouchers, stream).get(receiptKeyOf(outlet1, 'U1-20261019-0123'))).toEqual({ outletId: outlet1, receiptNumber: 'U1-20261019-0123', card: { printRunId: b2, serial: 2 }, voucherId: null });
  });

  it("a kiosk's voucher hold: while a draft holds it, the kiosk read and the sweep's list show the draft", () => {
    const stream = signUpFixtureStream();
    const upTo = stream.slice(0, stream.findIndex((event) => event.kind === 'voucher held' && (event.payload as { draftId: string }).draftId === dB) + 1);
    expect(rebuild(openVoucherHolds, upTo).get(GROUP_ROW)).toEqual({ holds: { [v4]: { voucherId: v4, draftId: dB, stationId: 'trx-kiosk-2', heldAt: t('17:40'), holdSeconds: 600, businessDay: trx.businessDay.date, keptAt: null, pinnedAt: null } } });
    expect(rebuild(memberVouchers, upTo).get(j1)?.vouchers).toMatchObject([{ voucherId: v4, hold: { draftId: dB, stationId: 'trx-kiosk-2' } }]);
    expect(rebuild(voucherHolds, upTo).get(v4)).toMatchObject({ hold: { draftId: dB, holdSeconds: 600 }, lapsed: [{ draftId: dA }], redeemed: null });
  });

  it("a kiosk's keep-alive moves its hold's last keep, and the first paying keep pins it for good, whatever later keeps say", () => {
    const stream = signUpFixtureStream();
    const through = (draftId: string, minute: string) => stream.slice(0, stream.findIndex((event) => event.kind === 'draft holds kept' && (event.payload as { draftId: string }).draftId === draftId && event.eventTime === t(minute)) + 1);
    // dB kept its voucher at 17:41, paid at 17:42 and was kept again at 17:43, not paying: the pin stays.
    expect(rebuild(voucherHolds, through(dB, '17:43')).get(v4)).toMatchObject({ hold: { draftId: dB, holdSeconds: 600, keptAt: t('17:43'), pinnedAt: t('17:42') } });
    expect(rebuild(openVoucherHolds, through(dB, '17:43')).get(GROUP_ROW)?.holds[v4]).toMatchObject({ keptAt: t('17:43'), pinnedAt: t('17:42') });
    expect(rebuild(voucherHolds, through(dB, '17:41')).get(v4)).toMatchObject({ hold: { keptAt: t('17:41'), pinnedAt: null } });
    // f1 kept its card at 17:11, not paying; a keep of a voucher touches no card.
    const card2 = cardKeyOf({ printRunId: b2, serial: 2 });
    expect(rebuild(cardStates, through(f1, '17:11')).get(card2)?.hold).toMatchObject({ draftId: f1, holdSeconds: 330, keptAt: t('17:11'), pinnedAt: null });
    expect(rebuild(openCardHolds, through(f1, '17:11')).get(GROUP_ROW)?.holds[card2]).toMatchObject({ keptAt: t('17:11'), pinnedAt: null });
  });

  it("an old `card held` reads its hold in seconds: v1's holdMinutes times 60", () => {
    const older = { printRunId: b2, serial: 2, serialText: 'KM-CV-0002', draftId: f1, stationId: 'trx-kiosk-1', orderType: 'dine in', offer: { offerId: o1, revision: 3 }, offerName: 'RM50 Cash Voucher', faceSen: 5000, minSpendSen: null, foodOnly: false };
    expect(CardHeld.upcast[1]?.({ ...older, holdMinutes: 120 })).toEqual({ ...older, holdSeconds: 7200 });
  });

  it("voucher-history: a kiosk voucher's steps in order: held, let go, held again, its hold lapsed, held at another kiosk, then used with receipt and discount, and used again on a second bill", () => {
    const steps = rebuild(voucherHistory, signUpFixtureStream()).get(v4)?.steps ?? [];
    expect(steps.map((step) => step.kind)).toEqual(['issued', 'held', 'released', 'held', 'hold lapsed', 'held', 'hold lapsed', 'redeemed', 'redeemed']);
    expect(steps[2]).toMatchObject({ kind: 'released', stationId: 'trx-kiosk-1', draftId: dA, reason: 'removed' });
    expect(steps[5]).toMatchObject({ kind: 'held', outletId: outlet1, stationId: 'trx-kiosk-2', draftId: dB });
    expect(steps.slice(7)).toMatchObject([
      { kind: 'redeemed', outletId: outlet1, stationId: 'trx-kiosk-1', receiptNumber: 'U1-20261019-0001', discountSen: 700, again: false },
      { kind: 'redeemed', outletId: outlet1, stationId: 'trx-kiosk-2', receiptNumber: 'U2-20261019-0001', discountSen: 700, again: true },
    ]);
  });

  it("voucher-history: a counter voucher reads given, seen, used with no receipt; a revised one revoked, and a lapsed one, end on their own step", () => {
    const rows = rebuild(voucherHistory, signUpFixtureStream());
    expect(rows.get(v1)?.steps).toMatchObject([
      { kind: 'issued', at: t('10:03') },
      { kind: 'viewed', at: t('10:30') },
      { kind: 'redeemed', outletId: outlet1, stationId: 'trx-front', receiptNumber: null, discountSen: null, again: false },
    ]);
    expect(rows.get(v3)?.steps.map((step) => step.kind)).toEqual(['issued', 'revised', 'revoked']);
    expect(rows.get(v3)?.steps.at(-1)).toMatchObject({ reason: 'issued in error' });
    expect(rows.get(v2)?.steps.at(-1)).toEqual({ kind: 'lapsed', at: '2026-11-18T05:00:00+08:00' });
  });

  it("card-history: a card's steps by print run and serial, never its code: held, let go idle, held again, used with receipt and discount; another card's hold lapsed", () => {
    const rows = rebuild(cardHistory, signUpFixtureStream());
    expect(rows.get(cardKeyOf({ printRunId: b2, serial: 2 }))).toMatchObject({
      printRunId: b2,
      serial: 2,
      steps: [
        { kind: 'held', outletId: outlet1, stationId: 'trx-kiosk-1', draftId: f1 },
        { kind: 'released', at: t('17:05'), stationId: 'trx-kiosk-1', draftId: f1, reason: 'idle' },
        { kind: 'held', outletId: outlet1, stationId: 'trx-kiosk-1', draftId: f1 },
        { kind: 'redeemed', outletId: outlet1, stationId: 'trx-kiosk-1', receiptNumber: 'U1-20261019-0123', discountSen: 1610, again: false },
      ],
    });
    expect(rows.get(cardKeyOf({ printRunId: b2, serial: 3 }))?.steps.map((step) => step.kind)).toEqual(['held', 'hold lapsed']);
    expect(JSON.stringify([...rows.values()])).not.toContain('KM-CV-');
  });

  it("vouchers: every voucher carries its reference, eight Crockford characters from its id, the same on every fold", () => {
    const rows = rebuild(vouchers, signUpFixtureStream());
    expect(rows.get(v1)?.reference).toBe(voucherReferenceOf(v1));
    expect(voucherReferenceOf(v1)).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(voucherReferenceOf(v1)).not.toBe(voucherReferenceOf(v2));
  });

  it('identifications: each scan at its cashier station and outlet, on its business day, and the voucher redeemed after it', () => {
    expect(rebuild(identifications, signUpFixtureStream()).get(i1)).toEqual({ identificationId: i1, memberId: j1, outletId: outlet1, stationId: 'trx-front', staffId: null, at: t('10:40'), businessDay: trx.businessDay, draftId: null, voucherId: v1 });
  });

  it('member identified and voucher redeemed v1, before stations, read with no station', () => {
    const registry = buildRegistry([crm]);
    expect(registry.eventAsRead('member identified', 1, { identificationId: i1, memberId: j1 })?.payload).toEqual({ identificationId: i1, memberId: j1, memberNumber: null, stationId: null, draftId: null });
    expect(registry.eventAsRead('voucher redeemed', 1, { voucherId: v1, memberId: j1, campaignId: k1, identificationId: i1, issuedAt: t('10:03'), faceSen: 0 })?.payload).toMatchObject({ stationId: null });
  });

  it('invites: a member\'s invite code, friends joined and qualified through it, and the referral vouchers it earned', () => {
    const rows = rebuild(invites, signUpFixtureStream());
    expect(rows.get(j1)).toEqual({ memberId: j1, inviteCode: inviteCodeOf(j1), friendsJoined: 1, friendsQualified: 1, rewards: 1 });
    expect(rows.get(j2)).toMatchObject({ friendsJoined: 0, rewards: 0 });
    expect(rebuild(inviteCodes, signUpFixtureStream()).get(inviteCodeOf(j1))).toEqual({ inviteCode: inviteCodeOf(j1), memberId: j1 });
    expect(inviteCodeOf(j1)).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  });

  it('campaign-results: per campaign, every step of the voucher life counted from its events', () => {
    const rows = rebuild(campaignResults, signUpFixtureStream());
    expect(rows.get(OPENING_CAMPAIGN_ID)).toEqual({ campaignId: OPENING_CAMPAIGN_ID, issued: 2, withheld: {}, viewed: 1, redeemed: 1, revoked: 0, lapsedUnused: 1, faceSenIssued: 0, faceSenRedeemed: 0, minutesToRedeem: 38, treated: 0, holdout: 0, treatedVisited: 0, holdoutVisited: 0, drawn: 0, claimed: 0, issuedByMedium: {}, issuedBySource: {}, joinedBySource: {}, redeemedBySource: {}, issuedByOffer: { '01920000-0000-7000-8000-000000000002': 2 }, redeemedByOffer: { '01920000-0000-7000-8000-000000000002': 1 }, faceSenIssuedByOffer: { '01920000-0000-7000-8000-000000000002': 0 }, faceSenRedeemedByOffer: { '01920000-0000-7000-8000-000000000002': 0 }, redeemedWithinMinutes: { '60': 1 } });
    expect(rows.get(k1)).toEqual({
      campaignId: k1,
      issued: 1,
      withheld: { 'already entered': 1 },
      viewed: 0,
      redeemed: 0,
      revoked: 1,
      lapsedUnused: 0,
      faceSenIssued: 1000,
      faceSenRedeemed: 0,
      minutesToRedeem: 0,
      treated: 0,
      holdout: 0,
      treatedVisited: 0,
      holdoutVisited: 0,
      drawn: 1,
      claimed: 1,
      issuedByMedium: {},
      issuedBySource: {},
      joinedBySource: {},
      redeemedBySource: {},
      issuedByOffer: { [o1]: 1 },
      redeemedByOffer: {},
      faceSenIssuedByOffer: { [o1]: 1000 },
      faceSenRedeemedByOffer: {},
      redeemedWithinMinutes: {},
    });
    expect(rows.get(k3)).toMatchObject({ treatedVisited: 1 });
  });

  it('lapse-calendar: each voucher under its last day, Malaysian time; a voucher with no end is under none', () => {
    const rows = rebuild(lapseCalendar, signUpFixtureStream());
    expect(rows.get('2026-11-17')).toEqual({ date: '2026-11-17', voucherIds: [v2] });
    expect(rows.get('2026-10-25')).toEqual({ date: '2026-10-25', voucherIds: [v3] });
    expect([...rows.values()].flatMap((row) => row.voucherIds)).not.toContain(v1);
  });

  it('member-activity: one visit per business day, by outlet, hour and weekday; vouchers issued and redeemed; an erased member is cleared', () => {
    const rows = rebuild(memberActivity, signUpFixtureStream());
    expect(rows.get(j1)).toMatchObject({ visitDays: ['2026-10-19'], lastVisitAt: t('17:39'), visitsByOutlet: { [outlet1]: 1 }, issued: 2, redeemed: 2, erased: false });
    expect(rows.get(j1)?.visitsByHour[10]).toBe(1);
    expect(rows.get(j1)?.visitsByWeekday[0]).toBe(1);
    expect(rows.get(j2)).toMatchObject({ erased: true, issued: 0, visitDays: [] });
  });

  it('segments and campaign-runs: the rule at its revision, and a run from its start to its finish', () => {
    expect(rebuild(segments, signUpFixtureStream()).get(s1)).toMatchObject({ name: 'Sleepers', revision: 1, rule: sleepers });
    expect(rebuild(campaignRuns, signUpFixtureStream()).get(r1)).toMatchObject({ campaignId: k3, after: j1, finishedAt: t('15:32') });
  });

  it('crm-settings: the latest settings document and when it changed; no row until the first change', () => {
    expect(rebuild(crmSettings, signUpFixtureStream()).get(GROUP_ROW)).toEqual({
      settings: { ...DEFAULT_CRM_SETTINGS, noticeVersion: 'ngj-2026-11' },
      changedAt: t('11:00'),
    });
    expect(rebuild(crmSettings, signUpFixtureStream().slice(0, 6)).size).toBe(0);
  });
});
