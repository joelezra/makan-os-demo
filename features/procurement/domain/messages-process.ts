import { GROUP_ROW, RecordId, SupplierContactId, defineProcess, type BodyOf, type EventOf, type ProcessDeps, type ProjectionsReader } from '@makan/contracts';
import { outboundMessage } from '../../../seams/outbound-message/port/index.ts';
import { supplierContact, supplierContacts } from './contacts.ts';
import { DEFAULT_NOTICE_SETTINGS } from './messages.values.ts';
import { AddressSupplierNotice, RecordSupplierNotice, SupplierNoticeAddressed, supplierNoticeSettings } from './messages.ts';
import { ProposedChangeAgreed, ProposedChangeTurnedDown, PurchaseOrderChanged, PurchaseOrderSent, PurchaseOrderWithdrawn, purchaseOrders } from './order.ts';
import { SUPPLIER_PORTAL_PATH, orderNumberOf } from './order.values.ts';

type Body = BodyOf<typeof RecordSupplierNotice>;

type Addressed = BodyOf<typeof AddressSupplierNotice>;

type Trigger = EventOf<typeof PurchaseOrderSent | typeof PurchaseOrderChanged | typeof PurchaseOrderWithdrawn | typeof ProposedChangeAgreed | typeof ProposedChangeTurnedDown>;

const CONTACTS_PAGE = 200;

const messageOf = (event: Trigger): Body['message'] => {
  switch (event.kind) {
    case 'purchase order sent':
      return 'new order';
    case 'purchase order changed':
    case 'purchase order withdrawn':
      return 'order changed';
    case 'proposed change agreed':
    case 'proposed change turned down':
      return 'change answered';
  }
};

async function currentContactsOf(projections: ProjectionsReader, event: Trigger, supplierId: string) {
  const found: SupplierContactId[] = [];
  for (let after: string | undefined; ; ) {
    const page = await projections.list(supplierContacts, event.groupId, { ...(after !== undefined && { after }), limit: CONTACTS_PAGE });
    found.push(...page.filter((contact) => contact.supplierId === supplierId && !contact.removed).map((contact) => contact.supplierContactId));
    if (page.length < CONTACTS_PAGE) return found;
    after = page.at(-1)?.supplierContactId;
  }
}

async function addressed(event: Trigger, { records, projections }: ProcessDeps<null>) {
  const { purchaseOrderId } = event.payload;
  const message = messageOf(event);
  const order = await projections.get(purchaseOrders, event.groupId, purchaseOrderId);
  const onPortal = event.kind === 'purchase order sent' ? event.payload.way === 'portal' : order?.way === 'portal';
  if (order === undefined || !onPortal) return [];
  const settings = (await projections.get(supplierNoticeSettings, event.groupId, GROUP_ROW)) ?? DEFAULT_NOTICE_SETTINGS;
  const channels = settings[message];
  const byWhatsApp = 'whatsapp' in channels && channels.whatsapp;
  if (!channels.email && !byWhatsApp) return [];
  const contacts = await currentContactsOf(projections, event, order.supplierId);
  const noOne = [{ kind: 'record supplier notice', body: { purchaseOrderId, message, delivery: { status: 'not delivered', supplierContactId: null, channel: null, reason: 'no contact on record' } } } as const];
  if (contacts.length === 0) return noOne;
  const notices: { kind: 'address supplier notice'; body: Addressed; key: string }[] = [];
  const address = (supplierContactId: SupplierContactId, channel: Addressed['channel']) => {
    notices.push({ kind: 'address supplier notice', body: { purchaseOrderId, message, supplierContactId, channel }, key: `${supplierContactId} ${channel}` });
  };
  for (const supplierContactId of contacts) {
    if (channels.email) address(supplierContactId, 'email');
    if (byWhatsApp && (await records.get(supplierContact, event.groupId, RecordId.parse(supplierContactId)))?.whatsapp != null) address(supplierContactId, 'whatsapp');
  }
  return notices.length === 0 ? noOne : notices;
}

