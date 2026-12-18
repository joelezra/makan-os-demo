import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandId, EventId, GroupId, Instant, RecordId, type Emitted, type KindTraits, type RecordWrite } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, type Cloud, type CloudConfig } from '@makan/cloud';
import { oneTimeCode } from '../../../../seams/one-time-code/port/index.ts';
import { feature as crm } from '../../domain/index.ts';
import { DEFAULT_CRM_SETTINGS } from '../../domain/values.ts';

/** A fresh PGlite per test: 30 s, not 5 (vitest.config.ts). */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * A request id (the `command-id` header) and the ids in a request's body are
 * UUIDs, which read the same in capitals and small letters. Any stranger may
 * send one in capitals on a public page. It is refused, saying why (Joel: the
 * request id and the sign-up id both): it changes nothing, sends nothing,
 * never stops the group's other customers, never leaves a member nobody can
 * reach and never counts twice. What was stored that way before stays as it was.
 *
 * Driven over HTTP and asserted on what the customer, the staff's pages and
 * the phone see, and on what the store keeps. A refusal alone never passes:
 * each test ends on the normal request working.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-00000000000c');
const TOKEN = 'request-id-spelling-dev-token';
const staff = { authorization: `Bearer ${TOKEN}` };
const consent = { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: false, sms: false } };
const profile = { name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, language: 'en' } as const;
const phoneNumber = (n: number) => `+6012345${String(6000 + n)}`;
const [ODD_PHONE, NEXT_PHONE] = [phoneNumber(1), phoneNumber(2)];
const passOf = (n: number) => `pass-request-id-spelling-${String(n)}-0000000000000`;
const requestId = (n: number) => `0192a1b2-0000-7abc-8def-${n.toString(16).padStart(12, '0')}`;
const spelt = (id: string, capital: (at: number) => boolean) => Array.from(id, (character, at) => (capital(at) ? character.toUpperCase() : character)).join('');
const ODD_SPELLINGS = [
  ['all capitals', (id: string) => spelt(id, () => true)],
  ['some capitals', (id: string) => spelt(id, (at) => at % 2 === 0)],
  ['one capital', (id: string) => spelt(id, (at) => at === id.indexOf('a'))],
] as const;
const [[, capitals]] = ODD_SPELLINGS;

interface Answer {
  readonly status: number;
  readonly text: string;
  readonly accepted: boolean;
  readonly refusal: string | undefined;
  readonly events: readonly { readonly kind: string; readonly payload: Record<string, unknown> }[];
  readonly rows: readonly Record<string, unknown>[];
  readonly revealed: readonly Record<string, unknown>[];
  readonly issues: readonly { readonly path: string; readonly message: string }[];
}

let cloud: Cloud;
let now: number;
const after = (minutes: number) => (now += minutes * 60_000);

