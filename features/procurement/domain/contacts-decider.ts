import { RecordId, SupplierContactId, accept, addSeconds, deciderFor, erase, eraseByIdentity, minutesBetween, record, recordByIdentity, recordIdOf, refuse, row, write } from '@makan/contracts';
import { SupplierEnded, suppliers } from '../../wms/domain/index.ts';
import type { declared } from './manifest.ts';
import { SIGN_IN_LINK_MINUTES, SUPPLIER_SESSION_DAYS } from './order.values.ts';
import {
  SupplierContactAdded,
  SupplierContactRemoved,
  SupplierContactRevealed,
  SupplierInvitationNotSent,
  SupplierInvitationSent,
  SupplierSignInNotSent,
  SupplierSignInRequested,
  SupplierSignInSent,
  SupplierSignedIn,
  hashSignInToken,
  supplierContact,
  supplierContacts,
  supplierPass,
  supplierPassIdentityOf,
  supplierSignIn,
  type contactRecords,
} from './contacts.ts';

const { on } = deciderFor<typeof declared, (typeof contactRecords)[number]>();

const SECONDS_A_DAY = 24 * 60 * 60;

/**
 * The supplier contact handlers, spread into the procurement decider.
 *
 *  - a contact's pass is one record per contact, replaced at each sign-in, so
 *    signing in on a second browser ends the first;
 *  - `start supplier sign-in` answers every email alike, one `supplier sign-in
 *    requested` under a new challenge id, so the answer tells no one whether
 *    the email is a contact's. Only a contact's ask with no link on its way
 *    and none still good writes that challenge, replacing the email's last
 *    one, so no one else's ask can cancel a link a contact holds; for any other the
 *    sender finds no challenge and sends nothing, and a late report of an old
 *    challenge finds nothing to bring back;
 *  - removing a contact erases its record, its pass and its sign-in
 *    challenge, so its pass and any link it holds stop at once.
 */
export const contactHandlers = {
  'add supplier contact': on('add supplier contact', {
    load: (command) => ({ supplier: row(suppliers, command.body.supplierId), held: recordByIdentity(supplierContact, { email: command.body.email }) }),
    decide(state, command) {
      const { supplierId, name, email, whatsapp } = command.body;
      if (state.supplier === undefined) return refuse('unknown supplier', { supplierId });
      if (state.supplier.endedAt !== null) return refuse(SupplierEnded.kind, { supplierId });
      if (state.held !== undefined) return refuse('already a supplier contact');
      const contactId = recordIdOf(command.commandId);
      return accept([SupplierContactAdded.emit({ supplierContactId: SupplierContactId.parse(contactId), supplierId }, {})], [write(supplierContact, contactId, { supplierId, name, email, whatsapp })]);
    },
  }),

  'remove supplier contact': on('remove supplier contact', {
    load: (command) => ({ contact: row(supplierContacts, command.body.supplierContactId), held: record(supplierContact, RecordId.parse(command.body.supplierContactId)) }),
    decide(state, command) {
      const { supplierContactId } = command.body;
      if (state.contact === undefined || state.contact.removed) return refuse('unknown supplier contact', { supplierContactId });
      return accept(
        [SupplierContactRemoved.emit({ supplierContactId, supplierId: state.contact.supplierId }, {})],
        [erase(supplierContact, RecordId.parse(supplierContactId)), erase(supplierPass, RecordId.parse(supplierContactId)), ...(state.held ? [eraseByIdentity(supplierSignIn, { email: state.held.email })] : [])],
      );
    },
  }),

  'reveal supplier contact': on('reveal supplier contact', {
    load: (command) => ({ contact: row(supplierContacts, command.body.supplierContactId) }),
    decide(state, command) {
      const { supplierContactId } = command.body;
      if (state.contact === undefined || state.contact.removed) return refuse('unknown supplier contact', { supplierContactId });
      return accept([SupplierContactRevealed.emit({ supplierContactId }, {})]);
    },
  }),

  'record supplier invitation delivery': on('record supplier invitation delivery', {
    load: () => ({}),
    decide(_state, command) {
      const { supplierContactId, delivery } = command.body;
      return accept([delivery.status === 'sent' ? SupplierInvitationSent.emit({ supplierContactId }, {}) : SupplierInvitationNotSent.emit({ supplierContactId, reason: delivery.reason }, {})]);
    },
  }),

  'start supplier sign-in': on('start supplier sign-in', {
    load: (command) => ({ contact: recordByIdentity(supplierContact, { email: command.body.email }), challenge: recordByIdentity(supplierSignIn, { email: command.body.email }) }),
    decide(state, command) {
      const { email } = command.body;
      const challengeId = recordIdOf(command.commandId);
      const answer = [SupplierSignInRequested.emit({ challengeId }, {})];
      const held = state.challenge?.data;
      const stillGood = held?.sentAt != null && held.usedAt === null && held.tokenHash !== null && minutesBetween(held.sentAt, command.issuedAt) < SIGN_IN_LINK_MINUTES;
      if (state.contact === undefined || held?.pendingRequest != null || stillGood) return accept(answer);
      return accept(
        answer,
        [
          ...(state.challenge ? [erase(supplierSignIn, state.challenge.id)] : []),
          write(supplierSignIn, challengeId, {
            email,
            supplierContactId: SupplierContactId.parse(state.contact.id),
            requestedAt: command.issuedAt,
            pendingRequest: command.commandId,
            tokenHash: null,
            sentAt: null,
            usedAt: null,
          }),
        ],
      );
    },
  }),

  'record supplier sign-in delivery': on('record supplier sign-in delivery', {
    load: (command) => ({ challenge: record(supplierSignIn, command.body.challengeId) }),
    decide(state, command) {
      const { challengeId, request, delivery } = command.body;
      const settled = state.challenge?.pendingRequest === request ? { pendingRequest: null } : {};
      if (delivery.status === 'not delivered') {
        return accept([SupplierSignInNotSent.emit({ challengeId, reason: delivery.reason }, {})], state.challenge && 'pendingRequest' in settled ? [write(supplierSignIn, challengeId, settled)] : []);
      }
      if (!state.challenge) return refuse('unknown challenge');
      return accept([SupplierSignInSent.emit({ challengeId }, {})], [write(supplierSignIn, challengeId, { tokenHash: delivery.tokenHash, sentAt: command.issuedAt, usedAt: null, ...settled })]);
    },
  }),

  'sign in supplier': on('sign in supplier', {
    load: (command) => ({ challenge: record(supplierSignIn, command.body.challengeId) }),
    decide(state, command) {
      const { challengeId, token, pass } = command.body;
      const now = command.issuedAt;
      const challenge = state.challenge;
      if (challenge?.tokenHash == null || challenge.sentAt === null || challenge.usedAt !== null) return refuse('sign-in link not valid');
      if (minutesBetween(challenge.sentAt, now) >= SIGN_IN_LINK_MINUTES || hashSignInToken(challengeId, token) !== challenge.tokenHash) return refuse('sign-in link not valid');
      const { supplierContactId } = challenge;
      return accept(
        [SupplierSignedIn.emit({ supplierContactId, challengeId }, {})],
        [write(supplierPass, RecordId.parse(supplierContactId), { ...supplierPassIdentityOf(pass), expiresAt: addSeconds(now, SUPPLIER_SESSION_DAYS * SECONDS_A_DAY) }), write(supplierSignIn, challengeId, { usedAt: now })],
      );
    },
  }),
};
