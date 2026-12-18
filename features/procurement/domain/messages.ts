import { z } from 'zod';
import { EventId, GROUP_KIND, GROUP_ROW, Instant, OPERATIONS_GATE, PurchaseOrderId, SupplierContactId, defineCommand, defineEvent, defineProjection } from '@makan/contracts';
import { DeliveryFailure } from './contacts.ts';
import { NOTICE_CHANNELS, SUPPLIER_MESSAGES } from './messages.values.ts';

const SupplierMessage = z.enum(SUPPLIER_MESSAGES);

const NoticeChannel = z.enum(NOTICE_CHANNELS);

const ByEmailAndWhatsApp = z.object({ email: z.boolean(), whatsapp: z.boolean() });

const ByEmail = z.strictObject({ email: z.boolean() });

const NoticeSettings = z.object({
  'new order': ByEmailAndWhatsApp,
  'order changed': ByEmailAndWhatsApp,
  'change answered': ByEmail,
  reminder: ByEmailAndWhatsApp,
  'invoice disputed': ByEmailAndWhatsApp,
  'invoice signed off': ByEmail,
});

const SetSupplierNoticeSettings = defineCommand({
  kind: 'set supplier notice settings',
  intent:
    "An owner or operations manager sets, for each message to a supplier's contacts (procurement.md 6), whether it goes by email, by WhatsApp, both or neither; WhatsApp is offered only on the messages that ask the supplier to act. Each stays as set until set again.",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: NoticeSettings,
});

const MessageDelivery = z.discriminatedUnion('status', [
  z.object({ status: z.literal('sent'), supplierContactId: SupplierContactId, channel: NoticeChannel }),
  z.object({ status: z.literal('not delivered'), supplierContactId: SupplierContactId.nullable(), channel: NoticeChannel.nullable(), reason: DeliveryFailure }),
]);

export const AddressSupplierNotice = defineCommand({
  kind: 'address supplier notice',
  intent:
    "The notify-supplier-contacts process names one message about an order, to one current contact of its supplier, by one channel the notice settings name: each goes out and is reported on its own, so a send that times out leaves the others' reports standing. Not issued by a person.",
  actorKinds: ['system'],
  schema: z.object({ purchaseOrderId: PurchaseOrderId, message: SupplierMessage, supplierContactId: SupplierContactId, channel: NoticeChannel }),
});

export const RecordSupplierNotice = defineCommand({
  kind: 'record supplier notice',
  intent:
    "The send-supplier-notice process reports one addressed message about an order to one contact by one channel: sent, or not and why. With no contact and no channel, the notify-supplier-contacts process reports that the supplier had no contact on record, or that naming the messages timed out. Not issued by a person.",
  actorKinds: ['system'],
  schema: z.object({ purchaseOrderId: PurchaseOrderId, message: SupplierMessage, delivery: MessageDelivery }),
});

export const SupplierNoticeSettingsSet = defineEvent({
  kind: 'supplier notice settings set',
  version: 1,
  intent: "An owner or operations manager set how each message to a supplier's contacts goes: email, WhatsApp, both or neither.",
  payload: NoticeSettings,
  traits: GROUP_KIND,
});

export const SupplierNoticeAddressed = defineEvent({
  kind: 'supplier notice addressed',
  version: 1,
  intent: "A message about an order is to go to one supplier contact by one channel: which message, which order, which contact and channel. Ids only; its own id keys the one send and the one report that follow it.",
  payload: z.object({ purchaseOrderId: PurchaseOrderId, message: SupplierMessage, supplierContactId: SupplierContactId, channel: NoticeChannel }),
  traits: GROUP_KIND,
});

export const SupplierNoticeSent = defineEvent({
  kind: 'supplier notice sent',
  version: 1,
  intent: "A message about an order went to a supplier contact by email or WhatsApp: which message, which order, which contact and channel. Ids only; it held the order's number and a link to it, nothing else.",
  payload: z.object({ purchaseOrderId: PurchaseOrderId, message: SupplierMessage, supplierContactId: SupplierContactId, channel: NoticeChannel }),
  traits: GROUP_KIND,
});

export const SupplierNoticeNotSent = defineEvent({
  kind: 'supplier notice not sent',
  version: 1,
  intent: "A message about an order did not go out, and why: to one contact by one channel, or, with neither named, to no one because the supplier had no contact or the send timed out.",
  payload: z.object({ purchaseOrderId: PurchaseOrderId, message: SupplierMessage, supplierContactId: SupplierContactId.nullable(), channel: NoticeChannel.nullable(), reason: DeliveryFailure }),
  traits: GROUP_KIND,
});

export const messageCommandEntries = {
  'set supplier notice settings': { command: SetSupplierNoticeSettings, emits: ['supplier notice settings set'], refuses: [] },
  'address supplier notice': { command: AddressSupplierNotice, emits: ['supplier notice addressed'], refuses: [] },
  'record supplier notice': { command: RecordSupplierNotice, emits: ['supplier notice sent', 'supplier notice not sent'], refuses: [] },
} as const;

export const messageEventEntries = {
  'supplier notice settings set': SupplierNoticeSettingsSet,
  'supplier notice addressed': SupplierNoticeAddressed,
  'supplier notice sent': SupplierNoticeSent,
  'supplier notice not sent': SupplierNoticeNotSent,
} as const;

/** How each message to a supplier's contacts goes, as an owner last set it; no row means the defaults (messages.values.ts `DEFAULT_NOTICE_SETTINGS`). */
export const supplierNoticeSettings = defineProjection({
  name: 'supplier-notice-settings',
  staffReads: { 'operations-manager': 'all' },
  intent: "How each message to a supplier's contacts goes, as last set: email and, on the messages that ask the supplier to act, WhatsApp. No row: the defaults.",
  consumes: [SupplierNoticeSettingsSet],
  row: NoticeSettings,
  query: z.void(),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => event.payload,
});

const supplierNotices = defineProjection({
  name: 'supplier-notices',
  staffReads: { 'operations-manager': 'all' },
  intent: "Every message about an order to a supplier's contacts, oldest first: the order, which message, the contact and channel, when, and whether it went or why not.",
  consumes: [SupplierNoticeSent, SupplierNoticeNotSent],
  row: z.object({
    messageEventId: EventId,
    purchaseOrderId: PurchaseOrderId,
    message: SupplierMessage,
    supplierContactId: SupplierContactId.nullable(),
    channel: NoticeChannel.nullable(),
    at: Instant,
    reason: DeliveryFailure.nullable(),
  }),
  query: z.object({ purchaseOrderId: PurchaseOrderId.optional() }),
  keyOf: (event) => event.eventId,
  apply: (_row, event) => ({
    messageEventId: event.eventId,
    purchaseOrderId: event.payload.purchaseOrderId,
    message: event.payload.message,
    supplierContactId: event.payload.supplierContactId,
    channel: event.payload.channel,
    at: event.eventTime,
    reason: event.kind === 'supplier notice sent' ? null : event.payload.reason,
  }),
});

export const messageCommands = [SetSupplierNoticeSettings, AddressSupplierNotice, RecordSupplierNotice] as const;

export const messageEvents = [SupplierNoticeSettingsSet, SupplierNoticeAddressed, SupplierNoticeSent, SupplierNoticeNotSent] as const;

export const messageProjections = [supplierNoticeSettings, supplierNotices] as const;
