import type { TradingMode } from '@makan/contracts';

/**
 * Where a purchase order stands (fnb-pos docs/spec/procurement.md 4, 5.1):
 * raised and not yet sent, sent and waiting on the supplier's answer, the
 * supplier's proposed change waiting on the manager, confirmed, withdrawn,
 * or closed by a manager with what never came shown short. Whether it is
 * signed off, and whether every line has arrived, are read beside the state.
 */
export const PURCHASE_ORDER_STATES = ['raised', 'sent', 'change proposed', 'confirmed', 'withdrawn', 'closed'] as const;

/** How a purchase order reached its supplier (procurement.md 4.3): on the supplier portal, or by phone, paper or the manager's own message, with the manager answering for the supplier. */
export const SEND_WAYS = ['portal', 'outside portal'] as const;

/** The longest reason or note on a purchase order (a withdrawal, a close, a turned-down change), in characters. */
export const MOST_ORDER_CHARS = { reason: 200 } as const;

/** The first number a group's purchase orders take, shown as PO-000001; a test warehouse's orders count from it in a series of their own. */
export const FIRST_ORDER_NUMBER = 1;

/**
 * The group's order settings as they stand before an owner sets any
 * (procurement.md 4.2, 4.6, 6; Joel approved 2026-12-13): no sign-off,
 * prices shown to the supplier, one reminder 24 hours after an order goes
 * unanswered. Each is the business's to change in the command centre (J02).
 */
export const DEFAULT_ORDER_SETTINGS = { signOffAboveSen: null, pricesShownToSupplier: true, answerReminderHours: 24 } as const;

/** The range an owner may set the reminder in, in hours; none turns it off. */
export const ANSWER_REMINDER_HOURS = { least: 1, most: 168 } as const;

/** How long a supplier contact's sign-in link opens the portal after it was sent, in minutes (procurement.md 7). */
export const SIGN_IN_LINK_MINUTES = 15;

/** How long a supplier contact stays signed in on a browser, in days (procurement.md 7). */
export const SUPPLIER_SESSION_DAYS = 30;

/** Where the supplier portal's pages are, with the group's id after it. */
export const SUPPLIER_PORTAL_PATH = '/supplier';

/** A purchase order's number as people read it: PO-000001, or TEST-PO-000001 for an order of a test warehouse, which has its own series. */
export const orderNumberOf = (number: number, trading: TradingMode = 'live'): string => `${trading === 'test' ? 'TEST-' : ''}PO-${String(number).padStart(6, '0')}`;
