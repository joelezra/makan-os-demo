import { defineRoutes } from '@makan/contracts/client';
import { SUPPLIER_PORTAL_PATH } from './order.values.ts';

/** The values entry: facts code outside the domain reads by value, with no zod (rule R20). */
export const routes = defineRoutes({
  supplierSignIn: { path: `${SUPPLIER_PORTAL_PATH}/:groupId/sign-in` as const, access: 'public', intent: "The supplier portal's sign-in: a contact types their email for a link, and the link opens the portal on this browser." },
  supplierOrders: { path: `${SUPPLIER_PORTAL_PATH}/:groupId` as const, access: 'public', intent: "The supplier portal: a contact's own supplier's purchase orders, each confirmed or answered with a proposed change." },
  purchaseOrders: { path: '/purchasing/orders', access: 'staff', intent: "A manager raises a purchase order at a warehouse, sends it on the supplier portal or outside it, and answers what comes back: signs it off, agrees to or turns down a supplier's change, confirms for a supplier off the portal, withdraws or closes it." },
  supplierContacts: { path: '/purchasing/contacts', access: 'staff', intent: 'An owner or operations manager adds the people at each supplier who sign in to the supplier portal, sees when each last signed in, and removes one, which ends their portal access at once.' },
  supplierNotices: { path: '/purchasing/messages', access: 'staff', intent: "An owner or operations manager sets how each message to a supplier's contacts goes, by email, WhatsApp, both or neither, and reads every message sent or not." },
  orderSettings: { path: '/purchasing/settings', access: 'staff', intent: 'An owner or operations manager sets when a purchase order waits for sign-off, whether suppliers see expected prices, and when an unanswered order is chased.' },
});

/** The shape a page checks a typed email against before it sends it: something, an @, something with a dot in it. */
export const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A supplier contact's pass key in a browser's storage, per group: the sign-in page writes it, the portal reads it. */
export const supplierPassKey = (groupId: string): string => `makan.supplier-pass.${groupId}`;

export * from './order.values.ts';
export * from './messages.values.ts';
