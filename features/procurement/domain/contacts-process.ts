import { RecordId, defineProcess, type BodyOf, type IssuedCommand } from '@makan/contracts';
import { outboundMessage } from '../../../seams/outbound-message/port/index.ts';
import { SUPPLIER_PORTAL_PATH } from './order.values.ts';
import { SupplierEnded } from '../../wms/domain/index.ts';
import { RecordSupplierInvitationDelivery, RecordSupplierSignInDelivery, RemoveSupplierContact, SupplierContactAdded, SupplierSignInRequested, hashSignInToken, supplierContact, supplierContacts, supplierSignIn } from './contacts.ts';

/**
 * send-supplier-sign-in: `supplier sign-in requested` -> outbound message
 * adapter -> `record supplier sign-in delivery`. Reads the email from the
 * challenge record by id, and sends nothing where there is none (an email that
 * is no contact's, or a second ask while a link is on its way); writes no record; hashes the token the adapter
 * drew and hands the hash back, so no event holds it. Past the dispatcher's
 * timeout, or on a throw, `fallback` reports `timed out`.
 */
export const sendSupplierSignIn = defineProcess({
  name: 'send-supplier-sign-in',
  intent: "Send the sign-in link to the email on the supplier sign-in challenge and report whether it went.",
  on: [SupplierSignInRequested],
  seam: outboundMessage,
  issues: [RecordSupplierSignInDelivery],
  async react(event, { adapter, records }) {
    const { challengeId } = event.payload;
    const report = (delivery: BodyOf<typeof RecordSupplierSignInDelivery>['delivery']) => [{ kind: 'record supplier sign-in delivery', body: { challengeId, request: event.commandId, delivery } }] as const;
    const challenge = await records.get(supplierSignIn, event.groupId, challengeId);
    if (!challenge) return report({ status: 'not delivered', reason: 'no contact on record' });
    const path = `${SUPPLIER_PORTAL_PATH}/${event.groupId}/sign-in?challenge=${challengeId}`;
    const delivery = await adapter.sendSignInLink({ to: challenge.email, path, idempotencyKey: event.eventId });
    return delivery.status === 'sent' ? report({ status: 'sent', tokenHash: hashSignInToken(challengeId, delivery.token) }) : report({ status: 'not delivered', reason: delivery.reason });
  },
  fallback(event) {
    return [{ kind: 'record supplier sign-in delivery', body: { challengeId: event.payload.challengeId, request: event.commandId, delivery: { status: 'not delivered', reason: 'timed out' } } }] as const;
  },
});

/**
 * invite-supplier-contact: `supplier contact added` -> outbound message
 * adapter -> `record supplier invitation delivery`. Reads the email from the
 * contact record by id; the link opens the portal's sign-in page and holds no
 * sign-in. Past the dispatcher's timeout, or on a throw, `fallback` reports
 * `timed out`.
 */
export const inviteSupplierContact = defineProcess({
  name: 'invite-supplier-contact',
  intent: "Send a new supplier contact an invitation to the portal's sign-in page and report whether it went.",
  on: [SupplierContactAdded],
  seam: outboundMessage,
  issues: [RecordSupplierInvitationDelivery],
  async react(event, { adapter, records }) {
    const { supplierContactId } = event.payload;
    const report = (delivery: BodyOf<typeof RecordSupplierInvitationDelivery>['delivery']) => [{ kind: 'record supplier invitation delivery', body: { supplierContactId, delivery } }] as const;
    const contact = await records.get(supplierContact, event.groupId, RecordId.parse(supplierContactId));
    if (!contact) return report({ status: 'not delivered', reason: 'no contact on record' });
    const delivery = await adapter.sendInvitation({ to: contact.email, path: `${SUPPLIER_PORTAL_PATH}/${event.groupId}/sign-in`, idempotencyKey: event.eventId });
    return report(delivery.status === 'sent' ? { status: 'sent' } : { status: 'not delivered', reason: delivery.reason });
  },
  fallback(event) {
    return [{ kind: 'record supplier invitation delivery', body: { supplierContactId: event.payload.supplierContactId, delivery: { status: 'not delivered', reason: 'timed out' } } }] as const;
  },
});

const CONTACTS_A_PAGE = 100;

/**
 * remove-ended-supplier-contacts: `supplier ended` -> `remove supplier contact`
 * for each of that supplier's contacts not yet removed, so a supplier the group
 * stopped using loses the portal at once, on every browser, and its contacts'
 * names, emails and numbers are erased. Each removal is keyed by its contact,
 * so a repeat after a crash that removed some names the rest by the same
 * command ids, whatever their place in the answer; a contact already removed
 * is not asked again.
 */
export const removeEndedSupplierContacts = defineProcess({
  name: 'remove-ended-supplier-contacts',
  intent: "When the group stops using a supplier, remove every one of its contacts, so the portal stops opening for them at once.",
  on: [SupplierEnded],
  seam: null,
  issues: [RemoveSupplierContact],
  trading: 'all',
  async react(event, { projections }) {
    const { supplierId } = event.payload;
    const ended: IssuedCommand<typeof RemoveSupplierContact>[] = [];
    for (let after: string | undefined; ; ) {
      const page = await projections.list(supplierContacts, event.groupId, { ...(after !== undefined && { after }), limit: CONTACTS_A_PAGE });
      for (const contact of page) if (contact.supplierId === supplierId && !contact.removed) ended.push({ kind: RemoveSupplierContact.kind, body: { supplierContactId: contact.supplierContactId }, key: contact.supplierContactId });
      if (page.length < CONTACTS_A_PAGE) return ended;
      after = page.at(-1)?.supplierContactId;
    }
  },
  fallback: () => [],
});
