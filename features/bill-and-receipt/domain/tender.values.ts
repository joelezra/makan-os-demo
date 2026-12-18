/**
 * The tender's facts a page or the station runtime reads by value (rule
 * R20: no zod here). fnb-pos docs/spec/payments.md is the source; section
 * and rule numbers below are its own. Where the outlet's terminal showed
 * otherwise (18 Nov, docs/design/2026-11-18-kiosk-payments), the note says so.
 */

/**
 * The two ways the diner taps at the kiosk (section 1). Both run on the card
 * terminal: QR is its Show QR, paid by a wallet (18 Nov). The tile sets
 * what the kiosk says; the answer says who actually paid. Cash is not a rail.
 */
export const RAILS = ['card', 'qr'] as const;
export type Rail = (typeof RAILS)[number];

/** How a diner eats, frozen on the attempt with the buzzer and the clip. */
export const DINING_OPTIONS = ['dine in', 'takeaway'] as const;

/**
 * Why a sale did not go through. Only the rail declines. `nothing presented`
 * is the terminal ending the sale itself (its CT: no card or QR in its
 * ~60 s, or it refused the card), nothing charged. `partial approval` is
 * T10: an approval for another amount. `no receipt letters` is an approval
 * the station cannot bill, because its receipt letters went after the sale
 * started (a station with none starts no sale): voided, never a receipt.
 */
export const DECLINE_REASONS = ['declined', 'nothing presented', 'partial approval', 'no receipt letters'] as const;

/**
 * The declines that are a failed payment (T4, Joel 2026-11-28): a try by the
 * diner that took no money. A partial approval is not one: it is not the
 * diner's doing, and its void already stops the draft until it is done.
 */
export const FAILED_PAYMENT_REASONS: readonly (typeof DECLINE_REASONS)[number][] = ['declined', 'nothing presented'];

/** Provably no money moved: the sale never reached the card or QR stage. Not a decline. */
export const NOT_SENT_WHYS = ['link down', 'check digit rejected', 'terminal busy'] as const;

/**
 * The rail may have moved money and has not said: the attempt parks (T7).
 * `wallet presented` is the terminal ending a sale (its CT) after the diner
 * showed a wallet: the wallet payment may still complete, so it is never a
 * decline the diner pays again after (G55).
 */
export const PARK_WHYS = ['no answer', 'link lost after send', 'bank timeout', 'answer unreadable', 'station restarted', 'wallet presented'] as const;

/** Why the station voids an approval it will not keep (T9b, T10, T11). */
export const VOID_WHYS = ['partial approval', 'second confirmation', 'abandoned', 'no receipt letters'] as const;

/**
 * What a void came to. The outlet's terminal stops a void on its host menu
 * and a Confirm screen until staff tap them (18 Nov), so a void the staff
 * did not finish ends `not finished` (the terminal's CT): nothing voided,
 * still owed, and never sent again by itself.
 */
export const VOID_NOT_DONE = ['refused', 'not sent', 'not finished', 'unresolved'] as const;

/**
 * What a manager's terminal check found on the card terminal (payments
 * T7a, T9a; Joel 2026-12-03): the sale approved (its invoice and approval
 * code, never an amount: it is the attempt's), not charged, or a sale the
 * station did not keep voided by hand on the terminal.
 */
export const CHECK_FINDINGS = ['approved', 'not charged', 'voided by hand'] as const;

/** Where on the terminal the manager read it: the sale's receipt, its transaction history, or the batch report. */
export const SEEN_ON = ['receipt', 'transaction history', 'batch report'] as const;

/** Who paid a sale the manager found approved, as the terminal's receipt says: a card, or a wallet by the terminal's QR (which answers with no approval code). */
export const PAID_BY = ['card', 'wallet'] as const;

/**
 * Where a payment stood when the kiosk applied a manager's terminal check
 * (the alert it cleared): parked, waiting on the terminal; abandoned with nothing to void
 * (check the terminal); found charged after its abandon, owed to the diner
 * (charged, no order); a void nobody finished (void not done); a void of
 * another sale (check the void).
 */
export const STUCK = ['parked', 'check the terminal', 'charged, no order', 'void not done', 'check the void'] as const;

/** Why a kiosk did not apply a manager's terminal check: it never started the attempt, it is not stuck (paid, declined, in flight, resolved already), its void is still at the terminal, or the void named another sale's invoice. */
export const CHECK_NOT_APPLIED = ['unknown attempt', 'not stuck', 'void under way', 'another sale', 'no receipt letters'] as const;

/**
 * How long past its rail timeout an attempt may stay in flight: the card
 * charge settles it within 10 s of the timeout (parked when nothing came).
 * Longer, the kiosk holds an answer it could not record (a full disk) or has
 * gone quiet, and the manager is alerted off the kiosk too.
 */
export const IN_FLIGHT_GRACE_MS = 90_000;

/** When an approval was heard: in time, by the one resolve at the rail timeout, or late (after the attempt parked). */
export const HEARD = ['in time', 'by resolve', 'late'] as const;

/** Who closes an abandoned attempt: the machine, by a void sent for staff to finish at the terminal (its invoice known), or the manager, where no invoice came back to void by (T9). */
export const CLOSURES = ['closed by machine', 'manager'] as const;

/**
 * Where one attempt stands. `in flight` and `parked` hold the draft frozen
 * (T2, T3); the rest are ends. `abandoned` can still hear a late answer
 * (T9b), which is recorded and voided, never a bill.
 */
export const ATTEMPT_STATES = ['in flight', 'parked', 'confirmed', 'declined', 'not sent', 'abandoned'] as const;
export type AttemptState = (typeof ATTEMPT_STATES)[number];

/** An attempt that holds its draft: no second attempt, no change to the order, no draft end (T2). */
export const HOLDS_THE_DRAFT: readonly AttemptState[] = ['in flight', 'parked'];

/**
 * Per-outlet tender settings and their defaults (section 2, section 11's
 * outlet). No command sets them: every outlet runs on these.
 */
export const TENDER_DEFAULTS = {
  /** How long a parked attempt keeps resolving before the system abandons it (T7): 10 minutes. */
  parkWindowMs: 600_000,
  /** The per-bill ceiling in sen: over it no attempt starts (T15): RM 1,000. */
  billCeilingSen: 100_000,
  /** The parked screen shows this long, then the kiosk returns to Start (Q4). */
  parkedScreenMs: 30_000,
} as const;

/**
 * The failed payments (FAILED_PAYMENT_REASONS, heard in flight, either rail)
 * one draft takes before `set failed payment limit` (Joel 2026-11-28): the
 * last of them ends the draft (T4). A manager sets 1 to 10 per outlet.
 */
export const DEFAULT_FAILED_PAYMENT_LIMIT = 3;
export const FAILED_PAYMENT_LIMITS = { least: 1, most: 10 } as const;

/** How long the manager's alert for an order its failed payments ended stays up: it then clears by itself (architect, 29 Nov). */
export const ORDER_ENDED_ALERT_MS = 15 * 60_000;

/** The resolve backoff while parked (T7): 5 s, 10 s, 20 s, then every 30 s until the park window ends. */
export const RESOLVE_BACKOFF_MS = [5_000, 10_000, 20_000, 30_000] as const;

/**
 * The refusal the draft's other commands (vouchers, cards, lines) give
 * while an attempt holds the draft. One name, so every command says the same.
 */
export const PAYMENT_STARTED = 'payment started';
