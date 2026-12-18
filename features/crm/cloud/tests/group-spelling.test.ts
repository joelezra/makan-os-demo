import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as pathJoin } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, pgliteSql, type Cloud, type CloudConfig } from '@makan/cloud';
import { signedIn } from '@makan/cloud/testing';
import { oneTimeCode } from '../../../../seams/one-time-code/port/index.ts';
import { DEFAULT_CRM_SETTINGS } from '../../domain/values.ts';

/** A fresh PGlite per test, and up to eight sign-ups in each: 30 s, not 5 (vitest.config.ts). */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * A group id is a UUID, which reads the same in capitals and small letters,
 * so a link or a request that spells it any other way than small letters is
 * refused where it arrives, with a clear answer, and does nothing (Joel,
 * 2026-12-01): one member per phone (fnb-pos mvp.md, "CRM at the pilot", live
 * item 4 and rule 8), its code limits (Joel, 2026-10-29) and its customers'
 * codes hold, and the normal spelling works as it did.
 *
 * The refusal itself, on every route, every caller and three odd spellings,
 * is features/organisation/cloud/tests/group-spelling.test.ts. Here, driven
 * over HTTP as a customer and staff: one phone in two groups, and what a
 * capital link stored before the fix.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-00000000000c');
const otherGroup = GroupId.parse('0192a1b2-0000-7000-8000-00000000000d');
const TOKEN = 'group-spelling-dev-token';
const staff = { authorization: `Bearer ${TOKEN}` };
const PHONE = '+60123456789';
const phoneNumber = (n: number) => `+6012345${String(6000 + n)}`;
const passOf = (n: number) => `pass-group-spelling-${String(n)}-000000000000000`;
const consent = { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: false, sms: false } };
const profile = { name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, language: 'en' } as const;

const CAPITALS = groupId.toUpperCase();

interface Answer {
  readonly status: number;
  readonly accepted: boolean;
  readonly outcome: string | undefined;
  readonly issues: readonly { readonly path: string; readonly message: string }[];
  readonly refusal: string | undefined;
  readonly events: readonly { readonly kind: string; readonly payload: Record<string, unknown> }[];
  readonly rows: readonly Record<string, unknown>[];
}

let cloud: Cloud;
let now: number;
/** Move the clock on; commands in between happen at one moment. */
const after = (seconds: number) => (now += seconds * 1_000);
const A_WHILE = 11 * 60; // past the 30 s between codes and the 10 minutes they are counted in

const boot = async (over: Partial<CloudConfig> = {}) => {
  cloud = await buildCloud({
    identityKeySecret: new TextEncoder().encode('crm-group-spelling-secret'),
    staffDevToken: { token: TOKEN, staffId: FIXTURE_OWNER, groupId },
    passwordCost: { N: 2, r: 1, p: 1 },
    clock: () => Instant.parse(new Date(now).toISOString()),
    ...over,
  });
};
beforeEach(() => {
  now = Date.parse('2026-10-19T02:00:00.000Z');
});
afterEach(async () => {
  await cloud.close();
});