const boot = async (over: Partial<CloudConfig> = {}) => {
  cloud = await buildCloud({
    identityKeySecret: new TextEncoder().encode('crm-request-id-spelling-secret'),
    staffDevToken: { token: TOKEN, staffId: FIXTURE_OWNER, groupId },
    passwordCost: { N: 2, r: 1, p: 1 },
    clock: () => Instant.parse(new Date(now).toISOString()),
    ...over,
  });
};
beforeEach(async () => {
  now = Date.parse('2026-10-19T02:00:00.000Z');
  // What a poll cannot do it reports on stderr; a test asserts what people see instead.
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  await boot();
});
afterEach(async () => {
  await cloud.close();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const call = async (path: string, init: RequestInit = {}): Promise<Answer> => {
  const response = await cloud.app.request(`/api/g/${groupId}/${path}`, init);
  const text = await response.text();
  const { result } = (text.startsWith('{') ? JSON.parse(text) : {}) as { result?: { outcome: string; refusal?: string; events?: Answer['events']; rows?: Answer['rows']; revealed?: Answer['revealed']; issues?: Answer['issues'] } };
  return { status: response.status, text, accepted: result?.outcome === 'accepted', refusal: result?.refusal, events: result?.events ?? [], rows: result?.rows ?? [], revealed: result?.revealed ?? [], issues: result?.issues ?? [] };
};
const post = (command: string, body: unknown, headers: Record<string, string> = {}) => call(`crm/${command}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
const as = (id: string, headers: Record<string, string> = {}) => ({ ...headers, 'command-id': id });
const must = (answer: Answer): Answer => {
  if (!answer.accepted) throw new Error(`answered ${String(answer.status)} ${answer.text}`);
  return answer;
};
/** The group's own loop goes round, as it does every few seconds on a running cloud. */
const aWhile = async () => {
  for (let n = 0; n < 3; n += 1) await cloud.dispatcher.poll();
};
/** Turned away as the sender's mistake, naming the id and what is wrong with it: never taken, never an error page. */
const refused = (answer: Answer, path: 'commandId' | 'challengeId' = 'commandId') => {
  expect({ status: answer.status, accepted: answer.accepted, issues: answer.issues }, answer.text).toEqual({ status: 400, accepted: false, issues: [{ path, message: expect.stringMatching(/small letters/) as string }] });
};
const field = (answer: Answer, name: string, kind?: string) => String((kind === undefined ? answer.events[0] : answer.events.find((event) => event.kind === kind))?.payload[name]);
const show = async (list: string, headers: Record<string, string> = staff) => (await call(`crm/show/${list}`, { headers })).rows;

const codesTo = (phone: string) => (cloud.emulators?.[oneTimeCode.name].observed() ?? []).flatMap((sent) => ((sent.to as unknown) === phone ? [sent.code] : []));
const start = (phone: string, headers: Record<string, string> = {}) => post('start-sign-up', { phone, source: 'poster-a' }, headers);
/** A normal customer: asks, gets one code, types it and is a member. Every step must work. */
const signUp = async (n: number, headers: Record<string, string> = {}) => {
  const challengeId = field(must(await start(phoneNumber(n), headers)), 'challengeId');
  await aWhile();
  const codes = codesTo(phoneNumber(n));
  expect(codes.length, 'codes sent to the customer').toBe(1);
  const details = { ...profile, challengeId, code: codes[0], consent, pass: passOf(n) };
  return { challengeId, details, join: (headers: Record<string, string> = {}) => post('join', details, headers) };
};

const terms = { benefit: { kind: 'amount off', sen: 1_000 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
const aCampaign = async (distribution: object) => {
  const offerId = field(must(await post('publish-offer', { name: 'RM10 off', terms }, staff)), 'offerId');
  return field(must(await post('set-campaign', { offerIds: [offerId], campaign: { name: 'A campaign', distribution, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }, staff)), 'campaignId');
};

/** All the group keeps: every event, what waits to become one, every record of the people it knows (and of `ids`), the staff's lists, and the messages sent. */
const kept = async (ids: readonly string[] = []) => {
  const { events } = await cloud.store.readGroup(groupId, '' as Parameters<typeof cloud.store.readGroup>[1], 10_000);
  const known = new Set([...ids, ...events.flatMap(({ payload }) => ['challengeId', 'memberId'].flatMap((name) => ((payload as Record<string, unknown>)[name] as string | undefined) ?? []))]);
  const records = await Promise.all([...known].flatMap((id) => crm.records.map(async (record) => [record.name, id, await cloud.store.records.get(record, groupId, RecordId.parse(id))] as const)));
  return {
    events,
    waiting: await cloud.store.inbox.waiting(groupId),
    records,
    signUps: await show('sign-ups?limit=500'),
    members: await show('members?limit=500'),
    vouchers: await show('vouchers?limit=500'),
    messages: cloud.emulators?.[oneTimeCode.name].observed().length,
  };
};
/** `odd` requests one after another: each refused as naming `path`, and after the group's loop went round nothing of what it keeps is another. */
const refusedAndUnchanged = async (path: 'commandId' | 'challengeId', odd: readonly (() => Promise<Answer>)[], ids: readonly string[] = []) => {
  await aWhile();
  const before = await kept(ids);
  for (const request of odd) refused(await request(), path);
  await aWhile();
  expect(await kept(ids)).toEqual(before);
};
const kinds = (answer: Answer) => must(answer).events.map((event) => event.kind);

describe('a refused request leaves no trace', () => {
  it("a request with a capital request id is refused clearly, changes nothing, sends nothing, and the customer's normal request right after is accepted at once", async () => {
    await aCampaign({ kind: 'by link', source: 'launch-event' });
    // Controls: the normal way asks, joins and asks again.
    const member = await signUp(0, as(requestId(1)));
    const memberId = field(must(await member.join(as(requestId(2)))), 'memberId');
    must(await start(phoneNumber(0), as(requestId(3))));
    await aWhile();
    const memberCode = codesTo(phoneNumber(0))[1];
    const customer = await signUp(1, as(requestId(4)));
    const { challengeId, code, pass } = customer.details;

    const normal: readonly (readonly [says: string, send: (headers: Record<string, string>) => Promise<Answer>, emits: readonly string[]])[] = [
      ['asks for a code', (id) => start(phoneNumber(2), id), ['sign-up code requested']],
      ['is signed up by staff at the counter', (id) => start(phoneNumber(3), { ...id, ...staff }), ['sign-up code requested']],
      ['types the code', (id) => post('verify-sign-up-code', { challengeId, code, pass }, id), ['sign-up code verified']],
      ['joins', (id) => customer.join(id), ['member joined', 'consent recorded', 'member pass issued']],
      ['signs in', (id) => post('sign-in-member', { challengeId: member.challengeId, code: memberCode, pass: passOf(0) }, id), ['member pass issued']],
      ['enters a campaign', (id) => post('enter-campaign', { source: 'launch-event' }, { ...id, authorization: `Pass ${passOf(0)}` }), ['voucher issued']],
      ['is erased by staff', (id) => post('erase-member', { memberId }, { ...id, ...staff }), ['member erased']],
    ];
    for (const [at, [says, send, emits]] of normal.entries()) {
      const id = requestId(0x100 + at);
      await refusedAndUnchanged('commandId', ODD_SPELLINGS.map(([, odd]) => () => send(as(odd(id)))), [id]);
      const before = (await kept()).events.length;
      expect(kinds(await send(as(id))), says).toEqual(emits);
      expect((await kept()).events.length, says).toBe(before + emits.length);
    }
    await aWhile();
    expect([0, 1, 2, 3].map((n) => codesTo(phoneNumber(n)).length), 'codes sent').toEqual([2, 1, 1, 1]);
    // The log of answers names no request by an id nobody may use: not the refused ones, nor one turned away before the id is looked at (here for its pass).
    expect((await post('enter-campaign', { source: 'launch-event' }, as(capitals(requestId(0x200)), { authorization: `Pass ${passOf(9)}` }))).status).toBe(401);
    const logged = (await call('outcomes?limit=500', { headers: staff })).rows;
    expect(logged.filter((row) => row['outcome'] === 'invalid').map((row) => row['commandId'])).toEqual(normal.flatMap(() => ODD_SPELLINGS.map(() => null)));
    expect(logged.filter((row) => row['outcome'] === 'unauthenticated').map((row) => row['commandId'])).toEqual([null]);
  });

  it('a request for a code sent again with its id in capitals, after the normal one was taken, is refused, not answered as that one, and changes nothing', async () => {
    must(await start(ODD_PHONE, as(requestId(1))));
    await refusedAndUnchanged('commandId', [() => start(ODD_PHONE, as(capitals(requestId(1))))]);
  });

  it("a capital sign-up id is refused clearly on checking the code, joining and signing in, changes nothing, and uses up none of the customer's tries", async () => {
    const { maxAttempts } = DEFAULT_CRM_SETTINGS;
    const tries = Array.from({ length: maxAttempts }, (_, at) => at);
    const wrongFor = (code: unknown) => (code === '000000' ? '111111' : '000000');
    // Control: in small letters every wrong code is a try, and the last one uses them up.
    const spent = await signUp(0, as(requestId(1)));
    for (const at of tries) expect(kinds(await post('verify-sign-up-code', { challengeId: spent.challengeId, code: wrongFor(spent.details.code), pass: passOf(0) })), `try ${String(at)}`).toEqual(['sign-up code rejected']);
    expect((await spent.join()).refusal).toBe('too many attempts');

    const commands = [
      ['verify-sign-up-code', ['sign-up code verified']],
      ['join', ['member joined', 'consent recorded', 'member pass issued']],
      ['sign-in-member', ['member pass issued']],
    ] as const;
    for (const [index, [command, emits]] of commands.entries()) {
      const n = 10 + index;
      const customer = await signUp(n, as(requestId(n)));
      let { code } = customer.details;
      if (command === 'sign-in-member') {
        must(await customer.join());
        must(await start(phoneNumber(n)));
        await aWhile();
        code = codesTo(phoneNumber(n))[1];
      }
      const body = (challengeId: string, typed: unknown) => ({ ...(command === 'join' ? customer.details : { pass: passOf(n) }), challengeId, code: typed });
      const odd = ODD_SPELLINGS.flatMap(([, spelling]) => [...tries.map(() => wrongFor(code)), code].map((typed) => () => post(command, body(spelling(customer.challengeId), typed))));
      await refusedAndUnchanged('challengeId', odd);
      // Every try but the last is spent on purpose: the last one, with the right code, still works.
      for (const left of tries.slice(1)) expect(kinds(await post(command, body(customer.challengeId, wrongFor(code)))), `${command}, try ${String(left)}`).toEqual(['sign-up code rejected']);
      expect(kinds(await post(command, body(customer.challengeId, code))), command).toEqual(emits);
    }
  });
});

describe('what is already stored under an odd id', () => {
  /** A customer's command as the cloud took it before capitals were refused: decided by crm and stored under `id` as it was spelt. */
  const storedBefore = (kind: 'start sign-up' | 'join', body: object, id: string) =>
    cloud.store.withGroupStream(groupId, async (tx) => {
      const { command } = crm.commands[kind];
      const handler = cloud.registry.commandKind(kind)?.feature.decider[kind];
      if (handler === undefined) throw new Error(`no handler for '${kind}'`);
      const commandId = CommandId.parse(id);
      const actor = { kind: 'customer' } as const;
      const issued = { kind, body: command.schema.parse(body), commandId, groupId, actor, issuedAt: Instant.parse(new Date(now).toISOString()) };
      const first = await tx.load(groupId, handler.load(issued));
      const state = handler.thenLoad === undefined ? first : { ...first, ...(await tx.load(groupId, handler.thenLoad(first, issued))) };
      const decision = handler.decide(state, issued);
      if (decision.outcome === 'refused') throw new Error(decision.refusal);
      const head = await tx.head();
      const events = (decision.events as readonly Emitted<string, number, unknown, KindTraits>[]).map((event, at) => ({ ...event, eventId: EventId.parse(requestId(0x9000 + head + at)), streamId: groupId, commandId, groupId, actor, eventTime: issued.issuedAt }));
      const stored = await tx.append(events);
      await tx.writeRecords(groupId, decision.records as readonly RecordWrite[]);
      await tx.project(cloud.registry.projections(), stored);
      return stored;
    });
  const recordsOf = (id: string) => Promise.all(crm.records.map(async (record) => [record.name, await cloud.store.records.get(record, groupId, RecordId.parse(id))] as const));
  const byPhone = async (phone: string) => (await show(`members?phone=${encodeURIComponent(phone)}`)).map((row) => row['memberId']);
  const details = (memberId: string) => post('reveal-member-details', { purpose: 'page', memberIds: [memberId] }, staff);

  it('a member and a sign-up already stored under an odd id still show to staff, and staff can reveal and erase them as today', async () => {
    const [memberId, challengeId, small] = [capitals(requestId(1)), capitals(requestId(2)), requestId(1)];
    await aCampaign({ kind: 'on join' });
    // Control: a member of the normal spelling, revealed and erased by staff.
    const normalId = field(must(await (await signUp(0)).join()), 'memberId');
    expect(must(await post('reveal-member-phone', { memberId: normalId }, staff)).revealed).toEqual([{ memberId: normalId, phone: phoneNumber(0) }]);
    expect(kinds(await post('erase-member', { memberId: normalId }, staff))).toEqual(['member erased']);

    const customer = await signUp(1);
    expect((await storedBefore('join', customer.details, memberId)).map((event) => event.kind)).toEqual(['member joined', 'consent recorded', 'voucher issued', 'member pass issued']);
    // A day on, the sign-up they joined by is swept, and they ask for a code with an odd id.
    after(25 * 60);
    await aWhile();
    expect((await storedBefore('start sign-up', { phone: ODD_PHONE, source: 'poster-a' }, challengeId)).map((event) => event.payload)).toMatchObject([{ challengeId }]);
    await aWhile();

    const masked = '+6012****001';
    const memberRow = async () => (await show('members?limit=500')).filter((row) => row['memberId'] === memberId);
    const signUpRow = () => show(`sign-ups?challengeId=${challengeId}`);
    expect((await show('sign-ups?limit=500')).filter((row) => row['challengeId'] === challengeId).length).toBe(1);
    expect(await memberRow()).toMatchObject([{ memberId, vouchers: 1, erased: false, identity: { phone: masked, name: 'Aina' } }]);
    expect(await show(`members?memberId=${memberId}`)).toEqual(await memberRow());
    expect(await signUpRow()).toMatchObject([{ challengeId, codesRequested: 1, joinedAs: null, identity: { phone: masked } }]);
    expect((await show('vouchers?limit=500')).filter((row) => row['memberId'] === memberId).length).toBe(1);
    expect(must(await post('reveal-member-phone', { memberId }, staff)).revealed).toEqual([{ memberId, phone: ODD_PHONE }]);
    expect(must(await details(memberId)).revealed).toEqual([{ memberId, gender: 'female', yearOfBirth: 1996, birthMonth: 9 }]);
    // As today, only the stored spelling names them: the small letters name nobody, and neither do their phone and their pass.
    for (const command of ['reveal-member-phone', 'erase-member']) expect((await post(command, { memberId: small }, staff)).refusal, command).toBe('not a member');
    expect(await byPhone(ODD_PHONE)).toEqual([]);
    expect(await show('vouchers', { authorization: `Pass ${passOf(1)}` })).toEqual([]);

    expect(must(await post('erase-member', { memberId }, staff)).events.map(({ kind, payload }) => [kind, payload])).toEqual([['member erased', { memberId }]]);
    expect(await memberRow()).toMatchObject([{ memberId, erased: true, identity: { phone: null, name: null } }]);
    expect(await signUpRow()).toMatchObject([{ challengeId, identity: { phone: null } }]);
    for (const id of [memberId, challengeId]) expect(await recordsOf(id)).toEqual(crm.records.map((record) => [record.name, null]));
    expect((await post('reveal-member-phone', { memberId }, staff)).refusal).toBe('member erased');
    expect(must(await details(memberId)).revealed).toEqual([{ memberId, gender: null, yearOfBirth: null, birthMonth: null }]);
  });
});

describe('a normal request works as before', () => {
  it('a small-letter request id names what it made, its retry gets the same answer, and an id that is none is refused', async () => {
    const asked = must(await start(ODD_PHONE, as(requestId(1))));
    expect(field(asked, 'challengeId')).toBe(requestId(1));
    expect(must(await start(ODD_PHONE, as(requestId(1)))).events).toEqual(asked.events);
    await aWhile();
    expect(codesTo(ODD_PHONE).length).toBe(1);

    const details = { ...profile, challengeId: requestId(1), code: codesTo(ODD_PHONE)[0], consent };
    const joined = must(await post('join', details, as(requestId(2))));
    expect(field(joined, 'memberId')).toBe(requestId(2));
    expect(must(await post('join', details, as(requestId(2)))).events).toEqual(joined.events);

    const none = await start(NEXT_PHONE, as('not-an-id'));
    expect({ status: none.status, accepted: none.accepted }).toEqual({ status: 400, accepted: false });
    must(await start(NEXT_PHONE));
    await aWhile();
    expect(codesTo(NEXT_PHONE).length).toBe(1);
  });
});
