import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given, type FixtureEvent } from '@makan/contracts/testing';
import { feature as crm } from '../index.ts';
import { BrandSet, MarketSet, OutletSet, StationBound, feature as organisation } from '../../../organisation/domain/index.ts';
import { cardCodeOf, hashSignUpCode, pickOf } from '../decider.ts';
import { inviteCodeOf } from '../projections.ts';
import { inHoldout } from '../segments.ts';
import { Instant, addDaysToDate, recordIdOf, type CommandId } from '@makan/contracts';
import { DEFAULT_CRM_SETTINGS } from '../values.ts';
import { memberPass, memberRecord, passIdentityOf, phoneChallenge } from '../records.ts';

/**
 * Given records and events, when command, then decision. No mocks (ADR 0005
 * consequences). `given(feature)` seeds the records, folds the events through
 * the feature's projections, resolves the handler's `load` against both, then
 * calls decide. Fixtures: ids and instants are literal strings so a test
 * reads as a story. A new record takes its command's id, so `c1` below is both
 * the `start sign-up` command id and the challenge id.
 */
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const c1 = '0192a1b2-0000-7000-8000-00000000c001';
const c9 = '0192a1b2-0000-7000-8000-00000000c009';
const j0 = '0192a1b2-0000-7000-8000-00000000d000';
const j1 = '0192a1b2-0000-7000-8000-00000000d001';
const m1 = '0192a1b2-0000-7000-8000-00000000f0a1';
const m9 = '0192a1b2-0000-7000-8000-00000000f009';
const m8 = '0192a1b2-0000-7000-8000-00000000f008';
const phone = '+60123456789';
const t = (hhmm: string) => `2026-10-19T${hhmm}:00+08:00`;
const crmAndOrganisation = (group: string) => given(crm, group, organisation);
const customer = (hhmm: string) => ({ actor: { kind: 'customer' }, at: t(hhmm) });
const staff = (hhmm: string) => ({ actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: t(hhmm), station: 'trx-front' });
const frontCashier = (outletId: string): FixtureEvent => ({ kind: StationBound.kind, payload: StationBound.upcast[1]?.({ stationId: 'trx-front', outletId, name: 'Front cashier', role: 'cashier', tokenHash: '0'.repeat(64) }) });
const system = (hhmm: string) => ({ actor: { kind: 'system', process: 'send-sign-up-code' }, at: t(hhmm) });
const consent = { noticeVersion: 'ngj-draft-2026-10', channels: { whatsapp: true, sms: false } };
const code = '123456';
const armed = (over: object = {}) => ({
  record: phoneChallenge,
  id: c1,
  data: { phone, source: 'poster-a', memberOfPhone: null, memberOfPhoneErased: false, requestedAt: [t('10:00')], sentAt: [t('10:00')], codeHash: hashSignUpCode(c1 as never, code), codeSentAt: t('10:00'), attempts: 0, consumedBy: null, ...over },
});
const aMember = { record: memberRecord, id: m1, data: { phone } };
const settingsChanged = (over: object): FixtureEvent => ({ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, ...over } }, at: t('09:00') });
const OPENING_CAMPAIGN_ID = '01920000-0000-7000-8000-000000000001';
const OPENING_OFFER_ID = '01920000-0000-7000-8000-000000000002';
const OPENING_TERMS = { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;
/** The opening voucher as an ordinary campaign the owner set to give on joining: no campaign is built in. */
const openingCampaign = { name: 'Opening voucher', distribution: { kind: 'on join' }, rule: 'all', limitPerMember: 1, onePerMember: false, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
const openingSet: FixtureEvent = {
  kind: 'campaign set',
  payload: { campaignId: OPENING_CAMPAIGN_ID, revision: 1, campaign: openingCampaign, offers: [{ offer: { offerId: OPENING_OFFER_ID, revision: 1 }, name: 'Opening voucher', terms: OPENING_TERMS }] },
  at: '2026-10-01T08:00:00+08:00',
};
const openingVoucher = (memberId: string, voucherId: string, expiresAt: string | null = null) => ({
  voucherId,
  memberId,
  campaignId: OPENING_CAMPAIGN_ID,
  campaignName: 'Opening voucher',
  offer: { offerId: OPENING_OFFER_ID, revision: 1 },
  terms: expiresAt === null ? OPENING_TERMS : { ...OPENING_TERMS, validity: { kind: 'days', days: 30 } },
  validFrom: null,
  expiresAt,
  why: { kind: 'joined', via: 'sign-up' },
  personalisation: null,
  send: null,
  drawId: null,
  card: null,
});
const voucherOf = (commandId: string, ordinal = 1) => recordIdOf(commandId as CommandId, ordinal);
const joined = (memberId: string): FixtureEvent[] => [
  { kind: 'member joined', payload: { memberId, challengeId: c1, memberNumber: 100001, source: 'poster-a', nameGiven: false, birthdayGiven: false }, commandId: memberId },
  { kind: 'consent recorded', payload: { memberId, ...consent }, commandId: memberId },
  { kind: 'voucher issued', payload: openingVoucher(memberId, voucherOf(memberId)), commandId: memberId },
];
const join = (body: object = {}) => ({ kind: 'join', body: { challengeId: c1, code, name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, consent, language: 'en', ...body }, commandId: j1 });
const joinedEvents = (over: { nameGiven?: boolean; birthdayGiven?: boolean; expiresAt?: string | null; memberNumber?: number } = {}) => [
  { kind: 'member joined', payload: { memberId: j1, challengeId: c1, memberNumber: over.memberNumber ?? 100001, source: 'poster-a', outletId: null, language: 'en', nameGiven: over.nameGiven ?? true, birthdayGiven: over.birthdayGiven ?? true } },
  { kind: 'consent recorded', payload: { memberId: j1, ...consent } },
  { kind: 'voucher issued', payload: openingVoucher(j1, voucherOf(j1), over.expiresAt ?? null) },
];

describe('crm decider: start sign-up', () => {
  it('start sign-up opens a challenge from the command id, writes the phone to the challenge record, and emits only the challenge id', () => {
    const d = given(crm, groupId)
      .events([])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c1 }, customer('10:00'));
    expect(d).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null } }]);
    expect(d).toWriteRecord(phoneChallenge, c1, { phone, source: 'poster-a', memberOfPhone: null, memberOfPhoneErased: false, requestedAt: [t('10:00')], codeHash: null, codeSentAt: null, attempts: 0, consumedBy: null });
  });

  it('takes a phone in international form from any market, and refuses a national number: the page reads that in its market and sends E.164', () => {
    const start = (typed: string) => given(crm, groupId).events([]).when({ kind: 'start sign-up', body: { phone: typed, source: 'poster-a' }, commandId: c1 }, customer('10:00'));
    expect(start('+60 12-345 6789')).toWriteRecord(phoneChallenge, c1, { phone });
    expect(start('+65 9123 4567')).toWriteRecord(phoneChallenge, c1, { phone: '+6591234567' });
    expect(() => start('012-345 6789')).toThrow();
    expect(() => start('9123 4567')).toThrow();
  });

  it('a phone that is not a phone number never reaches the decider', () => {
    expect(() => given(crm, groupId).events([]).when({ kind: 'start sign-up', body: { phone: 'call me maybe', source: 'poster-a' } }, customer('10:00'))).toThrow();
  });

  it('start sign-up for a phone that is already a member answers exactly as for a stranger (no enumeration)', () => {
    const command = { kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c1 };
    const stranger = given(crm, groupId).events([]).when(command, customer('10:00'));
    const member = given(crm, groupId).records([aMember]).events([]).when(command, customer('10:00'));
    expect(member).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null } }]);
    expect(member.decision.outcome === 'accepted' && member.decision.events).toEqual(stranger.decision.outcome === 'accepted' && stranger.decision.events);
    // The difference is held in the record, for `join` to reveal only to whoever holds the code.
    expect(member).toWriteRecord(phoneChallenge, c1, { memberOfPhone: m1, memberOfPhoneErased: false });
  });

  it('a repeat start sign-up re-arms the same challenge; a fourth within the hour is refused too many codes, with the real wait', () => {
    const repeat = given(crm, groupId)
      .records([armed({ attempts: 2 })])
      .events([])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-b' }, commandId: c9 }, customer('10:20'));
    expect(repeat).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-b', channel: 'sms', card: null } }]);
    expect(repeat).toWriteRecord(phoneChallenge, c1, { requestedAt: [t('10:00'), t('10:20')], source: 'poster-b' });

    const fourth = given(crm, groupId)
      .records([armed({ requestedAt: [t('10:00'), t('10:01'), t('10:02')], sentAt: [t('10:00'), t('10:01'), t('10:02')] })])
      .events([])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c9 }, customer('10:05'));
    expect(fourth).toRefuse('too many codes', { retryAfterSeconds: 55 * 60 });
  });

  it('a phone waits 30 s between codes: earlier is refused resend too soon with the seconds left', () => {
    const soon = given(crm, groupId)
      .records([armed({ requestedAt: ['2026-10-19T10:00:00+08:00'] })])
      .events([])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c9 }, { actor: { kind: 'customer' }, at: '2026-10-19T10:00:10+08:00' });
    expect(soon).toRefuse('resend too soon', { retryAfterSeconds: 20 });
  });

  it('codes sent before the hour window fall out of the limit', () => {
    const d = given(crm, groupId)
      .records([armed({ requestedAt: [t('10:44')], sentAt: [t('09:49'), t('10:41'), t('10:44')] })])
      .events([])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c9 }, customer('10:50'));
    expect(d).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null } }]);
  });

  it("the group's daily budget counts codes asked for; past it start sign-up is refused until the next market date", () => {
    const requested = (hhmm: string, n: number): FixtureEvent => ({ kind: 'sign-up code requested', payload: { challengeId: `01920000-0000-7000-8000-0000000077${String(n).padStart(2, '0')}`, source: 'poster-a', channel: 'sms', card: null }, at: t(hhmm) });
    const ask = { kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c1 } as const;
    const under = given(crm, groupId).events([settingsChanged({ maxCodesPerDay: 2 }), requested('10:00', 1)]).when(ask, customer('10:10'));
    expect(under).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null } }]);
    const spent = given(crm, groupId).events([settingsChanged({ maxCodesPerDay: 2 }), requested('10:00', 1), requested('10:05', 2)]).when(ask, customer('10:10'));
    expect(spent).toRefuse('code budget spent');
    const tomorrow = given(crm, groupId)
      .events([settingsChanged({ maxCodesPerDay: 2 }), requested('10:00', 1), requested('10:05', 2)])
      .when(ask, { actor: { kind: 'customer' }, at: '2026-10-20T00:05:00+08:00' });
    expect(tomorrow).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null } }]);
  });

  it('only codes that reached the phone count toward its window: five whose sends failed leave the phone free to ask again', () => {
    const d = given(crm, groupId)
      .records([armed({ requestedAt: [t('10:00'), t('10:01'), t('10:02'), t('10:03'), t('10:04')], sentAt: [], codeHash: null, codeSentAt: null })])
      .events([])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c9 }, customer('10:06'));
    expect(d).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null } }]);
  });

  it('the resend wait holds even when it is longer than the window: window 1 minute, resend 120 s, a request 70 s after the last is refused with the seconds left', () => {
    const d = given(crm, groupId)
      .records([armed({ requestedAt: ['2026-10-19T10:00:00+08:00'] })])
      .events([settingsChanged({ codeWindowMinutes: 1, resendAfterSeconds: 120 })])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c9 }, { actor: { kind: 'customer' }, at: '2026-10-19T10:01:10+08:00' });
    expect(d).toRefuse('resend too soon', { retryAfterSeconds: 50 });
  });

  it('a burst of 50 requests for one phone before any delivery is recorded sends one code: the first is accepted and awaits its send, the other 49 are refused resend too soon with the real seconds left', () => {
    const at = (ms: number) => new Date(Date.parse('2026-10-19T10:00:00+08:00') + ms).toISOString();
    const first = given(crm, groupId)
      .events([])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c1 }, { actor: { kind: 'customer' }, at: at(0) });
    expect(first).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null } }]);
    expect(first).toWriteRecord(phoneChallenge, c1, { pendingRequest: c1, codeSentAt: null, requestedAt: [Instant.parse(at(0))] });
    const pending = armed({ requestedAt: [at(0)], sentAt: [], codeHash: null, codeSentAt: null, pendingRequest: c1 });
    for (let n = 1; n < 50; n++) {
      const d = given(crm, groupId)
        .records([pending])
        .events([])
        .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c9 }, { actor: { kind: 'customer' }, at: at(n * 400) });
      expect(d).toRefuse('resend too soon', { retryAfterSeconds: Math.ceil(30 - n * 0.4) });
    }
  });

  it('a request whose send was recorded as not delivered holds nothing: the phone asks again at once', () => {
    const d = given(crm, groupId)
      .records([armed({ requestedAt: [t('10:00')], sentAt: [], codeHash: null, codeSentAt: null, pendingRequest: null })])
      .events([])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c9 }, { actor: { kind: 'customer' }, at: '2026-10-19T10:00:05+08:00' });
    expect(d).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null } }]);
  });

  it('a request whose delivery is never recorded stops holding the phone 30 s after it', () => {
    const pending = armed({ requestedAt: [t('10:00')], sentAt: [], codeHash: null, codeSentAt: null, pendingRequest: c1 });
    const ask = { kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c9 } as const;
    expect(given(crm, groupId).records([pending]).events([]).when(ask, { actor: { kind: 'customer' }, at: '2026-10-19T10:00:29+08:00' })).toRefuse('resend too soon', { retryAfterSeconds: 1 });
    expect(given(crm, groupId).records([pending]).events([]).when(ask, { actor: { kind: 'customer' }, at: '2026-10-19T10:00:30+08:00' })).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null } }]);
  });

  it('a limit lowered below the codes a phone already holds names the wait until enough leave the window, never a wait that ends in another refusal', () => {
    const d = given(crm, groupId)
      .records([armed({ requestedAt: [t('10:04')], sentAt: [t('10:00'), t('10:01'), t('10:02'), t('10:03')] })])
      .events([settingsChanged({ maxCodesPerWindow: 2, codeWindowMinutes: 10 })])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c9 }, customer('10:05'));
    expect(d).toRefuse('too many codes', { retryAfterSeconds: 420 });
  });

  it('a consumed challenge re-armed by its member opens again, holding the member for join to name', () => {
    const d = given(crm, groupId)
      .records([armed({ consumedBy: j0, memberOfPhone: m1 }), aMember])
      .events([])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c9 }, customer('11:30'));
    expect(d).toWriteRecord(phoneChallenge, c1, { consumedBy: null, memberOfPhone: m1 });
  });

  it('the code is sent on the channel and within the limits in force (settings are events)', () => {
    const d = given(crm, groupId)
      .events([settingsChanged({ channel: 'whatsapp' })])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c1 }, customer('10:00'));
    expect(d).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'whatsapp', card: null } }]);
    const limited = given(crm, groupId)
      .records([armed()])
      .events([settingsChanged({ maxCodesPerWindow: 1 })])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c9 }, customer('10:05'));
    expect(limited).toRefuse('too many codes');
  });
});

describe('crm decider: one-time code abuse guards (merged.md fix plan item 4)', () => {
  const ask = { kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: c9 } as const;
  const hash = hashSignUpCode(c1 as never, code);
  const deliver = { kind: 'record sign-up code delivery', body: { challengeId: c1, request: c9, delivery: { status: 'sent', channel: 'sms', codeHash: hash } } } as const;
  const verify = { kind: 'verify sign-up code', body: { challengeId: c1, code, pass: 'pass-identity-guards-000000000000000' } } as const;

  it('a code lasts ten minutes, as the SMS says', () => {
    expect(given(crm, groupId).records([armed()]).events([]).when(verify, customer('10:10'))).toAccept([{ kind: 'sign-up code verified', payload: { challengeId: c1, member: false } }]);
    expect(given(crm, groupId).records([armed()]).events([]).when(verify, customer('10:11'))).toRefuse('code expired');
  });

  it('a phone gets three codes an hour and five a day: the sixth, hours later, waits until the first leaves the day', () => {
    const hour = given(crm, groupId).records([armed({ requestedAt: [t('10:00'), t('10:20'), t('10:40')], sentAt: [t('10:00'), t('10:20'), t('10:40')], codeSentAt: t('10:40') })]).events([]).when(ask, customer('10:50'));
    expect(hour).toRefuse('too many codes', { retryAfterSeconds: 600 });
    const day = given(crm, groupId).records([armed({ requestedAt: [t('12:00')], sentAt: [t('08:00'), t('09:00'), t('10:00'), t('11:00'), t('12:00')], codeSentAt: t('12:00') })]).events([]).when(ask, customer('13:30'));
    expect(day).toRefuse('too many codes', { retryAfterSeconds: 18.5 * 3600 });
  });

  it("a new request keeps the phone's code and its wrong guesses: a stranger asking again voids nothing", () => {
    const d = given(crm, groupId).records([armed({ attempts: 2 })]).events([]).when(ask, customer('10:20'));
    expect(d).toWriteRecord(phoneChallenge, c1, { codeHash: hash, codeSentAt: t('10:00'), attempts: 2, pendingRequest: c9 });
  });

  it("a new code sent the same market day keeps the day's wrong guesses; the first code of the next day starts them again", () => {
    const sameDay = given(crm, groupId).records([armed({ attempts: 3 })]).events([]).when(deliver, system('10:10'));
    expect(sameDay).toWriteRecord(phoneChallenge, c1, { codeSentAt: t('10:10'), attempts: 3 });
    const nextDay = given(crm, groupId).records([armed({ attempts: 5 })]).events([]).when(deliver, { actor: { kind: 'system', process: 'send-sign-up-code' }, at: '2026-10-20T00:01:00+08:00' });
    expect(nextDay).toWriteRecord(phoneChallenge, c1, { attempts: 0 });
  });

  it('a phone out of tries is locked until the next market day: no new code before midnight, then one at once', () => {
    const locked = given(crm, groupId).records([armed({ attempts: 5 })]).events([]).when(ask, customer('10:10'));
    expect(locked).toRefuse('too many codes', { retryAfterSeconds: 13 * 3600 + 50 * 60, wrongCodes: true });
    const tomorrow = given(crm, groupId).records([armed({ attempts: 5 })]).events([]).when(ask, { actor: { kind: 'customer' }, at: '2026-10-20T00:00:00+08:00' });
    expect(tomorrow).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null } }]);
  });

  it("the day's budget counts codes when they are asked for: requests whose sends are still queued spend it, so they cannot overshoot", () => {
    const requested = (n: number): FixtureEvent => ({ kind: 'sign-up code requested', payload: { challengeId: `01920000-0000-7000-8000-0000000077${String(n).padStart(2, '0')}`, source: 'poster-a', channel: 'sms', card: null }, at: t('10:00') });
    const d = given(crm, groupId).events([settingsChanged({ maxCodesPerDay: 2 }), requested(1), requested(2)]).when({ ...ask, commandId: c1 }, customer('10:01'));
    expect(d).toRefuse('code budget spent');
  });
});

describe('crm decider: a manager unlocks a phone, and the stored code limits are tightened once (Joel, 2026-11-27)', () => {
  const unlock = { kind: 'unlock sign-up phone', body: { phone } } as const;
  const system = (hhmm: string) => ({ actor: { kind: 'system', process: 'tighten-sign-up-code-limits' }, at: t(hhmm) });

  it("unlocking a phone out of wrong guesses forgets the day's tries and sends and voids the code, naming the challenge, never the phone", () => {
    const d = given(crm, groupId).records([armed({ attempts: 5, sentAt: [t('10:00')] })]).events([]).when(unlock, staff('10:30'));
    expect(d).toAccept([{ kind: 'sign-up phone unlocked', payload: { challengeId: c1 } }]);
    expect(d).toWriteRecord(phoneChallenge, c1, { attempts: 0, sentAt: [], requestedAt: [], codeHash: null, codeSentAt: null, verified: null });
  });

  it('a phone at its per-phone code limit is unlocked too; one neither out of tries nor at a limit, or with no challenge, is refused phone not locked', () => {
    const capped = given(crm, groupId).records([armed({ requestedAt: [t('10:00'), t('10:20'), t('10:40')], sentAt: [t('10:00'), t('10:20'), t('10:40')], codeSentAt: t('10:40') })]).events([]).when(unlock, staff('10:50'));
    expect(capped).toAccept([{ kind: 'sign-up phone unlocked', payload: { challengeId: c1 } }]);
    expect(given(crm, groupId).records([armed({ attempts: 2 })]).events([]).when(unlock, staff('10:30'))).toRefuse('phone not locked');
    expect(given(crm, groupId).records([]).events([]).when(unlock, staff('10:30'))).toRefuse('phone not locked');
  });

  it('a lock from an earlier market day is no lock: the phone is refused unlocking', () => {
    const d = given(crm, groupId).records([armed({ attempts: 5 })]).events([]).when(unlock, { ...staff('10:00'), at: '2026-10-20T09:00:00+08:00' });
    expect(d).toRefuse('phone not locked');
  });

  it('tightening brings looser stored limits to the defaults and keeps tighter ones and every other setting', () => {
    const d = given(crm, groupId)
      .events([settingsChanged({ codeTtlMinutes: 15, maxAttempts: 3, maxCodesPerWindow: 5, codeWindowMinutes: 10, maxCodesPerDay: 500, noticeVersion: 'ngj-2026-11' })])
      .when({ kind: 'tighten sign-up code limits', body: {} }, system('10:00'));
    expect(d).toAccept([{ kind: 'sign-up code limits tightened', payload: {} }, { kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, codeTtlMinutes: 10, maxAttempts: 3, maxCodesPerWindow: 3, codeWindowMinutes: 60, maxCodesPerDay: 500, noticeVersion: 'ngj-2026-11' } } }]);
  });

  it('tightening a group with no stored settings stores none, so it keeps following the defaults, and still answers with an event the schedule replays ever after', () => {
    const d = given(crm, groupId).events([]).when({ kind: 'tighten sign-up code limits', body: {} }, system('10:00'));
    expect(d).toAccept([{ kind: 'sign-up code limits tightened', payload: {} }]);
  });
});

