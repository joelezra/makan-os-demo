import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { rebuild, type AnyProjection, type GroupId } from '@makan/contracts';
import { fixtureStream, given, memoryRecords } from '@makan/contracts/testing';
import {
  CrewMemberAdmitted,
  CrewMemberDeclined,
  CrewMemberEnded,
  CrewMemberRegistered,
  feature as crewFeature,
} from '../../../crew/domain/index.ts';
import { OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { uncoverEndedCrewMember } from '../process.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const outletId = '0192a1b2-0000-7000-8000-0000000000b1';
const otherOutletId = '0192a1b2-0000-7000-8000-0000000000b2';
const linkId = '0192a1b2-0000-7000-8000-0000000000e1';
const aina = '0192a1b2-0000-7000-8000-0000000000c1';
const dutyId = '0192a1b2-0000-7000-8000-0000000000d1';
const attendanceId = '0192a1b2-0000-7000-8000-0000000000a1';
const leaveId = '0192a1b2-0000-7000-8000-0000000000f1';
const at = '2026-12-14T09:00:00+08:00';
const crew = (crewMemberId: string) => ({ actor: { kind: 'crew', crewMemberId }, at });
const system = { actor: { kind: 'system', process: uncoverEndedCrewMember.name }, at };

const outletSet = (id: string) => ({ kind: OutletSet.kind, payload: { outletId: id, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'KM Test', reportingHour: 0, trading: 'test' } });
const registered = (atOutlet: string) => ({ kind: CrewMemberRegistered.kind, payload: { crewMemberId: aina, outletId: atOutlet, linkId } });
const admitted = (atOutlet: string) => ({ kind: CrewMemberAdmitted.kind, payload: { crewMemberId: aina, outletId: atOutlet } });
const declined = { kind: CrewMemberDeclined.kind, payload: { crewMemberId: aina, outletId } };
const ended = { kind: CrewMemberEnded.kind, payload: { crewMemberId: aina, outletId } };

const outlets = [outletSet(outletId), outletSet(otherOutletId)];
const waiting = [...outlets, registered(outletId)];
const working = [...waiting, admitted(outletId)];

const clockIn = { kind: 'clock in', body: { attendanceId, outletId, dutyId: null, reading: null } };
const askForLeave = { kind: 'ask for leave', body: { leaveId, outletId, firstDate: '2026-12-20', lastDate: '2026-12-21', kind: 'annual', note: null } };
const uncoverAina = { kind: 'uncover ended crew member', body: { crewMemberId: aina, outletId } };

const decide = (events: readonly object[], command: { kind: string; body: unknown }, issued: { actor: unknown; at: string }) =>
  given(feature, groupId, crewFeature, organisation).events(events as never).when(command, issued);

describe('roster receives the crew list', () => {
  it('lets a crew member admitted at the outlet clock in', () => {
    expect(decide(working, clockIn, crew(aina))).toAccept([{ kind: 'clocked in', payload: { attendanceId, crewMemberId: aina, outletId, dutyId: null, lateMinutes: 0, place: 'no place set' } }]);
  });

  it('refuses clock in to a crew member registered but not yet admitted', () => {
    expect(decide(waiting, clockIn, crew(aina))).toRefuse('crew member not admitted');
  });

  it('refuses clock in to a crew member whose registration was declined', () => {
    expect(decide([...waiting, declined], clockIn, crew(aina))).toRefuse('crew member not admitted');
  });

  it('refuses clock in and leave to a crew member who was ended', () => {
    expect(decide([...working, ended], clockIn, crew(aina))).toRefuse('crew member not admitted');
    expect(decide([...working, ended], askForLeave, crew(aina))).toRefuse('crew member not admitted');
  });

  it('refuses clock in and leave at an outlet other than the one the crew member was admitted at', () => {
    const elsewhere = [...outlets, registered(otherOutletId), admitted(otherOutletId)];
    expect(decide(elsewhere, clockIn, crew(aina))).toRefuse('another outlet');
    expect(decide(elsewhere, askForLeave, crew(aina))).toRefuse('another outlet');
  });
});

describe('an ended crew member comes off the roster', () => {
  const duty = { dutyId, outletId, crewMemberId: aina, businessDate: '2026-12-15', startsAt: '10:00', endsAt: '18:00', roleLabel: null };
  const rostered = [...working, { kind: 'duty added', payload: duty }, { kind: 'duty published', payload: { ...duty, uncovered: false } }];

  const readerOver = (events: readonly object[]) => {
    const stream = fixtureStream(feature, groupId, events as never, crewFeature, organisation);
    return {
      get: <P extends AnyProjection>(projection: P, _group: GroupId, key: string) => Promise.resolve(rebuild(projection, stream).get(key) as ReturnType<P['apply']> | undefined),
      list: () => Promise.resolve([]),
    };
  };
  const endedEvent = () => {
    const stream = fixtureStream(feature, groupId, [...working, ended] as never, crewFeature, organisation);
    return stream[stream.length - 1] as Parameters<typeof uncoverEndedCrewMember.react>[0];
  };

  it('asks to uncover their open roster at the outlet the end left when the crew list says they were ended', async () => {
    const commands = await uncoverEndedCrewMember.react(endedEvent(), { records: memoryRecords(), projections: readerOver([...working, ended]) });
    expect(commands).toEqual([uncoverAina]);
  });

  it('asks nothing while the crew list does not yet say they were ended', async () => {
    const commands = await uncoverEndedCrewMember.react(endedEvent(), { records: memoryRecords(), projections: readerOver(working) });
    expect(commands).toEqual([]);
  });

  it("uncovers the ended crew member's published duties from that business day on", () => {
    expect(decide([...rostered, ended], uncoverAina, system)).toAccept([{ kind: 'duty uncovered', payload: { dutyId, outletId, crewMemberId: aina, published: true, leaveId: null } }]);
  });

  it('refuses to uncover a crew member who is still admitted', () => {
    expect(decide(rostered, uncoverAina, system)).toRefuse('crew member not ended');
  });

  it('refuses to uncover a crew member at an outlet they were never on', () => {
    expect(decide([...rostered, ended], { kind: 'uncover ended crew member', body: { crewMemberId: aina, outletId: otherOutletId } }, system)).toRefuse('unknown crew member');
  });
});