/** What the group holds and has sent: its events, whichever stream they are on, and the messages that left. */
const kept = async () => ({ events: String((await cloud.store.readGroup(groupId, '' as Parameters<typeof cloud.store.readGroup>[1], 10_000)).events.length), messages: String(codesSentTo()) });
const call = async (spelling: string, path: string, init: RequestInit): Promise<Answer> => {
  const response = await cloud.app.request(`/api/g/${spelling}/${path}`, init);
  const { result } = (await response.json().catch(() => ({}))) as { result?: { outcome: string; refusal?: string; issues?: Answer['issues']; events?: Answer['events']; rows?: Answer['rows'] } };
  return { status: response.status, accepted: result?.outcome === 'accepted', outcome: result?.outcome, issues: result?.issues ?? [], refusal: result?.refusal, events: result?.events ?? [], rows: result?.rows ?? [] };
};
const post = (spelling: string, command: string, body: unknown, headers: Record<string, string> = {}, feature = 'crm') =>
  call(spelling, `${feature}/${command}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
const mustPost = async (command: string, body: unknown, headers: Record<string, string> = staff, feature = 'crm', group: string = groupId): Promise<Answer> => {
  const answer = await post(group, command, body, headers, feature);
  if (!answer.accepted) throw new Error(`${command} was answered ${JSON.stringify(answer)}`);
  return answer;
};
const idOf = (answer: Answer, field: string, kind?: string) => String((kind === undefined ? answer.events[0] : answer.events.find((event) => event.kind === kind))?.payload[field]);
/** What staff see on a page of the group, read the normal way. */
const show = async (list: string, headers: Record<string, string> = staff, group: string = groupId) => (await call(group, `crm/show/${list}`, { headers })).rows;
const usable = async () => (await show('vouchers?limit=500')).filter((voucher) => voucher['status'] === 'usable');
/** What staff count: the members on the Members page and the vouchers that can be used. */
const counted = async () => ({ members: (await show('members?limit=500')).length, usableVouchers: (await usable()).length });

const terms = { benefit: { kind: 'amount off', sen: 1_000 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
const aCampaign = async (distribution: object, limits: { cap?: number; budgetSen?: number } = {}, headers: Record<string, string> = staff, group: string = groupId) => {
  const offerId = idOf(await mustPost('publish-offer', { name: 'RM10 off', terms }, headers, 'crm', group), 'offerId');
  const campaign = { name: 'A campaign', distribution, entry: { from: '2026-01-01', until: null, window: null }, cap: limits.cap ?? null, budgetSen: limits.budgetSen ?? null };
  return { offerId, campaignId: idOf(await mustPost('set-campaign', { offerIds: [offerId], campaign }, headers, 'crm', group), 'campaignId') };
};

/** Wait for the code an accepted request woke: a call for a run in flight joins it (dispatcher.ts). A refused one woke nothing. */
const settle = async (spelling: string, answer: Answer) => {
  if (answer.accepted) await cloud.dispatcher.runOnce(GroupId.parse(spelling));
};
/** Ask for a code and wait for it to go out. */
const ask = async (spelling: string, phone: string, extra: object = {}) => {
  const asked = await start(spelling, phone, extra);
  await settle(spelling, asked);
  return asked;
};
const start = (spelling: string, phone: string, extra: object = {}) => post(spelling, 'start-sign-up', { phone, source: 'poster-a', ...extra });
/** The last code the phone was sent, or null for none. */
const codeFor = async (phone: string) => {
  const answer = await cloud.app.request(`/__emulator/one-time-code/${encodeURIComponent(phone)}`);
  return answer.status === 200 ? ((await answer.json()) as { code: string }).code : null;
};
const isTo = (message: { readonly to: unknown }, phone: string) => message.to === phone;
const codesSentTo = (phone?: string) => (cloud.emulators?.[oneTimeCode.name].observed() ?? []).filter((sent) => phone === undefined || isTo(sent, phone)).length;
const joining = (challengeId: string | null, code: string | null, extra: object = {}) => ({ ...profile, challengeId, code, consent, ...extra });
/** Ask for a code and join with it. */
const signUp = async (spelling: string, phone: string, extra: { start?: object; join?: object } = {}) => {
  after(A_WHILE);
  const asked = await ask(spelling, phone, extra.start);
  const joined = await post(spelling, 'join', joining(asked.accepted ? idOf(asked, 'challengeId') : null, await codeFor(phone), extra.join));
  await settle(spelling, joined);
  return joined;
};
const erase = async (memberId: string) => mustPost('erase-member', { memberId });

describe('one phone is one member with one joining voucher', () => {
  beforeEach(async () => {
    await boot();
    await aCampaign({ kind: 'on join' });
  });

  it('the same phone in two different groups is a member of each, with a joining voucher of each', async () => {
    const owner = await signedIn(cloud, { email: 'owner@example.com', password: 'a-long-enough-password', groupId: otherGroup, role: 'owner' });
    await aCampaign({ kind: 'on join' }, {}, owner.headers, otherGroup);
    expect((await signUp(groupId, PHONE)).accepted).toBe(true);
    expect((await signUp(otherGroup, PHONE)).accepted).toBe(true);
    expect(await counted()).toEqual({ members: 1, usableVouchers: 1 });
    expect(await show('members', owner.headers, otherGroup)).toHaveLength(1);
    expect((await show('vouchers', owner.headers, otherGroup)).map((voucher) => voucher['status'])).toEqual(['usable']);
  });
});

describe('what was stored through an odd spelling before it was refused', () => {
  it('a member who joined through a capital link before the fix is still on the staff pages and can still be erased, and the other customers sign up as before', async () => {
    const dataDir = mkdtempSync(pathJoin(tmpdir(), 'makan-group-spelling-'));
    try {
      await boot({ dataDir });
      await aCampaign({ kind: 'on join' });
      expect((await signUp(groupId, phoneNumber(1), { join: { pass: passOf(1) } })).accepted).toBe(true);
      const normalEvents = Number((await kept()).events);
      const old = await signUp(groupId, phoneNumber(2), { join: { pass: passOf(2) } });
      const oldMember = idOf(old, 'memberId');
      const voucherId = idOf(old, 'voucherId', 'voucher issued');
      const oldSignUp = idOf(await ask(groupId, phoneNumber(3)), 'challengeId');
      const pages = async () => ({
        members: await show('members?limit=500'),
        vouchers: await show('vouchers?limit=500'),
        signUp: await show(`sign-ups?challengeId=${oldSignUp}`),
        theLog: (await call(groupId, 'outcomes', { headers: staff })).rows,
      });
      const before = await pages();
      expect(before.members.map((row) => (row['identity'] as { phone: string } | undefined)?.phone).sort()).toEqual(['+6012****001', '+6012****002']);
      expect(before.vouchers.map((row) => row['voucherId'])).toContain(voucherId);
      expect(before.signUp).toHaveLength(1);

      // The second member and the third phone's sign-up, as main kept them for a capital link: on the capitals' own stream, under keys the normal spelling does not make.
      await cloud.close();
      const sql = await pgliteSql(dataDir);
      await sql.exec('alter table events disable trigger all');
      await sql.query('update events set stream_id = $1, sequence = sequence - $2::bigint where stream_id = $3 and sequence > $2::bigint', [CAPITALS, normalEvents, groupId]);
      await sql.exec('alter table events enable trigger all');
      await sql.query('insert into stream_heads (stream_id, head) select $1, count(*) from events where stream_id = $1', [CAPITALS]);
      await sql.query('update stream_heads set head = $2::bigint where stream_id = $1', [groupId, normalEvents]);
      const moved = await sql.query(
        `update record_identities set identity_key = decode(md5(encode(identity_key, 'hex')) || md5('capitals'), 'hex')
          where id in (select distinct (payload ->> 'challengeId')::uuid from events where stream_id = $1 and payload ? 'challengeId') or id = $2::uuid returning id`,
        [CAPITALS, oldMember],
      );
      expect(moved.length).toBeGreaterThan(2);
      const [onCapitals] = await sql.query<{ n: number }>('select count(*)::int as n from events where stream_id = $1', [CAPITALS]);
      expect(onCapitals?.n).toBeGreaterThan(3);
      // A deploy that changes a page rebuilds it from every event, the old ones too.
      await sql.exec('delete from projection_builds');
      await sql.end();
      await boot({ dataDir });

      expect(await pages()).toEqual(before);
      expect((await signUp(groupId, phoneNumber(1))).refusal).toBe('already a member');
      expect((await show('vouchers', { authorization: `Pass ${passOf(1)}` })).length).toBe(1);
      expect((await signUp(groupId, phoneNumber(4))).accepted).toBe(true);
      expect(await counted()).toEqual({ members: 3, usableVouchers: 3 });
      await erase(oldMember);
      const erased = (await show('members?limit=500')).find((row) => row['memberId'] === oldMember);
      expect(erased).toMatchObject({ erasedAt: new Date(now).toISOString(), identity: { phone: null } });
    } finally {
      await cloud.close().catch(() => undefined);
      rmSync(dataDir, { recursive: true, force: true });
      await boot(); // for the afterEach to close
    }
  });
});