describe('crm decider: record sign-up code delivery', () => {
  const unsent = (over: object = {}) => armed({ codeHash: null, codeSentAt: null, ...over });
  const hash = hashSignUpCode(c1 as never, code);

  it('record sign-up code delivery puts the code hash on the record and emits `sign-up code sent` without it', () => {
    const d = given(crm, groupId)
      .records([unsent()])
      .events([])
      .when({ kind: 'record sign-up code delivery', body: { challengeId: c1, request: c9, delivery: { status: 'sent', channel: 'sms', codeHash: hash } } }, system('10:01'));
    expect(d).toAccept([{ kind: 'sign-up code sent', payload: { challengeId: c1, channel: 'sms' } }]);
    expect(d).toWriteRecord(phoneChallenge, c1, { codeHash: hash, codeSentAt: t('10:01'), attempts: 0 });
  });

  it("a code sent is added to the phone's sends, and sends older than a day are dropped", () => {
    const d = given(crm, groupId)
      .records([armed({ codeHash: null, codeSentAt: null, sentAt: ['2026-10-18T10:05:00+08:00', t('09:50'), t('10:00')] })])
      .events([])
      .when({ kind: 'record sign-up code delivery', body: { challengeId: c1, request: c9, delivery: { status: 'sent', channel: 'sms', codeHash: hash } } }, system('10:05'));
    expect(d).toWriteRecord(phoneChallenge, c1, { sentAt: [t('09:50'), t('10:00'), t('10:05')] });
  });

  const asked = (challengeId: string, hhmm: string): FixtureEvent => ({ kind: 'sign-up code requested', payload: { challengeId, source: 'poster-a', channel: 'sms', card: null }, at: t(hhmm) });

  it("a failed attempt once the day's requests reach the budget tells the staff too", () => {
    const d = given(crm, groupId)
      .records([unsent()])
      .events([settingsChanged({ maxCodesPerDay: 2 }), asked('01920000-0000-7000-8000-000000007701', '10:00'), asked(c1, '10:05')])
      .when({ kind: 'record sign-up code delivery', body: { challengeId: c1, request: c9, delivery: { status: 'not delivered', channel: 'sms', reason: 'gateway down' } } }, system('10:10'));
    expect(d).toAccept([
      { kind: 'sign-up code not delivered', payload: { challengeId: c1, channel: 'sms', reason: 'gateway down' } },
      { kind: 'sign-up codes paused', payload: { day: '2026-10-19', budget: 2 } },
    ]);
  });

  it("the first send once the day's requests reach the budget tells the staff, once a day: sign-up codes paused names the day and the budget", () => {
    const sent = (hhmm: string): FixtureEvent => asked('01920000-0000-7000-8000-000000007701', hhmm);
    const deliver = { kind: 'record sign-up code delivery', body: { challengeId: c1, request: c9, delivery: { status: 'sent', channel: 'sms', codeHash: hash } } } as const;
    const reaching = given(crm, groupId)
      .records([unsent()])
      .events([settingsChanged({ maxCodesPerDay: 2 }), sent('10:00'), asked(c1, '10:05')])
      .when(deliver, system('10:10'));
    expect(reaching).toAccept([
      { kind: 'sign-up code sent', payload: { challengeId: c1, channel: 'sms' } },
      { kind: 'sign-up codes paused', payload: { day: '2026-10-19', budget: 2 } },
    ]);
    const before = given(crm, groupId)
      .records([unsent()])
      .events([settingsChanged({ maxCodesPerDay: 3 }), sent('10:00'), asked(c1, '10:05')])
      .when(deliver, system('10:10'));
    expect(before).toAccept([{ kind: 'sign-up code sent', payload: { challengeId: c1, channel: 'sms' } }]);
    const alreadyTold = given(crm, groupId)
      .records([unsent()])
      .events([settingsChanged({ maxCodesPerDay: 1 }), sent('10:00'), { kind: 'sign-up codes paused', payload: { day: '2026-10-19', budget: 1 }, at: t('10:00') }, asked(c1, '10:05')])
      .when(deliver, system('10:10'));
    expect(alreadyTold).toAccept([{ kind: 'sign-up code sent', payload: { challengeId: c1, channel: 'sms' } }]);
  });

  it('a delivery that failed is logged with its reason and leaves the challenge as it was, but for the request no longer awaiting its send', () => {
    const d = given(crm, groupId)
      .records([unsent({ pendingRequest: c9 })])
      .events([])
      .when({ kind: 'record sign-up code delivery', body: { challengeId: c1, request: c9, delivery: { status: 'not delivered', channel: 'sms', reason: 'gateway down' } } }, system('10:01'));
    expect(d).toAccept([{ kind: 'sign-up code not delivered', payload: { challengeId: c1, channel: 'sms', reason: 'gateway down' } }]);
    expect(d).toWriteRecord(phoneChallenge, c1, { pendingRequest: null });
  });

  it('a late outcome of an older request leaves a newer request pending: only the latest request\'s own delivery frees the phone', () => {
    const [rA, rB, rC, rD] = ['0192a1b2-0000-7000-8000-0000000ca001', '0192a1b2-0000-7000-8000-0000000ca002', '0192a1b2-0000-7000-8000-0000000ca003', '0192a1b2-0000-7000-8000-0000000ca004'];
    const at = (s: number) => new Date(Date.parse('2026-10-19T10:00:00+08:00') + s * 1000).toISOString();
    const ask = (commandId: string) => ({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId }) as const;
    const notDelivered = (request: string) => ({ kind: 'record sign-up code delivery', body: { challengeId: c1, request, delivery: { status: 'not delivered', channel: 'sms', reason: 'timed out' } } }) as const;
    const challenge = (over: object) => armed({ sentAt: [], codeHash: null, codeSentAt: null, ...over });
    // A at t0 hangs past the 30 s wait; B at t30 is accepted and pending.
    const b = given(crm, groupId).records([challenge({ requestedAt: [at(0)], pendingRequest: rA })]).events([]).when(ask(rB), { actor: { kind: 'customer' }, at: at(30) });
    expect(b).toWriteRecord(phoneChallenge, c1, { pendingRequest: rB, requestedAt: [Instant.parse(at(0)), Instant.parse(at(30))] });
    // A's outcome at t31 is recorded, and leaves B pending.
    const aLate = given(crm, groupId).records([challenge({ requestedAt: [at(0), at(30)], pendingRequest: rB })]).events([]).when(notDelivered(rA), system('10:00'));
    expect(aLate).toAccept([{ kind: 'sign-up code not delivered', payload: { challengeId: c1, channel: 'sms', reason: 'timed out' } }]);
    expect(aLate.decision).toMatchObject({ records: [] });
    // C at t32 is held by B: 28 s left.
    const c = given(crm, groupId).records([challenge({ requestedAt: [at(0), at(30)], pendingRequest: rB })]).events([]).when(ask(rC), { actor: { kind: 'customer' }, at: at(32) });
    expect(c).toRefuse('resend too soon', { retryAfterSeconds: 28 });
    // B's own outcome frees the phone, and the next request is accepted at once.
    const bDone = given(crm, groupId).records([challenge({ requestedAt: [at(0), at(30)], pendingRequest: rB })]).events([]).when(notDelivered(rB), system('10:00'));
    expect(bDone).toWriteRecord(phoneChallenge, c1, { pendingRequest: null });
    const next = given(crm, groupId).records([challenge({ requestedAt: [at(0), at(30)], pendingRequest: null })]).events([]).when(ask(rD), { actor: { kind: 'customer' }, at: at(33) });
    expect(next).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-a', channel: 'sms', card: null } }]);
  });

  it('a challenge swept before the send is logged as not delivered, no phone on record', () => {
    const d = given(crm, groupId)
      .events([])
      .when({ kind: 'record sign-up code delivery', body: { challengeId: c1, request: c9, delivery: { status: 'not delivered', channel: 'sms', reason: 'no phone on record' } } }, system('10:01'));
    expect(d).toAccept([{ kind: 'sign-up code not delivered', payload: { challengeId: c1, channel: 'sms', reason: 'no phone on record' } }]);
  });

  it('a code sent for a challenge that no longer exists is refused: unknown challenge', () => {
    const d = given(crm, groupId)
      .events([])
      .when({ kind: 'record sign-up code delivery', body: { challengeId: c1, request: c9, delivery: { status: 'sent', channel: 'sms', codeHash: hash } } }, system('10:01'));
    expect(d).toRefuse('unknown challenge');
  });

  it('only the system may report a delivery', () => {
    expect(() =>
      given(crm, groupId)
        .records([unsent()])
        .events([])
        .when({ kind: 'record sign-up code delivery', body: { challengeId: c1, request: c9, delivery: { status: 'sent', channel: 'sms', codeHash: hash } } }, customer('10:01')),
    ).toThrow(/may not be issued by a customer actor/);
  });
});

describe('crm decider: join', () => {
  it('join with the right code emits joined, consent, and the voucher of the campaign set to give on joining, in one decision, writes the member record from the challenge phone, consumes the challenge', () => {
    const d = given(crm, groupId)
      .records([armed()])
      .events([openingSet])
      .when(join({ yearOfBirth: 1994 }), customer('10:05'));
    expect(d).toAccept(joinedEvents());
    expect(d).toWriteRecord(memberRecord, j1, { phone, name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1994 });
    expect(d).toWriteRecord(phoneChallenge, c1, { consumedBy: j1, memberOfPhone: j1 });
  });

  it('with no campaign set to give on joining, a join gives no voucher', () => {
    expect(given(crm, groupId).records([armed()]).events([]).when(join(), customer('10:05'))).toAccept(joinedEvents().slice(0, 2));
  });

  it("a birthday goes to the member record only; the voucher is good for its offer's days, to the end of the last one", () => {
    const thirtyDays = { ...openingSet, payload: { ...(openingSet.payload as object), offers: [{ offer: { offerId: OPENING_OFFER_ID, revision: 1 }, name: 'Opening voucher', terms: { ...OPENING_TERMS, validity: { kind: 'days', days: 30 } } }] } };
    const d = given(crm, groupId)
      .records([armed()])
      .events([thirtyDays])
      .when(join({ birthday: { day: 29, month: 2 } }), customer('10:05'));
    expect(d).toAccept(joinedEvents({ birthdayGiven: true, expiresAt: '2026-11-17T23:59:59.999+08:00' }));
    expect(d).toWriteRecord(memberRecord, j1, { phone, name: 'Aina', gender: 'female', birthday: { day: 29, month: 2 }, yearOfBirth: 1996 });
  });

  it('join with a wrong code is accepted as `sign-up code rejected` with attempt 1 and counts on the record', () => {
    const d = given(crm, groupId)
      .records([armed()])
      .events([])
      .when(join({ code: '654321' }), customer('10:05'));
    expect(d).toAccept([{ kind: 'sign-up code rejected', payload: { challengeId: c1, attempt: 1 } }]);
    expect(d).toWriteRecord(phoneChallenge, c1, { attempts: 1 });
  });

  it('a wrong code for a member phone is rejected like any other: nothing is revealed without the code', () => {
    const d = given(crm, groupId)
      .records([armed({ memberOfPhone: m1, attempts: 1 }), aMember])
      .events([])
      .when(join({ code: '654321' }), customer('10:05'));
    expect(d).toAccept([{ kind: 'sign-up code rejected', payload: { challengeId: c1, attempt: 2 } }]);
  });

  it('join after maxAttempts wrong codes is refused: too many attempts; after codeTtlMinutes: code expired', () => {
    const exhausted = given(crm, groupId).records([armed({ attempts: 5 })]).events([]).when(join(), customer('10:05'));
    expect(exhausted).toRefuse('too many attempts');
    const atTheLimit = given(crm, groupId).records([armed()]).events([openingSet]).when(join(), customer('10:10'));
    expect(atTheLimit).toAccept(joinedEvents());
    const late = given(crm, groupId).records([armed()]).events([]).when(join(), customer('10:11'));
    expect(late).toRefuse('code expired');
  });

  it('join with the right code for a phone that is a member is refused: already a member (so a second voucher is impossible)', () => {
    const d = given(crm, groupId)
      .records([armed({ memberOfPhone: m1 }), aMember])
      .events([])
      .when(join(), customer('10:05'));
    expect(d).toRefuse('already a member');
  });

  it('join on a consumed challenge is refused: challenge used; before any code was sent: no code sent', () => {
    const used = given(crm, groupId).records([armed({ consumedBy: j0, memberOfPhone: j0 })]).events([]).when(join(), customer('10:05'));
    expect(used).toRefuse('challenge used');
    const unsent = given(crm, groupId).records([armed({ codeHash: null, codeSentAt: null })]).events([]).when(join(), customer('10:05'));
    expect(unsent).toRefuse('no code sent');
  });

  it('join on a challenge that does not exist (or was swept) is refused: unknown challenge', () => {
    const d = given(crm, groupId).events([]).when(join(), customer('10:05'));
    expect(d).toRefuse('unknown challenge');
  });

  it('join with a stale notice version is refused and names the version in force', () => {
    const d = given(crm, groupId)
      .records([armed()])
      .events([settingsChanged({ noticeVersion: 'ngj-2026-11' })])
      .when(join(), customer('10:05'));
    expect(d).toRefuse('notice outdated', { inForce: 'ngj-2026-11' });
  });
});

describe('crm decider: verify sign-up code, then join with no code', () => {
  const pass = 'pass-aina-device-one-000000000000';
  const otherPass = 'pass-aina-device-two-000000000000';
  const verify = (body: object = {}) => ({ kind: 'verify sign-up code', body: { challengeId: c1, code, pass, ...body }, commandId: c9 });
  const passed = (over: object = {}) => armed({ verified: { passHash: passIdentityOf(pass).passHash, at: t('10:02') }, ...over });
  const withoutCode = (body: object) => Object.fromEntries(Object.entries(body).filter(([field]) => field !== 'code'));
  const noCode = (body: object = {}) => {
    const command = join({ pass, ...body });
    return { ...command, body: withoutCode(command.body) };
  };
  const at = (hhmmss: string) => ({ actor: { kind: 'customer' }, at: `2026-10-19T${hhmmss}+08:00` });

  it('the right code on its own is accepted as `sign-up code verified` and binds the challenge to the hash of the browser pass, consuming nothing', () => {
    const d = given(crm, groupId).records([armed()]).events([]).when(verify(), customer('10:02'));
    expect(d).toAccept([{ kind: 'sign-up code verified', payload: { challengeId: c1, member: false } }]);
    expect(d).toWriteRecord(phoneChallenge, c1, { verified: { passHash: passIdentityOf(pass).passHash, at: t('10:02') } });
  });

  it('`sign-up code verified` carries neither the pass nor its hash', () => {
    const d = given(crm, groupId).records([armed()]).events([]).when(verify(), customer('10:02'));
    const events = JSON.stringify(d.decision.outcome === 'accepted' ? d.decision.events : null);
    expect(events).not.toContain(pass);
    expect(events).not.toContain(passIdentityOf(pass).passHash);
  });

  it('the right code for a phone that is already a member says so, so the page signs them in with the same code', () => {
    const d = given(crm, groupId).records([armed({ memberOfPhone: m1 }), aMember]).events(joined(m1)).when(verify(), customer('10:02'));
    expect(d).toAccept([{ kind: 'sign-up code verified', payload: { challengeId: c1, member: true } }]);
  });

  it('a wrong code counts its attempt as join does, with the same answer for a member phone and a stranger', () => {
    const member = given(crm, groupId).records([armed({ memberOfPhone: m1, attempts: 1 }), aMember]).events([]).when(verify({ code: '654321' }), customer('10:02'));
    const stranger = given(crm, groupId).records([armed({ attempts: 1 })]).events([]).when(verify({ code: '654321' }), customer('10:02'));
    expect(member).toAccept([{ kind: 'sign-up code rejected', payload: { challengeId: c1, attempt: 2 } }]);
    expect(stranger).toAccept([{ kind: 'sign-up code rejected', payload: { challengeId: c1, attempt: 2 } }]);
    expect(member).toWriteRecord(phoneChallenge, c1, { attempts: 2 });
  });

  it('refuses as join does: too many attempts, code expired after codeTtlMinutes, no code sent, challenge used, unknown challenge, member erased', () => {
    const verifyWith = (records: object[], hhmm = '10:05') => given(crm, groupId).records(records as never).events([]).when(verify(), customer(hhmm));
    expect(verifyWith([armed({ attempts: 5 })])).toRefuse('too many attempts');
    expect(verifyWith([armed()], '10:10')).toAccept([{ kind: 'sign-up code verified', payload: { challengeId: c1, member: false } }]);
    expect(verifyWith([armed()], '10:11')).toRefuse('code expired');
    expect(verifyWith([armed({ codeHash: null, codeSentAt: null })])).toRefuse('no code sent');
    expect(verifyWith([armed({ consumedBy: j0, memberOfPhone: j0 })])).toRefuse('challenge used');
    expect(verifyWith([])).toRefuse('unknown challenge');
    expect(verifyWith([armed({ memberOfPhoneErased: true })])).toRefuse('member erased');
  });

  it('a pass shorter than a member pass never reaches the decider', () => {
    expect(() => given(crm, groupId).records([armed()]).events([]).when(verify({ pass: 'short' }), customer('10:02'))).toThrow();
  });

  it('a customer may verify a code, so the command is rate limited per IP like join', () => {
    expect(crm.commands['verify sign-up code'].publicLimit).toEqual(crm.commands.join.publicLimit);
  });

  it('join with no code and the verified pass makes the member as a join with the code does, keeps the pass as the member pass, and consumes the challenge', () => {
    const d = given(crm, groupId).records([passed()]).events([openingSet]).when(noCode(), customer('10:05'));
    expect(d).toAccept([...joinedEvents(), { kind: 'member pass issued', payload: { memberId: j1 } }]);
    expect(d).toWriteRecord(memberRecord, j1, { phone, name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996 });
    expect(d).toWriteRecord(memberPass, j1, passIdentityOf(pass));
    expect(d).toWriteRecord(phoneChallenge, c1, { consumedBy: j1, memberOfPhone: j1 });
  });

  it('join with no code on a challenge never verified is refused: code not verified', () => {
    expect(given(crm, groupId).records([armed()]).events([]).when(noCode(), customer('10:05'))).toRefuse('code not verified');
  });

  it('the challenge id alone is no credential: the right challenge with a different pass, or with none, is refused code not verified', () => {
    expect(given(crm, groupId).records([passed()]).events([]).when(noCode({ pass: otherPass }), customer('10:05'))).toRefuse('code not verified');
    const bare = join();
    expect(given(crm, groupId).records([passed()]).events([]).when({ ...bare, body: withoutCode(bare.body) }, customer('10:05'))).toRefuse('code not verified');
  });

  it('a pass is good for its own challenge only: another challenge id is unknown or unverified, never looked up by phone', () => {
    const other = '0192a1b2-0000-7000-8000-00000000c002';
    expect(given(crm, groupId).records([passed()]).events([]).when(noCode({ challengeId: other }), customer('10:05'))).toRefuse('unknown challenge');
    const unverifiedTwin = { ...armed(), id: other, data: { ...armed().data, phone: '+60123450000' } };
    expect(given(crm, groupId).records([passed(), unverifiedTwin]).events([]).when(noCode({ challengeId: other }), customer('10:05'))).toRefuse('code not verified');
  });

  it('a verified challenge joins once: after the join it is refused challenge used', () => {
    expect(given(crm, groupId).records([passed({ consumedBy: j0, memberOfPhone: j0 })]).events([]).when(noCode(), customer('10:06'))).toRefuse('challenge used');
  });

  it("a verified challenge stays good for the details until the code's expiry plus 30 minutes, on the code's own clock", () => {
    // Code sent 10:00:00, codeTtlMinutes 10: the pass holds to 10:40:00 and not a second longer.
    expect(given(crm, groupId).records([passed()]).events([]).when(noCode(), at('10:40:00'))).toAccept([...joinedEvents().slice(0, 2), { kind: 'member pass issued', payload: { memberId: j1 } }]);
    expect(given(crm, groupId).records([passed()]).events([]).when(noCode(), at('10:40:01'))).toRefuse('code expired');
  });

  it('a verified challenge is not held to maxAttempts: wrong tries before the right one do not undo it', () => {
    expect(given(crm, groupId).records([passed({ attempts: 4 })]).events([]).when(noCode(), customer('10:05'))).toAccept([...joinedEvents().slice(0, 2), { kind: 'member pass issued', payload: { memberId: j1 } }]);
  });

  it('join with no code still refuses a member phone and an erased one', () => {
    expect(given(crm, groupId).records([passed({ memberOfPhone: m1 }), aMember]).events([]).when(noCode(), customer('10:05'))).toRefuse('already a member');
    expect(given(crm, groupId).records([passed({ memberOfPhoneErased: true })]).events([]).when(noCode(), customer('10:05'))).toRefuse('member erased');
  });

  it('a new code clears the verification: start sign-up and a recorded send each leave the challenge unverified, so the old pass no longer joins', () => {
    const again = given(crm, groupId).records([passed()]).events([]).when({ kind: 'start sign-up', body: { phone, source: 'poster-a' }, commandId: j0 }, customer('10:05'));
    expect(again).toWriteRecord(phoneChallenge, c1, { verified: null });
    const sent = given(crm, groupId)
      .records([passed()])
      .events([])
      .when({ kind: 'record sign-up code delivery', body: { challengeId: c1, request: j0, delivery: { status: 'sent', channel: 'sms', codeHash: hashSignUpCode(c1 as never, '222222') } } }, system('10:05'));
    expect(sent).toWriteRecord(phoneChallenge, c1, { verified: null });
    const resent = armed({ verified: null, codeHash: hashSignUpCode(c1 as never, '222222'), codeSentAt: t('10:05') });
    expect(given(crm, groupId).records([resent]).events([]).when(noCode(), customer('10:06'))).toRefuse('code not verified');
  });

  it('a join with the code on a challenge never verified still works, for a page loaded before the code page', () => {
    expect(given(crm, groupId).records([armed()]).events([]).when(join(), customer('10:05'))).toAccept(joinedEvents().slice(0, 2));
  });

  it('a member phone verified on the code page is signed in with the same code, which the verify did not use up', () => {
    const verified = passed({ memberOfPhone: m1 });
    const d = given(crm, groupId).records([verified, aMember]).events(joined(m1)).when({ kind: 'sign in member', body: { challengeId: c1, code, pass }, commandId: j1 }, customer('10:05'));
    expect(d).toAccept([{ kind: 'member pass issued', payload: { memberId: m1 } }]);
    expect(d).toWriteRecord(phoneChallenge, c1, { consumedBy: j1 });
  });
});