async function sent(event: EventOf<typeof SupplierNoticeAddressed>, { adapter, records, projections }: ProcessDeps<typeof outboundMessage>) {
  const { purchaseOrderId, message, supplierContactId, channel } = event.payload;
  const report = (delivery: Body['delivery']) => [{ kind: 'record supplier notice', body: { purchaseOrderId, message, delivery } } as const];
  const notSent = (reason: Extract<Body['delivery'], { status: 'not delivered' }>['reason']) => report({ status: 'not delivered', supplierContactId, channel, reason });
  const order = await projections.get(purchaseOrders, event.groupId, purchaseOrderId);
  const contact = await records.get(supplierContact, event.groupId, RecordId.parse(supplierContactId));
  if (order === undefined || contact === null) return notSent('no contact on record');
  const request = { message, orderNumber: orderNumberOf(order.number), path: `${SUPPLIER_PORTAL_PATH}/${event.groupId}`, idempotencyKey: event.eventId };
  const sending = channel === 'email' ? adapter.sendOrderMessage({ ...request, to: contact.email }) : contact.whatsapp === null ? undefined : adapter.sendWhatsApp({ ...request, to: contact.whatsapp });
  if (sending === undefined) return notSent('no contact on record');
  const delivery = await sending;
  return delivery.status === 'sent' ? report({ status: 'sent', supplierContactId, channel }) : notSent(delivery.reason);
}

/**
 * notify-supplier-contacts. An order sent on the portal, then changed,
 * withdrawn, or its proposed change answered -> `address supplier notice` for
 * each current contact of its supplier and each channel the notice settings
 * name for it (WhatsApp only to a contact who gave a number), each keyed by
 * its contact and channel so its command id holds when the contacts change
 * before a repeat. It sends nothing: send-supplier-notice sends each one. With
 * no current contact, or none the settings' channels reach, one report says so; an order sent outside the portal
 * tells no one. Past the dispatcher's timeout, or on a throw, `fallback`
 * reports `timed out`, naming no contact, since nothing was addressed.
 */
export const notifySupplierContacts = defineProcess({
  name: 'notify-supplier-contacts',
  intent: "Name each message a supplier's contacts get, by email and WhatsApp as the notice settings say, when an order on the portal is new, changed or withdrawn, or their proposed change was answered: one per contact and channel, sent by send-supplier-notice.",
  on: [PurchaseOrderSent, PurchaseOrderChanged, PurchaseOrderWithdrawn, ProposedChangeAgreed, ProposedChangeTurnedDown],
  seam: null,
  issues: [AddressSupplierNotice, RecordSupplierNotice],
  react: addressed,
  fallback: (event) => [{ kind: 'record supplier notice', body: { purchaseOrderId: event.payload.purchaseOrderId, message: messageOf(event), delivery: { status: 'not delivered', supplierContactId: null, channel: null, reason: 'timed out' } } }] as const,
});

/**
 * send-supplier-notice. Each `supplier notice addressed` -> one message to
 * that contact by that channel, holding the order's number and a link to the
 * portal, keyed by the addressed event's id so a send repeated after a crash
 * goes out once -> one `record supplier notice`, whose command id comes from
 * that event too. A process of its own, with its own place in the stream, so
 * a revision that predates it never passes a notice still waiting. Past the
 * dispatcher's timeout, or on a throw, `fallback` reports `timed out` for
 * that message alone, so the others keep their reports.
 */
export const sendSupplierNotice = defineProcess({
  name: 'send-supplier-notice',
  intent: "Send each message notify-supplier-contacts names to that supplier contact by that channel, with the order's number and a link to the portal, and report it sent, or not and why.",
  on: [SupplierNoticeAddressed],
  seam: outboundMessage,
  issues: [RecordSupplierNotice],
  react: sent,
  fallback(event) {
    const { purchaseOrderId, message, supplierContactId, channel } = event.payload;
    return [{ kind: 'record supplier notice', body: { purchaseOrderId, message, delivery: { status: 'not delivered', supplierContactId, channel, reason: 'timed out' } } }] as const;
  },
});
