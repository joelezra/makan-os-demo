import { defineChecks, kindsOf, payloadOf, type Answer, type CheckContext } from '@makan/cli/kit';
import { oneTimeCode } from '../../../seams/one-time-code/port/index.ts';
import { feature as crm } from '../domain/index.ts';
import { DEFAULT_CRM_SETTINGS } from '../domain/values.ts';

/**
 * The CRM checks. Together they exercise every command, projection and
 * process in the manifest, which `pos crm verify` observes, and tsc holds
 * every command kind, projection and process they name, and every refusal
 * they assert, to the manifest. The first is the week-1 milestone sentence
 * as code: "pos crm sign-up against the emulator creates a member with
 * consent and source, and a second sign-up for the same phone gets no
 * second voucher."
 *
 * The checks run on any target and against whatever the group already holds,
 * so they read the settings in force instead of assuming them, use a fresh
 * phone each, and put back what they change.
 */
type T = CheckContext<typeof crm>;
type Settings = typeof DEFAULT_CRM_SETTINGS;
const customer = { kind: 'customer' } as const;
const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;

/** What a join gives besides the code and consent: the name, gender, birthday and year of birth the page asks for, and the language of the page. */
export const profile = { name: 'Check member', gender: 'male', birthday: { day: 14, month: 7 }, yearOfBirth: 1990, language: 'en' } as const;

/** The settings in force: the row once a group changed them, crm's defaults before (values.ts, the decider's own). */
export async function settingsInForce(t: T): Promise<Settings> {
  const [row] = await t.show('crm-settings');
  return (row?.['settings'] as Settings | undefined) ?? DEFAULT_CRM_SETTINGS;
}

interface SentCode {
  readonly code: string;
  readonly idempotencyKey: string;
}

/**
 * The code the one-time code emulator last sent to `phone` (always 123456 from
 * the emulator), once a send newer than `previous` is observed. A send is told
 * apart by its idempotency key, since the code itself repeats.
 */
export function codeFor(t: T, phone: string, previous?: SentCode): Promise<SentCode> {
  return t.eventually(async () => {
    const seen = (await t.observe(oneTimeCode, phone)) as Partial<SentCode> | undefined;
    if (typeof seen?.code !== 'string' || typeof seen.idempotencyKey !== 'string' || seen.idempotencyKey === previous?.idempotencyKey) {
      throw new Error(`no new code observed for ${phone}`);
    }
    return { code: seen.code, idempotencyKey: seen.idempotencyKey };
  });
}

const wrongCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
export const challengeOf = (outcome: Answer<string>) => String(payloadOf(outcome, 'sign-up code requested')['challengeId']);

/**
 * A campaign that gives a voucher to everyone who joins, set as the owner
 * would (no campaign is built in), for the length of `work`: ended and its
 * offer archived after, so the checks that follow see no on-join voucher.
 */
export async function onJoining<R>(t: T, work: (campaignId: string) => Promise<R>): Promise<R> {
  const terms = { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;
  const offerId = String(payloadOf(await t.run('publish offer', { name: 'Check opening voucher', terms }), 'offer published')['offerId']);
  const campaign = { name: 'Check opening voucher', distribution: { kind: 'on join' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
  const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [offerId], campaign }), 'campaign set')['campaignId']);
  try {
    return await work(campaignId);
  } finally {
    await t.run('end campaign', { campaignId });
    await t.run('archive offer', { offerId });
  }
}

/** A joined member with consent on both marketing channels: the member id. */
async function joinedMember(t: T, phone = t.freshPhone()): Promise<string> {
  const { noticeVersion } = await settingsInForce(t);
  const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
  const joined = await t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: true, sms: true } } }, customer);
  return String(payloadOf(joined, 'member joined')['memberId']);
}