describe('crm decider: consent and settings', () => {
  it('withdraw consent for an opted-in marketing channel is a compensating event; for an opted-out one it is refused', () => {
    const withdrawn = given(crm, groupId)
      .events(joined(j1))
      .when({ kind: 'withdraw consent', body: { memberId: j1, channel: 'whatsapp' } }, staff('12:00'));
    expect(withdrawn).toAccept([{ kind: 'consent withdrawn', payload: { memberId: j1, channel: 'whatsapp' } }]);
    const optedOut = given(crm, groupId)
      .events(joined(j1))
      .when({ kind: 'withdraw consent', body: { memberId: j1, channel: 'sms' } }, staff('12:00'));
    expect(optedOut).toRefuse('not opted in');
  });

  it('a marketing channel already withdrawn cannot be withdrawn twice', () => {
    const d = given(crm, groupId)
      .events([...joined(j1), { kind: 'consent withdrawn', payload: { memberId: j1, channel: 'whatsapp' } }])
      .when({ kind: 'withdraw consent', body: { memberId: j1, channel: 'whatsapp' } }, staff('12:30'));
    expect(d).toRefuse('not opted in');
  });

  it('withdraw consent for someone who is not a member is refused: not a member', () => {
    const d = given(crm, groupId)
      .events([])
      .when({ kind: 'withdraw consent', body: { memberId: j1, channel: 'whatsapp' } }, staff('12:00'));
    expect(d).toRefuse('not a member');
  });

  it('change crm settings logs the whole settings document; only staff may change it', () => {
    const settings = { ...DEFAULT_CRM_SETTINGS, noticeVersion: 'ngj-2026-11' };
    const d = given(crm, groupId)
      .events([])
      .when({ kind: 'change crm settings', body: { settings } }, staff('09:00'));
    expect(d).toAccept([{ kind: 'crm settings changed', payload: { settings } }]);
    expect(() => given(crm, groupId).events([]).when({ kind: 'change crm settings', body: { settings } }, customer('09:00'))).toThrow(/may not be issued by a customer actor/);
  });

  it('change crm settings keeps the points rules and the terms it leaves out: a settings document written before them wipes nothing', () => {
    const points = { pointsPerUnit: 2, senPerPoint: 5, tiers: [{ name: 'Member', from: 0 }, { name: 'VIP', from: 1000 }] };
    const brandConditions = [{ brandId: '0192a1b2-0000-7000-8000-00000000b001', conditions: ['Kampong Mala outlets only.'] }];
    const custom = { points, voucherConditions: ['Not valid with other promotions.'], brandConditions };
    const { channel, codeTtlMinutes, maxAttempts } = DEFAULT_CRM_SETTINGS;
    const d = given(crm, groupId)
      .events([settingsChanged(custom)])
      .when({ kind: 'change crm settings', body: { settings: { channel, codeTtlMinutes, maxAttempts, noticeVersion: 'ngj-2026-11' } } }, staff('09:30'));
    expect(d).toAccept([{ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, ...custom, noticeVersion: 'ngj-2026-11' } } }]);
  });

  it('change crm settings keeps the daily code budget and the per-phone code limits it leaves out: changing only the channel resets no guard', () => {
    const { codeTtlMinutes, maxAttempts, noticeVersion } = DEFAULT_CRM_SETTINGS;
    const d = given(crm, groupId)
      .events([settingsChanged({ maxCodesPerDay: 50, resendAfterSeconds: 60, maxCodesPerWindow: 3, codeWindowMinutes: 15 })])
      .when({ kind: 'change crm settings', body: { settings: { channel: 'whatsapp', codeTtlMinutes, maxAttempts, noticeVersion } } }, staff('09:30'));
    expect(d).toAccept([{ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, channel: 'whatsapp', maxCodesPerDay: 50, resendAfterSeconds: 60, maxCodesPerWindow: 3, codeWindowMinutes: 15 } } }]);
  });

  it('set count start sets the date the dashboard counts from and keeps every other setting; left out, it counts from the first again', () => {
    const inForce = settingsChanged({ channel: 'whatsapp', noticeVersion: 'ngj-2026-11', maxCodesPerDay: 50 });
    const set = given(crm, groupId).events([inForce]).when({ kind: 'set count start', body: { countFrom: '2026-11-10' } }, staff('09:30'));
    expect(set).toAccept([{ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, channel: 'whatsapp', noticeVersion: 'ngj-2026-11', maxCodesPerDay: 50, countFrom: '2026-11-10' } } }]);
    const cleared = given(crm, groupId).events([settingsChanged({ countFrom: '2026-11-10' })]).when({ kind: 'set count start', body: {} }, staff('09:30'));
    expect(cleared).toAccept([{ kind: 'crm settings changed', payload: { settings: DEFAULT_CRM_SETTINGS } }]);
    expect(() => given(crm, groupId).events([]).when({ kind: 'set count start', body: { countFrom: '10 Nov' } }, staff('09:30'))).toThrow(/Invalid ISO date/);
  });

  it('change crm settings and set membership pictures keep the date the dashboard counts from', () => {
    const { channel, codeTtlMinutes, maxAttempts, noticeVersion } = DEFAULT_CRM_SETTINGS;
    const base = { channel, codeTtlMinutes, maxAttempts, noticeVersion };
    const counting = settingsChanged({ countFrom: '2026-11-10' });
    expect(given(crm, groupId).events([counting]).when({ kind: 'change crm settings', body: { settings: { ...base, channel: 'whatsapp' } } }, staff('09:30'))).toAccept([{ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, channel: 'whatsapp', countFrom: '2026-11-10' } } }]);
    expect(given(crm, groupId).events([counting]).when({ kind: 'set membership pictures', body: { pictures: {} } }, staff('09:30'))).toAccept([{ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, pictures: {}, countFrom: '2026-11-10' } } }]);
  });

  describe('set cashback terms', () => {
    const terms = {
      updatedOn: '2026-11-11',
      en: {
        title: 'Cashback Programme - Terms & Conditions',
        summary: ['**0.5%** back on what you spend.', 'Use it on your next visit.'],
        points: ['Members will receive cashback equivalent to **0.5% of the eligible spending amount** on qualifying purchases.', 'Cashback is valid for **365 days from the date of issuance**.'],
        closing: 'By participating in the Cashback Programme, members agree to the above Terms & Conditions.',
      },
    };

    it('sets the cashback terms and keeps every other setting; left out, the terms are taken off', () => {
      const inForce = settingsChanged({ channel: 'whatsapp', noticeVersion: 'ngj-2026-11', countFrom: '2026-11-10' });
      const set = given(crm, groupId).events([inForce]).when({ kind: 'set cashback terms', body: { terms } }, staff('09:30'));
      expect(set).toAccept([{ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, channel: 'whatsapp', noticeVersion: 'ngj-2026-11', countFrom: '2026-11-10', cashbackTerms: terms } } }]);
      const cleared = given(crm, groupId).events([settingsChanged({ cashbackTerms: terms })]).when({ kind: 'set cashback terms', body: {} }, staff('09:30'));
      expect(cleared).toAccept([{ kind: 'crm settings changed', payload: { settings: DEFAULT_CRM_SETTINGS } }]);
    });

    it('Malay and Chinese are optional; English, a title, a summary line and a point are not', () => {
      const withMs = { ...terms, ms: { ...terms.en, title: 'Terma Program Pulangan Tunai' } };
      expect(given(crm, groupId).events([]).when({ kind: 'set cashback terms', body: { terms: withMs } }, staff('09:30'))).toAccept([{ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, cashbackTerms: withMs } } }]);
      const noEnglish = { updatedOn: terms.updatedOn, zh: terms.en };
      for (const body of [{ terms: noEnglish }, { terms: { ...terms, en: { ...terms.en, title: ' ' } } }, { terms: { ...terms, en: { ...terms.en, summary: [] } } }, { terms: { ...terms, en: { ...terms.en, points: [] } } }, { terms: { ...terms, updatedOn: '11 Nov' } }]) {
        expect(() => given(crm, groupId).events([]).when({ kind: 'set cashback terms', body }, staff('09:30'))).toThrow();
      }
    });

    it('a bold run must close: a line with an odd number of ** is invalid', () => {
      const open = { ...terms, en: { ...terms.en, points: ['Cashback is **valid for 365 days.'] } };
      expect(() => given(crm, groupId).events([]).when({ kind: 'set cashback terms', body: { terms: open } }, staff('09:30'))).toThrow(/bold/);
    });

    it('change crm settings, set membership pictures and set voucher conditions keep the cashback terms', () => {
      const { codeTtlMinutes, maxAttempts, noticeVersion } = DEFAULT_CRM_SETTINGS;
      const withTerms = settingsChanged({ cashbackTerms: terms });
      expect(given(crm, groupId).events([withTerms]).when({ kind: 'change crm settings', body: { settings: { channel: 'whatsapp', codeTtlMinutes, maxAttempts, noticeVersion } } }, staff('09:30'))).toAccept([{ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, channel: 'whatsapp', cashbackTerms: terms } } }]);
      expect(given(crm, groupId).events([withTerms]).when({ kind: 'set membership pictures', body: { pictures: {} } }, staff('09:30'))).toAccept([{ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, pictures: {}, cashbackTerms: terms } } }]);
      expect(given(crm, groupId).events([withTerms]).when({ kind: 'set voucher conditions', body: { voucherConditions: [], brandConditions: [] } }, staff('09:30'))).toAccept([{ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, cashbackTerms: terms } } }]);
    });
  });

  it('set voucher conditions changes only the terms: the other settings stand as they are in force', () => {
    const brandConditions = [{ brandId: '0192a1b2-0000-7000-8000-00000000b001', conditions: ['Kampong Mala outlets only.'] }];
    const d = given(crm, groupId)
      .events([settingsChanged({ channel: 'whatsapp', noticeVersion: 'ngj-2026-11' })])
      .when({ kind: 'set voucher conditions', body: { voucherConditions: ['Not valid with other promotions.'], brandConditions } }, staff('09:30'));
    expect(d).toAccept([{ kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, channel: 'whatsapp', noticeVersion: 'ngj-2026-11', voucherConditions: ['Not valid with other promotions.'], brandConditions } } }]);
  });
});

describe('crm decider: erase member (ruling 8)', () => {
  const erasedMember = { ...aMember, erased: true };
  const eraseMember = (memberId = m1) => ({ kind: 'erase member', body: { memberId } });

  it('erase member logs `member erased` with the member id only, erases the member record and any phone challenge holding the phone', () => {
    const d = given(crm, groupId).records([aMember]).events(joined(m1)).when(eraseMember(), staff('15:00'));
    expect(d).toAccept([{ kind: 'member erased', payload: { memberId: m1 } }]);
    expect(d).toEraseRecord(memberRecord, { id: m1 });
    expect(d).toEraseRecord(phoneChallenge, { identity: { phone } });
  });

  it('a member already erased is refused: member erased; an id that never joined: not a member', () => {
    const twice = given(crm, groupId)
      .records([erasedMember])
      .events([...joined(m1), { kind: 'member erased', payload: { memberId: m1 } }])
      .when(eraseMember(), staff('15:00'));
    expect(twice).toRefuse('member erased');
    expect(given(crm, groupId).events([]).when(eraseMember(), staff('15:00'))).toRefuse('not a member');
  });

  it('withdraw consent for an erased member is refused: member erased', () => {
    const d = given(crm, groupId)
      .records([erasedMember])
      .events([...joined(m1), { kind: 'member erased', payload: { memberId: m1 } }])
      .when({ kind: 'withdraw consent', body: { memberId: m1, channel: 'whatsapp' } }, staff('15:30'));
    expect(d).toRefuse('member erased');
  });

  it('only staff may erase a member: no customer self-service', () => {
    expect(() => given(crm, groupId).records([aMember]).events(joined(m1)).when(eraseMember(), customer('15:00'))).toThrow(/may not be issued by a customer actor/);
  });

  it('start sign-up for an erased phone answers as for a stranger and marks the phone erased for join, through the kept identity key, never naming the erased member', () => {
    const d = given(crm, groupId)
      .records([erasedMember])
      .events([])
      .when({ kind: 'start sign-up', body: { phone, source: 'poster-b' }, commandId: c1 }, customer('16:00'));
    expect(d).toAccept([{ kind: 'sign-up code requested', payload: { challengeId: c1, source: 'poster-b', channel: 'sms', card: null } }]);
    expect(d).toWriteRecord(phoneChallenge, c1, { memberOfPhone: null, memberOfPhoneErased: true });
    // The challenge holds the phone in plaintext for a day: linking it to the erased id would undo the one-way key.
    expect(JSON.stringify(d.decision)).not.toContain(m1);
  });

  it('join with the right code for an erased phone is refused: member erased, so the phone cannot claim a second opening voucher', () => {
    const d = given(crm, groupId)
      .records([armed({ memberOfPhone: null, memberOfPhoneErased: true }), erasedMember])
      .events([])
      .when(join(), customer('10:05'));
    expect(d).toRefuse('member erased');
  });
});

describe("crm decider: reveal member phone (one member's full phone, the PDPA trail)", () => {
  const revealPhone = (memberId = m1) => ({ kind: 'reveal member phone', body: { memberId } });

  it('a member who joined: accepted, recording the member id only, never the phone', () => {
    const d = given(crm, groupId).records([aMember]).events(joined(m1)).when(revealPhone(), staff('14:05'));
    expect(d).toAccept([{ kind: 'member phone revealed', payload: { memberId: m1 } }]);
    expect(JSON.stringify(d.decision)).not.toContain(phone);
  });

  it('an id that never joined is refused: not a member', () => {
    expect(given(crm, groupId).events([]).when(revealPhone(m9), staff('14:05'))).toRefuse('not a member');
  });

  it('an erased member has no phone left to show: refused, member erased, so nothing is recorded as shown', () => {
    const d = given(crm, groupId)
      .records([{ ...aMember, erased: true }])
      .events([...joined(m1), { kind: 'member erased', payload: { memberId: m1 } }])
      .when(revealPhone(), staff('15:30'));
    expect(d).toRefuse('member erased');
  });

  it('only staff may reveal a phone: no customer', () => {
    expect(() => given(crm, groupId).records([aMember]).events(joined(m1)).when(revealPhone(), customer('14:05'))).toThrow(/may not be issued by a customer actor/);
  });
});

