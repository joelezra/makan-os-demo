import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

/** Each test boots a fresh PGlite, so tests and hooks get 15 s (see sign-up.test.ts). */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * How much work an oversized body can cost: a caller who may not issue a
 * command is told so before its body is read, and a body that fails its
 * schema answers, and logs, a bounded list of issues, however long its lists
 * or strings are.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staffId = FIXTURE_OWNER;
const TOKEN = 'input-bounds-test-token';
const staff = { authorization: `Bearer ${TOKEN}` };
const system = { kind: 'system', process: 'test' } as const;
const campaign = { name: 'Opening voucher', distribution: { kind: 'on join' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null };
/** A long list that fits under the cloud's 64 KiB body limit. */
const LONG = 20_000;

let cloud: Cloud;
beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('crm-input-bounds-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  await cloud.store.groups.open(groupId, Instant.parse('2026-10-19T02:00:00.000Z'));
});
afterEach(async () => {
  await cloud.close();
});

const command = async (name: string, body: unknown, headers: Record<string, string> = {}) => {
  const response = await cloud.app.request(`/api/g/${groupId}/crm/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
  const text = await response.text();
  return { status: response.status, bytes: text.length, result: (JSON.parse(text) as { result: { outcome: string; issues?: readonly unknown[] } }).result };
};
const logged = async () => {
  const answer = await cloud.runtime.outcomes(groupId, system, {});
  if (answer.outcome !== 'rows') throw new Error(answer.outcome);
  return answer.rows;
};

describe('crm: bounded validation', () => {
  it('a caller with no session is not allowed a staff command, whatever its body holds, and nothing of the body is logged', async () => {
    const answer = await command('set-campaign', { offerIds: Array.from({ length: LONG }, () => 1), campaign });
    expect(answer.result).toEqual({ outcome: 'not allowed', actorKind: 'customer' });
    expect(answer.bytes).toBeLessThan(1_000);
    const [row] = await logged();
    expect(row).toMatchObject({ outcome: 'not allowed', invalid: [] });
  });

  it('staff sending an over-long list get a short answer and a short log row', async () => {
    const answer = await command('set-campaign', { offerIds: ['0192a1b2-0000-7000-8000-00000000a001'], weights: Array.from({ length: LONG }, () => ''), campaign }, staff);
    expect(answer.result.outcome).toBe('invalid');
    expect(answer.result.issues).toHaveLength(1);
    expect(answer.bytes).toBeLessThan(5_000);
    const [row] = await logged();
    expect(row).toMatchObject({ outcome: 'invalid', invalid: ['weights'] });
  });

  it('a public command refuses an over-long string before reading it as a phone', async () => {
    const answer = await command('start-sign-up', { phone: `+60${' '.repeat(5_000)}123456789`, source: 'poster-a' });
    expect(answer.result).toMatchObject({ outcome: 'invalid', issues: [{ path: 'phone' }] });
  });

  it('staff sending many bad lines in one list get at most 20 issues, in the answer and in the log', async () => {
    const terms = { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'], conditions: Array.from({ length: 500 }, () => '') };
    const answer = await command('publish-offer', { name: 'Opening voucher', terms }, staff);
    expect(answer.result.outcome).toBe('invalid');
    expect(answer.result.issues).toHaveLength(20);
    const [row] = await logged();
    expect(row?.invalid).toHaveLength(20);
  });

  it('a public command with every field wrong still answers at most 20 issues', async () => {
    const answer = await command('join', { challengeId: 1, code: 1, name: 1, gender: 1, birthday: 1, yearOfBirth: 'x', consent: { noticeVersion: 'x'.repeat(5_000), channels: 1 }, language: 1, pass: 1, invite: 1, draw: 1, printRun: 1, card: 1 });
    expect(answer.result.outcome).toBe('invalid');
    expect(answer.result.issues?.length).toBeLessThanOrEqual(20);
  });
});
