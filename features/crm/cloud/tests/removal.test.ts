import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, StaffId } from '@makan/contracts';
import { buildCloud, pgliteSql, type Cloud } from '@makan/cloud';
import { ChecksumMismatch, DEFAULT_RULE, listGroup, listMarkdown, removeGroup } from '@makan/removal';
import { DEFAULT_CRM_SETTINGS } from '../../domain/values.ts';

/** Boots PGlite and signs up five members through HTTP: 30 s, not 5 (vitest.config.ts). */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * The pre-launch removal on a local copy (tools/removal): members before
 * 22 Oct (Malaysia time) and crowd-test sign-ups go, with their events,
 * records and every row naming them; the rest stay whole, and a kept friend
 * of a removed inviter stays a member with their vouchers, unlinked.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000002');
const staffId = StaffId.parse('0192a1b2-0000-7000-8000-00000000f002');
const TOKEN = 'removal-test-token';
const staff = { authorization: `Bearer ${TOKEN}` };
const consent = { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: true, sms: false } };
const profile = { name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, language: 'en' } as const;

let now = Instant.parse('2026-10-20T10:00:00+08:00');
let dataDir: string;
let cloud: Cloud;
const boot = async () => {
  cloud = await buildCloud({ dataDir, identityKeySecret: new TextEncoder().encode('crm-removal-test-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, clock: () => now, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
};
beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'makan-removal-'));
  await boot();
});
afterEach(async () => {
  await cloud.close();
  rmSync(dataDir, { recursive: true, force: true });
});

/** Every live projection row of the group (its definition's built store) as the store holds it, read straight from the table with the cloud shut. */
async function storedRows(): Promise<string> {
  const sql = await pgliteSql(dataDir);
  try {
    return JSON.stringify(
      await sql.query(
        `select s.projection, r.key, r.row::text as row from projection_rows r join projection_stores s on s.stored = r.projection and s.state = 'built'
          where r.group_id = $1::uuid order by s.projection, r.key`,
        [groupId],
      ),
    );
  } finally {
    await sql.end();
  }
}

