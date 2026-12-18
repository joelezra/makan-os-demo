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
 * `reveal member details` through the cloud as the Members page reaches it:
 * the answer of an owner's reveal holds the members' gender, year of
 * birth and birthday month, read from the record at the route; nothing the
 * cloud stores does (the event, the outcome log), a retry reads them again,
 * an erased member's are gone, and an outlet manager is not allowed.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staffId = FIXTURE_OWNER;
const TOKEN = 'dev-token-0123456789abcdef';
const PASSWORD = 'a-long-staff-password';
const consent = { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: true, sms: false } };
const asOwner = { authorization: `Bearer ${TOKEN}` };
const aina = { name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, language: 'ms' } as const;
const wei = { name: 'Wei', gender: 'male', birthday: { day: 14, month: 7 }, yearOfBirth: 1988, language: 'zh' } as const;
/** The values the two members gave, as the log or an outcome row would spell them if one leaked there. */
const VALUES = ['"female"', '"male"', '1996', '1988'];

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
const outletManagerCookie = () => staffCookie('till@ngj.example', 'outlet-manager');

describe('reveal member details over HTTP', () => {
  it("an owner's page reveal answers each member's gender, year of birth and birthday month; the event and every stored outcome row hold none of them", async () => {
    const ainaId = await join('+60123456789', aina);
    const weiId = await join('+60123456788', wei);

    const page = await command('reveal-member-details', { purpose: 'page', memberIds: [ainaId, weiId] }, asOwner);
    expect(page.status).toBe(200);
    expect(page.body.result.revealed).toEqual([
      { memberId: ainaId, gender: 'female', yearOfBirth: 1996, birthMonth: 9 },
      { memberId: weiId, gender: 'male', yearOfBirth: 1988, birthMonth: 7 },
    ]);
    expect(page.body.result.events?.map((event) => event.payload)).toEqual([{ purpose: 'page', memberIds: [ainaId, weiId], count: 2 }]);

    const outcomes = await call(`/api/g/${groupId}/outcomes?limit=100`, { headers: asOwner });
    expect(outcomes.body.result.rows?.some((row) => row['kind'] === 'reveal member details')).toBe(true);
    /** Ids are random hex and may spell a year by chance (…3568bd6e1996): mask them, they carry nothing a member gave. */
    const stored = JSON.stringify(outcomes.body.result.rows).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>');
    for (const value of VALUES) expect(stored).not.toContain(value);
  });

  it('a filter is matched on the server: the answer holds only the members it matches, and the event says how many, never the filter', async () => {
    const ainaId = await join('+60123456789', aina);
    await join('+60123456788', wei);
    const revealId = '0192a1b2-0000-7000-8000-0000000f17e1';
    const women = await command('reveal-member-details', { purpose: 'filter', filter: { gender: 'female', bornFrom: 1990 }, revealId }, asOwner);
    expect(women.body.result.revealed).toEqual([{ memberId: ainaId, gender: 'female', yearOfBirth: 1996, birthMonth: 9 }]);
    expect(women.body.result.events?.map((event) => event.payload)).toEqual([{ purpose: 'filter', memberIds: [ainaId], count: 1, revealId, last: true }]);
  });

  it('a retry under the same command id replays its event and reads the record again: after an erasure in between, nothing of the member', async () => {
    const ainaId = await join('+60123456789', aina);
    const retry = { ...asOwner, 'command-id': '0192a1b2-0000-7000-8000-00000000c0de' };
    expect((await command('reveal-member-details', { purpose: 'page', memberIds: [ainaId] }, retry)).body.result.revealed).toEqual([{ memberId: ainaId, gender: 'female', yearOfBirth: 1996, birthMonth: 9 }]);
    await command('erase-member', { memberId: ainaId }, asOwner);
    const again = await command('reveal-member-details', { purpose: 'page', memberIds: [ainaId] }, retry);
    expect(again.body.result.revealed).toEqual([{ memberId: ainaId, gender: null, yearOfBirth: null, birthMonth: null }]);
  });

  it('an export reveals exactly the members it names that pass its filter', async () => {
    const posterA = [await join('+60123456781', aina), await join('+60123456782', wei), await join('+60123456783', { ...aina, name: 'Siti' })];
    await join('+60123456784', aina, 'poster-b');
    await join('+60123456785', wei, 'poster-b');
    const revealId = '0192a1b2-0000-7000-8000-0000000e4b01';
    const exported = async (filter?: object) => {
      const { body } = await command('reveal-member-details', { purpose: 'export', memberIds: posterA, revealId, ...(filter !== undefined && { filter }) }, asOwner);
      return { ids: (body.result.revealed ?? []).map((row) => row['memberId']).sort(), payload: body.result.events?.[0]?.payload };
    };
    const all = await exported();
    expect(all.ids).toEqual([...posterA].sort());
    expect(all.payload).toMatchObject({ purpose: 'export', count: 3, revealId, last: true });
    expect((await exported({ gender: 'female' })).ids).toEqual([posterA[0], posterA[2]].sort());
    expect(await exported({ noGender: true })).toMatchObject({ ids: [], payload: { memberIds: [], count: 0 } });
  });

  it("a second owner replaying another's command id is answered invalid with no values: the trail names only who issued it", async () => {
    const ainaId = await join('+60123456789', aina);
    const commandId = { 'command-id': '0192a1b2-0000-7000-8000-00000000c0df' };
    expect((await command('reveal-member-details', { purpose: 'page', memberIds: [ainaId] }, { ...asOwner, ...commandId })).body.result.revealed).toHaveLength(1);
    const cookie = await staffCookie('boss@ngj.example', 'owner');
    const replayed = await command('reveal-member-details', { purpose: 'page', memberIds: [ainaId] }, { cookie, ...commandId });
    expect(replayed).toMatchObject({ status: 400, body: { result: { outcome: 'invalid', issues: [{ path: 'commandId' }] } } });
    expect(replayed.body.result.revealed).toBeUndefined();
    expect(JSON.stringify(replayed.body)).not.toContain('"female"');
  });

  it('a page with an erased member answers nothing of them and the rest of the page as it is', async () => {
    const ainaId = await join('+60123456789', aina);
    const weiId = await join('+60123456788', wei);
    await command('erase-member', { memberId: ainaId }, asOwner);
    const page = await command('reveal-member-details', { purpose: 'page', memberIds: [ainaId, weiId] }, asOwner);
    expect(page.body.result.revealed).toEqual([
      { memberId: ainaId, gender: null, yearOfBirth: null, birthMonth: null },
      { memberId: weiId, gender: 'male', yearOfBirth: 1988, birthMonth: 7 },
    ]);
  });

  it('an outlet manager is not allowed, and their counter lookup by phone carries the masked phone and name only', async () => {
    const ainaId = await join('+60123456789', aina);
    const cookie = await outletManagerCookie();
    const refused = await command('reveal-member-details', { purpose: 'page', memberIds: [ainaId] }, { cookie });
    expect(refused).toMatchObject({ status: 403, body: { result: { outcome: 'not allowed' } } });
    expect(refused.body.result).not.toHaveProperty('revealed');
    const found = await call(`/api/g/${groupId}/crm/show/members?phone=${encodeURIComponent('+60123456789')}`, { headers: { cookie } });
    expect(found.body.result.rows?.[0]?.['identity']).toEqual({ phone: '+6012****789', name: 'Aina' });
  });
});

