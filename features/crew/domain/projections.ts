import { z } from 'zod';
import { CrewMemberId, Instant, OutletId, StaffId, defineProjection } from '@makan/contracts';
import { SignUpLinkId } from './commands.ts';
import { CrewMemberAdmitted, CrewMemberDeclined, CrewMemberEnded, CrewMemberRegistered, CrewSignUpLinkAdded, CrewSignUpLinkEnded, CrewSignUpPinRejected } from './events.ts';
import { CREW_STATUSES, MOST_PIN_ATTEMPTS } from './values.ts';

const staffOf = (actor: { readonly kind: string; readonly staffId?: StaffId }): StaffId | null => (actor.kind === 'staff' && actor.staffId !== undefined ? actor.staffId : null);

/**
 * Every sign-up link: its outlet, until when it is open, whether a manager
 * closed it, the wrong PINs typed at it and whether they locked it (fnb-pos
 * docs/spec/staff-app.md A2). Registering through a link reads it here.
 */
export const crewSignUpLinks = defineProjection({
  name: 'crew-sign-up-links',
  trading: 'all',
  intent: "Each crew sign-up link: its outlet, who added it, until when it is open, whether it was closed, the wrong PINs typed at it and whether they locked it.",
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  consumes: [CrewSignUpLinkAdded, CrewSignUpLinkEnded, CrewSignUpPinRejected],
  row: z.object({ linkId: SignUpLinkId, outletId: OutletId, addedBy: StaffId.nullable(), openUntil: Instant, ended: z.boolean(), wrongPins: z.number().int().min(0), locked: z.boolean() }),
  keyOf: (event) => event.payload.linkId,
  apply: (row, event) => {
    if (event.kind === 'crew sign-up link added') return { linkId: event.payload.linkId, outletId: event.payload.outletId, addedBy: staffOf(event.actor), openUntil: event.payload.openUntil, ended: false, wrongPins: 0, locked: false };
    if (row === undefined) throw new Error(`crew-sign-up-links: '${event.kind}' for ${event.payload.linkId}, which was never added`);
    switch (event.kind) {
      case 'crew sign-up link ended':
        return { ...row, ended: true };
      case 'crew sign-up pin rejected':
        return { ...row, wrongPins: event.payload.attempt, locked: event.payload.attempt >= MOST_PIN_ATTEMPTS };
    }
  },
});

/**
 * Every crew member: their outlet and status, and who approved or ended them.
 * A crew member reads their own row (A1); a manager reads their outlets' crew.
 * A locked sign-in is not here: wrong PINs are counted on the crew member's
 * record, never in an event (records.ts).
 */
export const crewMembers = defineProjection({
  name: 'crew-members',
  trading: 'all',
  intent: 'Each crew member: their outlet, and whether they wait on a manager, work there, were declined or ended.',
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  crewField: 'crewMemberId',
  consumes: [CrewMemberRegistered, CrewMemberAdmitted, CrewMemberDeclined, CrewMemberEnded],
  row: z.object({ crewMemberId: CrewMemberId, outletId: OutletId, status: z.enum(CREW_STATUSES), registeredAt: Instant, decidedBy: StaffId.nullable() }),
  keyOf: (event) => event.payload.crewMemberId,
  apply: (row, event) => {
    if (event.kind === 'crew member registered') return { crewMemberId: event.payload.crewMemberId, outletId: event.payload.outletId, status: 'pending' as const, registeredAt: event.eventTime, decidedBy: null };
    if (row === undefined) throw new Error(`crew-members: '${event.kind}' for ${event.payload.crewMemberId}, who never registered`);
    switch (event.kind) {
      case 'crew member admitted':
        return { ...row, status: 'admitted' as const, decidedBy: staffOf(event.actor) };
      case 'crew member declined':
        return { ...row, status: 'declined' as const, decidedBy: staffOf(event.actor) };
      case 'crew member ended':
        return { ...row, status: 'ended' as const, decidedBy: staffOf(event.actor) };
    }
  },
});

const crewColleagues = defineProjection({
  name: 'crew-colleagues',
  trading: 'all',
  intent: 'Each approved crew member and the outlet they work at, none once ended: what a crew member reads to see who their colleagues are.',
  crewColleagues: { crewField: 'crewMemberId', outletField: 'outletId' },
  consumes: [CrewMemberAdmitted, CrewMemberEnded],
  row: z.object({ crewMemberId: CrewMemberId, outletId: OutletId.nullable() }),
  keyOf: (event) => event.payload.crewMemberId,
  apply: (_row, event) => ({ crewMemberId: event.payload.crewMemberId, outletId: event.kind === 'crew member admitted' ? event.payload.outletId : null }),
});

export const projections = [crewSignUpLinks, crewMembers, crewColleagues] as const;
