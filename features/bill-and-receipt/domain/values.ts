import { defineRoutes, defineScreens } from '@makan/contracts/client';

/**
 * The values entry (rule R20): what a station screen reads by value. The
 * kiosk's screens (direction B with pictures) are bound through the station
 * surface (features/bill-and-receipt/station).
 */
export const routes = defineRoutes({
  paymentSettings: { path: '/payments/settings', access: 'staff', intent: "How many failed payments end an order at each outlet: a manager sets 1 to 10, 3 until set, and the outlet's kiosks take it for the next payment." },
  orderSettings: { path: '/orders/settings', access: 'staff', intent: "Whether each outlet's kiosks take an order of only drinks and snacks: the owner or the outlet's manager allows it, off until set, and the outlet's kiosks take it within a minute." },
  paymentAlerts: { path: '/payments/alerts', access: 'staff', intent: "The manager's card payment alerts from every kiosk, as the kiosks upload them: an answer not recorded, an attempt to check at the terminal, a void waiting or not done." },
  refunds: { path: '/payments/refunds', access: 'staff', intent: "The bills the kiosks uploaded, newest first, with what each collected and what was refunded: a manager picks a bill, the lines it repays and a reason from the refund reason list, and records a refund made on the card terminal or in the acquirer's site. The amount comes from the bill; the bill stands." },
  refundReasons: { path: '/payments/refund-reasons', access: 'staff', intent: 'The refund reason list a manager picks from when recording a refund: the owner keeps it, one reason a line, and until then the default list holds.' },
});

/** The self-serve kiosk's screens, in the order a diner meets them (board: B with pictures). */
export const screens = defineScreens({
  start: { kinds: ['unattended'], intent: 'A full-screen ad and the language; a tap anywhere asks dine in or takeaway in a pop-up, and the answer starts the order.' },
  order: { kinds: ['unattended'], intent: 'An ad banner and the bowl live from the scale on top, the categories (soup with its spice, snacks, beverages) down the side with the chosen one beside them, the subtotal and Review; the bill as a sheet over it.' },
  tags: { kinds: ['unattended'], intent: 'The buzzer, then the clip: each held at the scanner in a big picture, its number in a box and the pad always there; a scan moves on by itself, then pay.' },
  pay: { kinds: ['unattended'], intent: 'The amount big and the buzzer, QR / E-wallet or card as two tiles in a panel at the bottom; then its wait, the picture on top and the amount under it (demo terminal: no payment is taken).' },
  done: { kinds: ['unattended'], intent: 'Payment received: the buzzer number big, the cashback the bill earns with the QR to add it on a phone, and Start a new order; back to Start by itself after 10 s, or 30 s with the QR.' },
});

export { MOST_BOWLS, MOST_GRAMS, MOST_OF_ONE_ITEM, afterDiscount, bowlAmount, bowlGrams, countAmount, draftDiscount, draftSubtotal, minimumProgress, whyNotLocked, type BowlToPrice, type DiscountBenefit, type DiscountMoneyValue, type DiscountTerms, type DraftToDiscount, type DraftToPrice, type LockRefusal, type MinimumProgress, type ScaleReadingValue } from './bill.values.ts';
/** Whether a base on the menu offers a spice level (menu-catalogue's rule), for the order page's bowl sheet. */
export { offersSpice } from '../../menu-catalogue/domain/values.ts';
export { parseTagNumber, readScan, type ScanRead, type TagNumber } from './scan.values.ts';
export { checkFindingsFor, managerAlerts, type PaymentAlert, type PaymentAlertWhat } from './payment-alerts.values.ts';
export { DEFAULT_REFUND_REASONS, REFUND_REASON_BOUNDS, replayRefund, sameReason, type LinePicked } from './refund.values.ts';
export { DEFAULT_RECEIPT_PRINTING, RECEIPT_PRINTINGS, type ReceiptPrinting } from './receipt.values.ts';

/**
 * The lightest bowl an outlet takes before `set minimum weight` (Joel
 * 2026-11-05; RATIONALE 3.5). Under it the kiosk asks the diner to add the
 * grams still missing; it never charges a minimum (the money engine's
 * minimum charge stays off).
 */
export const DEFAULT_MINIMUM_GRAMS = 200;

/** The lightest and the heaviest minimum bowl `set minimum weight` takes, in grams: the page says the range before it sends one. */
export const MINIMUM_WEIGHTS = { least: 1, most: 2_000 } as const;

/**
 * How long an open kiosk order sits with no input before the kiosk asks
 * "Would you like to continue?", and how long that question counts down
 * before the order ends, in seconds, before `set station idle times`
 * (station-order.idle-ends; Joel 2026-12-15, "Go with your picks").
 */
export const DEFAULT_STATION_IDLE_TIMES = { askAfterSeconds: 45, countdownSeconds: 20 } as const;

/** The shortest and the longest of each kiosk idle time `set station idle times` takes, in seconds: the page says the range before it sends one. */
export const STATION_IDLE_TIME_BOUNDS = { askAfterSeconds: { least: 10, most: 600 }, countdownSeconds: { least: 5, most: 120 } } as const;

/**
 * Whether an outlet's kiosks take an order with no bowl, only drinks and
 * add-ons, before `set orders without a bowl` (Joel 2026-11-29: "i can't
 * just order a drink or snack ... a setting in the command centre that
 * allows/disallows"). Off until a manager allows it.
 */
export const DEFAULT_ORDERS_WITHOUT_A_BOWL = false;

/**
 * The grams every weighed price a customer sees is stated per, on the kiosk
 * and on the receipt, as "RM3.50/50g" (the owner's rule, 2026-12-12: per 50 g
 * everywhere). Display only: the menu keeps its tariff per 100 g and the
 * money engine prices by it (ADR 0002).
 */
export const STATED_PER_GRAMS = 50;

/**
 * A tariff per 100 g as stated per STATED_PER_GRAMS, in sen, rounded half up
 * (RM3.85 per 100 g reads RM1.93/50g), never refused. Display only:
 * `bowlAmount` prices every bowl per 100 g.
 */
export function statedTariff(senPer100g: number): number {
  return Math.floor((senPer100g * STATED_PER_GRAMS * 2 + 100) / 200);
}

/**
 * Why a draft ended with no bill: the diner pressed Start over, left it idle
 * past the draft idle timeout, the business day closed mid-order (Joel
 * 2026-11-06: a day close ends an open draft at once), or its payment never
 * completed: a parked attempt declined or was abandoned (payments.md T8).
 */
export const DRAFT_END_REASONS = ['started over', 'idle', 'day closed', 'payment not completed'] as const;

export { ATTEMPT_STATES, CHECK_FINDINGS, CLOSURES, DECLINE_REASONS, DEFAULT_FAILED_PAYMENT_LIMIT, DINING_OPTIONS, FAILED_PAYMENT_LIMITS, HEARD, HOLDS_THE_DRAFT, NOT_SENT_WHYS, ORDER_ENDED_ALERT_MS, PAID_BY, PARK_WHYS, PAYMENT_STARTED, RAILS, RESOLVE_BACKOFF_MS, SEEN_ON, TENDER_DEFAULTS, VOID_NOT_DONE, VOID_WHYS, type AttemptState, type Rail } from './tender.values.ts';

/** The most options one bowl holds, every group of its soup together. */
export const BOWL_CHOICES_MOST = 20;