export const signUpChecks = defineChecks(crm, (check) => [
  check('sign-up end to end: code sent, joined with consent and source, the voucher of the campaign that gives on joining; a second sign-up is refused only after the right code', { writes: true }, (t) => onJoining(t, async () => {
    const phone = t.freshPhone();
    const { noticeVersion } = await settingsInForce(t);
    const consent = { noticeVersion, channels: { whatsapp: true, sms: false } };
    const started = await t.run('start sign-up', { phone, source: 'poster-a' }, customer);
    t.expect(kindsOf(started)).toEqual(['sign-up code requested']);
    const challengeId = challengeOf(started);
    const first = await codeFor(t, phone);

    const joined = await t.run('join', { ...profile, challengeId, code: first.code, name: 'Aina', birthday: { day: 29, month: 2 }, consent }, customer);
    t.expect(kindsOf(joined)).toEqual(['member joined', 'consent recorded', 'voucher issued']);
    const memberId = payloadOf(joined, 'member joined')['memberId'];
    const [member] = await t.show('members', { memberId });
    t.expect(member).toMatchObject({ source: 'poster-a', nameGiven: true, birthdayGiven: true, vouchers: 1, consent });

    // The second sign-up: `start sign-up` answers exactly as for a stranger (same event kind, the same
    // challenge re-armed) and the code is sent; only `join` with the right code is refused.
    const again = await t.run('start sign-up', { phone, source: 'poster-b' }, customer);
    t.expect(kindsOf(again)).toEqual(['sign-up code requested']);
    t.expect(challengeOf(again)).toBe(challengeId);
    const second = await codeFor(t, phone, first);
    t.expect(await t.run('join', { ...profile, challengeId, code: second.code, consent }, customer)).toBeRefused('already a member');

    t.expect(await t.show('members', { memberId })).toEqual([member]);
    const [funnel] = await t.show('sign-ups', { challengeId });
    t.expect(funnel).toMatchObject({ codesRequested: 2, codesSent: 2, joinedAs: memberId });
    const [count] = await t.show('member-count');
    t.expect(((count?.['bySource'] as Record<string, number> | undefined)?.['poster-a'] ?? 0) >= 1).toBe(true);
  })),

  check('a join names the member, their gender (female or male), their birthday with its year and the language of the page: without any of them it is invalid; a race sent by a page loaded before sign-up stopped asking it is dropped, never refused', { writes: true }, async (t) => {
    const phone = t.freshPhone();
    const { noticeVersion } = await settingsInForce(t);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const { code } = await codeFor(t, phone);
    const consent = { noticeVersion, channels: { whatsapp: false, sms: false } };
    const body = { challengeId, code, name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, consent, language: 'zh' } as const;
    for (const field of ['name', 'gender', 'birthday', 'yearOfBirth', 'language'] as const) {
      const missing = Object.fromEntries(Object.entries(body).filter(([key]) => key !== field));
      t.expect((await t.run('join', missing as typeof body, customer)).outcome).toBe('invalid');
    }
    for (const gender of ['other', 'prefer not to say']) t.expect((await t.run('join', { ...body, gender } as unknown as typeof body, customer)).outcome).toBe('invalid');
    t.expect((await t.run('join', { ...body, language: 'ta' } as unknown as typeof body, customer)).outcome).toBe('invalid');
    // A page loaded before sign-up stopped asking race still sends one: the join goes through, and the race goes nowhere.
    const joined = await t.run('join', { ...body, race: 'indian' } as unknown as typeof body, customer);
    t.expect(kindsOf(joined)).toEqual(['member joined', 'consent recorded']);
    // The language is the member's, for the messages they get.
    const joinedPayload = payloadOf(joined, 'member joined');
    const memberId = String(joinedPayload['memberId']);
    t.expect(joinedPayload).toMatchObject({ language: 'zh' });
    t.expect('race' in joinedPayload).toBe(false);
    const [row] = await t.show('members', { memberId });
    t.expect(row).toMatchObject({ language: 'zh' });
    t.expect(row !== undefined && 'race' in row).toBe(false);
  }),

  check('a utm triple is bounded: a medium of qr, link, print or station and slug values are taken; anything else from a URL is invalid', { writes: true }, async (t) => {
    const phone = t.freshPhone();
    const utm = { source: 'hoarding', medium: 'qr', campaign: 'km-opening' } as const;
    t.expect(kindsOf(await t.run('start sign-up', { phone, source: 'poster-a', utm }, customer))).toEqual(['sign-up code requested']);
    t.expect((await t.run('start sign-up', { phone, source: 'poster-a', utm: { ...utm, medium: 'billboard' } } as unknown as { phone: string; source: string }, customer)).outcome).toBe('invalid');
    t.expect((await t.run('start sign-up', { phone, source: 'poster-a', utm: { ...utm, source: 'Hoarding <b>' } }, customer)).outcome).toBe('invalid');
  }),

  check('a wrong code is accepted as rejected with attempt 1 and counted on the challenge; the right code then joins, with no voucher while no campaign gives on joining', { writes: true }, async (t) => {
    const phone = t.freshPhone();
    const { noticeVersion } = await settingsInForce(t);
    const consent = { noticeVersion, channels: { whatsapp: false, sms: true } };
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const { code } = await codeFor(t, phone);

    const rejected = await t.run('join', { ...profile, challengeId, code: wrongCode(code), consent }, customer);
    t.expect(kindsOf(rejected)).toEqual(['sign-up code rejected']);
    t.expect(payloadOf(rejected, 'sign-up code rejected')).toEqual({ challengeId, attempt: 1 });
    const [funnel] = await t.show('sign-ups', { challengeId });
    t.expect(funnel).toMatchObject({ wrongCodes: 1, joinedAs: null });

    const joined = await t.run('join', { ...profile, challengeId, code, consent }, customer);
    t.expect(kindsOf(joined)).toEqual(['member joined', 'consent recorded']);
  }),

  check("a phone out of wrong guesses for the day is refused a new code until a manager unlocks it; then it asks again at once, and a phone not locked is refused unlocking", { writes: true }, async (t) => {
    const phone = t.freshPhone();
    const { maxAttempts } = await settingsInForce(t);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const { code } = await codeFor(t, phone);
    t.expect(await t.run('unlock sign-up phone', { phone })).toBeRefused('phone not locked');
    for (let n = 0; n < maxAttempts; n++) await t.run('verify sign-up code', { challengeId, code: wrongCode(code), pass: 'unlocked'.repeat(5) }, customer);
    t.expect(await t.run('start sign-up', { phone, source: 'poster-a' }, customer)).toBeRefused('too many codes');

    const unlocked = await t.run('unlock sign-up phone', { phone });
    t.expect(payloadOf(unlocked, 'sign-up phone unlocked')).toEqual({ challengeId });
    t.expect(kindsOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer))).toEqual(['sign-up code requested']);
    t.expect(await t.run('unlock sign-up phone', { phone: t.freshPhone() })).toBeRefused('phone not locked');
  }),

  check("tighten-sign-up-code-limits brings a group's saved code limits no looser than the defaults, once: a limit loosened after it ran stays", { writes: true, schedules: true }, async (t) => {
    const before = await settingsInForce(t);
    const loose = { ...before, codeTtlMinutes: 15, maxCodesPerWindow: 5, codeWindowMinutes: 10 };
    try {
      await t.run('change crm settings', { settings: loose });
      await t.tick('tighten-sign-up-code-limits');
      const afterFirstTick = (await t.show('crm-settings'))[0] as { settings: typeof loose };
      const ranOnAnEarlierRun = afterFirstTick.settings.codeTtlMinutes === loose.codeTtlMinutes;
      const tightened = { codeTtlMinutes: DEFAULT_CRM_SETTINGS.codeTtlMinutes, maxCodesPerWindow: DEFAULT_CRM_SETTINGS.maxCodesPerWindow, codeWindowMinutes: DEFAULT_CRM_SETTINGS.codeWindowMinutes };
      t.expect(afterFirstTick).toMatchObject({ settings: { ...(ranOnAnEarlierRun ? { codeTtlMinutes: 15, maxCodesPerWindow: 5, codeWindowMinutes: 10 } : tightened), noticeVersion: before.noticeVersion } });
      await t.run('change crm settings', { settings: loose });
      await t.tick('tighten-sign-up-code-limits');
      t.expect((await t.show('crm-settings'))[0]).toMatchObject({ settings: { codeTtlMinutes: 15, maxCodesPerWindow: 5, codeWindowMinutes: 10 } });
    } finally {
      await t.run('change crm settings', { settings: before });
    }
  }),

  check('the code page: a wrong code alone is counted, the right one verifies the challenge for this browser, which then joins with no code; another pass is refused code not verified; a member phone is told after the right code and signs in with the same code', { writes: true }, async (t) => {
    const phone = t.freshPhone();
    const { noticeVersion } = await settingsInForce(t);
    const consent = { noticeVersion, channels: { whatsapp: false, sms: true } };
    // Passes of this run alone: a kept emulator (`pos crm verify` keeps .pos/emulator) already binds those of an earlier run to its members.
    const digits = phone.replace(/\D/g, '');
    const pass = `codepage-${digits}`.padEnd(40, '0');
    const newPhonePass = `newphone-${digits}`.padEnd(40, '0');
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const { code } = await codeFor(t, phone);

    const wrong = await t.run('verify sign-up code', { challengeId, code: wrongCode(code), pass }, customer);
    t.expect(payloadOf(wrong, 'sign-up code rejected')).toEqual({ challengeId, attempt: 1 });
    const right = await t.run('verify sign-up code', { challengeId, code, pass }, customer);
    t.expect(payloadOf(right, 'sign-up code verified')).toEqual({ challengeId, member: false });
    t.expect(await t.run('join', { ...profile, challengeId, consent, pass: 'otherpass'.repeat(5) }, customer)).toBeRefused('code not verified');
    const joined = await t.run('join', { ...profile, challengeId, consent, pass }, customer);
    t.expect(kindsOf(joined)).toEqual(['member joined', 'consent recorded', 'member pass issued']);
    t.expect(await t.run('join', { ...profile, challengeId, consent, pass }, customer)).toBeRefused('challenge used');

    const again = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const second = await codeFor(t, phone);
    const member = await t.run('verify sign-up code', { challengeId: again, code: second.code, pass: newPhonePass }, customer);
    t.expect(payloadOf(member, 'sign-up code verified')).toEqual({ challengeId: again, member: true });
    t.expect(kindsOf(await t.run('sign in member', { challengeId: again, code: second.code, pass: newPhonePass }, customer))).toEqual(['member pass issued']);
  }),

  check("a phone on the wire is in international form, of any market: a Malaysian and a Singapore number with their country codes are taken, a national number is invalid (the page reads it in its market and sends E.164)", { writes: true }, async (t) => {
    const digits = t.freshPhone().replace(/\D/g, '');
    const malaysian = `+60 1${digits.slice(-8, -7)}-${digits.slice(-7, -4)} ${digits.slice(-4)}`;
    const singapore = `+65 9${digits.slice(-7, -4)} ${digits.slice(-4)}`;
    t.expect(kindsOf(await t.run('start sign-up', { phone: malaysian, source: 'poster-a' }, customer))).toEqual(['sign-up code requested']);
    t.expect(kindsOf(await t.run('start sign-up', { phone: singapore, source: 'poster-a' }, customer))).toEqual(['sign-up code requested']);
    t.expect((await t.run('start sign-up', { phone: `01${digits.slice(-8)}`, source: 'poster-a' }, customer)).outcome).toBe('invalid');
  }),

  check("drill gateway-down: the request is recorded as not delivered, counted in the day's code-budget for the staff, and a second start at once sends again on the same challenge without clearing that count", { writes: true }, async (t) => {
    await t.drill('send-sign-up-code', 'gateway-down');
    try {
      const phone = t.freshPhone();
      const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
      await t.eventually(async () => {
        const [funnel] = await t.show('sign-ups', { challengeId });
        t.expect(funnel).toMatchObject({ codesRequested: 1, codesSent: 0, lastDeliveryFailure: 'gateway down' });
      });
      // What the code page reads, by the challenge id alone: the state, never the reason.
      t.expect(await t.show('code-delivery', { challengeId })).toEqual([{ challengeId, delivery: 'not delivered' }]);
      const [failedDay] = await t.show('code-budget');
      t.expect(Number(failedDay?.['notDelivered'] ?? 0) >= 1).toBe(true);

      await t.drill('send-sign-up-code', 'delivered');
      t.expect(challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer))).toBe(challengeId);
      await t.eventually(async () => {
        const [funnel] = await t.show('sign-ups', { challengeId });
        t.expect(funnel).toMatchObject({ codesRequested: 2, codesSent: 1, lastDeliveryFailure: null });
      });
      t.expect(await t.show('code-delivery', { challengeId })).toEqual([{ challengeId, delivery: 'sent' }]);
      const [sentDay] = await t.show('code-budget');
      if (sentDay?.['day'] === failedDay?.['day']) t.expect(sentDay?.['notDelivered']).toBe(failedDay?.['notDelivered']);
    } finally {
      await t.drill('send-sign-up-code', 'delivered');
    }
  }),

  check('withdraw consent on one marketing channel leaves the other', { writes: true }, async (t) => {
    const memberId = await joinedMember(t);
    const withdrawn = await t.run('withdraw consent', { memberId, channel: 'whatsapp' });
    t.expect(kindsOf(withdrawn)).toEqual(['consent withdrawn']);
    const [member] = await t.show('members', { memberId });
    t.expect(member).toMatchObject({ consent: { channels: { whatsapp: false, sms: true } } });
    t.expect(await t.run('withdraw consent', { memberId, channel: 'whatsapp' })).toBeRefused('not opted in');
  }),

  check('erase member: the row stays by id, marked erased; a second erase is refused; the phone signs up again and is refused member erased, with no second voucher', { writes: true }, async (t) => {
    const phone = t.freshPhone();
    const memberId = await joinedMember(t, phone);
    const erasedBefore = Number((await t.show('member-count'))[0]?.['erased'] ?? 0);
    const erasedIds = async () => (await t.show('members', { erased: true, limit: 500 })).map((row) => row['memberId']);
    t.expect((await erasedIds()).includes(memberId)).toBe(false);
    const erased = await t.run('erase member', { memberId });
    t.expect(kindsOf(erased)).toEqual(['member erased']);
    t.expect(payloadOf(erased, 'member erased')).toEqual({ memberId });
    const [member] = await t.show('members', { memberId });
    t.expect(typeof member?.['erasedAt']).toBe('string');
    t.expect(member).toMatchObject({ consent: { channels: { whatsapp: false, sms: false } } });
    t.expect(Number((await t.show('member-count'))[0]?.['erased'])).toBe(erasedBefore + 1);
    t.expect((await erasedIds()).includes(memberId)).toBe(true);
    t.expect(member?.['erased']).toBe(true);
    t.expect(await t.run('erase member', { memberId })).toBeRefused('member erased');
    t.expect(await t.run('withdraw consent', { memberId, channel: 'whatsapp' })).toBeRefused('member erased');
    const { noticeVersion } = await settingsInForce(t);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-b' }, customer));
    const rejoin = await t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: true, sms: false } } }, customer);
    t.expect(rejoin).toBeRefused('member erased');
  }),

  check('change crm settings to whatsapp: the next request names the channel', { writes: true }, async (t) => {
    const before = await settingsInForce(t);
    try {
      const changed = await t.run('change crm settings', { settings: { ...before, channel: 'whatsapp' } });
      t.expect(kindsOf(changed)).toEqual(['crm settings changed']);
      const [row] = await t.show('crm-settings');
      t.expect(row).toMatchObject({ settings: { channel: 'whatsapp' } });
      const started = await t.run('start sign-up', { phone: t.freshPhone(), source: 'poster-a' }, customer);
      t.expect(payloadOf(started, 'sign-up code requested')['channel']).toBe('whatsapp');
    } finally {
      await t.run('change crm settings', { settings: before });
    }
  }),

  check("the daily code budget: the code sent that reaches it pauses codes and tells the staff, the next phone is refused until tomorrow", { writes: true }, async (t) => {
    const before = await settingsInForce(t);
    const [today] = await t.show('code-budget');
    // A budget that the next code sent reaches, whatever today's count already is (code-budget counts the market date it holds).
    const codes = Number(today?.['codes'] ?? 0);
    try {
      t.expect(kindsOf(await t.run('change crm settings', { settings: { ...before, maxCodesPerDay: codes + 1 } }))).toEqual(['crm settings changed']);
      const phone = t.freshPhone();
      t.expect(kindsOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer))).toEqual(['sign-up code requested']);
      await codeFor(t, phone);
      const after = await t.eventually(async () => {
        const [row] = await t.show('code-budget');
        if (row === undefined || (row['day'] === today?.['day'] && Number(row['codes']) === codes)) throw new Error('the code sent is not counted yet');
        return row;
      });
      t.expect(after['budget']).toEqual(codes + 1);
      if (Number(after['codes']) >= codes + 1) {
        t.expect(after['pausedOn']).toEqual(after['day']);
        t.expect(await t.run('start sign-up', { phone: t.freshPhone(), source: 'poster-a' }, customer)).toBeRefused('code budget spent');
      } else {
        // The row held another date: today's count started again at this code, under a budget of codes + 1.
        t.expect(after['codes']).toEqual(1);
      }
    } finally {
      await t.run('change crm settings', { settings: before });
    }
  }),

  check("set voucher conditions changes the default terms and leaves the group's other settings; a voucher published with its own lines carries exactly those, even none, and one that gives none carries the defaults", { writes: true }, async (t) => {
    const before = await settingsInForce(t);
    try {
      const set = await t.run('set voucher conditions', { voucherConditions: ['Not valid with other promotions.'], brandConditions: [] });
      t.expect(kindsOf(set)).toEqual(['crm settings changed']);
      const [row] = await t.show('crm-settings');
      t.expect(row).toMatchObject({ settings: { ...before, voucherConditions: ['Not valid with other promotions.'], brandConditions: [] } });
      const termsOf = async (conditions?: string[]) => {
        const published = payloadOf(await t.run('publish offer', { name: 'Check terms', terms: { ...rm5, ...(conditions !== undefined && { conditions }) } }), 'offer published');
        await t.run('archive offer', { offerId: String(published['offerId']) });
        return (published['terms'] as { conditions?: readonly string[] }).conditions;
      };
      t.expect(await termsOf(['Dine-in only.', 'One per bill.'])).toEqual(['Dine-in only.', 'One per bill.']);
      t.expect(await termsOf([])).toEqual([]);
      t.expect(await termsOf()).toEqual(['Not valid with other promotions.']);
    } finally {
      await t.run('change crm settings', { settings: before });
    }
  }),

  check('set cashback terms sets the terms a member reads behind the cashback (i), per language, and keeps every other setting; left out, the terms are taken off and the (i) has nothing to show', { writes: true }, async (t) => {
    const before = await settingsInForce(t);
    const terms = { updatedOn: '2026-11-11', en: { title: 'Cashback Programme - Terms & Conditions', summary: ['**0.5%** back on what you spend.'], points: ['Cashback is valid for **365 days from the date of issuance**.'], closing: 'By participating, members agree to these terms.' } };
    try {
      t.expect(kindsOf(await t.run('set cashback terms', { terms }))).toEqual(['crm settings changed']);
      t.expect((await t.show('cashback-terms'))[0]).toEqual({ terms });
      t.expect((await t.show('crm-settings'))[0]).toMatchObject({ settings: { noticeVersion: before.noticeVersion, voucherConditions: before.voucherConditions, cashbackTerms: terms } });
      t.expect((await t.run('set cashback terms', { terms: { ...terms, en: { ...terms.en, points: ['Valid for **365 days.'] } } })).outcome).toBe('invalid');
      t.expect(kindsOf(await t.run('set cashback terms', {}))).toEqual(['crm settings changed']);
      t.expect((await t.show('cashback-terms'))[0]).toEqual({ terms: null });
    } finally {
      const was = (before as { cashbackTerms?: unknown }).cashbackTerms;
      await t.run('set cashback terms', (was === undefined ? {} : { terms: was }) as Parameters<typeof t.run<'set cashback terms'>>[1]);
    }
  }),

  check("set count start sets the date the staff's Members dashboard counts from, keeps every other setting, and left out it counts from the first again; a member who joins is counted in member-count by market date and source", { writes: true }, async (t) => {
    const before = await settingsInForce(t);
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    try {
      t.expect(kindsOf(await t.run('set count start', { countFrom: day(-1) }))).toEqual(['crm settings changed']);
      const [set] = await t.show('crm-settings');
      t.expect(set).toMatchObject({ settings: { ...before, countFrom: day(-1) } });
      const joinedOf = async () => ((await t.show('member-count'))[0]?.['joined'] ?? {}) as Record<string, Record<string, number>>;
      const posterA = (joined: Record<string, Record<string, number>>) => [day(-1), day(0), day(1)].reduce((sum, date) => sum + (joined[date]?.['poster-a'] ?? 0), 0);
      const counted = posterA(await joinedOf());
      await joinedMember(t, t.freshPhone());
      t.expect(posterA(await joinedOf())).toBe(counted + 1);
      t.expect(kindsOf(await t.run('set count start', {}))).toEqual(['crm settings changed']);
      const [cleared] = await t.show('crm-settings');
      t.expect((cleared?.['settings'] as { countFrom?: string } | undefined)?.countFrom).toBe(undefined);
      t.expect(cleared).toMatchObject({ settings: { noticeVersion: before.noticeVersion, voucherConditions: before.voucherConditions } });
    } finally {
      const was = (before as { countFrom?: string }).countFrom;
      await t.run('set count start', was === undefined ? {} : { countFrom: was });
    }
  }),

  check('member-count and members read on any target', { writes: false }, async (t) => {
    const [count] = await t.show('member-count');
    const members = await t.show('members', { limit: 500 });
    t.expect(Number(count?.['total'] ?? 0) >= members.length).toBe(true);
    t.expect(Number(count?.['erased'] ?? 0) <= Number(count?.['total'] ?? 0)).toBe(true);
  }),
]);
