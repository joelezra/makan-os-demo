import { CrewMemberId, RecordId, accept, addDays, deciderFor, erase, identityHolder, isBefore, record, recordByIdentity, recordIdOf, refuse, row, write } from '@makan/contracts';
import { outlets } from '../../organisation/domain/index.ts';
import { CrewMemberAdmitted, CrewMemberDeclined, CrewMemberEnded, CrewMemberRegistered, CrewMemberSignedIn, CrewSignUpLinkAdded, CrewSignUpLinkEnded, CrewSignUpPinRejected, CrewMemberUnlocked } from './events.ts';
import type { declared } from './manifest.ts';
import { crewMembers, crewSignUpLinks } from './projections.ts';
import { crewMemberRecord, crewPass, crewPassIdentityOf, crewSignUpLink, secretHashOf, type CrewRecordKind } from './records.ts';
import { MOST_PIN_ATTEMPTS } from './values.ts';

const { on, define } = deciderFor<typeof declared, CrewRecordKind>();

const crewAt = (command: { body: { crewMemberId: string } }) => ({ crew: row(crewMembers, command.body.crewMemberId) });

/**
 * Pure: state in through `load`, a decision out (fnb-pos
 * docs/spec/staff-app.md A1 to A3). A PIN reaches it only as the cloud's
 * keyed hash (kit/keyed-secret.ts). A wrong PIN at a sign-up link is accepted
 * as its own event, so the attempt it counts is kept; a wrong PIN at sign-in
 * is counted on the crew member's record and answers like an unknown phone.
 * Once the last allowed is spent the link or the sign-in answers `pin locked`.
 */