describe('crm decider: the voucher catalogue and campaigns', () => {
  const o1 = '0192a1b2-0000-7000-8000-00000000e001';
  const k1 = '0192a1b2-0000-7000-8000-00000000e101';
  const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: { weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: { from: '12:00', until: '14:00' } }, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const published = (revision = 1, terms: object = rm5): FixtureEvent => ({ kind: 'offer published', payload: { offerId: o1, revision, name: 'RM5 off lunch', terms }, at: t('08:00') });
  const event = (over: object = {}) => ({ name: 'Opening week', distribution: { kind: 'by link', source: 'km-opening' }, rule: 'all', limitPerMember: 1, onePerMember: false, entry: { from: '2026-10-19', until: '2026-10-25', window: null }, cap: null, budgetSen: null, ...over });
  const set = (campaign: object = event(), terms: object = rm5): FixtureEvent => ({ kind: 'campaign set', payload: { campaignId: k1, revision: 1, campaign, offers: [{ offer: { offerId: o1, revision: 1 }, name: 'RM5 off lunch', terms }] }, at: t('08:30') });
  const eventVoucher = (memberId: string, voucherId: string, expiresAt = '2026-10-25T23:59:59.999+08:00') => ({
    voucherId,
    memberId,
    campaignId: k1,
    campaignName: 'Opening week',
    offer: { offerId: o1, revision: 1 },
    terms: rm5,
    validFrom: null,
    expiresAt,
    why: { kind: 'entered', source: 'km-opening' },
    personalisation: null,
    send: null,
    drawId: null,
    card: null,
  });
  const fromEvent = () => armed({ source: 'km-opening' });
  const kindsOf = (d: { decision: { outcome: string; events?: readonly { kind: string }[] } }) => (d.decision.events ?? []).map((e) => e.kind);

  it('publish offer adds an offer at revision 1 with its id from the command; publishing it again is the next revision', () => {
    const first = given(crm, groupId).events([]).when({ kind: 'publish offer', body: { name: 'RM5 off lunch', terms: rm5 }, commandId: o1 }, staff('08:00'));
    expect(first).toAccept([{ kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM5 off lunch', terms: rm5 } }]);
    const again = given(crm, groupId).events([published()]).when({ kind: 'publish offer', body: { offerId: o1, name: 'RM6 off lunch', terms: rm5 } }, staff('08:05'));
    expect(again).toAccept([
      { kind: 'offer published', payload: { offerId: o1, revision: 2, name: 'RM6 off lunch', terms: rm5 } },
      { kind: 'offer revised', payload: { offerId: o1, fromRevision: 1, toRevision: 2, vouchersGiven: 'follow', moved: 0, keptPastLastDay: 0, keptPersonalised: 0, campaigns: 0 } },
    ]);
  });

  it("publish offer carries the group's voucher conditions in force when it leaves conditions out; lines it names, even none, are its own", () => {
    const settings: FixtureEvent = { kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, voucherConditions: ['Not valid with other promotions.', 'Kampong Mala TRX only.'] } } };
    expect(given(crm, groupId).events([settings]).when({ kind: 'publish offer', body: { name: 'RM5 off lunch', terms: rm5 }, commandId: o1 }, staff('08:00'))).toAccept([
      { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM5 off lunch', terms: { ...rm5, conditions: ['Not valid with other promotions.', 'Kampong Mala TRX only.'] } } },
    ]);
    const own = { ...rm5, conditions: ['Dine-in only.'] };
    expect(given(crm, groupId).events([settings]).when({ kind: 'publish offer', body: { name: 'RM5 off lunch', terms: own }, commandId: o1 }, staff('08:00'))).toAccept([{ kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM5 off lunch', terms: own } }]);
    const none = { ...rm5, conditions: [] };
    expect(given(crm, groupId).events([settings]).when({ kind: 'publish offer', body: { name: 'RM5 off lunch', terms: none }, commandId: o1 }, staff('08:00'))).toAccept([{ kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM5 off lunch', terms: none } }]);
  });

  it("an offer for a brand carries that brand's conditions, else the group's", () => {
    const km = '0192a1b2-0000-7000-8000-00000000b0b1';
    const settings: FixtureEvent = { kind: 'crm settings changed', payload: { settings: { ...DEFAULT_CRM_SETTINGS, voucherConditions: ['Group terms.'], brandConditions: [{ brandId: km, conditions: ['Kampong Mala TRX only.', 'Not valid with other promotions.'] }] } } };
    const forKm = { ...rm5, brands: [{ brandId: km, name: 'Kampong Mala' }] };
    expect(given(crm, groupId).events([settings]).when({ kind: 'publish offer', body: { name: 'KM opening', terms: forKm }, commandId: o1 }, staff('08:00'))).toAccept([
      { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'KM opening', terms: { ...forKm, conditions: ['Kampong Mala TRX only.', 'Not valid with other promotions.'] } } },
    ]);
    const forOther = { ...rm5, brands: [{ brandId: '0192a1b2-0000-7000-8000-00000000b0b2', name: 'NGJ' }] };
    expect(given(crm, groupId).events([settings]).when({ kind: 'publish offer', body: { name: 'NGJ lunch', terms: forOther }, commandId: o1 }, staff('08:00'))).toAccept([
      { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'NGJ lunch', terms: { ...forOther, conditions: ['Group terms.'] } } },
    ]);
  });

  it('a revision of an offer that was never published or is archived is refused', () => {
    const archived: FixtureEvent = { kind: 'offer archived', payload: { offerId: o1 } };
    expect(given(crm, groupId).events([]).when({ kind: 'publish offer', body: { offerId: o1, name: 'x', terms: rm5 } }, staff('08:00'))).toRefuse('unknown offer');
    expect(given(crm, groupId).events([published(), archived]).when({ kind: 'publish offer', body: { offerId: o1, name: 'x', terms: rm5 } }, staff('08:10'))).toRefuse('offer archived');
    expect(given(crm, groupId).events([published(), archived]).when({ kind: 'archive offer', body: { offerId: o1 } }, staff('08:10'))).toRefuse('offer archived');
    expect(given(crm, groupId).events([]).when({ kind: 'archive offer', body: { offerId: o1 } }, staff('08:10'))).toRefuse('unknown offer');
    expect(given(crm, groupId).events([published()]).when({ kind: 'archive offer', body: { offerId: o1 } }, staff('08:10'))).toAccept([archived]);
  });

  it('terms that make no sense never reach the decider: hours that end before they start, a percent over 100', () => {
    const badHours = { ...rm5, window: { weekdays: ['mon'], hours: { from: '14:00', until: '12:00' } } };
    expect(() => given(crm, groupId).events([]).when({ kind: 'publish offer', body: { name: 'x', terms: badHours } }, staff('08:00'))).toThrow();
    const overPercent = { ...rm5, benefit: { kind: 'percent off', percent: 120, capSen: null } };
    expect(() => given(crm, groupId).events([]).when({ kind: 'publish offer', body: { name: 'x', terms: overPercent } }, staff('08:00'))).toThrow();
  });

  it('set campaign pins the current revision of its offer and its terms', () => {
    const d = given(crm, groupId)
      .events([published(), published(2, { ...rm5, minSpendSen: 2000 })])
      .when({ kind: 'set campaign', body: { offerIds: [o1], campaign: event() }, commandId: k1 }, staff('08:30'));
    expect(d).toAccept([{ kind: 'campaign set', payload: { campaignId: k1, revision: 1, campaign: event(), offers: [{ offer: { offerId: o1, revision: 2 }, name: 'RM5 off lunch', terms: { ...rm5, minSpendSen: 2000 } }] } }]);
  });

  it('set campaign refuses an unknown or archived offer, an unknown campaign, an entry that ends before it starts, and a source tag another campaign uses', () => {
    const k2 = '0192a1b2-0000-7000-8000-00000000e102';
    const archived: FixtureEvent = { kind: 'offer archived', payload: { offerId: o1 } };
    const setting = (body: object, commandId?: string) => ({ kind: 'set campaign', body: { offerIds: [o1], campaign: event(), ...body }, ...(commandId !== undefined && { commandId }) });
    expect(given(crm, groupId).events([]).when(setting({}), staff('08:30'))).toRefuse('unknown offer');
    expect(given(crm, groupId).events([published(), archived]).when(setting({}), staff('08:30'))).toRefuse('offer archived');
    expect(given(crm, groupId).events([published()]).when(setting({ campaignId: k2 }), staff('08:30'))).toRefuse('unknown campaign');
    expect(given(crm, groupId).events([published()]).when(setting({ campaign: event({ entry: { from: '2026-10-25', until: '2026-10-19', window: null } }) }), staff('08:30'))).toRefuse('ends before it starts');
    expect(given(crm, groupId).events([published(), set()]).when(setting({}, k2), staff('08:40'))).toRefuse('source in use', { campaignId: k1, source: 'km-opening' });
    expect(given(crm, groupId).events([published(), set()]).when(setting({ campaignId: k1, campaign: event({ cap: 10 }) }), staff('08:40'))).toAccept([
      { kind: 'campaign set', payload: { campaignId: k1, revision: 2, campaign: event({ cap: 10 }), offers: [{ offer: { offerId: o1, revision: 1 }, name: 'RM5 off lunch', terms: rm5 }] } },
    ]);
  });

  it('end campaign stops it once; a campaign that ended cannot be revised or ended again', () => {
    const ended: FixtureEvent = { kind: 'campaign ended', payload: { campaignId: k1 } };
    const end = { kind: 'end campaign', body: { campaignId: k1 } };
    expect(given(crm, groupId).events([published(), set()]).when(end, staff('09:00'))).toAccept([ended]);
    expect(given(crm, groupId).events([published(), set(), ended]).when(end, staff('09:00'))).toRefuse('campaign ended');
    expect(given(crm, groupId).events([published(), set(), ended]).when({ kind: 'set campaign', body: { campaignId: k1, offerIds: [o1], campaign: event() } }, staff('09:00'))).toRefuse('campaign ended');
    expect(given(crm, groupId).events([]).when(end, staff('09:00'))).toRefuse('unknown campaign');
  });

  it('a stranger who joins through the event QR gets the event voucher only, even while a campaign gives on joining', () => {
    const d = given(crm, groupId).records([fromEvent()]).events([openingSet, published(), set()]).when(join(), customer('10:05'));
    expect(d).toAccept([
      { kind: 'member joined', payload: { memberId: j1, challengeId: c1, memberNumber: 100001, source: 'km-opening', campaignId: k1, outletId: null, language: 'en', nameGiven: true, birthdayGiven: true } },
      { kind: 'consent recorded', payload: { memberId: j1, ...consent } },
      { kind: 'voucher issued', payload: eventVoucher(j1, voucherOf(j1, 1)) },
    ]);
  });

  it('a voucher good for 7 days is good to the end of the 7th day, counted from its start date when that is later', () => {
    const later = { ...rm5, startsOn: '2026-10-22' };
    const d = given(crm, groupId).records([fromEvent()]).events([published(1, later), set(event(), later)]).when(join(), customer('10:05'));
    const issued = d.decision.outcome === 'accepted' ? d.decision.events[2]?.payload : undefined;
    expect(issued).toMatchObject({ terms: later, validFrom: '2026-10-22T00:00:00.000+08:00', expiresAt: '2026-10-28T23:59:59.999+08:00' });
  });

  it('outside its dates, days or hours, past its cap or over its budget, the campaign withholds its voucher and says why; the join still stands', () => {
    const another: FixtureEvent = { kind: 'voucher issued', payload: eventVoucher(m1, voucherOf(m1, 2)) };
    const joinWith = (campaign: object, before: FixtureEvent[] = []) => given(crm, groupId).records([fromEvent()]).events([...joined(m1), published(), set(campaign), ...before]).when(join(), customer('10:05'));
    const last = (d: ReturnType<typeof joinWith>) => (d.decision.outcome === 'accepted' ? d.decision.events.at(-1) : undefined);
    const withheld = (reason: string) => ({ kind: 'voucher withheld', payload: { campaignId: k1, memberId: j1, reason } });
    const entry = (from: string, until: string | null, window: object | null = null) => ({ entry: { from, until, window } });
    expect(last(joinWith(event(entry('2026-10-20', null))))).toMatchObject(withheld('campaign not open'));
    expect(last(joinWith(event(entry('2026-10-01', '2026-10-18'))))).toMatchObject(withheld('campaign ended'));
    expect(last(joinWith(event(entry('2026-10-01', null, { weekdays: ['sat', 'sun'], hours: null }))))).toMatchObject(withheld('campaign not open'));
    expect(last(joinWith(event(entry('2026-10-01', null, { weekdays: ['mon'], hours: { from: '11:00', until: '12:00' } }))))).toMatchObject(withheld('campaign not open'));
    expect(last(joinWith(event(entry('2026-10-01', null, { weekdays: ['mon'], hours: { from: '10:00', until: '11:00' } }))))).toMatchObject({ kind: 'voucher issued' });
    expect(last(joinWith(event({ cap: 1 }), [another]))).toMatchObject(withheld('campaign full'));
    expect(last(joinWith(event({ cap: 2 }), [another]))).toMatchObject({ kind: 'voucher issued' });
    expect(last(joinWith(event({ budgetSen: 900 }), [another]))).toMatchObject(withheld('over budget'));
    expect(last(joinWith(event({ budgetSen: 1000 }), [another]))).toMatchObject({ kind: 'voucher issued' });
  });

  it('a join through the QR of an ended campaign falls back to the campaigns that give on joining; a join from any other source gets those only', () => {
    const ended: FixtureEvent = { kind: 'campaign ended', payload: { campaignId: k1 } };
    expect(kindsOf(given(crm, groupId).records([fromEvent()]).events([published(), set(), ended]).when(join(), customer('10:05')))).toEqual(['member joined', 'consent recorded']);
    expect(given(crm, groupId).records([armed()]).events([openingSet, published(), set()]).when(join(), customer('10:05'))).toAccept(joinedEvents());
  });

  it('a campaign that gives on joining is ordinary data, set like any other: its own offer and terms, and it can end', () => {
    const k2 = '0192a1b2-0000-7000-8000-00000000e102';
    const opening = { name: 'First bowl', distribution: { kind: 'on join', alsoOn: ['referral'] }, rule: 'all', limitPerMember: 1, onePerMember: false, entry: { from: '2026-10-01', until: null, window: null }, cap: null, budgetSen: null };
    const firstBowl = { kind: 'campaign set', payload: { campaignId: k2, revision: 1, campaign: opening, offers: [{ offer: { offerId: o1, revision: 1 }, name: 'RM5 off lunch', terms: rm5 }] } };
    expect(given(crm, groupId).events([published()]).when({ kind: 'set campaign', body: { offerIds: [o1], campaign: opening }, commandId: k2 }, staff('08:30'))).toAccept([firstBowl]);
    const d = given(crm, groupId).records([armed()]).events([published(), firstBowl]).when(join(), customer('10:05'));
    const issued = d.decision.outcome === 'accepted' ? d.decision.events[2]?.payload : undefined;
    expect(issued).toEqual({ ...eventVoucher(j1, voucherOf(j1, 1)), campaignId: k2, campaignName: 'First bowl', why: { kind: 'joined', via: 'sign-up' } });
    const off = given(crm, groupId).records([armed()]).events([published(), firstBowl, { kind: 'campaign ended', payload: { campaignId: k2 } }]).when(join(), customer('10:05'));
    expect(kindsOf(off)).toEqual(['member joined', 'consent recorded']);
  });

  it('only staff run the catalogue and campaigns', () => {
    expect(() => given(crm, groupId).events([]).when({ kind: 'publish offer', body: { name: 'x', terms: rm5 } }, customer('08:00'))).toThrow(/may not be issued by a customer actor/);
    expect(() => given(crm, groupId).events([published()]).when({ kind: 'set campaign', body: { offerIds: [o1], campaign: event() } }, customer('08:00'))).toThrow(/may not be issued by a customer actor/);
  });
});

describe('crm decider: the member pass, entering a campaign, viewing a voucher', () => {
  const o1 = '0192a1b2-0000-7000-8000-00000000e001';
  const k1 = '0192a1b2-0000-7000-8000-00000000e101';
  const pass = 'pass-aina-device-one-000000000000';
  const pass2 = 'pass-aina-device-two-000000000000';
  const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const event = (over: object = {}) => ({ name: 'Opening week', distribution: { kind: 'by link', source: 'km-opening' }, entry: { from: '2026-10-19', until: '2026-10-25', window: null }, cap: null, budgetSen: null, ...over });
  const campaign = (over: object = {}): FixtureEvent[] => [
    { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM5 off', terms: rm5 }, at: t('08:00') },
    { kind: 'campaign set', payload: { campaignId: k1, revision: 1, campaign: event(over), offers: [{ offer: { offerId: o1, revision: 1 }, name: 'RM5 off', terms: rm5 }] }, at: t('08:30') },
  ];
  const asMember = (hhmm: string, memberId = m1) => ({ actor: { kind: 'member', memberId }, at: t(hhmm) });
  const signIn = (body: object = {}) => ({ kind: 'sign in member', body: { challengeId: c1, code, pass: pass2, ...body }, commandId: j1 });
  const eventVoucher = (memberId: string, voucherId: string) => ({
    voucherId,
    memberId,
    campaignId: k1,
    campaignName: 'Opening week',
    offer: { offerId: o1, revision: 1 },
    terms: rm5,
    validFrom: null,
    expiresAt: '2026-10-25T23:59:59.999+08:00',
    why: { kind: 'entered', source: 'km-opening' },
    personalisation: null,
    send: null,
    drawId: null,
    card: null,
  });

  it('join with a pass stores only its hash as the member pass and says the pass was issued', () => {
    const d = given(crm, groupId).records([armed()]).events([openingSet]).when(join({ pass }), customer('10:05'));
    expect(d).toAccept([...joinedEvents(), { kind: 'member pass issued', payload: { memberId: j1 } }]);
    expect(d).toWriteRecord(memberPass, j1, passIdentityOf(pass));
    expect(JSON.stringify(d.decision)).not.toContain(pass);
  });

  it('sign in member: the right code for a member phone replaces the pass, consumes the challenge, and gives the voucher of the campaign it came by', () => {
    const d = given(crm, groupId)
      .records([armed({ memberOfPhone: m1, source: 'km-opening' }), aMember])
      .events([...joined(m1), ...campaign()])
      .when(signIn(), customer('10:05'));
    expect(d).toAccept([
      { kind: 'member pass issued', payload: { memberId: m1 } },
      { kind: 'voucher issued', payload: eventVoucher(m1, voucherOf(j1, 1)) },
    ]);
    expect(d).toWriteRecord(memberPass, m1, passIdentityOf(pass2));
    expect(d).toWriteRecord(phoneChallenge, c1, { consumedBy: j1 });
  });

  it('sign in member gives no second voucher of a campaign the member already entered, and none from a poster that is no campaign', () => {
    const entered: FixtureEvent = { kind: 'voucher issued', payload: eventVoucher(m1, voucherOf(m1, 2)) };
    const again = given(crm, groupId).records([armed({ memberOfPhone: m1, source: 'km-opening' }), aMember]).events([...joined(m1), ...campaign(), entered]).when(signIn(), customer('10:05'));
    expect(again).toAccept([{ kind: 'member pass issued', payload: { memberId: m1 } }]);
    const poster = given(crm, groupId).records([armed({ memberOfPhone: m1 }), aMember]).events([...joined(m1), ...campaign()]).when(signIn(), customer('10:05'));
    expect(poster).toAccept([{ kind: 'member pass issued', payload: { memberId: m1 } }]);
  });

  it('sign in member refuses a phone that is no member, an erased one, and counts a wrong code like join', () => {
    expect(given(crm, groupId).records([armed()]).events([]).when(signIn(), customer('10:05'))).toRefuse('not a member');
    expect(given(crm, groupId).records([armed({ memberOfPhoneErased: true })]).events([]).when(signIn(), customer('10:05'))).toRefuse('member erased');
    expect(given(crm, groupId).records([armed({ memberOfPhone: m1 }), aMember]).events(joined(m1)).when(signIn({ code: '654321' }), customer('10:05'))).toAccept([
      { kind: 'sign-up code rejected', payload: { challengeId: c1, attempt: 1 } },
    ]);
    expect(given(crm, groupId).records([armed({ memberOfPhone: m1, consumedBy: c9 }), aMember]).events(joined(m1)).when(signIn(), customer('10:05'))).toRefuse('challenge used');
  });

  it('enter campaign: a member with a pass takes the voucher of the campaign behind the link, once', () => {
    const d = given(crm, groupId).events([...joined(m1), ...campaign()]).when({ kind: 'enter campaign', body: { source: 'km-opening' }, commandId: j1 }, asMember('11:00'));
    expect(d).toAccept([{ kind: 'voucher issued', payload: eventVoucher(m1, voucherOf(j1, 1)) }]);
    const entered: FixtureEvent = { kind: 'voucher issued', payload: eventVoucher(m1, voucherOf(m1, 2)) };
    expect(given(crm, groupId).events([...joined(m1), ...campaign(), entered]).when({ kind: 'enter campaign', body: { source: 'km-opening' } }, asMember('11:00'))).toRefuse('already entered');
  });

  it('enter campaign refuses in plain words: no campaign behind the link, not open, ended, full, over budget, an erased member', () => {
    const enter = (events: FixtureEvent[], hhmm = '11:00', source = 'km-opening') => given(crm, groupId).events([...joined(m1), ...joined(m9), ...events]).when({ kind: 'enter campaign', body: { source } }, asMember(hhmm));
    const other: FixtureEvent = { kind: 'voucher issued', payload: eventVoucher(m9, voucherOf(m9, 2)) };
    expect(enter(campaign(), '11:00', 'poster-a')).toRefuse('unknown campaign');
    expect(enter(campaign({ entry: { from: '2026-10-20', until: null, window: null } }))).toRefuse('campaign not open');
    expect(enter(campaign({ entry: { from: '2026-10-01', until: '2026-10-18', window: null } }))).toRefuse('campaign ended');
    expect(enter([...campaign({ cap: 1 }), other])).toRefuse('campaign full');
    expect(enter([...campaign({ budgetSen: 500 }), other])).toRefuse('over budget');
    expect(enter([...campaign(), { kind: 'member erased', payload: { memberId: m1 } }])).toRefuse('member erased');
    expect(given(crm, groupId).events(campaign()).when({ kind: 'enter campaign', body: { source: 'km-opening' } }, asMember('11:00'))).toRefuse('not a member');
  });

  describe("a voucher's own QR", () => {
    const o2 = '0192a1b2-0000-7000-8000-00000000e002';
    const rm6 = { ...rm5, benefit: { kind: 'amount off', sen: 600 } };
    const offered = [
      { offer: { offerId: o1, revision: 1 }, name: 'RM5 off', terms: rm5 },
      { offer: { offerId: o2, revision: 1 }, name: 'RM6 off', terms: rm6 },
    ];
    const both = (over: object = {}): FixtureEvent[] => [
      { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM5 off', terms: rm5 }, at: t('08:00') },
      { kind: 'offer published', payload: { offerId: o2, revision: 1, name: 'RM6 off', terms: rm6 }, at: t('08:00') },
      { kind: 'campaign set', payload: { campaignId: k1, revision: 1, campaign: event(over), offers: offered }, at: t('08:30') },
    ];
    /** A voucher of `offerId` the member took by the command `by`: one command's vouchers are one take of the campaign. */
    const took = (offerId: string, by: string, ordinal = 1): FixtureEvent => ({ kind: 'voucher issued', commandId: by, payload: { ...eventVoucher(m1, voucherOf(by, ordinal)), offer: { offerId, revision: 1 }, terms: offerId === o1 ? rm5 : rm6 } });
    const enter = (events: FixtureEvent[], body: object) => given(crm, groupId).events([...joined(m1), ...events]).when({ kind: 'enter campaign', body: { source: 'km-opening', ...body }, commandId: j1 }, asMember('11:00'));
    const offersOf = (d: ReturnType<typeof enter>) => (d.decision.outcome === 'accepted' ? d.decision.events.map((e) => (e.payload as { offer: { offerId: string } }).offer.offerId) : []);

    it('gives the voucher it names alone, where the campaign link gives them all', () => {
      expect(offersOf(enter(both(), {}))).toEqual([o1, o2]);
      expect(offersOf(enter(both(), { offer: o2 }))).toEqual([o2]);
      expect(enter(both(), { offer: o2, utm: { source: 'table', medium: 'qr', campaign: 'km-opening' } })).toAccept([
        { kind: 'voucher issued', payload: { ...eventVoucher(m1, voucherOf(j1, 1)), offer: { offerId: o2, revision: 1 }, terms: rm6, why: { kind: 'entered', source: 'km-opening', utm: { source: 'table', medium: 'qr', campaign: 'km-opening' } } } },
      ]);
    });

    it("counts per voucher: A's QR then B's gives both, A's again is refused, and the campaign link counts each take", () => {
      const tookA = took(o1, c9);
      expect(offersOf(enter([...both(), tookA], { offer: o2 }))).toEqual([o2]);
      expect(enter([...both(), tookA], { offer: o1 })).toRefuse('already entered');
      expect(enter([...both(), tookA], {})).toRefuse('already entered');
      expect(enter([...both(), took(o1, c9), took(o2, c9, 2)], { offer: o1 })).toRefuse('already entered');
    });

    it('never gives one voucher more times than the limit per member, however the QRs mix', () => {
      const twice = both({ limitPerMember: 2 });
      const viaLink = [took(o1, c9), took(o2, c9, 2)];
      expect(offersOf(enter([...twice, ...viaLink], { offer: o1 }))).toEqual([o1]);
      const thenA = [...viaLink, took(o1, j0)];
      expect(enter([...twice, ...thenA], { offer: o1 })).toRefuse('already entered');
      expect(enter([...twice, ...thenA], {})).toRefuse('already entered');
      expect(offersOf(enter([...twice, ...thenA], { offer: o2 }))).toEqual([o2]);
    });

    it("one voucher per member, whichever QR: after A's QR, B's is refused, and with a limit of 2 two vouchers in all", () => {
      const one = both({ onePerMember: true });
      expect(offersOf(enter(one, { offer: o2 }))).toEqual([o2]);
      expect(enter([...one, took(o1, c9)], { offer: o2 })).toRefuse('already entered');
      expect(enter([...one, took(o1, c9)], { offer: o1 })).toRefuse('already entered');
      const two = both({ onePerMember: true, limitPerMember: 2 });
      expect(offersOf(enter([...two, took(o1, c9)], { offer: o2 }))).toEqual([o2]);
      expect(enter([...two, took(o1, c9), took(o2, j0)], { offer: o1 })).toRefuse('already entered');
      expect(offersOf(enter([...both({ onePerMember: true, limitPerMember: null }), took(o1, c9), took(o2, j0)], { offer: o1 }))).toEqual([o1]);
    });

    it('is refused for an offer the campaign does not give', () => {
      expect(enter(both(), { offer: m9 })).toRefuse('offer not in campaign');
      expect(enter(both(), { source: 'poster-a', offer: o1 })).toRefuse('unknown campaign');
      const start = (events: FixtureEvent[], body: object) => given(crm, groupId).events(events).when({ kind: 'start sign-up', body: { phone, source: 'km-opening', ...body } }, customer('10:00'));
      expect(start(both(), { offer: m9 })).toRefuse('offer not in campaign');
      expect(start(both(), { source: 'poster-a', offer: o1 })).toRefuse('offer not in campaign');
      expect(start(both(), { offer: o1 }).decision.outcome).toBe('accepted');
    });

    it("gives its voucher on a campaign that gives one at random too: the campaign's setting decides only what the campaign QR gives", () => {
      expect(offersOf(enter(both({ rule: 'random one' }), { offer: o2 }))).toEqual([o2]);
      expect(offersOf(enter(both({ rule: 'random one' }), {}))).toHaveLength(1);
      const start = given(crm, groupId).events(both({ rule: 'random one' })).when({ kind: 'start sign-up', body: { phone, source: 'km-opening', offer: o1 } }, customer('10:00'));
      expect(start.decision.outcome).toBe('accepted');
    });

    describe('one at random, by weight', () => {
      const weighted = (weights: readonly [number, number] | null): FixtureEvent[] => [
        ...both({ rule: 'random one' }).slice(0, 2),
        { kind: 'campaign set', payload: { campaignId: k1, revision: 1, campaign: event({ rule: 'random one' }), offers: offered.map((one, at) => (weights === null ? one : { ...one, weight: weights[at] })) }, at: t('08:30') },
      ];
      const commandIds = Array.from({ length: 200 }, (_, n) => recordIdOf(j0 as CommandId, n + 1));
      const pickedBy = (events: FixtureEvent[], commandId: string) => {
        const d = given(crm, groupId).events([...joined(m1), ...events]).when({ kind: 'enter campaign', body: { source: 'km-opening' }, commandId }, asMember('11:00'));
        return offersOf(d)[0];
      };

      it('maps the pick onto the cumulative weights: with 3 and 1, the first band of 4 is three wide', () => {
        for (const commandId of commandIds.slice(0, 40)) expect(pickedBy(weighted([3, 1]), commandId)).toBe(pickOf(commandId, k1) % 4 < 3 ? o1 : o2);
      });

      it('gives each voucher about weight / sum of weights of the time', () => {
        const firsts = commandIds.filter((commandId) => pickedBy(weighted([3, 1]), commandId) === o1).length;
        expect(firsts / commandIds.length).toBeGreaterThan(0.65);
        expect(firsts / commandIds.length).toBeLessThan(0.85);
      });

      it('reads a campaign set before weights as weight 1 each: the pick lands where it always did', () => {
        for (const commandId of commandIds.slice(0, 40)) {
          const before = offered[pickOf(commandId, k1) % offered.length]?.offer.offerId;
          expect(pickedBy(weighted(null), commandId)).toBe(before);
          expect(pickedBy(weighted([1, 1]), commandId)).toBe(before);
        }
      });

      it('set campaign keeps each voucher its weight, in the order of the offers, and none when no weights are given', () => {
        const set = (body: object) => given(crm, groupId).events(both().slice(0, 2)).when({ kind: 'set campaign', body: { offerIds: [o1, o2], campaign: event({ rule: 'random one' }), ...body }, commandId: k1 }, staff('09:00'));
        const offersSet = (d: ReturnType<typeof set>) => (d.decision.outcome === 'accepted' ? (d.decision.events[0]?.payload as { offers: unknown[] }).offers : []);
        expect(offersSet(set({ weights: [3, 1] }))).toEqual([{ ...offered[0], weight: 3 }, { ...offered[1], weight: 1 }]);
        expect(offersSet(set({}))).toEqual(offered);
        expect(() => set({ weights: [3] })).toThrow();
        expect(() => set({ weights: [0, 1] })).toThrow();
      });
    });

    describe('how many to issue', () => {
      const capped = (quantities: readonly [number | undefined, number | undefined], over: object = {}): FixtureEvent[] => [
        ...joined(m9),
        ...both().slice(0, 2),
        { kind: 'campaign set', payload: { campaignId: k1, revision: 1, campaign: event({ limitPerMember: null, ...over }), offers: offered.map((one, at) => (quantities[at] === undefined ? one : { ...one, quantity: quantities[at] })) }, at: t('08:30') },
      ];
      /** A voucher of `offerId` to another member: the offer's count goes up, this member's takes do not. */
      const gave = (offerId: string, n: number): FixtureEvent => ({ kind: 'voucher issued', commandId: recordIdOf(c9 as CommandId, n), payload: { ...eventVoucher(m9, recordIdOf(c9 as CommandId, n)), offer: { offerId, revision: 1 }, terms: offerId === o1 ? rm5 : rm6 } });

      it('stops giving an offer once it gave its quantity: the campaign link gives the rest, its own QR is refused full', () => {
        expect(offersOf(enter(capped([1, undefined]), {}))).toEqual([o1, o2]);
        expect(offersOf(enter([...capped([1, undefined]), gave(o1, 1)], {}))).toEqual([o2]);
        expect(enter([...capped([1, undefined]), gave(o1, 1)], { offer: o1 })).toRefuse('campaign full');
        expect(offersOf(enter([...capped([1, undefined]), gave(o1, 1)], { offer: o2 }))).toEqual([o2]);
      });

      it('is full once every offer gave its quantity', () => {
        expect(enter([...capped([1, 2]), gave(o1, 1), gave(o2, 2), gave(o2, 3)], {})).toRefuse('campaign full');
        expect(offersOf(enter([...capped([1, 2]), gave(o1, 1), gave(o2, 2)], {}))).toEqual([o2]);
      });

      it('draws one at random only among the offers it can still give, by their weights', () => {
        const commandIds = Array.from({ length: 40 }, (_, n) => recordIdOf(j0 as CommandId, n + 1));
        const drawn = (events: FixtureEvent[], commandId: string) => offersOf(given(crm, groupId).events([...joined(m1), ...events]).when({ kind: 'enter campaign', body: { source: 'km-opening' }, commandId }, asMember('11:00')));
        for (const commandId of commandIds) expect(drawn([...capped([1, undefined], { rule: 'random one' }), gave(o1, 1)], commandId)).toEqual([o2]);
        expect(given(crm, groupId).events([...joined(m1), ...capped([1, 1], { rule: 'random one' }), gave(o1, 1), gave(o2, 2)]).when({ kind: 'enter campaign', body: { source: 'km-opening' } }, asMember('11:00'))).toRefuse('campaign full');
      });

      it('set campaign keeps each offer its quantity, in the order of the offers; null or none is no cap', () => {
        const set = (body: object) => given(crm, groupId).events(both().slice(0, 2)).when({ kind: 'set campaign', body: { offerIds: [o1, o2], campaign: event(), ...body }, commandId: k1 }, staff('09:00'));
        const offersSet = (d: ReturnType<typeof set>) => (d.decision.outcome === 'accepted' ? (d.decision.events[0]?.payload as { offers: unknown[] }).offers : []);
        expect(offersSet(set({ quantities: [50, null] }))).toEqual([{ ...offered[0], quantity: 50 }, offered[1]]);
        expect(offersSet(set({}))).toEqual(offered);
        expect(() => set({ quantities: [50] })).toThrow();
        expect(() => set({ quantities: [0, null] })).toThrow();
      });

      it('counts what an offer gave across revisions of its campaign', () => {
        const revised: FixtureEvent = { kind: 'campaign set', payload: { campaignId: k1, revision: 2, campaign: event({ limitPerMember: null }), offers: [{ ...offered[0], quantity: 1 }, offered[1]] }, at: t('09:00') };
        expect(offersOf(enter([...capped([undefined, undefined]), gave(o1, 1), revised], {}))).toEqual([o2]);
      });
    });

    it('a join through it gives that voucher; one the campaign stopped giving since the code was asked for is withheld as ended', () => {
      const joinVia = (events: FixtureEvent[]) => given(crm, groupId).records([armed({ source: 'km-opening', offer: o2 })]).events(events).when(join(), customer('10:05'));
      const d = joinVia(both());
      expect(d.decision.outcome === 'accepted' ? d.decision.events.filter((e) => e.kind === 'voucher issued').map((e) => (e.payload as { offer: { offerId: string } }).offer.offerId) : []).toEqual([o2]);
      const revised: FixtureEvent = { kind: 'campaign set', payload: { campaignId: k1, revision: 2, campaign: event(), offers: offered.slice(0, 1) }, at: t('09:00') };
      const gone = joinVia([...both(), revised]);
      expect(gone.decision.outcome === 'accepted' ? gone.decision.events.find((e) => e.kind === 'voucher withheld')?.payload : undefined).toEqual({ campaignId: k1, memberId: j1, reason: 'campaign ended' });
    });
  });

  it('only a member enters a campaign or views a voucher; a customer may sign in', () => {
    expect(() => given(crm, groupId).events(campaign()).when({ kind: 'enter campaign', body: { source: 'km-opening' } }, customer('11:00'))).toThrow(/may not be issued by a customer actor/);
    expect(() => given(crm, groupId).events([]).when({ kind: 'view voucher', body: { voucherId: m1 } }, staff('11:00'))).toThrow(/may not be issued by a staff actor/);
  });

  it('view voucher records the first view by its member only; a second view, or another member asking, writes nothing', () => {
    const voucherId = voucherOf(m1);
    const view = { kind: 'view voucher', body: { voucherId } };
    expect(given(crm, groupId).events(joined(m1)).when(view, asMember('12:00'))).toAccept([{ kind: 'voucher viewed', payload: { voucherId, memberId: m1, campaignId: OPENING_CAMPAIGN_ID } }]);
    const viewed: FixtureEvent = { kind: 'voucher viewed', payload: { voucherId, memberId: m1, campaignId: OPENING_CAMPAIGN_ID } };
    expect(given(crm, groupId).events([...joined(m1), viewed]).when(view, asMember('12:05'))).toAccept([]);
    expect(given(crm, groupId).events(joined(m1)).when(view, asMember('12:00', m9))).toRefuse('unknown voucher');
  });

  it('erase member erases the member pass too', () => {
    const d = given(crm, groupId).records([aMember]).events(joined(m1)).when({ kind: 'erase member', body: { memberId: m1 } }, staff('15:00'));
    expect(d).toEraseRecord(memberPass, { id: m1 });
  });
});

describe('crm decider: identify a member and redeem a voucher at an outlet', () => {
  const pass = 'pass-aina-device-one-000000000000';
  const b1 = '0192a1b2-0000-7000-8000-00000000b001';
  const outletId = '0192a1b2-0000-7000-8000-00000000a001';
  const i1 = '0192a1b2-0000-7000-8000-00000000e301';
  const k1 = '0192a1b2-0000-7000-8000-00000000e101';
  const v1 = voucherOf(m1);
  const trx: FixtureEvent[] = [
    { kind: BrandSet.kind, payload: { brandId: b1, name: 'Kampong Mala' } },
    { kind: OutletSet.kind, payload: { outletId, brandId: b1, name: 'TRX', reportingHour: 4 } },
    frontCashier(outletId),
  ];
  const at = { outletId, businessDay: { date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } };
  const identified = (hhmm = '12:00'): FixtureEvent => ({ kind: 'member identified', payload: { identificationId: i1, memberId: m1, memberNumber: null, stationId: 'trx-front', draftId: null }, at: t(hhmm), outlet: at });
  const passHolder = { record: memberPass, id: m1, data: passIdentityOf(pass) };
  const redeem = (voucherId = v1) => ({ kind: 'redeem voucher', body: { identificationId: i1, voucherId } });
  const lunch = { benefit: { kind: 'amount off', sen: 500 }, window: { weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: { from: '12:00', until: '14:00' } }, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const lunchVoucher = (over: object = {}): FixtureEvent => ({
    kind: 'voucher issued',
    payload: { voucherId: v1, memberId: m1, campaignId: k1, campaignName: 'Lunch', offer: { offerId: k1, revision: 1 }, terms: lunch, validFrom: null, expiresAt: '2026-10-25T23:59:59.999+08:00', why: { kind: 'joined' }, personalisation: null, send: null, drawId: null, card: null, ...over },
  });
  const memberOnly = (): FixtureEvent[] => [...joined(m1).slice(0, 2), lunchVoucher()];
  const env = (events: FixtureEvent[]) => crmAndOrganisation(groupId).events(events);

  it('identify member: a scan of the member QR at an outlet names the member, at that outlet, on its business day', () => {
    const d = crmAndOrganisation(groupId).records([passHolder]).events([...trx, ...joined(m1)]).when({ kind: 'identify member', body: { pass }, commandId: i1 }, staff('12:00'));
    expect(d).toAccept([{ kind: 'member identified', payload: { identificationId: i1, memberId: m1, memberNumber: 100001, stationId: 'trx-front', draftId: null } }]);
    expect(d.decision.outcome === 'accepted' && d.decision.events[0]).toMatchObject({ outletId, businessDay: { date: '2026-10-19', reportingHour: 4 } });
    const late = crmAndOrganisation(groupId).records([passHolder]).events([...trx, ...joined(m1)]).when({ kind: 'identify member', body: { pass } }, staff('03:30'));
    expect(late.decision.outcome === 'accepted' && late.decision.events[0]).toMatchObject({ businessDay: { date: '2026-10-18' } });
  });

  it("identify member in a Singapore group stamps the business day with Singapore's zone, the clock member-activity reads back", () => {
    const sg: FixtureEvent = { kind: MarketSet.kind, payload: { market: 'SG' } };
    const d = crmAndOrganisation(groupId).records([passHolder]).events([sg, ...trx, ...joined(m1)]).when({ kind: 'identify member', body: { pass }, commandId: i1 }, staff('12:00'));
    expect(d.decision.outcome === 'accepted' && d.decision.events[0]).toMatchObject({ outletId, businessDay: { date: '2026-10-19', timezone: 'Asia/Singapore', reportingHour: 4 } });
    const my = crmAndOrganisation(groupId).records([passHolder]).events([...trx, ...joined(m1)]).when({ kind: 'identify member', body: { pass }, commandId: i1 }, staff('12:00'));
    expect(my.decision.outcome === 'accepted' && my.decision.events[0]).toMatchObject({ businessDay: { timezone: 'Asia/Kuala_Lumpur' } });
  });

  it("an outlet that names another market than its group's decides in that one: a Singapore outlet of a Malaysian group stamps Singapore's zone on its identifications and redemptions, and a Malaysian outlet of a Singapore group Malaysia's", () => {
    const sgOutlet: FixtureEvent[] = trx.map((e) => (e.kind === OutletSet.kind ? { ...e, payload: { ...(e.payload as object), market: 'SG' } } : e));
    const zoneOf = (d: { decision: { outcome: string } }) => (d.decision.outcome === 'accepted' && 'events' in d.decision ? (d.decision.events as readonly { businessDay?: { timezone: string } }[])[0]?.businessDay?.timezone : undefined);
    const identifyAt = (events: FixtureEvent[]) => crmAndOrganisation(groupId).records([passHolder]).events([...events, ...joined(m1)]).when({ kind: 'identify member', body: { pass }, commandId: i1 }, staff('12:00'));
    expect(zoneOf(identifyAt(sgOutlet))).toBe('Asia/Singapore');
    expect(zoneOf(env([...sgOutlet, ...joined(m1), identified()]).when(redeem(), staff('12:01')))).toBe('Asia/Singapore');
    const myOutlet: FixtureEvent[] = trx.map((e) => (e.kind === OutletSet.kind ? { ...e, payload: { ...(e.payload as object), market: 'MY' } } : e));
    const sg: FixtureEvent = { kind: MarketSet.kind, payload: { market: 'SG' } };
    expect(zoneOf(identifyAt([sg, ...myOutlet]))).toBe('Asia/Kuala_Lumpur');
    expect(zoneOf(identifyAt([sg, ...trx]))).toBe('Asia/Singapore');
  });

  it('identify member refuses a pass nobody holds (an old QR, a screenshot of one replaced), and anywhere but a cashier station of the group', () => {
    expect(crmAndOrganisation(groupId).records([passHolder]).events([...trx, ...joined(m1)]).when({ kind: 'identify member', body: { pass: 'pass-nobody-holds-this-0000000000' } }, staff('12:00'))).toRefuse('unknown member pass');
    expect(crmAndOrganisation(groupId).records([passHolder]).events(joined(m1)).when({ kind: 'identify member', body: { pass } }, staff('12:00'))).toRefuse('not at a cashier station');
    const elsewhere = { actor: staff('12:00').actor, at: t('12:00') };
    expect(crmAndOrganisation(groupId).records([passHolder]).events([...trx, ...joined(m1)]).when({ kind: 'identify member', body: { pass } }, elsewhere)).toRefuse('not at a cashier station');
  });

  it('redeem voucher: the identified member\'s voucher, once, at the outlet of the identification', () => {
    const d = env([...trx, ...joined(m1), identified()]).when(redeem(), staff('12:01'));
    expect(d).toAccept([{ kind: 'voucher redeemed', payload: { voucherId: v1, memberId: m1, campaignId: OPENING_CAMPAIGN_ID, identificationId: i1, issuedAt: '2026-01-01T00:00:00+08:00', faceSen: 0, stationId: 'trx-front', card: null, offer: { offerId: '01920000-0000-7000-8000-000000000002', revision: 1 }, atPayment: null } }]);
    expect(d.decision.outcome === 'accepted' && d.decision.events[0]).toMatchObject({ outletId, businessDay: { date: '2026-10-19' } });
  });

  it('redeem voucher refuses in plain words: a stale or missing scan, a second voucher in the visit, another member\'s voucher, used, revoked', () => {
    const redeemed: FixtureEvent = { kind: 'voucher redeemed', payload: { voucherId: v1, memberId: m1, campaignId: OPENING_CAMPAIGN_ID, identificationId: i1, issuedAt: '2026-01-01T00:00:00+08:00', faceSen: 0, stationId: 'trx-front', card: null, offer: { offerId: '01920000-0000-7000-8000-000000000002', revision: 1 }, atPayment: null }, at: t('12:01'), outlet: at };
    expect(env([...trx, ...joined(m1)]).when(redeem(), staff('12:01'))).toRefuse('scan the member QR again');
    expect(env([...trx, ...joined(m1), identified('12:00')]).when(redeem(), staff('12:16'))).toRefuse('scan the member QR again');
    expect(env([...trx, ...joined(m1), identified(), redeemed]).when(redeem(), staff('12:02'))).toRefuse('one voucher per visit');
    expect(env([...trx, ...joined(m1), ...joined(m9), identified()]).when(redeem(voucherOf(m9)), staff('12:01'))).toRefuse("not this member's voucher");
    const again: FixtureEvent = { kind: 'member identified', payload: { identificationId: m9, memberId: m1, memberNumber: null, stationId: 'trx-front', draftId: null }, at: t('12:05'), outlet: at };
    expect(env([...trx, ...joined(m1), identified(), redeemed, again]).when({ kind: 'redeem voucher', body: { identificationId: m9, voucherId: v1 } }, staff('12:06'))).toRefuse('already redeemed', { redeemedAt: t('12:01') });
    const revoked: FixtureEvent = { kind: 'voucher revoked', payload: { voucherId: v1, memberId: m1, campaignId: OPENING_CAMPAIGN_ID, reason: 'abuse' } };
    expect(env([...trx, ...joined(m1), revoked, identified()]).when(redeem(), staff('12:01'))).toRefuse('revoked');
  });

  it('redeem voucher refuses a voucher before its first day, after its last, and outside its days and hours, saying which', () => {
    const terms = (over: object) => [...trx, ...memberOnly().slice(0, 2), lunchVoucher(over), identified('12:30')];
    expect(env(terms({ validFrom: '2026-10-20T00:00:00.000+08:00' })).when(redeem(), staff('12:31'))).toRefuse('not valid yet', { validFrom: '2026-10-20T00:00:00.000+08:00' });
    expect(env(terms({ expiresAt: '2026-10-18T23:59:59.999+08:00' })).when(redeem(), staff('12:31'))).toRefuse('expired', { expiresAt: '2026-10-18T23:59:59.999+08:00' });
    expect(env(terms({})).when(redeem(), staff('12:31'))).toAccept([{ kind: 'voucher redeemed', payload: { voucherId: v1, memberId: m1, campaignId: k1, identificationId: i1, issuedAt: '2026-01-01T00:00:00+08:00', faceSen: 500, stationId: 'trx-front', card: null, offer: { offerId: k1, revision: 1 }, atPayment: null } }]);
    const evening = [...trx, ...memberOnly().slice(0, 2), lunchVoucher(), identified('14:00')];
    expect(env(evening).when(redeem(), staff('14:00'))).toRefuse('outside its days and hours', { weekdays: 'mon tue wed thu fri', from: '12:00', until: '14:00' });
  });

  it('redeem voucher names the source tag the voucher was taken through, and changes nothing else of the use: the same face value, issue time, offer and station', () => {
    const through = (why: object) => env([...trx, ...memberOnly().slice(0, 2), lunchVoucher({ why }), identified('12:30')]).when(redeem(), staff('12:31'));
    const used = { voucherId: v1, memberId: m1, campaignId: k1, identificationId: i1, issuedAt: '2026-01-01T00:00:00+08:00', faceSen: 500, stationId: 'trx-front', card: null, offer: { offerId: k1, revision: 1 }, atPayment: null };
    expect(through({ kind: 'entered', source: 'hoarding-soup' })).toAccept([{ kind: 'voucher redeemed', payload: { ...used, source: 'hoarding-soup', atPayment: null } }]);
    expect(through({ kind: 'joined' })).toAccept([{ kind: 'voucher redeemed', payload: used }]);
  });

  it("redeem voucher takes a brand's voucher only at that brand's outlets", () => {
    const at12 = (brands: object) => env([...trx, ...memberOnly().slice(0, 2), lunchVoucher({ terms: { ...lunch, brands } }), identified('12:30')]).when(redeem(), staff('12:31'));
    expect(at12([{ brandId: b1, name: 'Kampong Mala' }]).decision.outcome).toBe('accepted');
    expect(at12([{ brandId: '0192a1b2-0000-7000-8000-00000000b0b2', name: 'NGJ' }])).toRefuse('another brand', { brands: 'NGJ' });
  });

  it('redeem voucher takes a voucher for some outlets only at those, and refuses it elsewhere naming where it is good', () => {
    const at12 = (outlets: object) => env([...trx, ...memberOnly().slice(0, 2), lunchVoucher({ terms: { ...lunch, outlets } }), identified('12:30')]).when(redeem(), staff('12:31'));
    expect(at12([{ outletId, name: 'Kampong Mala TRX' }]).decision.outcome).toBe('accepted');
    expect(at12([{ outletId: '0192a1b2-0000-7000-8000-00000000a0ff', name: 'Kampong Mala KLCC' }])).toRefuse('another outlet', { outlets: 'Kampong Mala KLCC' });
  });

  it('revoke voucher takes back an unused voucher with the reason; a used or revoked one is refused', () => {
    expect(env(joined(m1)).when({ kind: 'revoke voucher', body: { voucherId: v1, reason: 'issued in error' } }, staff('12:00'))).toAccept([
      { kind: 'voucher revoked', payload: { voucherId: v1, memberId: m1, campaignId: OPENING_CAMPAIGN_ID, reason: 'issued in error' } },
    ]);
    const redeemed: FixtureEvent = { kind: 'voucher redeemed', payload: { voucherId: v1, memberId: m1, campaignId: OPENING_CAMPAIGN_ID, identificationId: i1, issuedAt: '2026-01-01T00:00:00+08:00', faceSen: 0, stationId: 'trx-front', card: null, offer: { offerId: '01920000-0000-7000-8000-000000000002', revision: 1 }, atPayment: null }, at: t('12:01'), outlet: at };
    expect(env([...trx, ...joined(m1), identified(), redeemed]).when({ kind: 'revoke voucher', body: { voucherId: v1, reason: 'abuse' } }, staff('12:05'))).toRefuse('already redeemed', { redeemedAt: t('12:01') });
    expect(env([]).when({ kind: 'revoke voucher', body: { voucherId: v1, reason: 'abuse' } }, staff('12:05'))).toRefuse('unknown voucher');
  });

  it("revoke voucher on a voucher a kiosk's draft holds, pinned or not, ends that hold with the revoke; a hold the draft gave back is not ended again", () => {
    const draftId = '0192a1b2-0000-7000-8000-00000000e9a1';
    const terms = { offer: { offerId: '01920000-0000-7000-8000-000000000002', revision: 1 }, name: 'Opening voucher', benefit: { kind: 'free grams', grams: 100 }, faceSen: null, minSpendSen: null, minSpendGrams: null, foodOnly: true, orderTypes: ['dine in'] };
    const held: FixtureEvent = { kind: 'voucher held', payload: { voucherId: v1, memberId: m1, draftId, stationId: 'trx-kiosk-1', identificationId: i1, orderType: 'dine in', terms, holdSeconds: 330 }, at: t('12:00'), outlet: at };
    const paying: FixtureEvent = { kind: 'draft holds kept', payload: { draftId, stationId: 'trx-kiosk-1', kept: { kind: 'voucher', voucherId: v1, memberId: m1 }, paying: true }, at: t('12:01'), outlet: at };
    const released: FixtureEvent = { kind: 'voucher released', payload: { voucherId: v1, memberId: m1, draftId, stationId: 'trx-kiosk-1', reason: 'started over' }, at: t('12:01'), outlet: at };
    const revoke = (events: readonly FixtureEvent[]) => env([...trx, ...joined(m1), ...events]).when({ kind: 'revoke voucher', body: { voucherId: v1, reason: 'issued in error' } }, staff('12:03'));
    const revoked = { kind: 'voucher revoked', payload: { voucherId: v1, memberId: m1, campaignId: OPENING_CAMPAIGN_ID, reason: 'issued in error' } };
    const ended = { kind: 'voucher hold lapsed', payload: { voucherId: v1, memberId: m1, draftId, stationId: 'trx-kiosk-1' } };
    expect(revoke([held])).toAccept([revoked, ended]);
    expect(revoke([held, paying])).toAccept([revoked, ended]);
    expect(revoke([held, released])).toAccept([revoked]);
  });

  it("an outlet manager of TRX redeems at TRX's counter; ending a campaign or voiding cards is the owner's (staff roles R5)", () => {
    const outletManager = (hhmm: string) => ({ ...staff(hhmm), actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000ab', role: 'outlet-manager' }, access: { role: 'outlet-manager', outletIds: [outletId] } as const });
    expect(env([...trx, ...joined(m1), identified()]).when(redeem(), outletManager('12:01')).decision.outcome).toBe('accepted');
    expect(() => env([...trx, ...joined(m1)]).when({ kind: 'end campaign', body: { campaignId: OPENING_CAMPAIGN_ID } }, outletManager('12:01'))).toThrow(/may not be issued by an outlet-manager/);
    expect(() => env([...trx, ...joined(m1)]).when({ kind: 'void cards', body: { printRunId: k1, firstSerial: 0, lastSerial: 0 } }, outletManager('12:01'))).toThrow(/may not be issued by an outlet-manager/);
  });

  it('only staff identify and redeem: a member cannot redeem their own voucher', () => {
    expect(() => env([...trx, ...joined(m1), identified()]).when(redeem(), { actor: { kind: 'member', memberId: m1 }, at: t('12:01') })).toThrow(/may not be issued by a member actor/);
  });
});

describe('crm decider: invite a friend', () => {
  const b1 = '0192a1b2-0000-7000-8000-00000000b001';
  const outletId = '0192a1b2-0000-7000-8000-00000000a001';
  const i1 = '0192a1b2-0000-7000-8000-00000000e301';
  const o1 = '0192a1b2-0000-7000-8000-00000000e001';
  const kr = '0192a1b2-0000-7000-8000-00000000e109';
  const bowl = { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 30 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const referralCampaign = (rewardsPerInviter = 10, trigger = 'on first redemption', to = 'inviter') => ({ name: 'Invite a friend', distribution: { kind: 'referral', rewardsPerInviter, trigger, to }, rule: 'all', limitPerMember: 1, onePerMember: false, entry: { from: '2026-10-01', until: null, window: null }, cap: null, budgetSen: null });
  const referral = (rewardsPerInviter = 10, trigger = 'on first redemption', to = 'inviter'): FixtureEvent[] => [
    { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'A free bowl', terms: bowl } },
    { kind: 'campaign set', payload: { campaignId: kr, revision: 1, campaign: referralCampaign(rewardsPerInviter, trigger, to), offers: [{ offer: { offerId: o1, revision: 1 }, name: 'A free bowl', terms: bowl }] } },
  ];
  const trx: FixtureEvent[] = [
    { kind: BrandSet.kind, payload: { brandId: b1, name: 'Kampong Mala' } },
    { kind: OutletSet.kind, payload: { outletId, brandId: b1, name: 'TRX', reportingHour: 4 } },
    frontCashier(outletId),
  ];
  const at = { outletId, businessDay: { date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } };
  const friendJoined = (inviter: string | null = m1): FixtureEvent[] => [...joined(m9), ...(inviter === null ? [] : [{ kind: 'member referred', payload: { memberId: m9, inviterId: inviter } }])];
  const scanned = (memberId = m9): FixtureEvent => ({ kind: 'member identified', payload: { identificationId: i1, memberId, memberNumber: null, stationId: 'trx-front', draftId: null }, at: t('12:00'), outlet: at });
  const redeemOpening = (memberId = m9) => ({ kind: 'redeem voucher', body: { identificationId: i1, voucherId: voucherOf(memberId) }, commandId: j1 });
  const env = (events: FixtureEvent[]) => crmAndOrganisation(groupId).events(events);
  const reward = { voucherId: voucherOf(j1), memberId: m1, campaignId: kr, campaignName: 'Invite a friend', offer: { offerId: o1, revision: 1 }, terms: bowl, validFrom: null, expiresAt: '2026-11-17T23:59:59.999+08:00', why: { kind: 'referral', friendId: m9 }, personalisation: null, send: null, drawId: null, card: null };

  it("join with an invite code links the new member to the inviter, and the friend gets the opening voucher like anyone", () => {
    const d = given(crm, groupId).records([armed({ source: 'invite' })]).events([openingSet, ...joined(m1)]).when(join({ invite: inviteCodeOf(m1) }), customer('10:05'));
    expect(d).toAccept([
      { kind: 'member joined', payload: { memberId: j1, challengeId: c1, memberNumber: 100002, source: 'invite', outletId: null, language: 'en', nameGiven: true, birthdayGiven: true } },
      { kind: 'consent recorded', payload: { memberId: j1, ...consent } },
      { kind: 'voucher issued', payload: { ...openingVoucher(j1, voucherOf(j1)), why: { kind: 'joined', via: 'referral' } } },
      { kind: 'member referred', payload: { memberId: j1, inviterId: m1 } },
    ]);
  });

  it('a referral paid on sign-up to both: the join qualifies it, the inviter gets the reward and the friend their own, beside the opening voucher', () => {
    const d = given(crm, groupId).records([armed({ source: 'invite' })]).events([openingSet, ...joined(m1), ...referral(10, 'on sign-up', 'both')]).when(join({ invite: inviteCodeOf(m1) }), customer('10:05'));
    const events = d.decision.outcome === 'accepted' ? d.decision.events : [];
    expect(events.map((e) => e.kind)).toEqual(['member joined', 'consent recorded', 'voucher issued', 'member referred', 'referral qualified', 'voucher issued', 'voucher issued']);
    expect(events[5]?.payload).toMatchObject({ memberId: m1, campaignId: kr, why: { kind: 'referral', friendId: j1 } });
    expect(events[6]?.payload).toMatchObject({ memberId: j1, campaignId: kr, why: { kind: 'referred', inviterId: m1 } });
    const friendOnly = given(crm, groupId).records([armed({ source: 'invite' })]).events([openingSet, ...joined(m1), ...referral(10, 'on sign-up', 'invitee')]).when(join({ invite: inviteCodeOf(m1) }), customer('10:05'));
    expect(friendOnly.decision.outcome === 'accepted' && friendOnly.decision.events.slice(4).map((e) => [e.kind, (e.payload as { memberId?: string }).memberId])).toEqual([['referral qualified', undefined], ['voucher issued', j1]]);
  });

  it('a referral paid on sign-up pays nothing again at the friend\'s first redemption', () => {
    const d = env([...trx, ...joined(m1), ...friendJoined(), ...referral(10, 'on sign-up', 'both'), scanned()]).when(redeemOpening(), staff('12:01'));
    expect(d.decision.outcome === 'accepted' && d.decision.events.map((e) => e.kind)).toEqual(['voucher redeemed']);
  });

  it('a referral that qualified at sign-up pays nothing at the first redemption after the trigger changes', () => {
    const qualified: FixtureEvent = { kind: 'referral qualified', payload: { inviterId: m1, friendId: m9 } };
    const d = env([...trx, ...joined(m1), ...friendJoined(), qualified, ...referral(10, 'on first redemption', 'both'), scanned()]).when(redeemOpening(), staff('12:01'));
    expect(d.decision.outcome === 'accepted' && d.decision.events.map((e) => e.kind)).toEqual(['voucher redeemed']);
  });

  it('a referral paid at the first redemption to both: the friend gets theirs too', () => {
    const d = env([...trx, ...joined(m1), ...friendJoined(), ...referral(10, 'on first redemption', 'both'), scanned()]).when(redeemOpening(), staff('12:01'));
    const events = d.decision.outcome === 'accepted' ? d.decision.events : [];
    expect(events.map((e) => [e.kind, (e.payload as { memberId?: string }).memberId])).toEqual([['voucher redeemed', m9], ['referral qualified', undefined], ['voucher issued', m1], ['voucher issued', m9]]);
  });

  it('an invite code nobody holds is refused in plain words, so a typo can be fixed; an erased inviter\'s links no one and the join stands', () => {
    expect(given(crm, groupId).records([armed()]).events([openingSet]).when(join({ invite: 'ZZZZZZZZ' }), customer('10:05'))).toRefuse('unknown invite code');
    const erased: FixtureEvent = { kind: 'member erased', payload: { memberId: m1 } };
    // The erased inviter keeps 100001: a number is never given twice.
    expect(given(crm, groupId).records([armed()]).events([openingSet, ...joined(m1), erased]).when(join({ invite: inviteCodeOf(m1) }), customer('10:05'))).toAccept(joinedEvents({ memberNumber: 100002 }));
  });

  it("the friend's first redemption qualifies the referral and gives the inviter the referral campaign's voucher, in the same decision", () => {
    const d = env([...trx, ...joined(m1), ...friendJoined(), ...referral(), scanned()]).when(redeemOpening(), staff('12:01'));
    expect(d).toAccept([
      { kind: 'voucher redeemed', payload: { voucherId: voucherOf(m9), memberId: m9, campaignId: OPENING_CAMPAIGN_ID, identificationId: i1, issuedAt: '2026-01-01T00:00:00+08:00', faceSen: 0, stationId: 'trx-front', card: null, offer: { offerId: '01920000-0000-7000-8000-000000000002', revision: 1 }, atPayment: null } },
      { kind: 'referral qualified', payload: { inviterId: m1, friendId: m9 } },
      { kind: 'voucher issued', payload: reward },
    ]);
  });

  it("a second redemption earns nothing; without a referral campaign the referral still qualifies; past the inviter's cap the reward is withheld", () => {
    const earlier: FixtureEvent[] = [
      { kind: 'member identified', payload: { identificationId: m8, memberId: m9, memberNumber: null, stationId: 'trx-front', draftId: null }, at: t('11:00'), outlet: at },
      { kind: 'voucher redeemed', payload: { voucherId: voucherOf(m9), memberId: m9, campaignId: OPENING_CAMPAIGN_ID, identificationId: m8, issuedAt: '2026-01-01T00:00:00+08:00', faceSen: 0, stationId: 'trx-front', card: null, offer: { offerId: '01920000-0000-7000-8000-000000000002', revision: 1 }, atPayment: null }, at: t('11:01'), outlet: at },
      { kind: 'voucher issued', payload: { ...reward, voucherId: m8, campaignId: kr, memberId: m9, why: { kind: 'joined' } } },
    ];
    const second = env([...trx, ...joined(m1), ...friendJoined(), ...referral(), ...earlier, scanned()]).when({ kind: 'redeem voucher', body: { identificationId: i1, voucherId: m8 } }, staff('12:01'));
    expect(second.decision.outcome === 'accepted' && second.decision.events.map((e) => e.kind)).toEqual(['voucher redeemed']);
    const noCampaign = env([...trx, ...joined(m1), ...friendJoined(), scanned()]).when(redeemOpening(), staff('12:01'));
    expect(noCampaign.decision.outcome === 'accepted' && noCampaign.decision.events.map((e) => e.kind)).toEqual(['voucher redeemed', 'referral qualified']);
    const earned: FixtureEvent = { kind: 'voucher issued', payload: { ...reward, voucherId: m8 } };
    const capped = env([...trx, ...joined(m1), ...friendJoined(), ...referral(1), earned, scanned()]).when(redeemOpening(), staff('12:01'));
    expect(capped.decision.outcome === 'accepted' && capped.decision.events.at(-1)).toMatchObject({ kind: 'voucher withheld', payload: { campaignId: kr, memberId: m1, reason: 'reward cap reached' } });
  });

  it('a member who joined without an invite, or whose inviter was erased since, earns no one anything', () => {
    const plain = env([...trx, ...joined(m1), ...friendJoined(null), ...referral(), scanned()]).when(redeemOpening(), staff('12:01'));
    expect(plain.decision.outcome === 'accepted' && plain.decision.events.map((e) => e.kind)).toEqual(['voucher redeemed']);
    const gone = env([...trx, ...joined(m1), ...friendJoined(), ...referral(), { kind: 'member erased', payload: { memberId: m1 } }, scanned()]).when(redeemOpening(), staff('12:01'));
    expect(gone.decision.outcome === 'accepted' && gone.decision.events.map((e) => e.kind)).toEqual(['voucher redeemed']);
  });

  it('one referral campaign is open at a time', () => {
    const another = { kind: 'set campaign', body: { offerIds: [o1], campaign: referralCampaign(5) }, commandId: m8 };
    expect(given(crm, groupId).events(referral()).when(another, staff('09:00'))).toRefuse('referral campaign open', { campaignId: kr });
    expect(given(crm, groupId).events(referral()).when({ ...another, body: { ...another.body, campaignId: kr } }, staff('09:00'))).toAccept([
      { kind: 'campaign set', payload: { campaignId: kr, revision: 2, campaign: referralCampaign(5), offers: [{ offer: { offerId: o1, revision: 1 }, name: 'A free bowl', terms: bowl }] } },
    ]);
  });
});

describe('crm decider: vouchers lapse after their last day', () => {
  const lapse = (date: string) => ({ kind: 'lapse vouchers', body: { date } });
  const system = (at: string) => ({ actor: { kind: 'system', process: 'lapse-vouchers' }, at });
  const lastDay = '2026-10-25';
  const week = (memberId: string, ordinal: number): FixtureEvent => ({
    kind: 'voucher issued',
    payload: { ...openingVoucher(memberId, voucherOf(memberId, ordinal), `${lastDay}T23:59:59.999+08:00`), terms: { ...OPENING_TERMS, validity: { kind: 'days', days: 7 } } },
  });

  it('a voucher still usable after its last day lapses; one redeemed or revoked does not; before the day ends nothing lapses', () => {
    const revoked: FixtureEvent = { kind: 'voucher revoked', payload: { voucherId: voucherOf(m9, 1), memberId: m9, campaignId: OPENING_CAMPAIGN_ID, reason: 'abuse' } };
    const events = [...joined(m1).slice(0, 2), week(m1, 1), ...joined(m9).slice(0, 2), week(m9, 1), revoked];
    expect(given(crm, groupId).events(events).when(lapse(lastDay), system('2026-10-26T00:00:00+08:00'))).toAccept([
      { kind: 'voucher lapsed', payload: { voucherId: voucherOf(m1, 1), memberId: m1, campaignId: OPENING_CAMPAIGN_ID } },
    ]);
    expect(given(crm, groupId).events(events).when(lapse(lastDay), system('2026-10-25T23:00:00+08:00'))).toAccept([]);
  });

  it('lapsing again changes nothing, and a lapsed voucher cannot be revoked', () => {
    const lapsed: FixtureEvent = { kind: 'voucher lapsed', payload: { voucherId: voucherOf(m1, 1), memberId: m1, campaignId: OPENING_CAMPAIGN_ID } };
    const events = [...joined(m1).slice(0, 2), week(m1, 1), lapsed];
    expect(given(crm, groupId).events(events).when(lapse(lastDay), system('2026-10-27T00:00:00+08:00'))).toAccept([]);
    expect(given(crm, groupId).events(events).when({ kind: 'revoke voucher', body: { voucherId: voucherOf(m1, 1), reason: 'abuse' } }, staff('12:00'))).toRefuse('expired');
  });

  it('only the system lapses vouchers', () => {
    expect(() => given(crm, groupId).events([]).when(lapse(lastDay), staff('12:00'))).toThrow(/may not be issued by a staff actor/);
  });

  it('the lapse schedule asks for each of the last 7 Malaysian days', () => {
    const due = crm.schedules?.[0]?.commands(Instant.parse('2026-10-26T01:00:00+08:00')).map((c) => (c.body as { date: string }).date);
    expect(due).toEqual(['2026-10-25', '2026-10-24', '2026-10-23', '2026-10-22', '2026-10-21', '2026-10-20', '2026-10-19']);
  });
});

describe('crm decider: a campaign to an audience, with a control group and personalisation', () => {
  const o1 = '0192a1b2-0000-7000-8000-00000000e001';
  const ka = '0192a1b2-0000-7000-8000-00000000e10a';
  const s1 = '0192a1b2-0000-7000-8000-00000000e401';
  const r1 = '0192a1b2-0000-7000-8000-00000000e501';
  const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 14 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
  const everyone = { kind: 'everyone' };
  const audience = (over: object = {}) => ({ kind: 'to audience', segmentId: s1, holdoutPercent: 0, personalise: { maxSen: 1000 }, send: 'whatsapp', ...over });
  const campaignOf = (distribution: object) => ({ name: 'Wake up', distribution, rule: 'all', limitPerMember: 1, onePerMember: false, entry: { from: '2026-10-01', until: null, window: null }, cap: null, budgetSen: null });
  const setUp = (distribution: object = audience()): FixtureEvent[] => [
    { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM5 off', terms: rm5 } },
    { kind: 'segment defined', payload: { segmentId: s1, revision: 1, name: 'Everyone', rule: everyone } },
    { kind: 'campaign set', payload: { campaignId: ka, revision: 1, campaign: campaignOf(distribution), offers: [{ offer: { offerId: o1, revision: 1 }, name: 'RM5 off', terms: rm5 }] } },
    { kind: 'campaign run started', payload: { runId: r1, campaignId: ka, segmentId: s1, revision: 1, rule: everyone } },
  ];
  const sys = (hhmm: string) => ({ actor: { kind: 'system', process: 'run-campaign' }, at: t(hhmm) });
  const personalisation = { policy: { name: 'rules', revision: 1 }, features: { 'days since last visit': 45, 'visits in 90 days': 4 }, reasons: ['lapsing regular'] };
  const issue = (choice: object | null = null, memberId = m1) => ({ kind: 'issue campaign voucher', body: { runId: r1, memberId, choice }, commandId: j1 });
  const why = { kind: 'audience', runId: r1, segmentId: s1, revision: 1, rule: everyone };
  const issuedVoucher = (benefit: object, personal: object | null) => ({
    voucherId: voucherOf(j1),
    memberId: m1,
    campaignId: ka,
    campaignName: 'Wake up',
    offer: { offerId: o1, revision: 1 },
    terms: { ...rm5, benefit },
    validFrom: null,
    expiresAt: '2026-11-01T23:59:59.999+08:00',
    why,
    personalisation: personal,
    send: 'whatsapp',
    drawId: null,
    card: null,
  });

  it('define segment names a rule; start campaign run snapshots the rule as it stands', () => {
    expect(given(crm, groupId).events([]).when({ kind: 'define segment', body: { name: 'Everyone', rule: everyone }, commandId: s1 }, staff('09:00'))).toAccept([
      { kind: 'segment defined', payload: { segmentId: s1, revision: 1, name: 'Everyone', rule: everyone } },
    ]);
    const d = given(crm, groupId).events(setUp().slice(0, 3)).when({ kind: 'start campaign run', body: { campaignId: ka }, commandId: r1 }, staff('09:30'));
    expect(d).toAccept([{ kind: 'campaign run started', payload: { runId: r1, campaignId: ka, segmentId: s1, revision: 1, rule: everyone } }]);
  });

  it('start campaign run refuses an unknown campaign, one not to an audience, an ended one; set campaign refuses an unknown segment', () => {
    expect(given(crm, groupId).events([]).when({ kind: 'start campaign run', body: { campaignId: ka } }, staff('09:30'))).toRefuse('unknown campaign');
    const byLink = setUp({ kind: 'by link', source: 'km-opening' }).slice(0, 3);
    expect(given(crm, groupId).events(byLink).when({ kind: 'start campaign run', body: { campaignId: ka } }, staff('09:30'))).toRefuse('not an audience campaign');
    expect(given(crm, groupId).events([...setUp().slice(0, 3), { kind: 'campaign ended', payload: { campaignId: ka } }]).when({ kind: 'start campaign run', body: { campaignId: ka } }, staff('09:30'))).toRefuse('campaign ended');
    const unknown = { kind: 'set campaign', body: { offerIds: [o1], campaign: campaignOf(audience({ segmentId: m9 })) } };
    expect(given(crm, groupId).events(setUp().slice(0, 1)).when(unknown, staff('09:30'))).toRefuse('unknown segment');
  });

  it('issue campaign voucher: a member of the segment gets the personalised voucher, recording the policy, its inputs and its reason', () => {
    const d = given(crm, groupId).events([...joined(m1), ...setUp()]).when(issue({ benefit: { kind: 'amount off', sen: 1000 }, personalisation }), sys('10:00'));
    expect(d).toAccept([{ kind: 'voucher issued', payload: issuedVoucher({ kind: 'amount off', sen: 1000 }, personalisation) }]);
  });

  it('a choice past the bounds keeps the offer as it is, and says so; without personalisation the choice is ignored', () => {
    const over = given(crm, groupId).events([...joined(m1), ...setUp()]).when(issue({ benefit: { kind: 'amount off', sen: 5000 }, personalisation }), sys('10:00'));
    expect(over).toAccept([{ kind: 'voucher issued', payload: issuedVoucher(rm5.benefit, { ...personalisation, reasons: ['over bounds'] }) }]);
    const plain = given(crm, groupId).events([...joined(m1), ...setUp(audience({ personalise: null }))]).when(issue({ benefit: { kind: 'amount off', sen: 900 }, personalisation }), sys('10:00'));
    expect(plain).toAccept([{ kind: 'voucher issued', payload: issuedVoucher(rm5.benefit, null) }]);
  });

  it('the control group is held back and recorded; no consent on the send channel is recorded too', () => {
    const candidates = Array.from({ length: 32 }, (_, i) => `0192a1b2-0000-7000-8000-0000000f${i.toString(16).padStart(4, '0')}`);
    const heldId = candidates.find((id) => inHoldout(ka, id, 50)) ?? '';
    const keptId = candidates.find((id) => !inHoldout(ka, id, 50)) ?? '';
    const d = given(crm, groupId).events([...joined(heldId), ...setUp(audience({ holdoutPercent: 50 }))]).when(issue(null, heldId), sys('10:00'));
    expect(d).toAccept([{ kind: 'voucher withheld', payload: { campaignId: ka, memberId: heldId, reason: 'holdout' } }]);
    const kept = given(crm, groupId).events([...joined(keptId), ...setUp(audience({ holdoutPercent: 50 }))]).when(issue(null, keptId), sys('10:00'));
    expect(kept.decision.outcome === 'accepted' && kept.decision.events.map((e) => e.kind)).toEqual(['voucher issued']);
    const smsOnly = given(crm, groupId).events([...joined(m1), ...setUp(audience({ send: 'sms' }))]).when(issue(), sys('10:00'));
    expect(smsOnly).toAccept([{ kind: 'voucher withheld', payload: { campaignId: ka, memberId: m1, reason: 'no consent' } }]);
  });

  it('a send on a channel the member withdrew skips them as no consent; the channel they kept still gets the voucher', () => {
    const withdrawn: FixtureEvent = { kind: 'consent withdrawn', payload: { memberId: m1, channel: 'whatsapp' } };
    const byWhatsApp = given(crm, groupId).events([...joined(m1), ...setUp(audience({ send: 'whatsapp' }))]).when(issue(), sys('10:00'));
    expect(byWhatsApp.decision.outcome === 'accepted' && byWhatsApp.decision.events.map((e) => e.kind)).toEqual(['voucher issued']);
    const afterWithdrawal = given(crm, groupId).events([...joined(m1), withdrawn, ...setUp(audience({ send: 'whatsapp' }))]).when(issue(), sys('10:00'));
    expect(afterWithdrawal).toAccept([{ kind: 'voucher withheld', payload: { campaignId: ka, memberId: m1, reason: 'no consent' } }]);
  });

  it('a member out of the segment, already in an arm, erased or unknown, or a campaign ended, issues nothing', () => {
    const narrow = [...setUp().slice(0, 3), { kind: 'campaign run started', payload: { runId: r1, campaignId: ka, segmentId: s1, revision: 1, rule: { kind: 'redeems vouchers', atLeast: 1 } } }];
    expect(given(crm, groupId).events([...joined(m1), ...narrow]).when(issue(), sys('10:00'))).toAccept([]);
    const issuedBefore: FixtureEvent = { kind: 'voucher issued', payload: { ...issuedVoucher(rm5.benefit, null), voucherId: m8 } };
    expect(given(crm, groupId).events([...joined(m1), ...setUp(), issuedBefore]).when(issue(), sys('10:01'))).toAccept([]);
    expect(given(crm, groupId).events([...joined(m1), { kind: 'member erased', payload: { memberId: m1 } }, ...setUp()]).when(issue(), sys('10:00'))).toAccept([]);
    expect(given(crm, groupId).events(setUp()).when(issue(), sys('10:00'))).toAccept([]);
    expect(given(crm, groupId).events([...joined(m1), ...setUp(), { kind: 'campaign ended', payload: { campaignId: ka } }]).when(issue(), sys('10:00'))).toAccept([]);
    expect(given(crm, groupId).events([]).when(issue(), sys('10:00'))).toRefuse('unknown run');
  });

  it('advance campaign run moves the cursor, finishes on the last page, and does nothing once finished', () => {
    expect(given(crm, groupId).events(setUp()).when({ kind: 'advance campaign run', body: { runId: r1, after: m1, last: false } }, sys('10:05'))).toAccept([
      { kind: 'campaign run advanced', payload: { runId: r1, after: m1 } },
    ]);
    expect(given(crm, groupId).events(setUp()).when({ kind: 'advance campaign run', body: { runId: r1, after: m1, last: true } }, sys('10:05'))).toAccept([{ kind: 'campaign run finished', payload: { runId: r1 } }]);
    expect(given(crm, groupId).events([...setUp(), { kind: 'campaign run finished', payload: { runId: r1 } }]).when({ kind: 'advance campaign run', body: { runId: r1, after: m1, last: true } }, sys('10:05'))).toAccept([]);
  });

  it('a visit after a campaign issued or held back attributes the first visit to its arm, once, within 30 days', () => {
    const pass = 'pass-audience-member-0000000000000';
    const b1 = '0192a1b2-0000-7000-8000-00000000b001';
    const outletId = '0192a1b2-0000-7000-8000-00000000a001';
    const trx: FixtureEvent[] = [
      { kind: BrandSet.kind, payload: { brandId: b1, name: 'Kampong Mala' } },
      { kind: OutletSet.kind, payload: { outletId, brandId: b1, name: 'TRX', reportingHour: 4 } },
    frontCashier(outletId),
    ];
    const treated: FixtureEvent = { kind: 'voucher issued', payload: issuedVoucher(rm5.benefit, null), at: t('10:00') };
    const identify = { kind: 'identify member', body: { pass }, commandId: c9 };
    const d = crmAndOrganisation(groupId).records([{ record: memberPass, id: m1, data: passIdentityOf(pass) }]).events([...trx, ...joined(m1), ...setUp(), treated]).when(identify, staff('18:00'));
    expect(d.decision.outcome === 'accepted' && d.decision.events.map((e) => [e.kind, e.payload])).toEqual([
      ['member identified', { identificationId: c9, memberId: m1, memberNumber: 100001, stationId: 'trx-front', draftId: null }],
      ['visit attributed', { campaignId: ka, memberId: m1, arm: 'treated' }],
    ]);
    const visited: FixtureEvent = { kind: 'visit attributed', payload: { campaignId: ka, memberId: m1, arm: 'treated' } };
    const again = crmAndOrganisation(groupId).records([{ record: memberPass, id: m1, data: passIdentityOf(pass) }]).events([...trx, ...joined(m1), ...setUp(), treated, visited]).when(identify, staff('19:00'));
    expect(again.decision.outcome === 'accepted' && again.decision.events.map((e) => e.kind)).toEqual(['member identified']);
  });
});

describe('crm decider: campaigns with several offers, voucher stations and draws', () => {
  const b1 = '0192a1b2-0000-7000-8000-00000000b001';
  const outletId = '0192a1b2-0000-7000-8000-00000000a001';
  const kd = '0192a1b2-0000-7000-8000-00000000e1d0';
  const offerIds = [1, 2, 3, 4, 5].map((n) => `0192a1b2-0000-7000-8000-00000000e0d${String(n)}`);
  const terms = (sen: number) => ({ benefit: { kind: 'amount off', sen }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] });
  const outlet = { outletId, businessDay: { date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } };
  const luckyDraw = { name: 'Opening lucky draw', distribution: { kind: 'by draw' }, rule: 'random one', limitPerMember: 1, onePerMember: false, entry: { from: '2026-10-01', until: null, window: null }, cap: null, budgetSen: null } as const;
  const offered = offerIds.map((offerId, n) => ({ offer: { offerId, revision: 1 }, name: `RM${String(n + 1)} off`, terms: terms((n + 1) * 100) }));
  const setUp: FixtureEvent[] = [
    { kind: BrandSet.kind, payload: { brandId: b1, name: 'Kampong Mala' } },
    { kind: OutletSet.kind, payload: { outletId, brandId: b1, name: 'TRX', reportingHour: 4 } },
    { kind: StationBound.kind, payload: StationBound.upcast[1]?.({ stationId: 'trx-voucher', outletId, name: 'Entrance', role: 'voucher', tokenHash: '1'.repeat(64) }) },
    frontCashier(outletId),
    ...offered.map((o): FixtureEvent => ({ kind: 'offer published', payload: { offerId: o.offer.offerId, revision: 1, name: o.name, terms: o.terms }, at: t('08:00') })),
    { kind: 'campaign set', payload: { campaignId: kd, revision: 1, campaign: luckyDraw, offers: offered }, at: t('08:30') },
    { kind: 'voucher station set', payload: { stationId: 'trx-voucher', campaignId: kd }, at: t('08:40') },
  ];
  const atVoucherStation = (hhmm: string) => ({ actor: { kind: 'device', stationId: 'trx-voucher' }, at: t(hhmm), station: 'trx-voucher' });
  const commandIdOf = (n: number) => `0192a1b2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
  const press = (n = 1) => ({ kind: 'make draw', body: {}, commandId: commandIdOf(n) });
  const drawIdOf = (n = 1) => recordIdOf(commandIdOf(n) as CommandId);
  const offerOf = (n = 1) => offered[pickOf(commandIdOf(n), kd) % offered.length];
  const drawn = (n = 1): FixtureEvent => ({ kind: 'draw made', payload: { drawId: drawIdOf(n), campaignId: kd, stationId: 'trx-voucher', offerIds: [offerOf(n)?.offer.offerId] }, at: t('10:00'), outlet });
  const env = (events: FixtureEvent[], records: Parameters<ReturnType<typeof crmAndOrganisation>['records']>[0] = []) => crmAndOrganisation(groupId).records(records).events([...setUp, ...events]);
  const asMember = { actor: { kind: 'member', memberId: m1 }, at: t('10:10') };
  const kindsOf = (d: { decision: { outcome: string; events?: readonly { kind: string }[] } }) => (d.decision.events ?? []).map((e) => e.kind);

  it('set campaign takes several offers with a rule: random one needs two or more, a referral or an audience campaign one, and each offer once', () => {
    expect(env([]).when({ kind: 'set campaign', body: { offerIds: offerIds.slice(0, 1), campaign: luckyDraw } }, staff('09:00'))).toRefuse('random one needs two offers');
    expect(env([]).when({ kind: 'set campaign', body: { offerIds: [offerIds[0], offerIds[0]], campaign: luckyDraw } }, staff('09:00'))).toRefuse('offer listed twice');
    const referral = { ...luckyDraw, distribution: { kind: 'referral', rewardsPerInviter: 3 }, rule: 'all' };
    expect(env([]).when({ kind: 'set campaign', body: { offerIds: offerIds.slice(0, 2), campaign: referral } }, staff('09:00'))).toRefuse('one offer only');
    expect(env([]).when({ kind: 'set campaign', body: { campaignId: kd, offerIds, campaign: luckyDraw } }, staff('09:00'))).toAccept([{ kind: 'campaign set', payload: { campaignId: kd, revision: 2, campaign: luckyDraw, offers: offered } }]);
  });

  it('a voucher station draws from a draw campaign only, and only a station bound as a voucher station is one', () => {
    const k1 = '0192a1b2-0000-7000-8000-00000000e101';
    const linkCampaign: FixtureEvent = { kind: 'campaign set', payload: { campaignId: k1, revision: 1, campaign: { ...luckyDraw, distribution: { kind: 'by link', source: 'poster-a' }, rule: 'all' }, offers: offered.slice(0, 1) } };
    expect(env([]).when({ kind: 'set voucher station', body: { stationId: 'trx-voucher', campaignId: kd } }, staff('09:00'))).toAccept([{ kind: 'voucher station set', payload: { stationId: 'trx-voucher', campaignId: kd } }]);
    expect(env([]).when({ kind: 'set voucher station', body: { stationId: 'trx-front', campaignId: kd } }, staff('09:00'))).toRefuse('not a voucher station');
    expect(env([linkCampaign]).when({ kind: 'set voucher station', body: { stationId: 'trx-voucher', campaignId: k1 } }, staff('09:00'))).toRefuse('not a draw campaign');
    expect(env([{ kind: 'campaign ended', payload: { campaignId: kd } }]).when({ kind: 'set voucher station', body: { stationId: 'trx-voucher', campaignId: kd } }, staff('09:00'))).toRefuse('campaign ended');
  });

  it('a press on the voucher station makes one draw of one offer, at its outlet; elsewhere, or once the campaign ended, it is refused', () => {
    expect(env([]).when(press(), atVoucherStation('10:00'))).toAccept([{ kind: 'draw made', payload: drawn().payload }]);
    const atCashier = { actor: { kind: 'device', stationId: 'trx-front' }, at: t('10:00'), station: 'trx-front' };
    expect(env([]).when(press(), atCashier)).toRefuse('not at a voucher station');
    expect(env([{ kind: 'campaign ended', payload: { campaignId: kd } }]).when(press(), atVoucherStation('10:00'))).toRefuse('campaign ended');
  });

  it("a voucher station at a Singapore outlet of a Malaysian group draws, and its draw is claimed, on Singapore's business day", () => {
    const atSg = setUp.map((e): FixtureEvent => (e.kind === OutletSet.kind ? { ...e, payload: { ...(e.payload as object), market: 'SG' } } : e));
    const zones = (d: { decision: { outcome: string } }) => (d.decision.outcome === 'accepted' && 'events' in d.decision ? (d.decision.events as readonly { businessDay?: { timezone: string } }[]).flatMap((e) => (e.businessDay === undefined ? [] : [e.businessDay.timezone])) : []);
    expect(zones(crmAndOrganisation(groupId).events(atSg).when(press(), atVoucherStation('10:00')))).toEqual(['Asia/Singapore']);
    expect(zones(crmAndOrganisation(groupId).events([...atSg, drawn(1), ...joined(m1)]).when({ kind: 'enter campaign', body: { draw: drawIdOf(1) } }, asMember))).toEqual(['Asia/Singapore']);
    expect(zones(env([]).when(press(), atVoucherStation('10:00')))).toEqual(['Asia/Kuala_Lumpur']);
  });

  it('draws fall evenly over the offers: 5000 presses land within 10% of 1000 on each, and the same command draws the same', () => {
    const counts = [0, 0, 0, 0, 0];
    for (let n = 1; n <= 5000; n++) {
      const at = pickOf(commandIdOf(n), kd) % 5;
      counts[at] = (counts[at] ?? 0) + 1;
    }
    for (const count of counts) expect(Math.abs(count - 1000)).toBeLessThan(100);
    expect(pickOf(commandIdOf(7), kd)).toBe(pickOf(commandIdOf(7), kd));
  });

  it("a stranger who joins with a draw gets exactly the drawn offer, and the claim is recorded at the voucher station's outlet", () => {
    const d = env([drawn()], [armed({ source: 'trx-voucher' })]).when(join({ draw: drawIdOf() }), customer('10:05'));
    expect(kindsOf(d)).toEqual(['member joined', 'consent recorded', 'voucher issued', 'draw claimed']);
    const events = d.decision.outcome === 'accepted' ? d.decision.events : [];
    expect(events[2]?.payload).toMatchObject({ campaignId: kd, campaignName: 'Opening lucky draw', offer: offerOf()?.offer, terms: offerOf()?.terms, why: { kind: 'drawn', stationId: 'trx-voucher' }, drawId: drawIdOf() });
    expect(events[3]).toMatchObject({ payload: { drawId: drawIdOf(), campaignId: kd, memberId: j1 }, outletId });
  });

  it('one reward per member per campaign: another draw of the same campaign is refused in plain words, and a draw already claimed cannot be claimed again', () => {
    const claimed: FixtureEvent[] = [
      ...joined(m1),
      { kind: 'voucher issued', payload: { ...openingVoucher(m1, voucherOf(m1, 2)), campaignId: kd, drawId: drawIdOf(1) }, commandId: m1 },
      { kind: 'draw claimed', payload: { drawId: drawIdOf(1), campaignId: kd, memberId: m1 }, outlet },
    ];
    expect(env([drawn(1), drawn(2), ...claimed]).when({ kind: 'enter campaign', body: { draw: drawIdOf(2) } }, asMember)).toRefuse('already entered');
    expect(env([drawn(1), ...claimed]).when({ kind: 'enter campaign', body: { draw: drawIdOf(1) } }, asMember)).toRefuse('already entered');
    const stranger = env([drawn(1), ...claimed], [armed({ source: 'trx-voucher' })]).when(join({ draw: drawIdOf(1) }), customer('10:05'));
    expect(kindsOf(stranger)).toEqual(['member joined', 'consent recorded', 'voucher withheld']);
    expect(stranger.decision.outcome === 'accepted' && stranger.decision.events[2]?.payload).toMatchObject({ campaignId: kd, reason: 'draw used' });
    const signIn = env([drawn(1), drawn(2), ...claimed], [armed({ memberOfPhone: m1, source: 'trx-voucher' }), aMember])
      .when({ kind: 'sign in member', body: { challengeId: c1, code, pass: 'pass-aina-device-two-000000000000', draw: drawIdOf(2) } }, customer('10:05'));
    expect(kindsOf(signIn)).toEqual(['member pass issued', 'voucher withheld']);
    expect(signIn.decision.outcome === 'accepted' && signIn.decision.events[1]?.payload).toMatchObject({ campaignId: kd, reason: 'already entered' });
  });

  it('a member whose phone holds their pass claims a draw with no code, once', () => {
    expect(kindsOf(env([drawn(1), ...joined(m1)]).when({ kind: 'enter campaign', body: { draw: drawIdOf(1) } }, asMember))).toEqual(['voucher issued', 'draw claimed']);
  });
});

describe('crm decider: printed card print runs', () => {
  const kc = '0192a1b2-0000-7000-8000-00000000e1c0';
  const bc = '0192a1b2-0000-7000-8000-00000000e7c0';
  const offerIds = [1, 2, 3, 4].map((n) => `0192a1b2-0000-7000-8000-00000000e0c${String(n)}`);
  const free = (grams: number) => ({ benefit: { kind: 'free grams', grams }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 30 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] });
  const offered = offerIds.map((offerId, n) => ({ offer: { offerId, revision: 1 }, name: `Reward ${String(n + 1)}`, terms: free(100 + n * 50) }));
  const hoarding = (limitPerMember: number | null = 1) => ({ name: 'Hoarding cards', distribution: { kind: 'by card' }, rule: 'all', limitPerMember, onePerMember: false, entry: { from: '2026-10-01', until: null, window: null }, cap: null, budgetSen: null });
  const secret = 'hoarding-print-secret-0000000000000000';
  const ranges = offerIds.map((offerId, n) => ({ count: 5, offerId, label: ['Mala', 'Tomato', 'Herbal', 'Spicy'][n] }));
  const setUp = (limitPerMember: number | null = 1): FixtureEvent[] => [
    ...offered.map((o): FixtureEvent => ({ kind: 'offer published', payload: { offerId: o.offer.offerId, revision: 1, name: o.name, terms: o.terms }, at: t('08:00') })),
    { kind: 'campaign set', payload: { campaignId: kc, revision: 1, campaign: hoarding(limitPerMember), offers: offered }, at: t('08:30') },
  ];
  const make = { kind: 'print cards', body: { campaignId: kc, prefix: 'KM-TRX-', digits: 4, ranges, secret }, commandId: bc };
  const made = (limitPerMember: number | null = 1) => {
    const d = given(crm, groupId).events(setUp(limitPerMember)).when(make, staff('09:00'));
    const event = d.decision.outcome === 'accepted' ? d.decision.events[0] : undefined;
    return { kind: 'cards printed', payload: event?.payload, at: t('09:00') } as FixtureEvent;
  };
  const codeOf = (serial: number) => cardCodeOf(secret, serial);
  const asMember = { actor: { kind: 'member', memberId: m1 }, at: t('10:10') };
  const kindsOf = (d: { decision: { outcome: string; events?: readonly { kind: string }[] } }) => (d.decision.events ?? []).map((e) => e.kind);

  it('make card print run numbers the cards from the first serial, range by range, each with a code from the secret: unique and unguessable', () => {
    const payload = made().payload as { ranges: { from: number; to: number; label: string }[]; cards: { serial: number; code: string }[] };
    expect(payload.ranges.map((r) => [r.from, r.to, r.label])).toEqual([[1, 5, 'Mala'], [6, 10, 'Tomato'], [11, 15, 'Herbal'], [16, 20, 'Spicy']]);
    expect(payload.cards).toHaveLength(20);
    expect(new Set(payload.cards.map((card) => card.code)).size).toBe(20);
    expect(payload.cards[0]).toEqual({ serial: 1, code: codeOf(1) });
    expect(codeOf(1)).toMatch(/^[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(cardCodeOf('another-secret-000000000000000000000', 1)).not.toBe(codeOf(1));
  });

  it('make card print run refuses a campaign that does not give by card, an offer it does not give, and a last serial past the digits', () => {
    expect(given(crm, groupId).events([]).when(make, staff('09:00'))).toRefuse('unknown campaign');
    const link = [...setUp().slice(0, 4), { kind: 'campaign set', payload: { campaignId: kc, revision: 1, campaign: { ...hoarding(), distribution: { kind: 'by link', source: 'poster-a' } }, offers: offered } } as FixtureEvent];
    expect(given(crm, groupId).events(link).when(make, staff('09:00'))).toRefuse('not a card campaign');
    expect(given(crm, groupId).events(setUp()).when({ ...make, body: { ...make.body, ranges: [{ count: 1, offerId: kc }] } }, staff('09:00'))).toRefuse('offer not in campaign');
    expect(() => given(crm, groupId).events(setUp()).when({ ...make, body: { ...make.body, digits: 1 } }, staff('09:00'))).toThrow();
  });

  it("a joining voucher that also gives on printed cards: a card's joiner holds both, a used card's joiner the joining voucher only; unticked, the card's reward only", () => {
    const joining = (alsoOn: readonly string[]): FixtureEvent => ({ ...openingSet, payload: { ...(openingSet.payload as object), campaign: { ...openingCampaign, distribution: { kind: 'on join', alsoOn } } } });
    const withCard = (alsoOn: readonly string[], extra: FixtureEvent[] = []) => given(crm, groupId).records([armed({ source: 'km-trx' })]).events([joining(alsoOn), ...setUp(), made(), ...extra]).when(join({ printRun: bc, card: codeOf(7) }), customer('10:05'));
    const both = withCard(['printed card']);
    expect(kindsOf(both)).toEqual(['member joined', 'consent recorded', 'voucher issued', 'card claimed', 'voucher issued']);
    const events = both.decision.outcome === 'accepted' ? both.decision.events : [];
    expect(events[4]?.payload).toMatchObject({ campaignId: OPENING_CAMPAIGN_ID, why: { kind: 'joined', via: 'printed card' } });
    const used: FixtureEvent[] = [{ kind: 'card claimed', payload: { printRunId: bc, campaignId: kc, memberId: m9, serial: 7 } }];
    expect(kindsOf(withCard(['printed card'], used))).toEqual(['member joined', 'consent recorded', 'voucher withheld', 'voucher issued']);
    expect(kindsOf(withCard(['event QR', 'draw']))).toEqual(['member joined', 'consent recorded', 'voucher issued', 'card claimed']);
  });

  it("a stranger who joins with a card gets its range's reward; a member who holds the pass claims another; a used card and a voided card are refused in plain words", () => {
    const d = given(crm, groupId).records([armed({ source: 'km-trx' })]).events([...setUp(), made()]).when(join({ printRun: bc, card: codeOf(7) }), customer('10:05'));
    expect(kindsOf(d)).toEqual(['member joined', 'consent recorded', 'voucher issued', 'card claimed']);
    const events = d.decision.outcome === 'accepted' ? d.decision.events : [];
    expect(events[2]?.payload).toMatchObject({ campaignId: kc, offer: { offerId: offerIds[1] }, why: { kind: 'card', printRunId: bc }, card: { printRunId: bc, serial: 7 } });
    expect(events[3]?.payload).toEqual({ printRunId: bc, campaignId: kc, memberId: j1, serial: 7 });

    const claimed: FixtureEvent[] = [
      ...joined(m9),
      { kind: 'voucher issued', payload: { ...openingVoucher(m9, voucherOf(m9, 2)), campaignId: kc, card: { printRunId: bc, serial: 7 } }, commandId: m8 },
      { kind: 'card claimed', payload: { printRunId: bc, campaignId: kc, memberId: m9, serial: 7 }, commandId: m8 },
    ];
    expect(given(crm, groupId).events([...setUp(), made(), ...joined(m1), ...claimed]).when({ kind: 'enter campaign', body: { printRun: bc, card: codeOf(7) } }, asMember)).toRefuse('card used');
    expect(kindsOf(given(crm, groupId).events([...setUp(), made(), ...joined(m1)]).when({ kind: 'enter campaign', body: { printRun: bc, card: codeOf(12) } }, asMember))).toEqual(['voucher issued', 'card claimed']);
    const voided: FixtureEvent = { kind: 'cards voided', payload: { printRunId: bc, firstSerial: 11, lastSerial: 15 } };
    expect(given(crm, groupId).events([...setUp(), made(), voided, ...joined(m1)]).when({ kind: 'enter campaign', body: { printRun: bc, card: codeOf(12) } }, asMember)).toRefuse('card void');
    expect(given(crm, groupId).events([...setUp(), made(), ...joined(m1)]).when({ kind: 'enter campaign', body: { printRun: bc, card: 'ZZZZZZZZZZ' } }, asMember)).toRefuse('unknown campaign');
  });

  it('the limit per member: one card by default, any number when the campaign sets none', () => {
    const first: FixtureEvent[] = [
      { kind: 'voucher issued', payload: { ...openingVoucher(m1, voucherOf(m9, 1)), campaignId: kc, card: { printRunId: bc, serial: 2 } }, commandId: m9 },
      { kind: 'card claimed', payload: { printRunId: bc, campaignId: kc, memberId: m1, serial: 2 }, commandId: m9 },
    ];
    const second = { kind: 'enter campaign', body: { printRun: bc, card: codeOf(3) } };
    expect(given(crm, groupId).events([...setUp(), made(), ...joined(m1), ...first]).when(second, asMember)).toRefuse('already entered');
    expect(kindsOf(given(crm, groupId).events([...setUp(null), made(null), ...joined(m1), ...first]).when(second, asMember))).toEqual(['voucher issued', 'card claimed']);
  });

  it('void cards takes a range inside the print run only', () => {
    expect(given(crm, groupId).events([...setUp(), made()]).when({ kind: 'void cards', body: { printRunId: bc, firstSerial: 3, lastSerial: 4 } }, staff('11:00'))).toAccept([{ kind: 'cards voided', payload: { printRunId: bc, firstSerial: 3, lastSerial: 4 } }]);
    expect(given(crm, groupId).events([...setUp(), made()]).when({ kind: 'void cards', body: { printRunId: bc, firstSerial: 19, lastSerial: 21 } }, staff('11:00'))).toRefuse('outside the print run');
    expect(given(crm, groupId).events([]).when({ kind: 'void cards', body: { printRunId: bc, firstSerial: 1, lastSerial: 1 } }, staff('11:00'))).toRefuse('unknown print run');
  });
});

describe('crm decider: member numbers', () => {
  const unnumbered = (memberId: string): FixtureEvent => ({ kind: 'member joined', payload: { memberId, challengeId: c1, source: 'poster-a', nameGiven: true, birthdayGiven: true }, commandId: memberId });

  it('a join gives the number after the highest given, a backfilled one included', () => {
    const backfilled: FixtureEvent = { kind: 'member numbered', payload: { memberId: m1, memberNumber: 100007 } };
    expect(given(crm, groupId).records([armed()]).events([openingSet, unnumbered(m1), backfilled]).when(join(), customer('10:05'))).toAccept(joinedEvents({ memberNumber: 100008 }));
  });

  it('number member gives a member who joined before numbers the next one, once; a member who never joined is refused', () => {
    expect(given(crm, groupId).events([...joined(m9), unnumbered(m1)]).when({ kind: 'number member', body: { memberId: m1 } }, staff('10:05'))).toAccept([{ kind: 'member numbered', payload: { memberId: m1, memberNumber: 100002 } }]);
    expect(given(crm, groupId).events([...joined(m9)]).when({ kind: 'number member', body: { memberId: m9 } }, staff('10:05'))).toRefuse('already numbered');
    expect(given(crm, groupId).events([]).when({ kind: 'number member', body: { memberId: m1 } }, staff('10:05'))).toRefuse('not a member');
  });
});

describe("crm decider: issued vouchers follow an offer's new revision", () => {
  const o1 = '0192a1b2-0000-7000-8000-00000000e001';
  const k1 = '0192a1b2-0000-7000-8000-00000000e101';
  const day = (date: string, hhmm: string) => `${date}T${hhmm}:00+08:00`;
  const owner = (at: string) => ({ actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at });
  const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'], conditions: ['Dine-in only.'] };
  const rm10 = { ...rm5, benefit: { kind: 'amount off', sen: 1000 }, validity: { kind: 'days', days: 90 }, conditions: ['Dine-in only.', 'Valid 90 days.'] };
  const published: FixtureEvent = { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM5 cash voucher', terms: rm5 }, at: day('2026-10-01', '08:00') };
  const campaign = { name: 'Opening week', distribution: { kind: 'by link', source: 'km-opening' }, rule: 'all', limitPerMember: 1, onePerMember: false, entry: { from: '2026-10-01', until: null, window: null }, cap: null, budgetSen: null };
  const set: FixtureEvent = { kind: 'campaign set', payload: { campaignId: k1, revision: 1, campaign, offers: [{ offer: { offerId: o1, revision: 1 }, name: 'RM5 cash voucher', terms: rm5, weight: 2 }] }, at: day('2026-10-01', '08:30') };
  const v = (n: number) => voucherOf(m1, n);
  const issued = (n: number, on: string, over: object = {}): FixtureEvent => ({
    kind: 'voucher issued',
    payload: { voucherId: v(n), memberId: m1, campaignId: k1, campaignName: 'Opening week', offer: { offerId: o1, revision: 1 }, terms: rm5, validFrom: null, expiresAt: `${addDaysToDate(on, 6)}T23:59:59.999+08:00`, why: { kind: 'entered', source: 'km-opening' }, personalisation: null, send: null, drawId: null, card: null, ...over },
    at: day(on, '10:00'),
  });
  const history = (...vouchers: FixtureEvent[]) => given(crm, groupId).events([published, set, ...vouchers]);
  const republish = (terms: object = rm10, over: object = {}) => ({ kind: 'publish offer', body: { offerId: o1, name: 'RM10 cash voucher', terms, ...over } });
  const campaignMoved = (terms: object = rm10) => ({ kind: 'campaign set', payload: { campaignId: k1, revision: 2, campaign, offers: [{ offer: { offerId: o1, revision: 2 }, name: 'RM10 cash voucher', terms, weight: 2 }] } });
  const offerPublished = (terms: object = rm10) => ({ kind: 'offer published', payload: { offerId: o1, revision: 2, name: 'RM10 cash voucher', terms } });
  const kindsOf = (d: { decision: { outcome: string; events?: readonly { kind: string }[] } }) => (d.decision.events ?? []).map((e) => e.kind);
  const revised = (over: object = {}) => ({ offerId: o1, fromRevision: 1, toRevision: 2, vouchersGiven: 'follow', moved: 0, keptPastLastDay: 0, keptPersonalised: 0, campaigns: 1, ...over });

  it('an unused voucher follows the new revision by default: its terms, and its days counted from the day it was given', () => {
    const d = history(issued(1, '2026-10-19')).when(republish(), owner(day('2026-10-20', '09:00')));
    expect(d).toAccept([
      offerPublished(),
      campaignMoved(),
      { kind: 'voucher revised', payload: { voucherId: v(1), memberId: m1, campaignId: k1, offer: { offerId: o1, revision: 2 }, fromRevision: 1, terms: rm10, validFrom: null, expiresAt: '2027-01-16T23:59:59.999+08:00', faceSenBefore: 500 } },
      { kind: 'offer revised', payload: revised({ moved: 1 }) },
    ]);
  });

  it('a voucher given before this shipped, and an offer republished then (offer published alone, nothing followed), follows the first republish after: from the revision it holds', () => {
    const before: FixtureEvent = { kind: 'offer published', payload: { offerId: o1, revision: 2, name: 'RM5 cash voucher', terms: { ...rm5, minSpendSen: 2000 } }, at: day('2026-10-25', '08:00') };
    const d = history(issued(1, '2026-10-19'), before).when(republish(), owner(day('2026-10-25', '09:00')));
    expect(kindsOf(d)).toEqual(['offer published', 'campaign set', 'voucher revised', 'offer revised']);
    expect(d.decision.outcome === 'accepted' && d.decision.events[1]?.payload).toMatchObject({ campaignId: k1, revision: 2, offers: [{ offer: { offerId: o1, revision: 3 }, terms: rm10 }] });
    expect(d.decision.outcome === 'accepted' && d.decision.events[2]?.payload).toEqual({ voucherId: v(1), memberId: m1, campaignId: k1, offer: { offerId: o1, revision: 3 }, fromRevision: 1, terms: rm10, validFrom: null, expiresAt: '2027-01-16T23:59:59.999+08:00', faceSenBefore: 500 });
    expect(d.decision.outcome === 'accepted' && d.decision.events[3]?.payload).toEqual(revised({ fromRevision: 2, toRevision: 3, moved: 1 }));
  });

  it('a used, revoked or lapsed voucher never changes: only the unused one moves', () => {
    const outlet = { outletId: '0192a1b2-0000-7000-8000-00000000a001', businessDay: { date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } };
    const redeemed: FixtureEvent = { kind: 'voucher redeemed', payload: { voucherId: v(2), memberId: m1, campaignId: k1, identificationId: m9, issuedAt: day('2026-10-19', '10:00'), faceSen: 500, stationId: 'trx-front', card: null, offer: { offerId: o1, revision: 1 }, atPayment: null }, at: day('2026-10-19', '12:00'), outlet };
    const revoked: FixtureEvent = { kind: 'voucher revoked', payload: { voucherId: v(3), memberId: m1, campaignId: k1, reason: 'abuse' }, at: day('2026-10-19', '12:00') };
    const lapsed: FixtureEvent = { kind: 'voucher lapsed', payload: { voucherId: v(4), memberId: m1, campaignId: k1 }, at: day('2026-10-26', '00:05') };
    const d = history(issued(1, '2026-10-24'), issued(2, '2026-10-19'), redeemed, issued(3, '2026-10-19'), revoked, issued(4, '2026-10-19'), lapsed).when(republish(), owner(day('2026-10-27', '09:00')));
    expect(kindsOf(d)).toEqual(['offer published', 'campaign set', 'voucher revised', 'offer revised']);
    expect(d.decision.outcome === 'accepted' && d.decision.events[2]?.payload).toMatchObject({ voucherId: v(1) });
    expect(d.decision.outcome === 'accepted' && d.decision.events[3]?.payload).toEqual(revised({ moved: 1 }));
  });

  it('a voucher already past its last day, not lapsed yet, never moves and is not counted', () => {
    const d = history(issued(1, '2026-10-19')).when(republish(), owner(day('2026-10-26', '00:30')));
    expect(d).toAccept([offerPublished(), campaignMoved(), { kind: 'offer revised', payload: revised() }]);
  });

  it('keep: the vouchers already given keep their revision, and the open campaigns give the new one to new pick-ups', () => {
    const d = history(issued(1, '2026-10-19')).when(republish(rm10, { vouchersGiven: 'keep' }), owner(day('2026-10-20', '09:00')));
    expect(d).toAccept([offerPublished(), campaignMoved(), { kind: 'offer revised', payload: revised({ vouchersGiven: 'keep' }) }]);
  });

  it('until and no end apply as written; a voucher whose new last day has already passed keeps its terms and is counted, never lapsed by the edit', () => {
    const until = { ...rm10, validity: { kind: 'until', date: '2026-12-31' } };
    const d = history(issued(1, '2026-10-19')).when(republish(until), owner(day('2026-10-20', '09:00')));
    expect(d.decision.outcome === 'accepted' && d.decision.events[2]?.payload).toMatchObject({ expiresAt: '2026-12-31T23:59:59.999+08:00', validFrom: null });
    const noEnd = { ...rm10, validity: { kind: 'no end' } };
    const open = history(issued(1, '2026-10-19')).when(republish(noEnd), owner(day('2026-10-20', '09:00')));
    expect(open.decision.outcome === 'accepted' && open.decision.events[2]?.payload).toMatchObject({ expiresAt: null });
    const shorter = { ...rm10, validity: { kind: 'days', days: 2 } };
    const late = history(issued(1, '2026-10-19'), issued(2, '2026-10-22')).when(republish(shorter), owner(day('2026-10-22', '09:00')));
    expect(kindsOf(late)).toEqual(['offer published', 'campaign set', 'voucher revised', 'offer revised']);
    expect(late.decision.outcome === 'accepted' && late.decision.events[2]?.payload).toMatchObject({ voucherId: v(2), expiresAt: '2026-10-23T23:59:59.999+08:00' });
    expect(late.decision.outcome === 'accepted' && late.decision.events[3]?.payload).toEqual(revised({ moved: 1, keptPastLastDay: 1 }));
  });

  it('a voucher whose benefit was personalised for its member keeps its terms', () => {
    const personalisation = { policy: { name: 'rules', revision: 1 }, features: { 'visits in 90 days': 4 }, reasons: ['lapsing regular'] };
    const d = history(issued(1, '2026-10-19', { personalisation })).when(republish(), owner(day('2026-10-20', '09:00')));
    expect(d).toAccept([offerPublished(), campaignMoved(), { kind: 'offer revised', payload: revised({ keptPersonalised: 1 }) }]);
  });

  it('a first publish moves nothing; an ended campaign is not set again', () => {
    expect(given(crm, groupId).events([]).when({ kind: 'publish offer', body: { name: 'RM5 cash voucher', terms: rm5 }, commandId: o1 }, owner(day('2026-10-01', '08:00')))).toAccept([
      { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM5 cash voucher', terms: rm5 } },
    ]);
    const ended: FixtureEvent = { kind: 'campaign ended', payload: { campaignId: k1 } };
    const d = history(issued(1, '2026-10-19'), ended).when(republish(), owner(day('2026-10-20', '09:00')));
    expect(kindsOf(d)).toEqual(['offer published', 'voucher revised', 'offer revised']);
    expect(d.decision.outcome === 'accepted' && d.decision.events[2]?.payload).toEqual(revised({ moved: 1, campaigns: 0 }));
  });

  it("a held RM5 voucher that follows a revision to RM10 redeems as RM10 at the station", () => {
    const b1 = '0192a1b2-0000-7000-8000-00000000b001';
    const outletId = '0192a1b2-0000-7000-8000-00000000a001';
    const i1 = '0192a1b2-0000-7000-8000-00000000e301';
    const trx: FixtureEvent[] = [
      { kind: BrandSet.kind, payload: { brandId: b1, name: 'Kampong Mala' } },
      { kind: OutletSet.kind, payload: { outletId, brandId: b1, name: 'TRX', reportingHour: 4 } },
      frontCashier(outletId),
    ];
    const moved: FixtureEvent = { kind: 'voucher revised', payload: { voucherId: v(1), memberId: m1, campaignId: k1, offer: { offerId: o1, revision: 2 }, fromRevision: 1, terms: rm10, validFrom: null, expiresAt: '2027-01-16T23:59:59.999+08:00', faceSenBefore: 500 }, at: day('2026-10-20', '09:00') };
    const identified: FixtureEvent = { kind: 'member identified', payload: { identificationId: i1, memberId: m1, memberNumber: null, stationId: 'trx-front', draftId: null }, at: day('2026-10-28', '12:00'), outlet: { outletId, businessDay: { date: '2026-10-28', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } } };
    const d = crmAndOrganisation(groupId)
      .events([...trx, published, set, ...joined(m1).slice(0, 2), issued(1, '2026-10-19'), moved, identified])
      .when({ kind: 'redeem voucher', body: { identificationId: i1, voucherId: v(1) } }, { ...owner(day('2026-10-28', '12:01')), station: 'trx-front' });
    expect(d).toAccept([{ kind: 'voucher redeemed', payload: { voucherId: v(1), memberId: m1, campaignId: k1, identificationId: i1, issuedAt: day('2026-10-19', '10:00'), faceSen: 1000, stationId: 'trx-front', card: null, offer: { offerId: o1, revision: 2 }, source: 'km-opening', atPayment: null } }]);
  });
});
