import { z } from 'zod';
import { CrewMemberId, GROUP_KIND, Instant, OutletId, defineEvent } from '@makan/contracts';
import { SignUpLinkId } from './commands.ts';
import { MOST_PIN_ATTEMPTS } from './values.ts';

/**
 * Crew events name the crew member and their outlet, never their phone,
 * name or a PIN (fnb-pos docs/spec/staff-app.md A1, A2). Group scope, like
 * staff: the outlet is in the payload.
 */
export const CrewSignUpLinkAdded = defineEvent({
  kind: 'crew sign-up link added',
  version: 1,
  intent: 'A manager added a sign-up link for crew of an outlet, open until the time named; the actor is the manager.',
  payload: z.object({ linkId: SignUpLinkId, outletId: OutletId, openUntil: Instant }),
  traits: GROUP_KIND,
});

export const CrewSignUpLinkEnded = defineEvent({
  kind: 'crew sign-up link ended',
  version: 1,
  intent: 'A manager closed a sign-up link before it ran out; the actor is the manager.',
  payload: z.object({ linkId: SignUpLinkId, outletId: OutletId }),
  traits: GROUP_KIND,
});

export const CrewSignUpPinRejected = defineEvent({
  kind: 'crew sign-up pin rejected',
  version: 1,
  intent: "A wrong PIN was entered at a sign-up link: which attempt it was; the link locks at the last allowed.",
  payload: z.object({ linkId: SignUpLinkId, outletId: OutletId, attempt: z.number().int().min(1).max(MOST_PIN_ATTEMPTS) }),
  traits: GROUP_KIND,
});

export const CrewMemberRegistered = defineEvent({
  kind: 'crew member registered',
  version: 1,
  intent: 'Someone registered as crew of an outlet through a sign-up link; they wait on a manager of the outlet.',
  payload: z.object({ crewMemberId: CrewMemberId, outletId: OutletId, linkId: SignUpLinkId }),
  traits: GROUP_KIND,
});

export const CrewMemberAdmitted = defineEvent({
  kind: 'crew member admitted',
  version: 1,
  intent: 'A manager approved a registration; the crew member can sign in. The actor is the manager.',
  payload: z.object({ crewMemberId: CrewMemberId, outletId: OutletId }),
  traits: GROUP_KIND,
});

export const CrewMemberDeclined = defineEvent({
  kind: 'crew member declined',
  version: 1,
  intent: "A manager declined a registration; its phone and name were erased. The actor is the manager.",
  payload: z.object({ crewMemberId: CrewMemberId, outletId: OutletId }),
  traits: GROUP_KIND,
});

export const CrewMemberEnded = defineEvent({
  kind: 'crew member ended',
  version: 1,
  intent: 'A manager ended a crew member: their pass was erased, so their sign-in and staff credit QR stop. The actor is the manager.',
  payload: z.object({ crewMemberId: CrewMemberId, outletId: OutletId }),
  traits: GROUP_KIND,
});

export const CrewMemberSignedIn = defineEvent({
  kind: 'crew member signed in',
  version: 1,
  intent: "A crew member signed in to the staff app; the pass their phone holds replaced any kept before.",
  payload: z.object({ crewMemberId: CrewMemberId }),
  traits: GROUP_KIND,
});

export const CrewMemberUnlocked = defineEvent({
  kind: 'crew member unlocked',
  version: 1,
  intent: 'A manager unlocked a crew member whose sign-in wrong PINs had locked; the count of wrong PINs starts again. The actor is the manager.',
  payload: z.object({ crewMemberId: CrewMemberId, outletId: OutletId }),
  traits: GROUP_KIND,
});

export const events = [CrewSignUpLinkAdded, CrewSignUpLinkEnded, CrewSignUpPinRejected, CrewMemberRegistered, CrewMemberAdmitted, CrewMemberDeclined, CrewMemberEnded, CrewMemberSignedIn, CrewMemberUnlocked] as const;
