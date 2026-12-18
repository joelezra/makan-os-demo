import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, type Actor } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { DEFAULT_CRM_SETTINGS } from '../../domain/values.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { signedIn } from '@makan/cloud/testing';
import { anOutlet } from './an-outlet.ts';

/** A fresh PGlite per test (sign-up.test.ts): 15 s, not 5 s. */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * `export members` through the cloud as the Members page's Export to Excel
 * reaches it: an owner's answer holds each exported member's full phone,
 * gender, year of birth and birthday (day and month), read from the record
 * at the route; nothing the cloud stores does (the event, the outcome log),
 * an erased member's are gone, and an outlet manager is not allowed.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staffId = FIXTURE_OWNER;
const TOKEN = 'export-members-test-token';
const PASSWORD = 'export-members-test-password';
const consent = { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: true, sms: false } };
const asOwner = { authorization: `Bearer ${TOKEN}` };
const AINA_PHONE = '+60123456789';
const WEI_PHONE = '+60123456788';
const aina = { name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, language: 'ms' } as const;
const wei = { name: 'Wei', gender: 'male', birthday: { day: 14, month: 7 }, yearOfBirth: 1988, language: 'zh' } as const;
/** The values the two members gave, as the log or an outcome row would spell them if one leaked there. */
const VALUES = [AINA_PHONE, WEI_PHONE, '123456789', '123456788', '"female"', '"male"', '1996', '1988', '"Aina"', '"Wei"'];
const exportId = '0192a1b2-0000-7000-8000-0000000e4b01';

