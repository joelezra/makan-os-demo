import { declareFeature, defineFeature } from '@makan/contracts';
import { AddCrewSignUpLink, AdmitCrewMember, DeclineCrewMember, EndCrewMember, EndCrewSignUpLink, RegisterCrewMember, SignInCrewMember, UnlockCrewMember, commands } from './commands.ts';
import { decider } from './decider.ts';
import { CrewMemberAdmitted, CrewMemberDeclined, CrewMemberEnded, CrewMemberRegistered, CrewMemberSignedIn, CrewSignUpLinkAdded, CrewSignUpLinkEnded, CrewSignUpPinRejected, CrewMemberUnlocked, events } from './events.ts';
import { projections } from './projections.ts';
import { crewMemberRecord, crewPass, crewPassIdentityOf, records } from './records.ts';

/**
 * The declaration (fnb-pos docs/spec/staff-app.md A1 to A3). Crew are their
 * own actor kind, never a staff role, so no command center gate admits them.
 * The outlet gate's refusals are the runtime's; what a command refuses here:
 * `unknown outlet`, `sign-up link already added`, `pin missing` (no PIN, or
 * one that is not six digits), `unknown sign-up link`, `sign-up link ended`
 * (closed or past its time), `pin locked` (too many wrong PINs), `phone taken`
 * (one crew account per phone), `unknown crew member` (none of the outlet's),
 * `crew member already admitted`, `crew member already decided`, `crew member
 * ended`, `crew member not locked`. A sign-in refuses only `pin locked`: an
 * unknown phone, one not approved and a wrong PIN are accepted alike with no
 * event, so a phone's standing is not told apart.
 */
export const declared = declareFeature(commands, events)({
  name: 'crew',
  pillar: 'none',
  intent: "The group's crew: people who work duties at an outlet and use the staff app, never the command center. A manager adds a sign-up link, someone registers through it with their phone and its PIN, and a manager approves or declines them; ending one stops their sign-in and staff credit at once.",
  commands: {
    'add crew sign-up link': { command: AddCrewSignUpLink, emits: ['crew sign-up link added'], refuses: ['unknown outlet', 'sign-up link already added', 'pin missing'] },
    'end crew sign-up link': { command: EndCrewSignUpLink, emits: ['crew sign-up link ended'], refuses: ['unknown sign-up link', 'sign-up link ended'] },
    'register crew member': {
      command: RegisterCrewMember,
      emits: ['crew member registered', 'crew sign-up pin rejected'],
      refuses: ['unknown sign-up link', 'sign-up link ended', 'pin locked', 'phone taken', 'pin missing'],
      publicLimit: { max: 200, windowMs: 10 * 60_000 },
    },
    'admit crew member': { command: AdmitCrewMember, emits: ['crew member admitted'], refuses: ['unknown crew member', 'crew member already admitted', 'crew member ended'] },
    'decline crew member': { command: DeclineCrewMember, emits: ['crew member declined'], refuses: ['unknown crew member', 'crew member already decided'] },
    'end crew member': { command: EndCrewMember, emits: ['crew member ended'], refuses: ['unknown crew member', 'crew member ended'] },
    'sign in crew member': {
      command: SignInCrewMember,
      emits: ['crew member signed in'],
      refuses: ['pin locked'],
      publicLimit: { max: 500, windowMs: 10 * 60_000 },
    },
    'unlock crew member': { command: UnlockCrewMember, emits: ['crew member unlocked'], refuses: ['unknown crew member', 'crew member ended', 'crew member not locked'] },
  },
  events: {
    'crew sign-up link added': CrewSignUpLinkAdded,
    'crew sign-up link ended': CrewSignUpLinkEnded,
    'crew sign-up pin rejected': CrewSignUpPinRejected,
    'crew member registered': CrewMemberRegistered,
    'crew member admitted': CrewMemberAdmitted,
    'crew member declined': CrewMemberDeclined,
    'crew member ended': CrewMemberEnded,
    'crew member signed in': CrewMemberSignedIn,
    'crew member unlocked': CrewMemberUnlocked,
  },
});

export const manifest = defineFeature(declared, {
  decider,
  records,
  projections,
  processes: [],
  seams: [],
  consumes: [],
  crewPass: { record: crewPass, identityOf: crewPassIdentityOf },
  keyedSecrets: [
    { command: AddCrewSignUpLink, from: 'pin', into: 'pinKey', purpose: 'crew sign-up pin' },
    { command: RegisterCrewMember, from: 'signUpPin', into: 'signUpPinKey', purpose: 'crew sign-up pin' },
    { command: RegisterCrewMember, from: 'pin', into: 'pinKey', purpose: 'crew pin' },
    { command: SignInCrewMember, from: 'pin', into: 'pinKey', purpose: 'crew pin' },
  ],
  identity: { record: crewMemberRecord, rowField: 'crewMemberId' },
});
