import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, cliName, type NewEvent } from '@makan/contracts';
import { buildCloud, type Cloud, type WireOutcome } from '@makan/cloud';
import { feature as crm } from '../../domain/index.ts';
import { numberMembers } from '../number-members.check.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * The member number backfill on the emulated cloud, through its HTTP API as
 * `pos --cloud` drives it: members who joined before member numbers (their
 * `member joined` has none) take the numbers after the highest given, in the
 * order they joined, and a second run numbers nobody.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staffId = FIXTURE_OWNER;
const TOKEN = 'number-members-test-token-0000000000000000';
const oldest = '0192a1b2-0000-7000-8000-00000000d001';
const older = '0192a1b2-0000-7000-8000-00000000d002';
const old = '0192a1b2-0000-7000-8000-00000000d003';
const numbered = '0192a1b2-0000-7000-8000-00000000d004';

let cloud: Cloud;
beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('crm-number-members-test-secret'), wakeDispatcher: false, staffDevToken: { token: TOKEN, staffId, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
});
afterEach(async () => {
  await cloud.close();
});

const joined = (memberId: string, i: number, memberNumber?: number) =>
  ({
    kind: 'member joined',
    kindVersion: 1,
    payload: { memberId, challengeId: memberId.replace('d00', 'c00'), ...(memberNumber !== undefined && { memberNumber }), source: 'poster-a', nameGiven: false, birthdayGiven: false },
    eventId: `0192a1b2-0000-7000-8000-00000000e00${String(i)}`,
    streamId: groupId,
    commandId: `0192a1b2-0000-7000-8000-00000000a00${String(i)}`,
    groupId,
    actor: { kind: 'customer' },
    eventTime: `2026-10-0${String(i)}T12:00:00.000Z`,
  }) as unknown as NewEvent;

/** Every projection but the sign-up funnel, which refuses a join with no code requested before it. */
const numbering = crm.projections.filter((projection) => projection.name !== 'sign-ups');
const seed = (events: readonly NewEvent[]) =>
  cloud.store.withGroupStream(groupId, async (tx) => {
    await tx.project(numbering, await tx.append(events));
  });

const staff = { authorization: `Bearer ${TOKEN}` };
const resultOf = async (response: Response) => ((await response.json()) as { result: WireOutcome }).result;
const target = {
  run: async (command: string, input: object) => resultOf(await cloud.app.request(`/api/g/${groupId}/crm/${cliName(command)}`, { method: 'POST', headers: { 'content-type': 'application/json', ...staff }, body: JSON.stringify(input) })),
  show: async (projection: string, query: Record<string, string | number> = {}) => {
    const result = await resultOf(await cloud.app.request(`/api/g/${groupId}/crm/show/${projection}?${new URLSearchParams(Object.entries(query).map(([field, value]): [string, string] => [field, String(value)])).toString()}`, { headers: staff }));
    if (result.outcome !== 'rows') throw new Error(`no rows: ${result.outcome}`);
    return result.rows as readonly Record<string, unknown>[];
  },
} as unknown as Parameters<typeof numberMembers>[0];

const numbers = async (): Promise<Record<string, unknown>> => Object.fromEntries((await target.show('members', { limit: 500 })).map((row) => [String(row['memberId']), row['memberNumber']]));

describe('the member number backfill', () => {
  it('numbers the members who joined before numbers after the highest given, oldest first; a second run numbers nobody', async () => {
    await seed([joined(oldest, 1), joined(older, 2), joined(old, 3), joined(numbered, 4, 100_001)]);

    expect(await numberMembers(target)).toEqual([
      { memberId: oldest, memberNumber: 100_002 },
      { memberId: older, memberNumber: 100_003 },
      { memberId: old, memberNumber: 100_004 },
    ]);
    const after = await numbers();
    expect(after).toEqual({ [oldest]: 100_002, [older]: 100_003, [old]: 100_004, [numbered]: 100_001 });

    expect(await numberMembers(target)).toEqual([]);
    expect(await numbers()).toEqual(after);
  });
});