/**
 * `reveal member phone`: one member's full phone, on its own command and
 * event (a single `memberId`, not a list), so the trail tells a phone seen
 * from a gender seen. The phone reaches only the accepted answer of the
 * owner who issued it; never the event, an outcome row or another staff.
 */
describe('reveal member phone over HTTP', () => {
  const PHONE = '+60123456789';

  it("an owner's reveal answers that one member's full phone; the event names the member only, and no stored outcome row holds the phone", async () => {
    const ainaId = await join(PHONE, aina);
    await join('+60123456788', wei);

    const shown = await command('reveal-member-phone', { memberId: ainaId }, asOwner);
    expect(shown.status).toBe(200);
    expect(shown.body.result.revealed).toEqual([{ memberId: ainaId, phone: PHONE }]);
    expect(shown.body.result.events?.map((event) => ({ kind: event.kind, payload: event.payload }))).toEqual([{ kind: 'member phone revealed', payload: { memberId: ainaId } }]);

    const outcomes = await call(`/api/g/${groupId}/outcomes?limit=100`, { headers: asOwner });
    expect(outcomes.body.result.rows?.some((row) => row['kind'] === 'reveal member phone')).toBe(true);
    const stored = JSON.stringify(outcomes.body.result.rows);
    expect(stored).not.toContain(PHONE);
    expect(stored).not.toContain('123456789');
  });

  it('an outlet manager is not allowed before the decider runs: 403, no phone, no event', async () => {
    const ainaId = await join(PHONE, aina);
    const cookie = await outletManagerCookie();
    const refused = await command('reveal-member-phone', { memberId: ainaId }, { cookie });
    expect(refused).toMatchObject({ status: 403, body: { result: { outcome: 'not allowed' } } });
    expect(refused.body.result).not.toHaveProperty('revealed');
    expect(refused.body.result.events ?? []).toEqual([]);
    expect(JSON.stringify(refused.body)).not.toContain('123456789');
  });

  it('an erased member is refused, member erased, with no phone; an id that never joined, not a member', async () => {
    const ainaId = await join(PHONE, aina);
    await command('erase-member', { memberId: ainaId }, asOwner);
    const erased = await command('reveal-member-phone', { memberId: ainaId }, asOwner);
    expect(erased.body.result).toMatchObject({ outcome: 'refused', refusal: 'member erased' });
    expect(erased.body.result).not.toHaveProperty('revealed');
    const stranger = await command('reveal-member-phone', { memberId: '0192a1b2-0000-7000-8000-00000000dead' }, asOwner);
    expect(stranger.body.result).toMatchObject({ outcome: 'refused', refusal: 'not a member' });
  });
});