interface Body {
  readonly ok: boolean;
  readonly result: { readonly outcome: string; readonly refusal?: string; readonly events?: readonly { kind: string; payload: Record<string, unknown> }[]; readonly rows?: readonly Record<string, unknown>[] };
}
const call = async (path: string, init: RequestInit = {}): Promise<Body> => (await (await cloud.app.request(path, init)).json()) as Body;
const command = (name: string, body: unknown, headers: Record<string, string> = {}) =>
  call(`/api/g/${groupId}/crm/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
const show = async (projection: string, query = '') => (await call(`/api/g/${groupId}/crm/show/${projection}${query}`, { headers: staff })).result.rows ?? [];

async function signUp(phone: string, at: string, source: string, invite?: string): Promise<string> {
  now = Instant.parse(at);
  const started = await command('start-sign-up', { phone, source });
  const challengeId = started.result.events?.[0]?.payload['challengeId'];
  await cloud.dispatcher.runOnce(groupId);
  const { code } = (await (await cloud.app.request(`/__emulator/one-time-code/${encodeURIComponent(phone)}`)).json()) as { code: string };
  const joined = await command('join', { ...profile, challengeId, code, consent, ...(invite !== undefined && { invite }) });
  const memberId = joined.result.events?.find((event) => event.kind === 'member joined')?.payload['memberId'];
  if (typeof memberId !== 'string') throw new Error(`join refused: ${JSON.stringify(joined.result)}`);
  return memberId;
}

/** Every projection row of the group, by projection and key, as the store holds it. */
async function allRows(): Promise<string> {
  const rows: Record<string, unknown> = {};
  for (const projection of ['members', 'member-count', 'membership', 'vouchers', 'invites', 'invite-codes', 'sign-ups', 'campaign-results', 'member-activity']) rows[projection] = await show(projection, '?limit=500');
  return JSON.stringify(rows);
}

describe('removing members before launch', () => {
  it('lists, then removes exactly the listed members, keeps the rest whole, rebuilds clean, and a second run removes nothing', async () => {
    now = Instant.parse('2026-10-19T09:00:00+08:00');
    const published = await command('publish-offer', { name: 'Opening voucher', terms: { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } }, staff);
    await command('set-campaign', { offerIds: [published.result.events?.[0]?.payload['offerId']], campaign: { name: 'Opening voucher', distribution: { kind: 'on join', alsoOn: ['referral'] }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }, staff);

    const early = await signUp('+60123450001', '2026-10-20T10:00:00+08:00', 'poster-a');
    const lastBefore = await signUp('+60123450002', '2026-10-21T23:59:00+08:00', 'poster-a');
    const [earlyInvite] = await show('invites', `?memberId=${early}`);
    const friend = await signUp('+60123450003', '2026-10-22T00:01:00+08:00', 'poster-a', String(earlyInvite?.['inviteCode']));
    const crowd = await signUp('+60123450004', '2026-10-29T14:54:00+08:00', 'crowd-test');
    const kept = await signUp('+60123450005', '2026-10-29T15:00:00+08:00', 'poster-a');
    expect((await show('members', `?memberId=${friend}`))[0]).toMatchObject({ referredBy: early });

    const listed = await listGroup(cloud.store, groupId, DEFAULT_RULE);
    expect(listed.plan.members.map((member) => [member.memberId, member.picked])).toEqual([
      [early, 'joined before'],
      [lastBefore, 'joined before'],
      [crowd, 'source'],
    ]);
    expect(listed.plan.members[0]).toMatchObject({ vouchers: 1, friendsKept: [friend] });
    expect(listed.phones.get(early)).toBe('001');
    const markdown = listMarkdown([listed], DEFAULT_RULE);
    expect(markdown).toContain(listed.plan.checksum);
    expect(markdown).not.toContain('60123450001');
    expect(markdown).not.toContain('Aina');
    // The friend's joining voucher names no inviter, so no kept event names a removed member.
    expect(listed.plan.stillNaming).toEqual([]);

    const before = await allRows();
    await expect(removeGroup(cloud.store, groupId, DEFAULT_RULE, '0'.repeat(64))).rejects.toBeInstanceOf(ChecksumMismatch);
    expect(await allRows()).toBe(before);

    const removed = await removeGroup(cloud.store, groupId, DEFAULT_RULE, listed.plan.checksum);
    expect(removed.checksum).toBe(listed.plan.checksum);

    const gone = [early, lastBefore, crowd];
    const members = await show('members', '?limit=500');
    expect(members.map((row) => row['memberId']).sort()).toEqual([friend, kept].sort());
    expect((await show('member-count'))[0]).toMatchObject({ total: 2, bySource: { 'poster-a': 2 } });
    expect(members.find((row) => row['memberId'] === friend)).toMatchObject({ referredBy: null, vouchers: 1 });
    expect((await show('vouchers', `?memberId=${friend}`)).length).toBe(1);
    expect((await show('vouchers', `?memberId=${kept}`)).length).toBe(1);
    const events = await cloud.store.readGroup(groupId, '' as Parameters<typeof cloud.store.readGroup>[1], 10_000);
    const named = events.events.filter((event) => gone.some((id) => JSON.stringify([event.payload, event.actor]).includes(id)));
    expect(named).toEqual([]);
    const rows = await allRows();
    for (const id of gone) expect(rows).not.toContain(id);

    // Rebuilt clean: the rows purge left equal what a boot folds from the log when every projection is rebuilt.
    await cloud.close();
    const purged = await storedRows();
    const sql = await pgliteSql(dataDir);
    await sql.exec('delete from projection_builds');
    await sql.end();
    await boot();
    await cloud.close();
    expect(await storedRows()).toBe(purged);
    await boot();

    // A second run lists nothing, and removes nothing; the approved checksum no longer matches.
    const again = await listGroup(cloud.store, groupId, DEFAULT_RULE);
    expect(again.plan.members).toEqual([]);
    expect(again.plan.eventIds).toEqual([]);
    await expect(removeGroup(cloud.store, groupId, DEFAULT_RULE, listed.plan.checksum)).rejects.toBeInstanceOf(ChecksumMismatch);
    await removeGroup(cloud.store, groupId, DEFAULT_RULE, again.plan.checksum);
    expect(await allRows()).toBe(rows);

    // The removed phone joins again fresh: a new member with a new voucher, not "already a member" or "member erased".
    const back = await signUp('+60123450001', '2026-10-30T10:00:00+08:00', 'poster-a');
    expect(gone).not.toContain(back);
    expect((await show('vouchers', `?memberId=${back}`)).length).toBe(1);
  });
});
