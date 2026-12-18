import { declareFeature, defineFeature } from '@makan/contracts';
import { SupplierDeliveryRecorded, SupplierEnded } from '../../wms/domain/index.ts';
import { outboundMessage } from '../../../seams/outbound-message/port/index.ts';
import { RevealSupplierContact, SupplierContactRevealed, contactCommandEntries, contactCommands, contactEventEntries, contactEvents, contactProjections, contactRecords, supplierContact, supplierContacts, supplierPass, supplierPassIdentityOf } from './contacts.ts';
import { inviteSupplierContact, removeEndedSupplierContacts, sendSupplierSignIn } from './contacts-process.ts';
import { decider } from './decider.ts';
import { messageCommandEntries, messageCommands, messageEventEntries, messageEvents, messageProjections } from './messages.ts';
import { notifySupplierContacts, sendSupplierNotice } from './messages-process.ts';
import { orderCommandEntries, orderCommands, orderEventEntries, orderEvents, orderProjections } from './order.ts';

/**
 * The declaration of procurement (fnb-pos docs/spec/procurement.md): buying
 * from suppliers on the WMS pillar. It reads WMS's stock locations, items,
 * suppliers and the deliveries recorded against an order; WMS never imports
 * it. The orders (order.ts), then supplier contacts and their sign-in to the
 * portal (contacts.ts), then the messages about an order to those people by
 * email and WhatsApp, with the group's notice settings and a log
 * (messages.ts); delivery notices and invoices come in later shape PRs, each
 * an area file of its own.
 */
export const declared = declareFeature([...orderCommands, ...contactCommands, ...messageCommands], [...orderEvents, ...contactEvents, ...messageEvents])({
  name: 'procurement',
  pillar: 'WMS',
  intent: "Buying from suppliers: a warehouse's purchase orders, numbered per group, raised, signed off where the group asks it, sent on the supplier portal or outside it, confirmed or answered with a proposed change the manager agrees to or turns down, changed or withdrawn before anything arrives, and closed with what never came shown short; what has arrived against each, from the deliveries WMS records; the group's order settings; the people at each supplier who sign in to the supplier portal with a link sent to their email; and the messages that tell them of an order by email and WhatsApp, as the group's notice settings say, each logged.",
  commands: { ...orderCommandEntries, ...contactCommandEntries, ...messageCommandEntries },
  events: { ...orderEventEntries, ...contactEventEntries, ...messageEventEntries },
});

export const manifest = defineFeature(declared, { decider, records: [...contactRecords], projections: [...orderProjections, ...contactProjections, ...messageProjections], processes: [inviteSupplierContact, sendSupplierSignIn, removeEndedSupplierContacts, notifySupplierContacts, sendSupplierNotice], seams: [outboundMessage], supplierPass: { record: supplierPass, identityOf: supplierPassIdentityOf, expiresAtOf: (data) => supplierPass.schema.parse(data).expiresAt, contacts: supplierContacts, supplierOf: (row) => { const contact = supplierContacts.row.parse(row); return contact.removed ? null : contact.supplierId; } }, identity: { record: supplierContact, rowField: 'supplierContactId', reveals: [{ command: RevealSupplierContact, event: SupplierContactRevealed, ids: 'supplierContactId', fields: { email: ['email'], whatsapp: ['whatsapp'] } }] }, consumes: [SupplierDeliveryRecorded, SupplierEnded] });
