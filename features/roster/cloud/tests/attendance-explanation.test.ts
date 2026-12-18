import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CrewMemberId, GroupId, Instant, OutletId, cliName, type Actor } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { AddCrewSignUpLink, AdmitCrewMember, RegisterCrewMember, secretHashOf } from '../../../crew/domain/index.ts';
import { SetBrand, SetOutlet } from '../../../organisation/domain/index.ts';
import { ClockIn, CorrectAttendance, EraseAttendanceExplanation, RevealAttendanceExplanation } from '../../domain/index.ts';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staffId = FIXTURE_OWNER;
const TOKEN = 'dev-token-0123456789abcdef';
const asOwner = { authorization: `Bearer ${TOKEN}` };
const owner: Actor = { kind: 'staff', staffId, role: 'owner' };
const LINK_TOKEN = 'kmtest-crew-link-token-0001-abcdefghijklmnop';
const ATTENDANCE = '0192a1b2-0000-7000-8000-0000000000a1';
const EXPLANATION = 'Phone flat at the door, sister drove her in';

let cloud: Cloud;
beforeEach(async () => {
  let at = Date.parse('2026-12-15T02:00:00.000Z');
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('roster-cloud-test-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, clock: () => Instant.parse(new Date((at += 31_000)).toISOString()), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
});
afterEach(async () => {
  await cloud.close();
});

interface Body {
  readonly result: { readonly outcome: string; readonly refusal?: string; readonly events?: readonly { kind: string; payload: Record<string, unknown> }[]; readonly revealed?: readonly Record<string, unknown>[]; readonly rows?: readonly Record<string, unknown>[] };
}
const call = async (path: string, init: RequestInit = {}): Promise<{ status: number; body: Body }> => {
  const response = await cloud.app.request(path, init);
  return { status: response.status, body: (await response.json()) as Body };
};
const command = (kind: string, body: unknown) => call(`/api/g/${groupId}/roster/${cliName(kind)}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...asOwner } });

async function accepted(actor: Actor, kind: string, body: unknown): Promise<unknown> {
  const outcome = await cloud.runtime.execute(groupId, actor, { kind, body });
  if (outcome.outcome !== 'accepted') throw new Error(`${kind} was answered ${JSON.stringify(outcome)}`);
  return outcome.events[0]?.payload;
}

async function clockedIn(): Promise<OutletId> {
  const { brandId } = z.object({ brandId: z.string() }).parse(await accepted(owner, SetBrand.kind, { name: 'KampongMala' }));
  const { outletId } = z.object({ outletId: OutletId }).parse(await accepted(owner, SetOutlet.kind, { brandId, name: 'KM Test', reportingHour: 0 }));
  await accepted(owner, AddCrewSignUpLink.kind, { linkId: '0192a1b2-0000-7000-8000-0000000000c1', outletId, tokenHash: secretHashOf('sign-up link', '', LINK_TOKEN), pin: '482913', days: 7 });
  const { crewMemberId } = z.object({ crewMemberId: CrewMemberId }).parse(await accepted({ kind: 'customer' }, RegisterCrewMember.kind, { token: LINK_TOKEN, signUpPin: '482913', phone: '+60123450201', name: 'Aina', pin: '135790' }));
  await accepted(owner, AdmitCrewMember.kind, { crewMemberId, outletId });
  await accepted({ kind: 'crew', crewMemberId }, ClockIn.kind, { attendanceId: ATTENDANCE, outletId, dutyId: null, reading: null });
  return outletId;
}

describe('an attendance explanation over HTTP', () => {
  it("is answered on a manager's reveal and held by no event or stored outcome row, then gone once erased", async () => {
    const outletId = await clockedIn();
    const corrected = await command(CorrectAttendance.kind, { attendanceId: ATTENDANCE, outletId, clockedInAt: '2026-12-15T10:00:00+08:00', clockedOutAt: null, reasonCode: 'phone problem', explanation: EXPLANATION });
    expect(corrected.body.result.outcome).toBe('accepted');
    const correctionId = corrected.body.result.events?.find((event) => event.kind === 'attendance corrected')?.payload['correctionId'];

    const revealed = await command(RevealAttendanceExplanation.kind, { attendanceId: ATTENDANCE, outletId });
    expect(revealed.body.result.revealed).toEqual([{ correctionId, explanation: EXPLANATION }]);

    const outcomes = await call(`/api/g/${groupId}/outcomes?limit=100`, { headers: asOwner });
    expect(outcomes.body.result.rows?.some((row) => row['kind'] === CorrectAttendance.kind)).toBe(true);
    expect(JSON.stringify(outcomes.body.result.rows)).not.toContain('sister drove');
    expect(JSON.stringify(corrected.body.result.events)).not.toContain('sister drove');

    expect((await command(EraseAttendanceExplanation.kind, { attendanceId: ATTENDANCE, outletId })).body.result.outcome).toBe('accepted');
    expect((await command(RevealAttendanceExplanation.kind, { attendanceId: ATTENDANCE, outletId })).body.result).toMatchObject({ outcome: 'refused', refusal: 'no attendance explanation' });
  });
});
