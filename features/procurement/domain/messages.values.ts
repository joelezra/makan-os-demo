/**
 * The messages the group sends a supplier's contacts about an order
 * (fnb-pos docs/spec/procurement.md 6): a new order to answer; an order
 * changed or withdrawn; their proposed change agreed or turned down; a
 * reminder of an order not answered; an invoice disputed; an invoice signed off.
 */
export const SUPPLIER_MESSAGES = ['new order', 'order changed', 'change answered', 'reminder', 'invoice disputed', 'invoice signed off'] as const;

/** The messages that ask the supplier to act on the portal: only these may also go by WhatsApp (procurement.md 6). */
export const ACT_ON_MESSAGES = ['new order', 'order changed', 'reminder', 'invoice disputed'] as const;

/** How a message reaches a contact: their email, or their WhatsApp number when they gave one. */
export const NOTICE_CHANNELS = ['email', 'whatsapp'] as const;

/**
 * How each message goes before an owner sets any (procurement.md 6): what
 * asks the supplier to act goes by email and WhatsApp, the reminder by
 * WhatsApp alone, the rest by email. The business's to change in the command
 * centre (J02).
 */
export const DEFAULT_NOTICE_SETTINGS = {
  'new order': { email: true, whatsapp: true },
  'order changed': { email: true, whatsapp: true },
  'change answered': { email: true },
  reminder: { email: false, whatsapp: true },
  'invoice disputed': { email: true, whatsapp: true },
  'invoice signed off': { email: true },
} as const;
