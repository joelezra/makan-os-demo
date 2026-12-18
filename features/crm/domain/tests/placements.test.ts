import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { fixtureStream, given, type FixtureEvent } from '@makan/contracts/testing';
import { rebuild, recordIdOf, type CommandId } from '@makan/contracts';
import { feature as crm } from '../index.ts';
import { hashSignUpCode } from '../decider.ts';
import { campaignIndex, campaignResults } from '../projections.ts';
import { memberRecord, phoneChallenge } from '../records.ts';
import { GROUP_ROW } from '@makan/contracts';
import { OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { c1, c2, groupId, i1, j1, j2, k1, k2, o1, outlet1, rm10Terms, t, trx, v1, v2, v3 } from './fixtures.ts';

/**
 * A campaign given by link with placements: the same campaign on several
 * posters, each with its own source tag. Given events, when command, then
 * decision, as decider.test.ts.
 */
const o2 = '0192a1b2-0000-7000-8000-00000000e002';
const rm6Terms = { ...rm10Terms, benefit: { kind: 'amount off', sen: 600 } };
const staff = (hhmm: string) => ({ actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: t(hhmm) });

const soup = { name: 'Hoarding, soup', source: 'hoarding-soup' };
const tomato = { name: 'Hoarding, tomato', source: 'hoarding-tomato' };
const hoarding = (placements: readonly object[] = [soup, tomato], over: object = {}) => ({
  name: 'Hoarding RM10',
  distribution: { kind: 'by link', source: 'hoarding-rm10', placements },
  rule: 'all',
  limitPerMember: 1,
  onePerMember: false,
  entry: { from: '2026-10-01', until: null, window: null },
  cap: null,
  budgetSen: null,
  ...over,
});
const offered = [
  { offer: { offerId: o1, revision: 1 }, name: 'RM10 off', terms: rm10Terms },
  { offer: { offerId: o2, revision: 1 }, name: 'RM6 off', terms: rm6Terms },
];
const published: FixtureEvent[] = [
  { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM10 off', terms: rm10Terms }, at: t('08:00') },
  { kind: 'offer published', payload: { offerId: o2, revision: 1, name: 'RM6 off', terms: rm6Terms }, at: t('08:00') },
];
const set = (campaign: object = hoarding(), campaignId = k1, offers: readonly object[] = offered.slice(0, 1)): FixtureEvent => ({ kind: 'campaign set', payload: { campaignId, revision: 1, campaign, offers }, at: t('08:30') });
const ended = (campaignId = k1): FixtureEvent => ({ kind: 'campaign ended', payload: { campaignId }, at: t('08:45') });
const setting = (campaign: object, over: { campaignId?: string; offerIds?: readonly string[]; commandId?: string } = {}) => ({
  kind: 'set campaign',
  body: { ...(over.campaignId !== undefined && { campaignId: over.campaignId }), offerIds: over.offerIds ?? [o1], campaign },
  commandId: over.commandId ?? k1,
});

describe('crm decider: setting a campaign with placements', () => {
  it('keeps each placement its name, its tag and its own voucher', () => {
    const own = [soup, { ...tomato, offer: o2 }];
    expect(given(crm, groupId).events(published).when(setting(hoarding(own), { offerIds: [o1, o2] }), staff('08:30'))).toAccept([{ kind: 'campaign set', payload: { campaignId: k1, revision: 1, campaign: hoarding(own), offers: offered } }]);
  });

  it("refuses a QR set at an outlet the group does not have, the campaign's own or a placement's", () => {
    const outlet2 = '0192a1b2-0000-7000-8000-00000000a002';
    const trxOutlet: FixtureEvent = { kind: OutletSet.kind, payload: { outletId: outlet1, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX', reportingHour: 4 }, at: t('07:00') };
    const setAt = (campaign: object) => given(crm, groupId, organisation).events([trxOutlet, ...published]).when(setting(campaign), staff('08:30'));
    const placedAt = (own: string, placement: string) => hoarding([{ ...soup, outletId: placement }], { distribution: { kind: 'by link', source: 'hoarding-rm10', outletId: own, placements: [{ ...soup, outletId: placement }] } });
    expect(setAt(placedAt(outlet1, outlet1)).decision.outcome).toBe('accepted');
    expect(setAt(placedAt(outlet1, outlet2))).toRefuse('unknown outlet');
    expect(setAt(placedAt(outlet2, outlet1))).toRefuse('unknown outlet');
  });

  it("refuses a placement tag another open campaign holds, as its own or as a placement's, and says which tag", () => {
    const other = (campaign: object) => given(crm, groupId).events([...published, set()]).when(setting(campaign, { commandId: k2 }), staff('08:40'));
    const elsewhere = { name: 'Lift lobby', source: 'lift-lobby' };
    expect(other(hoarding([{ ...elsewhere, source: 'hoarding-soup' }], { distribution: { kind: 'by link', source: 'lift', placements: [{ ...elsewhere, source: 'hoarding-soup' }] } }))).toRefuse('source in use', { campaignId: k1, source: 'hoarding-soup' });
    expect(other({ ...hoarding(), distribution: { kind: 'by link', source: 'lift', placements: [{ ...elsewhere, source: 'hoarding-rm10' }] } })).toRefuse('source in use', { campaignId: k1, source: 'hoarding-rm10' });
    expect(other({ ...hoarding(), distribution: { kind: 'by link', source: 'hoarding-tomato' } })).toRefuse('source in use', { campaignId: k1, source: 'hoarding-tomato' });
    expect(other({ ...hoarding(), distribution: { kind: 'by link', source: 'lift', placements: [elsewhere] } }).decision.outcome).toBe('accepted');
  });

  it('refuses a tag listed twice in the one campaign: two placements, or a placement and the campaign itself', () => {
    const fresh = (campaign: object) => given(crm, groupId).events(published).when(setting(campaign), staff('08:30'));
    expect(fresh(hoarding([soup, { ...tomato, source: 'hoarding-soup' }]))).toRefuse('source listed twice', { source: 'hoarding-soup' });
    expect(fresh(hoarding([soup, { ...tomato, source: 'hoarding-rm10' }]))).toRefuse('source listed twice', { source: 'hoarding-rm10' });
  });

  it('refuses a placement whose own voucher the campaign does not give', () => {
    expect(given(crm, groupId).events(published).when(setting(hoarding([{ ...soup, offer: o2 }])), staff('08:30'))).toRefuse('offer not in campaign');
  });

  it('revising a campaign keeps its own tags, and frees the tag of a placement it drops', () => {
    const revised = given(crm, groupId).events([...published, set()]).when(setting(hoarding([soup]), { campaignId: k1, commandId: c1 }), staff('08:40'));
    expect(revised).toAccept([{ kind: 'campaign set', payload: { campaignId: k1, revision: 2, campaign: hoarding([soup]), offers: offered.slice(0, 1) } }]);
    const after = [...published, set(), { ...set(hoarding([soup])), payload: { campaignId: k1, revision: 2, campaign: hoarding([soup]), offers: offered.slice(0, 1) } }];
    const taking = { ...hoarding(), distribution: { kind: 'by link', source: 'hoarding-tomato' } };
    expect(given(crm, groupId).events(after).when(setting(taking, { commandId: k2 }), staff('08:50')).decision.outcome).toBe('accepted');
  });

  it('ending a campaign frees its tag and every placement tag', () => {
    const next = { ...hoarding(), name: 'Next round' };
    expect(given(crm, groupId).events([...published, set()]).when(setting(next, { commandId: k2 }), staff('08:50'))).toRefuse('source in use', { campaignId: k1, source: 'hoarding-rm10' });
    expect(given(crm, groupId).events([...published, set(), ended()]).when(setting(next, { commandId: k2 }), staff('08:50')).decision.outcome).toBe('accepted');
  });

  it('a campaign without placements is set as before', () => {
    const plain = { ...hoarding(), distribution: { kind: 'by link', source: 'hoarding-rm10' } };
    expect(given(crm, groupId).events(published).when(setting(plain), staff('08:30'))).toAccept([{ kind: 'campaign set', payload: { campaignId: k1, revision: 1, campaign: plain, offers: offered.slice(0, 1) } }]);
  });
});

const m1 = '0192a1b2-0000-7000-8000-00000000d001';
const phone = '+60123456789';
const code = '123456';
const consent = { noticeVersion: 'ngj-draft-2026-10', channels: { whatsapp: true, sms: false } };
const customer = (hhmm: string) => ({ actor: { kind: 'customer' }, at: t(hhmm) });
const asMember = (hhmm: string) => ({ actor: { kind: 'member', memberId: m1 }, at: t(hhmm) });
const voucherOf = (commandId: string, ordinal = 1) => recordIdOf(commandId as CommandId, ordinal);
/** A member who joined from a plain poster, before the campaign: their source is that poster's. */
const aina: FixtureEvent[] = [
  { kind: 'member joined', payload: { memberId: m1, challengeId: c2, memberNumber: 100001, source: 'poster-a', nameGiven: false, birthdayGiven: false }, commandId: m1 },
  { kind: 'consent recorded', payload: { memberId: m1, ...consent }, commandId: m1 },
];
const armed = (over: object = {}) => ({
  record: phoneChallenge,
  id: c1,
  data: { phone, source: 'hoarding-soup', utm: null, offer: null, memberOfPhone: null, memberOfPhoneErased: false, requestedAt: [t('10:00')], sentAt: [t('10:00')], codeHash: hashSignUpCode(c1 as never, code), codeSentAt: t('10:00'), attempts: 0, consumedBy: null, ...over },
});
const voucher = (memberId: string, voucherId: string, source: string, over: object = {}) => ({
  voucherId,
  memberId,
  campaignId: k1,
  campaignName: 'Hoarding RM10',
  offer: { offerId: o1, revision: 1 },
  terms: rm10Terms,
  validFrom: null,
  // Valid 8 days, the day it is given counted: the 19th to the 26th.
  expiresAt: '2026-10-26T23:59:59.999+08:00',
  why: { kind: 'entered', source },
  personalisation: null,
  send: null,
  drawId: null,
  card: null,
  ...over,
});
const rm6 = { offer: { offerId: o2, revision: 1 }, terms: rm6Terms };
/** The campaign with both vouchers, the tomato placement giving the RM6 one as its own. */
const twoVouchers = (over: object = {}): FixtureEvent[] => [...published, set(hoarding([soup, { ...tomato, offer: o2 }], over), k1, offered)];
const took = (source: string, by: string, over: object = {}): FixtureEvent => ({ kind: 'voucher issued', commandId: by, payload: voucher(m1, voucherOf(by), source, over) });
const enter = (events: FixtureEvent[], body: object) => given(crm, groupId).events([...aina, ...events]).when({ kind: 'enter campaign', body, commandId: j1 }, asMember('11:00'));

describe('crm decider: scanning a placement', () => {
  it("a member takes the campaign's reward at a placement, with the placement's tag as the voucher's source", () => {
    expect(enter([...published, set()], { source: 'hoarding-tomato' })).toAccept([{ kind: 'voucher issued', payload: voucher(m1, voucherOf(j1), 'hoarding-tomato') }]);
  });

  it("the limit per member counts across placements and the campaign's own link: after one, every other is refused", () => {
    const afterSoup = [...published, set(), took('hoarding-soup', j2)];
    expect(enter(afterSoup, { source: 'hoarding-tomato' })).toRefuse('already entered');
    expect(enter(afterSoup, { source: 'hoarding-soup' })).toRefuse('already entered');
    expect(enter(afterSoup, { source: 'hoarding-rm10' })).toRefuse('already entered');
    expect(enter([...published, set(), took('hoarding-rm10', j2)], { source: 'hoarding-soup' })).toRefuse('already entered');
  });

  it("a placement with its own voucher gives that voucher alone, where the others give the campaign's reward", () => {
    expect(enter(twoVouchers(), { source: 'hoarding-tomato' })).toAccept([{ kind: 'voucher issued', payload: voucher(m1, voucherOf(j1), 'hoarding-tomato', rm6) }]);
    expect(enter(twoVouchers(), { source: 'hoarding-soup' })).toAccept([
      { kind: 'voucher issued', payload: voucher(m1, voucherOf(j1, 1), 'hoarding-soup') },
      { kind: 'voucher issued', payload: voucher(m1, voucherOf(j1, 2), 'hoarding-soup', rm6) },
    ]);
  });

  it("a placement's own voucher counts as a voucher's own QR does: per voucher, or per campaign when it gives one voucher per member", () => {
    const tookOwn = took('hoarding-tomato', j2, rm6);
    expect(enter([...twoVouchers(), tookOwn], { source: 'hoarding-tomato' })).toRefuse('already entered');
    expect(enter([...twoVouchers(), tookOwn], { source: 'hoarding-rm10', offer: o1 }).decision.outcome).toBe('accepted');
    expect(enter([...twoVouchers({ onePerMember: true }), tookOwn], { source: 'hoarding-rm10', offer: o1 })).toRefuse('already entered');
    expect(enter([...twoVouchers({ onePerMember: true }), took('hoarding-rm10', j2)], { source: 'hoarding-tomato' })).toRefuse('already entered');
  });

  it("a link that names another voucher beside a placement's own gives nothing", () => {
    expect(enter(twoVouchers(), { source: 'hoarding-tomato', offer: o1 })).toRefuse('offer not in campaign');
    expect(enter(twoVouchers(), { source: 'hoarding-tomato', offer: o2 }).decision.outcome).toBe('accepted');
  });

  it('a placement dropped from the campaign, or of a campaign that ended, gives nothing', () => {
    const dropped = [...published, set(), { ...set(hoarding([soup])), payload: { campaignId: k1, revision: 2, campaign: hoarding([soup]), offers: offered.slice(0, 1) } }];
    expect(enter(dropped, { source: 'hoarding-tomato' })).toRefuse('unknown campaign');
    expect(enter([...published, set(), ended()], { source: 'hoarding-soup' })).toRefuse('unknown campaign');
  });

  it('keeps the utm of the link beside the placement tag', () => {
    const utm = { source: 'hoarding-km-soup', medium: 'qr', campaign: 'hoarding-rm10' };
    expect(enter([...published, set()], { source: 'hoarding-soup', utm })).toAccept([{ kind: 'voucher issued', payload: voucher(m1, voucherOf(j1), 'hoarding-soup', { why: { kind: 'entered', source: 'hoarding-soup', utm } }) }]);
  });
});

describe('crm decider: joining and signing in through a placement', () => {
  const join = { kind: 'join', body: { challengeId: c1, code, name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, consent, language: 'en' }, commandId: j1 };
  const signIn = { kind: 'sign in member', body: { challengeId: c1, code, pass: 'pass-aina-device-two-000000000000' }, commandId: j1 };
  const joinedThrough = (source: string, over: object = {}) => ({ kind: 'member joined', payload: { memberId: j1, challengeId: c1, memberNumber: 100001, source, campaignId: k1, outletId: null, language: 'en', nameGiven: true, birthdayGiven: true, ...over } });

  it("the joiner's source is the placement's tag, the join names the campaign, and they hold its voucher", () => {
    const d = given(crm, groupId).records([armed()]).events([...published, set()]).when(join, customer('10:05'));
    expect(d).toAccept([joinedThrough('hoarding-soup'), { kind: 'consent recorded', payload: { memberId: j1, ...consent } }, { kind: 'voucher issued', payload: voucher(j1, voucherOf(j1), 'hoarding-soup') }]);
  });

  it("a joiner through a placement with its own voucher holds that voucher", () => {
    const d = given(crm, groupId).records([armed({ source: 'hoarding-tomato' })]).events(twoVouchers()).when(join, customer('10:05'));
    expect(d).toAccept([joinedThrough('hoarding-tomato'), { kind: 'consent recorded', payload: { memberId: j1, ...consent } }, { kind: 'voucher issued', payload: voucher(j1, voucherOf(j1), 'hoarding-tomato', rm6) }]);
  });

  it("a join through the campaign's own link names the campaign too, and one through a plain poster names none", () => {
    const own = given(crm, groupId).records([armed({ source: 'hoarding-rm10' })]).events([...published, set()]).when(join, customer('10:05'));
    expect(own).toAccept([joinedThrough('hoarding-rm10'), { kind: 'consent recorded', payload: { memberId: j1, ...consent } }, { kind: 'voucher issued', payload: voucher(j1, voucherOf(j1), 'hoarding-rm10') }]);
    const poster = given(crm, groupId).records([armed({ source: 'poster-a' })]).events([...published, set()]).when(join, customer('10:05'));
    expect(poster).toAccept([{ kind: 'member joined', payload: { memberId: j1, challengeId: c1, memberNumber: 100001, source: 'poster-a', outletId: null, language: 'en', nameGiven: true, birthdayGiven: true } }, { kind: 'consent recorded', payload: { memberId: j1, ...consent } }]);
  });

  it("records the outlet the placement or the campaign's own QR stands at as the one that recruited the joiner", () => {
    const placed = set(hoarding([{ ...soup, outletId: outlet1 }, tomato], { distribution: { kind: 'by link', source: 'hoarding-rm10', outletId: outlet1, placements: [{ ...soup, outletId: outlet1 }, tomato] } }));
    const joinedBy = (source: string) => given(crm, groupId).records([armed({ source })]).events([...published, placed]).when(join, customer('10:05'));
    const joinedAt = (source: string, outletId: string | null) => [joinedThrough(source, { outletId }), { kind: 'consent recorded', payload: { memberId: j1, ...consent } }, { kind: 'voucher issued', payload: voucher(j1, voucherOf(j1), source) }];
    expect(joinedBy('hoarding-soup')).toAccept(joinedAt('hoarding-soup', outlet1));
    expect(joinedBy('hoarding-rm10')).toAccept(joinedAt('hoarding-rm10', outlet1));
    expect(joinedBy('hoarding-tomato')).toAccept(joinedAt('hoarding-tomato', null));
  });

  it('a member who signs in at a placement gets the voucher once, joins nothing, and is not given a second at another placement', () => {
    const member = { record: memberRecord, id: m1, data: { phone } };
    const first = given(crm, groupId).records([armed({ memberOfPhone: m1 }), member]).events([...aina, ...published, set()]).when(signIn, customer('10:05'));
    expect(first).toAccept([{ kind: 'member pass issued', payload: { memberId: m1 } }, { kind: 'voucher issued', payload: voucher(m1, voucherOf(j1), 'hoarding-soup') }]);
    const second = given(crm, groupId).records([armed({ memberOfPhone: m1, source: 'hoarding-tomato' }), member]).events([...aina, ...published, set(), took('hoarding-soup', j2)]).when(signIn, customer('10:05'));
    expect(second).toAccept([{ kind: 'member pass issued', payload: { memberId: m1 } }]);
    const onePer = [...aina, ...published, set(hoarding(undefined, { onePerMember: true })), took('hoarding-soup', j2)];
    expect(given(crm, groupId).records([armed({ memberOfPhone: m1, source: 'hoarding-tomato' }), member]).events(onePer).when(signIn, customer('10:05'))).toAccept([
      { kind: 'member pass issued', payload: { memberId: m1 } },
      { kind: 'voucher withheld', payload: { campaignId: k1, memberId: m1, reason: 'already entered' } },
    ]);
  });
});

describe('crm projections: a campaign counted per placement', () => {
  const m2 = '0192a1b2-0000-7000-8000-00000000f002';
  const joinedAt = (memberId: string, source: string, campaignId?: string): FixtureEvent => ({ kind: 'member joined', payload: { memberId, challengeId: c1, memberNumber: 100001, source, ...(campaignId !== undefined && { campaignId }), nameGiven: true, birthdayGiven: true } });
  const given1 = (memberId: string, voucherId: string, source: string): FixtureEvent => ({ kind: 'voucher issued', payload: voucher(memberId, voucherId, source) });
  const used = (voucherId: string, memberId: string, source?: string): FixtureEvent => ({
    kind: 'voucher redeemed',
    payload: { voucherId, memberId, campaignId: k1, identificationId: i1, issuedAt: t('10:05'), faceSen: 1000, stationId: 'trx-front', card: null, offer: { offerId: o1, revision: 1 }, ...(source !== undefined && { source }), atPayment: null },
    at: t('12:00'),
    outlet: trx,
  });
  const resultsOf = (events: FixtureEvent[], campaignId = k1) => rebuild(campaignResults, fixtureStream(crm, groupId, events)).get(campaignId);

  it('counts sign-ups, vouchers given and vouchers used under the tag each came by', () => {
    const row = resultsOf([
      ...published,
      set(),
      joinedAt(m1, 'hoarding-soup', k1),
      given1(m1, v1, 'hoarding-soup'),
      joinedAt(m2, 'hoarding-tomato', k1),
      given1(m2, v2, 'hoarding-tomato'),
      // A member who already had an account takes it at the soup poster: a voucher given, no sign-up.
      given1(j2, v3, 'hoarding-soup'),
      used(v1, m1, 'hoarding-soup'),
    ]);
    expect(row).toMatchObject({ issued: 3, redeemed: 1, issuedBySource: { 'hoarding-soup': 2, 'hoarding-tomato': 1 }, joinedBySource: { 'hoarding-soup': 1, 'hoarding-tomato': 1 }, redeemedBySource: { 'hoarding-soup': 1 } });
  });

  it('a use recorded before the tag was kept counts for the campaign, under no placement, with its face value as before', () => {
    const row = resultsOf([...published, set(), given1(m1, v1, 'hoarding-soup'), used(v1, m1)]);
    expect(row).toMatchObject({ redeemed: 1, faceSenRedeemed: 1000, redeemedByOffer: { [o1]: 1 }, redeemedBySource: {} });
    const tagged = resultsOf([...published, set(), given1(m1, v1, 'hoarding-soup'), used(v1, m1, 'hoarding-soup')]);
    expect(tagged).toMatchObject({ redeemed: 1, faceSenRedeemed: 1000, redeemedByOffer: { [o1]: 1 } });
  });

  it('a join that names no campaign, as every join before placements, counts for none', () => {
    expect(resultsOf([...published, set(), joinedAt(m1, 'hoarding-soup')])).toBeUndefined();
  });

  it('a tag taken by a later campaign after the first ended starts at zero there', () => {
    const later = [...published, set(), joinedAt(m1, 'hoarding-soup', k1), given1(m1, v1, 'hoarding-soup'), ended(), set(hoarding(), k2), joinedAt(m2, 'hoarding-soup', k2)];
    expect(resultsOf(later, k2)).toMatchObject({ issued: 0, joinedBySource: { 'hoarding-soup': 1 }, issuedBySource: {} });
    expect(resultsOf(later, k1)).toMatchObject({ joinedBySource: { 'hoarding-soup': 1 }, issuedBySource: { 'hoarding-soup': 1 } });
  });

  it('the index holds every placement tag while the campaign is open, and none once it ends', () => {
    const indexOf = (events: FixtureEvent[]) => rebuild(campaignIndex, fixtureStream(crm, groupId, events)).get(GROUP_ROW)?.bySource;
    expect(indexOf([...published, set()])).toEqual({ 'hoarding-rm10': k1, 'hoarding-soup': k1, 'hoarding-tomato': k1 });
    expect(indexOf([...published, set(), ended()])).toEqual({});
  });
});

/**
 * Joel's four hoarding QRs were printed before placements existed, as the
 * campaign's own link with a utm source per poster. Once the campaign holds a
 * placement with that tag, such a link counts as that placement.
 */
describe('crm decider: a campaign link whose utm source names one of its placements', () => {
  /** The four QRs as printed: join?s=km-rm10&utm_source=<tag>&utm_medium=qr&utm_campaign=km-rm10. */
  const printed = (tag: string) => ({ source: tag, medium: 'qr', campaign: 'km-rm10' });
  const kmSoup = { name: 'Hoarding - Kampong Mala Soup', source: 'hoarding-km-soup' };
  const finals = [kmSoup, { name: 'Hoarding - Tomato Soup', source: 'hoarding-tomato-soup' }, { name: 'Hoarding - Kampong Mala Stir Fry', source: 'hoarding-km-stir-fry' }, { name: 'Hoarding - Kampong Mala Collagen Soup', source: 'hoarding-km-collagen-soup' }];
  const utm = printed(kmSoup.source);
  const km = (placements: readonly object[] = finals, over: object = {}) => ({ ...hoarding(placements, over), name: 'RM10 Cash Voucher', distribution: { kind: 'by link', source: 'km-rm10', placements } });
  const kmVoucher = (memberId: string, voucherId: string, source: string, over: object = {}, came: object = utm) => voucher(memberId, voucherId, source, { campaignName: 'RM10 Cash Voucher', why: { kind: 'entered', source, utm: came }, ...over });
  const start = (events: FixtureEvent[], body: object = {}) => given(crm, groupId).events(events).when({ kind: 'start sign-up', body: { phone, source: 'km-rm10', utm, ...body }, commandId: c1 }, customer('10:00'));

  for (const { source: tag } of finals) {
    it(`start sign-up by the printed ${tag} QR keeps ${tag} as the source of the sign-up, and the utm as it came`, () => {
      const d = start([...published, set(km())], { utm: printed(tag) });
      expect(d).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: tag, channel: 'sms', card: null } }]);
      expect(d).toWriteRecord(phoneChallenge, c1, { source: tag, utm: printed(tag) });
    });

    it(`a member who scans the printed ${tag} QR takes the voucher under ${tag}`, () => {
      expect(enter([...published, set(km())], { source: 'km-rm10', utm: printed(tag) })).toAccept([{ kind: 'voucher issued', payload: kmVoucher(m1, voucherOf(j1), tag, {}, printed(tag)) }]);
    });
  }

  it("a member takes the voucher once across the campaign", () => {
    const afterOwnLink = [...published, set(km()), took('km-rm10', j2, { campaignName: 'RM10 Cash Voucher' })];
    expect(enter(afterOwnLink, { source: 'km-rm10', utm })).toRefuse('already entered');
  });

  it("gives the placement's own voucher when it has one", () => {
    const own = [...published, set(km([{ ...kmSoup, offer: o2 }, ...finals.slice(1)]), k1, offered)];
    expect(enter(own, { source: 'km-rm10', utm })).toAccept([{ kind: 'voucher issued', payload: kmVoucher(m1, voucherOf(j1), 'hoarding-km-soup', rm6) }]);
  });

  it('a utm source that names no placement of that campaign changes nothing: the source stays the campaign tag', () => {
    const plain = { ...km(), distribution: { kind: 'by link', source: 'km-rm10' } };
    expect(start([...published, set(plain)])).toWriteRecord(phoneChallenge, c1, { source: 'km-rm10', utm });
    expect(enter([...published, set(plain)], { source: 'km-rm10', utm })).toAccept([{ kind: 'voucher issued', payload: kmVoucher(m1, voucherOf(j1), 'km-rm10') }]);
    const elsewhere = { ...utm, source: 'instagram' };
    expect(enter([...published, set(km())], { source: 'km-rm10', utm: elsewhere })).toAccept([{ kind: 'voucher issued', payload: kmVoucher(m1, voucherOf(j1), 'km-rm10', {}, elsewhere) }]);
  });

  it("a utm source that names another campaign's placement does nothing", () => {
    const other = set({ ...hoarding([kmSoup]), distribution: { kind: 'by link', source: 'other-campaign', placements: [kmSoup] } }, k2);
    const plain = { ...km(), distribution: { kind: 'by link', source: 'km-rm10' } };
    expect(enter([...published, set(plain), other], { source: 'km-rm10', utm })).toAccept([{ kind: 'voucher issued', payload: kmVoucher(m1, voucherOf(j1), 'km-rm10') }]);
    expect(start([...published, set(plain), other])).toWriteRecord(phoneChallenge, c1, { source: 'km-rm10', utm });
  });

  it('a plain poster with the same utm source stays a plain poster', () => {
    expect(start([...published, set(km())], { source: 'poster-a' })).toWriteRecord(phoneChallenge, c1, { source: 'poster-a', utm });
  });
});
