import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GroupId, Instant, RecordId } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { feature as crm } from '../../domain/index.ts';
import { DEFAULT_CRM_SETTINGS } from '../../domain/values.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

/**
 * Tests here boot a fresh PGlite (WebAssembly Postgres plus migrations: 0.6 s
 * alone, several times that on a busy machine), so tests and hooks in this
 * file get 15 s, not 5 s and 10 s; a hang still goes red (vitest.config.ts).
 */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * crm through the cloud as the public page and the command center reach it:
 * buildCloud's routes over HTTP (Hono's app.request), the one-time code
 * seam on its emulator. The cloud's own mechanics are tested on fixture
 * features in packages/cloud/tests; this is what crm's manifest makes of them.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staffId = FIXTURE_OWNER;
const TOKEN = 'dev-token-0123456789abcdef';
const PHONE = '+60123456789';
const consent = { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: true, sms: false } };
const staff = { authorization: `Bearer ${TOKEN}` };
/** What a join must give besides the code and consent: a name, a gender, a birthday and a year of birth. */
const profile = { name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, language: 'zh' } as const;

let cloud: Cloud;
let at = 0;
beforeEach(async () => {
  at = Date.parse('2026-10-19T02:00:00.000Z');
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('crm-cloud-test-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, clock: () => Instant.parse(new Date(at).toISOString()), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
});
afterEach(async () => {
  await cloud.close();
});

interface Answer {
  readonly status: number;
  readonly body: { readonly ok: boolean; readonly result: { readonly outcome: string; readonly refusal?: string; readonly events?: readonly { kind: string; payload: Record<string, unknown> }[]; readonly rows?: readonly Record<string, unknown>[] } };
}
const call = async (path: string, init: RequestInit = {}): Promise<Answer> => {
  at += 31_000;
  const response = await cloud.app.request(path, init);
  return { status: response.status, body: (await response.json()) as Answer['body'] };
};
const command = (name: string, body: unknown, headers: Record<string, string> = {}) =>
  call(`/api/g/${groupId}/crm/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
const kinds = (answer: Answer) => answer.body.result.events?.map((e) => e.kind);

const bowl = (validity: object = { kind: 'no end' }) => ({ benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity, startsOn: null, orderTypes: ['dine in', 'takeaway'] });
const onJoining = { name: 'Opening voucher', distribution: { kind: 'on join' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null };

/** Staff set a campaign that gives a voucher to everyone who joins, as the owner would: no campaign is built in. */
async function giveOnJoining(post: (name: string, body: unknown, headers?: Record<string, string>) => unknown, validity?: object): Promise<void> {
  const published = await post('publish-offer', { name: 'Opening voucher', terms: bowl(validity) }, staff);
  const body = (published instanceof Response ? await published.json() : (published as Answer).body) as Answer['body'];
  await post('set-campaign', { offerIds: [body.result.events?.[0]?.payload['offerId']], campaign: onJoining }, staff);
}

/** The code the emulator "sent" to `phone`, once the process ran. */
async function codeFor(phone: string): Promise<string> {
  await cloud.dispatcher.runOnce(groupId);
  return ((await (await cloud.app.request(`/__emulator/one-time-code/${encodeURIComponent(phone)}`)).json()) as { code: string }).code;
}

describe('crm over HTTP', () => {
  it('the public sign-up as a customer: start, the code sent, a wrong code, the right code, then "already a member" only after the right code; the phone never comes back', async () => {
    await giveOnJoining(command);
    const started = await command('start-sign-up', { phone: '+60 12-345 6789', source: 'poster-a' });
    expect(started).toMatchObject({ status: 200, body: { ok: true } });
    expect(kinds(started)).toEqual(['sign-up code requested']);
    const challengeId = started.body.result.events?.[0]?.payload['challengeId'];

    expect(await codeFor(PHONE)).toBe('123456');
    expect(kinds(await command('join', { ...profile, challengeId, code: '654321', consent }))).toEqual(['sign-up code rejected']);
    const joined = await command('join', { ...profile, challengeId, code: '123456', name: 'Aina', consent });
    expect(kinds(joined)).toEqual(['member joined', 'consent recorded', 'voucher issued']);

    expect(kinds(await command('start-sign-up', { phone: PHONE, source: 'poster-b' }))).toEqual(['sign-up code requested']);
    expect(await codeFor(PHONE)).toBe('123456');
    const refused = await command('join', { ...profile, challengeId, code: '123456', consent });
    expect(refused).toMatchObject({ status: 409, body: { ok: false, result: { outcome: 'refused', refusal: 'already a member' } } });
    expect(JSON.stringify([started, joined, refused])).not.toContain('123456789');
  });

  it('staff read member rows with the member record joined: the masked phone and the name, nothing else of it; sign-up rows none in bulk, and read by challenge id the masked phone of their phone challenge and nothing else', async () => {
    const started = await command('start-sign-up', { phone: PHONE, source: 'poster-a' });
    const challengeId = String(started.body.result.events?.[0]?.payload['challengeId']);
    await command('join', { ...profile, challengeId, code: await codeFor(PHONE), name: 'Aina', gender: 'female', yearOfBirth: 1994, birthday: { day: 7, month: 3 }, consent });
    const members = await call(`/api/g/${groupId}/crm/show/members`, { headers: staff });
    expect(members.body.result.rows).toMatchObject([{ source: 'poster-a', identity: { phone: '+6012****789', name: 'Aina' } }]);
    expect(JSON.stringify(members)).not.toContain('"day"');
    const signUps = await call(`/api/g/${groupId}/crm/show/sign-ups`, { headers: staff });
    expect(signUps.body.result.rows?.[0]).not.toHaveProperty('identity');
    const signUp = await call(`/api/g/${groupId}/crm/show/sign-ups?challengeId=${challengeId}`, { headers: staff });
    expect(signUp.body.result.rows).toMatchObject([{ source: 'poster-a', identity: { phone: '+6012****789', name: null } }]);
    expect(JSON.stringify([members, signUps, signUp])).not.toContain('3456789');
  });

  it('a member reads their own name and masked phone with their pass, and no one else\'s: another pass reads only its own', async () => {
    const OTHER = '+60198765432';
    const passA = 'pass-identity-aina-000000000000000000';
    const passB = 'pass-identity-ben-0000000000000000000';
    for (const [phone, name, pass] of [[PHONE, 'Aina', passA], [OTHER, 'Ben', passB]] as const) {
      const started = await command('start-sign-up', { phone, source: 'poster-a' });
      await command('join', { ...profile, challengeId: started.body.result.events?.[0]?.payload['challengeId'], code: await codeFor(phone), name, consent, pass });
    }
    const aina = await call(`/api/g/${groupId}/crm/show/invites`, { headers: { authorization: `Pass ${passA}` } });
    expect(aina.body.result.rows).toMatchObject([{ identity: { phone: '+6012****789', name: 'Aina' } }]);
    const ben = await call(`/api/g/${groupId}/crm/show/invites`, { headers: { authorization: `Pass ${passB}` } });
    expect(ben.body.result.rows).toMatchObject([{ identity: { phone: '+6019****432', name: 'Ben' } }]);
    expect(JSON.stringify(ben)).not.toContain('Aina');
    expect(JSON.stringify([aina, ben])).not.toMatch(/3456789|8765432/);
  });

  it('staff erase a member (ruling 8): the log names the id only, the staff row shows no phone or name, and the same phone gets no second voucher', async () => {
    const started = await command('start-sign-up', { phone: PHONE, source: 'poster-a' });
    const joined = await command('join', { ...profile, challengeId: started.body.result.events?.[0]?.payload['challengeId'], code: await codeFor(PHONE), name: 'Aina', birthday: { day: 7, month: 3 }, consent });
    const memberId = joined.body.result.events?.[0]?.payload['memberId'];

    expect((await command('erase-member', { memberId })).body.result.outcome).toBe('not allowed'); // a customer may not: no self-service
    const erased = await command('erase-member', { memberId }, staff);
    expect(erased.body.result.events?.map((e) => ({ kind: e.kind, payload: e.payload }))).toEqual([{ kind: 'member erased', payload: { memberId } }]);

    const members = await call(`/api/g/${groupId}/crm/show/members`, { headers: staff });
    expect(members.body.result.rows).toMatchObject([{ memberId, identity: { phone: null, name: null }, erasedAt: expect.any(String) as unknown }]);
    expect(JSON.stringify(members)).not.toContain('Aina');
    expect(await command('erase-member', { memberId }, staff)).toMatchObject({ status: 409, body: { result: { refusal: 'member erased' } } });

    const again = await command('start-sign-up', { phone: PHONE, source: 'poster-b' });
    expect(kinds(again)).toEqual(['sign-up code requested']);
    const rejoin = await command('join', { ...profile, challengeId: again.body.result.events?.[0]?.payload['challengeId'], code: await codeFor(PHONE), consent });
    expect(rejoin).toMatchObject({ status: 409, body: { ok: false, result: { outcome: 'refused', refusal: 'member erased' } } });
    // The new challenge holds the phone for a day; no record may link it to the erased member.
    const againId = RecordId.parse(again.body.result.events?.[0]?.payload['challengeId']);
    const erasedId = RecordId.parse(memberId);
    for (const record of crm.records) {
      for (const id of [againId, erasedId]) {
        const data = await cloud.store.records.get(record, groupId, id);
        expect(JSON.stringify(data)).not.toContain(erasedId);
      }
    }
    const after = await call(`/api/g/${groupId}/crm/show/members`, { headers: staff });
    expect(after.body.result.rows).toHaveLength(1);
  });

  it('the member pass: a member reads only their own vouchers with it; signing in on another device retires it; erasure retires the new one', async () => {
    await giveOnJoining(command);
    const firstPass = 'pass-first-device-0000000000000000';
    const secondPass = 'pass-other-device-0000000000000000';
    const asPass = (pass: string) => ({ authorization: `Pass ${pass}` });
    const joinWith = async (phone: string, pass?: string) => {
      const challengeId = (await command('start-sign-up', { phone, source: 'poster-a' })).body.result.events?.[0]?.payload['challengeId'];
      return { challengeId, joined: await command('join', { ...profile, challengeId, code: await codeFor(phone), consent, ...(pass !== undefined && { pass }) }) };
    };
    const { joined } = await joinWith(PHONE, firstPass);
    expect(kinds(joined)).toEqual(['member joined', 'consent recorded', 'voucher issued', 'member pass issued']);
    const memberId = joined.body.result.events?.[0]?.payload['memberId'];
    await joinWith('+60123456700');

    const mine = await call(`/api/g/${groupId}/crm/show/vouchers`, { headers: asPass(firstPass) });
    expect(mine.status).toBe(200);
    expect(mine.body.result.rows?.map((row) => row['memberId'])).toEqual([memberId]);
    expect((await call(`/api/g/${groupId}/crm/show/members`, { headers: asPass(firstPass) })).status).toBe(403);
    expect((await call(`/api/g/${groupId}/crm/show/vouchers`, { headers: asPass('pass-nobody-holds-00000000000000000') })).status).toBe(401);

    const again = await command('start-sign-up', { phone: PHONE, source: 'poster-a' });
    const challengeId = again.body.result.events?.[0]?.payload['challengeId'];
    const code = await codeFor(PHONE);
    expect((await command('join', { ...profile, challengeId, code, consent })).body.result.refusal).toBe('already a member');
    expect(kinds(await command('sign-in-member', { challengeId, code, pass: secondPass }))).toEqual(['member pass issued']);
    expect((await call(`/api/g/${groupId}/crm/show/vouchers`, { headers: asPass(firstPass) })).status).toBe(401);
    expect((await call(`/api/g/${groupId}/crm/show/vouchers`, { headers: asPass(secondPass) })).status).toBe(200);

    const passRecord = crm.memberPass?.record;
    if (passRecord === undefined) throw new Error('crm declares no member pass');
    const passes = await cloud.store.records.get(passRecord, groupId, RecordId.parse(memberId));
    expect(JSON.stringify(passes)).not.toContain(secondPass);
    expect(kinds(await command('erase-member', { memberId }, staff))).toEqual(['member erased']);
    expect((await call(`/api/g/${groupId}/crm/show/vouchers`, { headers: asPass(secondPass) })).status).toBe(401);
  });

  it('staff find a member by phone in any country code (a number without one is read as Malaysian); the answer is the member row, the phone masked', async () => {
    const challengeId = (await command('start-sign-up', { phone: '+44 7911 123456', source: 'poster-a' })).body.result.events?.[0]?.payload['challengeId'];
    const joined = await command('join', { ...profile, challengeId, code: await codeFor('+447911123456'), consent });
    const memberId = joined.body.result.events?.[0]?.payload['memberId'];
    const local = await call(`/api/g/${groupId}/crm/show/members?phone=${encodeURIComponent('07911 123456')}`, { headers: staff });
    expect(local).toMatchObject({ status: 400, body: { result: { outcome: 'invalid' } } });
    const byInternational = await call(`/api/g/${groupId}/crm/show/members?phone=${encodeURIComponent('+44 7911 123456')}`, { headers: staff });
    expect(byInternational.body.result.rows?.map((row) => row['memberId'])).toEqual([memberId]);
    expect(JSON.stringify(byInternational.body)).not.toContain('7911123456');
    const nobody = await call(`/api/g/${groupId}/crm/show/members?phone=${encodeURIComponent('+60 12 999 9999')}`, { headers: staff });
    expect(nobody.body.result.rows).toEqual([]);
    expect((await call(`/api/g/${groupId}/crm/show/members?phone=${encodeURIComponent('+44 7911 123456')}`)).status).toBe(403);
  });

  it('the lapse schedule records a voucher past its last day as lapsed when the cloud polls, once', async () => {
    let now = '2026-10-19T02:00:00.000Z';
    const timed = await buildCloud({ identityKeySecret: new TextEncoder().encode('crm-lapse-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, clock: () => Instant.parse(now), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    const post = (name: string, body: unknown, headers: Record<string, string> = {}) =>
      timed.app.request(`/api/g/${groupId}/crm/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
    await giveOnJoining(post, { kind: 'days', days: 1 });
    const started = (await (await post('start-sign-up', { phone: PHONE, source: 'poster-a' })).json()) as Answer['body'];
    await timed.dispatcher.runOnce(groupId);
    const code = ((await (await timed.app.request(`/__emulator/one-time-code/${encodeURIComponent(PHONE)}`)).json()) as { code: string }).code;
    await post('join', { ...profile, challengeId: started.result.events?.[0]?.payload['challengeId'], code, consent });
    const status = async () => ((await (await timed.app.request(`/api/g/${groupId}/crm/show/vouchers`, { headers: staff })).json()) as Answer['body']).result.rows?.[0]?.['status'];

    await timed.dispatcher.poll();
    expect(await status()).toBe('usable');
    now = '2026-10-20T17:00:00.000Z';
    await timed.dispatcher.poll();
    expect(await status()).toBe('lapsed');
    const lapses = await timed.store.readStream(groupId, 0, 100);
    expect(lapses.filter((e) => e.kind === 'voucher lapsed')).toHaveLength(1);
    await timed.close();
  });

  it('close lets the send a sign-up woke end, or leaves it unsent for the next instance: nothing is reported, and the code is sent once', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'makan-close-'));
    const secret = new TextEncoder().encode('crm-cloud-test-secret');
    const write = vi.spyOn(process.stderr, 'write');
    try {
      const closing = await buildCloud({ identityKeySecret: secret, dataDir, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
      await closing.store.groups.open(groupId, Instant.parse('2026-10-19T02:00:00.000Z'));
      // The emulator takes 2 s to send, so the run the commit wakes is still in flight when the cloud closes.
      await closing.app.request('/__emulator/one-time-code/arm', { method: 'POST', body: JSON.stringify({ scenario: 'delayed' }) });
      const started = await closing.app.request(`/api/g/${groupId}/crm/start-sign-up`, { method: 'POST', body: JSON.stringify({ phone: PHONE, source: 'poster-a' }), headers: { 'content-type': 'application/json' } });
      expect(started.status).toBe(200);
      await closing.close();
      expect(write.mock.calls.map(([line]) => String(line)).filter((line) => line.startsWith('dispatcher:'))).toEqual([]);

      const reopened = await buildCloud({ identityKeySecret: secret, dataDir, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
      await reopened.dispatcher.runOnce(groupId);
      const events = await reopened.store.readStream(groupId, 0, 100);
      await reopened.close();
      expect(events.map((e) => e.kind)).toEqual(['sign-up code requested', 'sign-up code sent']);
    } finally {
      write.mockRestore();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('close ends a run after the send in flight, within its budget: the sends still queued are left for the next instance', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'makan-close-'));
    const secret = new TextEncoder().encode('crm-cloud-test-secret');
    const phones = ['+60123456781', '+60123456782', '+60123456783', '+60123456784', '+60123456785'];
    try {
      const closing = await buildCloud({ identityKeySecret: secret, dataDir, wakeDispatcher: false, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
      await closing.store.groups.open(groupId, Instant.parse('2026-10-19T02:00:00.000Z'));
      await closing.app.request('/__emulator/one-time-code/arm', { method: 'POST', body: JSON.stringify({ scenario: 'delayed' }) });
      for (const phone of phones) {
        const started = await closing.app.request(`/api/g/${groupId}/crm/start-sign-up`, { method: 'POST', body: JSON.stringify({ phone, source: 'poster-a' }), headers: { 'content-type': 'application/json' } });
        expect(started.status).toBe(200);
      }
      // Five sends of 2 s each queue behind one run: 10 s, past Cloud Run's 10 s SIGTERM window.
      const run = closing.dispatcher.runOnce(groupId);
      await vi.waitFor(async () => {
        expect((await closing.app.request(`/__emulator/one-time-code/${encodeURIComponent(phones[0] ?? '')}`)).status).toBe(200);
      });
      const at = performance.now();
      await closing.close();
      await run;
      expect(performance.now() - at).toBeLessThan(3_000);

      const reopened = await buildCloud({ identityKeySecret: secret, dataDir, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
      const sent = async () => (await reopened.store.readStream(groupId, 0, 100)).filter((e) => e.kind === 'sign-up code sent').length;
      expect(await sent()).toBe(1);
      await reopened.dispatcher.runOnce(groupId);
      expect(await sent()).toBe(phones.length);
      await reopened.close();
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('close waits for the dispatcher no longer than its budget, then ends the database anyway and says so', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const closing = await buildCloud({ identityKeySecret: new TextEncoder().encode('crm-cloud-test-secret'), wakeDispatcher: false, stopBudgetMs: 200, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
      await closing.store.groups.open(groupId, Instant.parse('2026-10-19T02:00:00.000Z'));
      await closing.app.request('/__emulator/one-time-code/arm', { method: 'POST', body: JSON.stringify({ scenario: 'delayed' }) });
      await closing.app.request(`/api/g/${groupId}/crm/start-sign-up`, { method: 'POST', body: JSON.stringify({ phone: PHONE, source: 'poster-a' }), headers: { 'content-type': 'application/json' } });
      const run = closing.dispatcher.runOnce(groupId).catch(() => undefined);
      await vi.waitFor(async () => {
        expect((await closing.app.request(`/__emulator/one-time-code/${encodeURIComponent(PHONE)}`)).status).toBe(200);
      });
      const at = performance.now();
      await closing.close();
      expect(performance.now() - at).toBeLessThan(1_500);
      expect(write.mock.calls.map(([line]) => String(line))).toContain('dispatcher: still running when the database closes; the next instance retries what it left\n');
      await run;
    } finally {
      write.mockRestore();
    }
  });

  it('start-sign-up and join are the routes a stranger may call, each limited per address as the manifest says', async () => {
    const limited = await buildCloud({ identityKeySecret: new TextEncoder().encode('x'), rateLimits: { 'crm/start-sign-up': { max: 1, windowMs: 60_000 } }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    await limited.store.groups.open(groupId, Instant.parse('2026-10-19T02:00:00.000Z'));
    const start = () => limited.app.request(`/api/g/${groupId}/crm/start-sign-up`, { method: 'POST', body: JSON.stringify({ phone: PHONE, source: 'poster-a' }), headers: { 'content-type': 'application/json' } });
    expect((await start()).status).toBe(200);
    expect((await start()).status).toBe(429);
    await expect(buildCloud({ identityKeySecret: new TextEncoder().encode('x'), rateLimits: { 'crm/withdraw-consent': { max: 1, windowMs: 60_000 } } })).rejects.toThrow(/'crm\/withdraw-consent' is not a limited route/);
    await limited.close();
  });
});