export const decider = define({
  'add crew sign-up link': on('add crew sign-up link', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), link: row(crewSignUpLinks, command.body.linkId) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      if (state.link !== undefined) return refuse('sign-up link already added');
      const { linkId, outletId, tokenHash, pinKey, days } = command.body;
      if (pinKey === undefined) return refuse('pin missing');
      const openUntil = addDays(command.issuedAt, days);
      return accept([CrewSignUpLinkAdded.emit({ linkId, outletId, openUntil }, {})], [write(crewSignUpLink, linkId, { tokenHash, pinHash: secretHashOf('sign-up pin', linkId, pinKey) })]);
    },
  }),

  'end crew sign-up link': on('end crew sign-up link', {
    load: (command) => ({ link: row(crewSignUpLinks, command.body.linkId) }),
    decide(state, command) {
      if (state.link === undefined || state.link.outletId !== command.body.outletId) return refuse('unknown sign-up link');
      if (state.link.ended) return refuse('sign-up link ended');
      return accept([CrewSignUpLinkEnded.emit({ linkId: state.link.linkId, outletId: state.link.outletId }, {})]);
    },
  }),

  'register crew member': on('register crew member', {
    load: (command) => ({ secrets: recordByIdentity(crewSignUpLink, { tokenHash: secretHashOf('sign-up link', '', command.body.token) }), phoneHolder: identityHolder(crewMemberRecord, { phone: command.body.phone }) }),
    thenLoad: (state) => ({ link: row(crewSignUpLinks, state.secrets?.id ?? '') }),
    decide(state, command) {
      if (state.secrets === undefined || state.link === undefined) return refuse('unknown sign-up link');
      const { link } = state;
      if (link.ended || !isBefore(command.issuedAt, link.openUntil)) return refuse('sign-up link ended');
      if (link.locked) return refuse('pin locked');
      const { signUpPinKey, pinKey } = command.body;
      if (signUpPinKey === undefined || secretHashOf('sign-up pin', link.linkId, signUpPinKey) !== state.secrets.data.pinHash) {
        return accept([CrewSignUpPinRejected.emit({ linkId: link.linkId, outletId: link.outletId, attempt: link.wrongPins + 1 }, {})]);
      }
      if (pinKey === undefined) return refuse('pin missing');
      if (state.phoneHolder !== undefined && !state.phoneHolder.erased) return refuse('phone taken');
      const id = recordIdOf(command.commandId);
      const crewMemberId = CrewMemberId.parse(id);
      const { phone, name } = command.body;
      return accept([CrewMemberRegistered.emit({ crewMemberId, outletId: link.outletId, linkId: link.linkId }, {})], [write(crewMemberRecord, id, { phone, name, pinHash: secretHashOf('crew pin', id, pinKey), pinAttempts: 0 })]);
    },
  }),

  'admit crew member': on('admit crew member', {
    load: crewAt,
    decide(state, command) {
      if (state.crew === undefined || state.crew.outletId !== command.body.outletId) return refuse('unknown crew member');
      if (state.crew.status === 'admitted') return refuse('crew member already admitted');
      if (state.crew.status !== 'pending') return refuse('crew member ended');
      const { crewMemberId, outletId } = state.crew;
      return accept([CrewMemberAdmitted.emit({ crewMemberId, outletId }, {})]);
    },
  }),

  'decline crew member': on('decline crew member', {
    load: crewAt,
    decide(state, command) {
      if (state.crew === undefined || state.crew.outletId !== command.body.outletId) return refuse('unknown crew member');
      if (state.crew.status !== 'pending') return refuse('crew member already decided');
      const { crewMemberId, outletId } = state.crew;
      return accept([CrewMemberDeclined.emit({ crewMemberId, outletId }, {})], [erase(crewMemberRecord, RecordId.parse(crewMemberId))]);
    },
  }),

  'end crew member': on('end crew member', {
    load: crewAt,
    decide(state, command) {
      if (state.crew === undefined || state.crew.outletId !== command.body.outletId) return refuse('unknown crew member');
      if (state.crew.status !== 'admitted') return refuse('crew member ended');
      const { crewMemberId, outletId } = state.crew;
      return accept([CrewMemberEnded.emit({ crewMemberId, outletId }, {})], [erase(crewPass, RecordId.parse(crewMemberId))]);
    },
  }),

  'unlock crew member': on('unlock crew member', {
    load: (command) => ({ ...crewAt(command), held: record(crewMemberRecord, RecordId.parse(command.body.crewMemberId)) }),
    decide(state, command) {
      if (state.crew === undefined || state.crew.outletId !== command.body.outletId || state.held === undefined) return refuse('unknown crew member');
      if (state.crew.status !== 'admitted') return refuse('crew member ended');
      if (state.held.pinAttempts < MOST_PIN_ATTEMPTS) return refuse('crew member not locked');
      const { crewMemberId, outletId } = state.crew;
      return accept([CrewMemberUnlocked.emit({ crewMemberId, outletId }, {})], [write(crewMemberRecord, RecordId.parse(crewMemberId), { pinAttempts: 0 })]);
    },
  }),

  'sign in crew member': on('sign in crew member', {
    load: (command) => ({ held: recordByIdentity(crewMemberRecord, { phone: command.body.phone }) }),
    thenLoad: (state) => ({ crew: row(crewMembers, state.held?.id ?? '') }),
    decide(state, command) {
      if (state.held === undefined || state.crew?.status !== 'admitted') return accept([]);
      const { id, data } = state.held;
      if (data.pinAttempts >= MOST_PIN_ATTEMPTS) return refuse('pin locked');
      const { pinKey } = command.body;
      if (pinKey === undefined || secretHashOf('crew pin', id, pinKey) !== data.pinHash) return accept([], [write(crewMemberRecord, id, { pinAttempts: data.pinAttempts + 1 })]);
      return accept([CrewMemberSignedIn.emit({ crewMemberId: CrewMemberId.parse(id) }, {})], [write(crewMemberRecord, id, { pinAttempts: 0 }), write(crewPass, id, crewPassIdentityOf(command.body.pass))]);
    },
  }),
});
