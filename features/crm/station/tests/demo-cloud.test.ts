import { describe, expect, it } from 'vitest';
import { IdentifyMember, MemberIdentified, feature } from '../../domain/index.ts';
import { DEMO_PASSES, station } from '../index.ts';

/**
 * The laptop kiosk's emulated cloud (`?cloud=emulated`, a test outlet only)
 * answers a member QR as CRM's cloud would: a member with their number, a pass
 * nobody holds, or no answer at all, each from one of the demo panel's passes.
 */
const at = { groupId: '0192a1b2-0000-7000-8000-00000000e001', stationId: 'u1', outletId: '0192a1b2-0000-7000-8000-0000000de301', businessDay: { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } };
const commandId = '0192a1b2-0000-7000-8000-00000000c0de';
const identify = (pass: string) => station.demoCloud?.({ feature: feature.name, kind: IdentifyMember.kind, body: { pass }, commandId }, at);

describe("crm's demo cloud on a test outlet's kiosk", () => {
  it('identifies the demo member, number 100014, at this station and its outlet', () => {
    const answer = identify(DEMO_PASSES.member);
    expect(answer).toMatchObject({ outcome: 'accepted', events: [{ kind: MemberIdentified.kind, outletId: at.outletId, payload: { identificationId: commandId, memberNumber: 100014, stationId: 'u1' } }] });
  });

  it('refuses a pass nobody holds, and gives no answer for the cloud-down pass', () => {
    expect(identify(DEMO_PASSES.unknown)).toEqual({ outcome: 'refused', refusal: 'unknown member pass' });
    expect(identify(DEMO_PASSES.noAnswer)).toBeUndefined();
  });

  it("answers no other command: it is no stand-in for the rest of CRM", () => {
    expect(station.demoCloud?.({ feature: feature.name, kind: 'start sign up', body: {}, commandId }, at)).toBeUndefined();
  });
});
