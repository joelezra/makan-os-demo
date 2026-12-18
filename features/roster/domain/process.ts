import { cliName, defineProcess } from '@makan/contracts';
import { CrewMemberEnded, crewMembers } from '../../crew/domain/index.ts';
import { UncoverEndedCrewMember } from './commands.ts';

/**
 * When a crew member's row changes and it now says they were ended, their
 * outlet's roster is cleared of them (fnb-pos docs/spec/staff-app.md A3):
 * their duties not yet worked, from that business day on, show as
 * uncovered, and every open duty offer from or to them lapses. It reads the
 * crew row for the outlet the end left; a repeat clears nothing more. The
 * command id comes from the event, so a repeat is the same command.
 */
export const uncoverEndedCrewMember = defineProcess({
  name: cliName(UncoverEndedCrewMember.kind),
  intent: "When a crew member is ended, take them off their outlet's roster: their duties from that business day on show as uncovered, and every open duty offer from or to them lapses.",
  on: [CrewMemberEnded],
  seam: null,
  issues: [UncoverEndedCrewMember],
  trading: 'all',
  async react(event, { projections }) {
    const crew = await projections.get(crewMembers, event.groupId, event.payload.crewMemberId);
    if (crew?.status !== 'ended') return [];
    return [{ kind: UncoverEndedCrewMember.kind, body: { crewMemberId: crew.crewMemberId, outletId: crew.outletId } }];
  },
  fallback: () => [],
});