let cloud: Cloud;
beforeEach(async () => {
  let at = Date.parse('2026-11-04T02:00:00.000Z');
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('crm-cloud-test-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, clock: () => Instant.parse(new Date((at += 31_000)).toISOString()), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
});
afterEach(async () => {
  await cloud.close();
});

interface Body {
  readonly ok: boolean;
  readonly result: { readonly outcome: string; readonly refusal?: string; readonly events?: readonly { kind: string; payload: Record<string, unknown> }[]; readonly revealed?: readonly Record<string, unknown>[]; readonly rows?: readonly Record<string, unknown>[] };
}
const call = async (path: string, init: RequestInit = {}): Promise<{ status: number; body: Body }> => {
  const response = await cloud.app.request(path, init);
  return { status: response.status, body: (await response.json()) as Body };
};
const command = (name: string, body: unknown, headers: Record<string, string> = {}) =>
  call(`/api/g/${groupId}/crm/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });

async function join(phone: string, profile: object, source = 'poster-a'): Promise<string> {
  const started = await command('start-sign-up', { phone, source });
  await cloud.dispatcher.runOnce(groupId);
  const { code } = (await (await cloud.app.request(`/__emulator/one-time-code/${encodeURIComponent(phone)}`)).json()) as { code: string };
  const joined = await command('join', { ...profile, challengeId: started.body.result.events?.[0]?.payload['challengeId'], code, consent });
  return String(joined.body.result.events?.[0]?.payload['memberId']);
}

/** A signed-in account's session cookie: a second owner, or an outlet manager of a new outlet, each added by the owner. */
async function staffCookie(email: string, role: 'owner' | 'outlet-manager'): Promise<string> {
  const owner: Actor = { kind: 'staff', staffId, role: 'owner' };
  const account = role === 'owner' ? { role, by: owner } : { role, outletIds: [await anOutlet(cloud, groupId, owner)], by: owner };
  return (await signedIn(cloud, { email, password: PASSWORD, groupId, ...account })).cookie;
}

const eventsOf = (body: Body) => body.result.events?.map((event) => ({ kind: event.kind, payload: event.payload }));
const byId = (rows: readonly Record<string, unknown>[] | undefined) => [...(rows ?? [])].sort((a, b) => String(a['memberId']).localeCompare(String(b['memberId'])));

describe('export members over HTTP', () => {
  it("an owner's export answers each member's full phone, gender, year of birth and birthday; the event and every stored outcome row hold none of them", async () => {
    const ainaId = await join(AINA_PHONE, aina);
    const weiId = await join(WEI_PHONE, wei);

    const exported = await command('export-members', { memberIds: [ainaId, weiId], exportId }, asOwner);
    expect(exported.status).toBe(200);
    expect(byId(exported.body.result.revealed)).toEqual(
      byId([
        { memberId: ainaId, phone: AINA_PHONE, gender: 'female', yearOfBirth: 1996, birthMonth: 9, birthDay: 3 },
        { memberId: weiId, phone: WEI_PHONE, gender: 'male', yearOfBirth: 1988, birthMonth: 7, birthDay: 14 },
      ]),
    );
    const events = eventsOf(exported.body);
    expect(events).toHaveLength(1);
    expect(events?.[0]?.kind).toBe('members exported');
    expect(Object.keys(events?.[0]?.payload ?? {}).sort()).toEqual(['count', 'exportId', 'last', 'memberIds']);
    expect(events?.[0]?.payload).toMatchObject({ count: 2, exportId, last: true });
    expect([...(events?.[0]?.payload['memberIds'] as readonly string[])].sort()).toEqual([ainaId, weiId].sort());
    /** Ids are random hex and may spell a year or a phone's digits by chance: mask them, they carry nothing a member gave (reveal.test.ts). */
    const withoutIds = (stored: unknown) => JSON.stringify(stored).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>');
    for (const value of VALUES) expect(withoutIds(events)).not.toContain(value);

    const outcomes = await call(`/api/g/${groupId}/outcomes?limit=100`, { headers: asOwner });
    const stored = (outcomes.body.result.rows ?? []).filter((row) => row['kind'] === 'export members');
    expect(stored).toHaveLength(1);
    for (const value of VALUES) expect(withoutIds(stored)).not.toContain(value);
  });

  it('an outlet manager is not allowed before the decider runs: 403, no value, no event', async () => {
    const ainaId = await join(AINA_PHONE, aina);
    const cookie = await staffCookie('till@ngj.example', 'outlet-manager');
    const refused = await command('export-members', { memberIds: [ainaId], exportId }, { cookie });
    expect(refused).toMatchObject({ status: 403, body: { result: { outcome: 'not allowed' } } });
    expect(refused.body.result).not.toHaveProperty('revealed');
    expect(refused.body.result.events ?? []).toEqual([]);
    expect(JSON.stringify(refused.body)).not.toContain(AINA_PHONE);
  });

  it('an erased member is left out: the answer and the event name only the members still held', async () => {
    const ainaId = await join(AINA_PHONE, aina);
    const weiId = await join(WEI_PHONE, wei);
    await command('erase-member', { memberId: ainaId }, asOwner);
    const exported = await command('export-members', { memberIds: [ainaId, weiId], exportId }, asOwner);
    expect(exported.body.result.revealed).toEqual([{ memberId: weiId, phone: WEI_PHONE, gender: 'male', yearOfBirth: 1988, birthMonth: 7, birthDay: 14 }]);
    expect(exported.body.result.events?.[0]?.payload).toEqual({ memberIds: [weiId], count: 1, exportId, last: true });
    expect(JSON.stringify(exported.body)).not.toContain(AINA_PHONE);
  });

  it('the filter narrows the export on the server, and a page says whether it is the last', async () => {
    const posterA = [await join('+60123456781', aina), await join('+60123456782', wei), await join('+60123456783', { ...aina, name: 'Siti' })];
    const exported = async (body: object) => {
      const { body: answer } = await command('export-members', { memberIds: posterA, exportId, ...body }, asOwner);
      return { ids: (answer.result.revealed ?? []).map((row) => row['memberId']).sort(), payload: answer.result.events?.[0]?.payload };
    };
    const women = await exported({ filter: { gender: 'female' }, last: false });
    expect(women.ids).toEqual([posterA[0], posterA[2]].sort());
    expect(women.payload).toMatchObject({ count: 2, exportId, last: false });
    expect(women.payload).not.toHaveProperty('filter');
    expect(await exported({ filter: { birthMonth: 12 } })).toMatchObject({ ids: [], payload: { memberIds: [], count: 0, last: true } });
  });

  it('an id that never joined matches nothing, and a body with a personal value in it is invalid', async () => {
    const none = await command('export-members', { memberIds: ['0192a1b2-0000-7000-8000-00000000dead'], exportId }, asOwner);
    expect(none.body.result.revealed).toEqual([]);
    expect(none.body.result.events?.[0]?.payload).toEqual({ memberIds: [], count: 0, exportId, last: true });
    expect((await command('export-members', { memberIds: [], exportId }, asOwner)).body.result.outcome).toBe('invalid');
    expect((await command('export-members', { memberIds: ['0192a1b2-0000-7000-8000-00000000dead'] }, asOwner)).body.result.outcome).toBe('invalid');
  });
});
