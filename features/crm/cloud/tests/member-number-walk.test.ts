import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, type Actor } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { signedIn } from '@makan/cloud/testing';
import { DEFAULT_CRM_SETTINGS } from '../../domain/values.ts';
import { anOutlet } from './an-outlet.ts';
import { ORGANISATION } from '../../../organisation/domain/values.ts';

/** A fresh PGlite per test (sign-up.test.ts): 15 s, not 5 s. */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 15_000 });

/**
 * Member numbers are given one after the other (decider `member joined`), so
 * a read by member number is a key anyone can count through. An outlet
 * manager finds one member by phone or by id, never by number: no session of
 * theirs, nor any station they bind themselves at their own outlet, walks
 * the members. An owner still finds a member by number.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staffId = FIXTURE_OWNER;
const TOKEN = 'dev-token-0123456789abcdef';
const owner: Actor = { kind: 'staff', staffId, role: 'owner' };
const SELF_BOUND_TOKEN = 'self-bound-token-0123456789abcdefghij';
const AINA = { name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, language: 'ms' } as const;
const consent = { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: true, sms: false } };

let cloud: Cloud;
beforeEach(async () => {
  let at = Date.parse('2026-11-26T02:00:00.000Z');
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('crm-cloud-test-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, clock: () => Instant.parse(new Date((at += 1_000)).toISOString()), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
});
afterEach(async () => {
  await cloud.close();
});

interface Body {
  readonly result: { readonly outcome: string; readonly events?: readonly { payload: Record<string, unknown> }[]; readonly rows?: readonly Record<string, unknown>[] };
}
const command = async (name: string, body: unknown) => (await (await cloud.app.request(`/api/g/${groupId}/crm/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })).json()) as Body;

async function join(phone: string): Promise<{ memberId: string; memberNumber: number }> {
  const started = await command('start-sign-up', { phone, source: 'poster-a' });
  await cloud.dispatcher.runOnce(groupId);
  const { code } = (await (await cloud.app.request(`/__emulator/one-time-code/${encodeURIComponent(phone)}`)).json()) as { code: string };
  const joined = await command('join', { ...AINA, challengeId: started.result.events?.[0]?.payload['challengeId'], code, consent });
  const payload = joined.result.events?.[0]?.payload ?? {};
  return { memberId: String(payload['memberId']), memberNumber: Number(payload['memberNumber']) };
}

/** The members an answer holds, by id, and its outcome. */
async function byNumber(memberNumber: number, headers: Record<string, string>): Promise<{ status: number; outcome: string; memberIds: readonly string[] }> {
  const response = await cloud.app.request(`/api/g/${groupId}/crm/show/members?memberNumber=${String(memberNumber)}`, { headers });
  const body = (await response.json()) as Body;
  return { status: response.status, outcome: body.result.outcome, memberIds: (body.result.rows ?? []).map((row) => String(row['memberId'])) };
}

/** Every member a caller collects by counting through the member numbers around the ones given. */
async function walk(numbers: readonly number[], headers: Record<string, string>): Promise<readonly string[]> {
  const found: string[] = [];
  for (let n = Math.min(...numbers) - 1; n <= Math.max(...numbers) + 1; n += 1) found.push(...(await byNumber(n, headers)).memberIds);
  return found;
}

describe('an outlet manager and member numbers', () => {
  it('a manager session counting through the member numbers finds nobody; owners still find by number, and the manager by phone', async () => {
    const members = [await join('+60123450001'), await join('+60123450002'), await join('+60123450003')];
    const numbers = members.map((member) => member.memberNumber);
    expect(numbers).toEqual([numbers[0], (numbers[0] ?? 0) + 1, (numbers[0] ?? 0) + 2]);
    const outletId = await anOutlet(cloud, groupId, owner);
    const manager = await signedIn(cloud, { email: 'till@ngj.example', password: 'a-long-staff-password', groupId, role: 'outlet-manager', outletIds: [outletId], by: owner });

    expect(await walk(numbers, manager.headers), 'the members a manager session collects by counting member numbers').toEqual([]);
    expect(await byNumber(numbers[1] ?? 0, manager.headers)).toMatchObject({ status: 403, outcome: 'not allowed' });

    expect((await byNumber(numbers[1] ?? 0, { authorization: `Bearer ${TOKEN}` })).memberIds).toEqual([members[1]?.memberId]);
    const byPhone = await cloud.app.request(`/api/g/${groupId}/crm/show/members?phone=${encodeURIComponent('+60123450002')}`, { headers: manager.headers });
    expect(((await byPhone.json()) as Body).result.rows?.map((row) => row['memberId'])).toEqual([members[1]?.memberId]);
  });

  it('a station the manager binds themselves at their own outlet does not let them count through the member numbers', async () => {
    const members = [await join('+60123450001'), await join('+60123450002'), await join('+60123450003')];
    const outletId = await anOutlet(cloud, groupId, owner);
    const manager = await signedIn(cloud, { email: 'till@ngj.example', password: 'a-long-staff-password', groupId, role: 'outlet-manager', outletIds: [outletId], by: owner });
    const bound = await cloud.app.request(`/api/g/${groupId}/${ORGANISATION.feature}/${ORGANISATION.bindStation}`, {
      method: 'POST',
      body: JSON.stringify({ stationId: 'my-laptop-1', outletId, name: 'My laptop', role: 'cashier', token: SELF_BOUND_TOKEN }),
      headers: { ...manager.headers, 'content-type': 'application/json' },
    });
    expect(bound.status, 'an outlet manager may bind a station at their own outlet').toBe(200);

    expect(await walk(members.map((member) => member.memberNumber), { ...manager.headers, station: SELF_BOUND_TOKEN }), 'the members collected through a self-bound station').toEqual([]);
    expect(await byNumber(members[1]?.memberNumber ?? 0, { ...manager.headers, station: SELF_BOUND_TOKEN })).toMatchObject({ status: 403, outcome: 'not allowed' });
  });
});
