import { describe, expect, it } from 'vitest';
import { feature, identifyAtKiosk, type CloudCommandRun } from '../index.ts';

/**
 * A member scan at the kiosk (fnb-pos docs/spec/station-sync.md section 4;
 * Joel 2026-11-18: an offline kiosk makes the order a guest's, even when a
 * member scans their QR): the kiosk asks the cloud once; the member's number
 * comes back, or the pass is unknown, or the order goes on as a guest's.
 */
const pass = 'pass-kiosk-60123456789-00000000000000000';
const commandId = '0192a1b2-0000-7000-8000-00000000c0de';
const memberId = '0192a1b2-0000-7000-8000-00000000a001';
const v3 = (memberNumber: number | null) => ({ identificationId: commandId, memberId, memberNumber, stationId: 'u1' });
const answered = (kindVersion: number, payload: unknown) => ({ outcome: 'accepted' as const, events: [{ kind: 'member identified', kindVersion, payload }] });
const identified = (memberNumber: number | null) => answered(4, { ...v3(memberNumber), draftId: null });

describe('identifying a member at the kiosk', () => {
  it("asks the cloud's CRM to identify the pass, once, under the kiosk's command id", async () => {
    const asked: Parameters<CloudCommandRun>[0][] = [];
    const run: CloudCommandRun = (request) => (asked.push(request), Promise.resolve(identified(100014)));
    expect(await identifyAtKiosk(run, pass, commandId)).toEqual({ outcome: 'member', memberId, memberNumber: 100014, identificationId: commandId });
    expect(asked).toEqual([{ feature: feature.name, kind: 'identify member', body: { pass }, commandId }]);
  });

  it("scanned for the kiosk's draft, names the draft, so the identification is bound to it", async () => {
    const asked: Parameters<CloudCommandRun>[0][] = [];
    const draftId = '0192a1b2-0000-7000-8000-00000000d001';
    const run: CloudCommandRun = (request) => (asked.push(request), Promise.resolve(identified(100014)));
    await identifyAtKiosk(run, pass, commandId, draftId);
    expect(asked[0]?.body).toEqual({ pass, draftId });
  });

  it('says a pass nobody holds is not a member QR', async () => {
    expect(await identifyAtKiosk(() => Promise.resolve({ outcome: 'refused', refusal: 'unknown member pass' }), pass, commandId)).toEqual({ outcome: 'unknown pass' });
  });

  it('goes on as a guest when the cloud does not answer, refuses for another reason, or the kiosk has no cloud', async () => {
    expect(await identifyAtKiosk(() => Promise.resolve({ outcome: 'failed', cause: 'no answer in 4000 ms' }), pass, commandId)).toEqual({ outcome: 'guest' });
    expect(await identifyAtKiosk(() => Promise.resolve({ outcome: 'refused', refusal: 'not at an unattended station' }), pass, commandId)).toEqual({ outcome: 'guest' });
    expect(await identifyAtKiosk(undefined, pass, commandId)).toEqual({ outcome: 'guest' });
  });

  it('a member numbered before numbers existed is still a member, shown without a number', async () => {
    expect(await identifyAtKiosk(() => Promise.resolve(identified(null)), pass, commandId)).toEqual({ outcome: 'member', memberId, memberNumber: null, identificationId: commandId });
  });

  it('reads an answer from a cloud that still records the member scan at version 3, before it named the draft', async () => {
    expect(await identifyAtKiosk(() => Promise.resolve(answered(3, v3(100014))), pass, commandId)).toEqual({ outcome: 'member', memberId, memberNumber: 100014, identificationId: commandId });
  });

  it('goes on as a guest when the answer is a version this kiosk cannot read', async () => {
    expect(await identifyAtKiosk(() => Promise.resolve(answered(9, { ...v3(100014), draftId: null })), pass, commandId)).toEqual({ outcome: 'guest' });
  });
});
