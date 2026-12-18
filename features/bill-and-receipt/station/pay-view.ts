import { DEFAULT_FAILED_PAYMENT_LIMIT, type PARK_WHYS, type Rail } from '../domain/values.ts';

/** What the pay screen reads of the draft's payments row (draft-payments). */
export interface PaymentsSeen {
  readonly holding: { readonly attemptId: string; readonly state: 'in flight' | 'parked' } | null;
  readonly failedPayments: number;
  readonly attempts: number;
  readonly bill: { readonly receiptNumber: string } | null;
  /** An approval on the draft the kiosk did not keep whose void is not recorded voided (`voidOwed`: owed, sent, not done, or a void of another sale): it may still stand. */
  readonly voidNotDone: boolean;
}

/** What the pay screen reads of the draft's latest attempt (tender-attempts). */
export interface AttemptSeen {
  readonly attemptId: string;
  readonly rail: Rail;
  readonly state: 'in flight' | 'parked' | 'confirmed' | 'declined' | 'not sent' | 'abandoned';
  /** Why it was declined, when it was. */
  readonly declined: 'declined' | 'nothing presented' | 'partial approval' | 'no receipt letters' | null;
  /** Why it parked, when it did: what the terminal said, or that it said nothing. */
  readonly parked: (typeof PARK_WHYS)[number] | null;
  /** Nothing presented only: what the diner put to the terminal before it gave up (a card it refused); null when nothing was. */
  readonly presented: 'card' | 'wallet' | null;
  /** Its decline was the draft's last failed payment and ended the order (T4): how many failed payments the order took; null when it ended none. */
  readonly endedAfter: number | null;
  /** The outlet's failed payment limit when it started: the draft's tries (T4). */
  readonly limit: number;
}

/** Why the last attempt took no money, in the words the diner gets (copy.ts). */
export type NotPaid = 'declined' | 'nothing presented' | 'card refused' | 'not sent';

export type PayView =
  | { readonly at: 'choosing' }
  | { readonly at: 'waiting'; readonly rail: Rail }
  /**
   * What the kiosk knows of a parked payment: `wallet`, the terminal gave up
   * after a QR was shown, and the wallet may still pay (G55); `bank`, the
   * terminal answered that the bank did not (BT); `unknown`, the terminal said
   * nothing the kiosk could read, so it cannot tell whether a card was read.
   */
  | { readonly at: 'parked'; readonly about: 'wallet' | 'bank' | 'unknown' }
  | { readonly at: 'void not done' }
  /** The last attempt took no money: which one, why, on which rail, how many failed payments the order has left before it ends, and of how many (T4). */
  | { readonly at: 'not paid'; readonly attemptId: string; readonly why: NotPaid; readonly rail: Rail; readonly left: number; readonly max: number }
  /** The draft's last failed payment ended the order (T4): no bill, nothing more to pay, after how many failed payments. */
  | { readonly at: 'order ended'; readonly tries: number }
  | { readonly at: 'paid'; readonly receiptNumber: string };

/**
 * The pay screen as the payment rows say: a bill is paid, an attempt holding
 * the draft is waited on (or parked), and the last attempt's end says why it
 * took no money and how many tries the order has left. The draft's last
 * failed payment ends the order (T4). A partial approval reads as a decline
 * to the diner (T10); once its void is not done, the draft takes no other
 * payment and the diner waits for the manager, so two charges never stand.
 */
export function payView(payments: PaymentsSeen | undefined, latest: AttemptSeen | undefined): PayView {
  if (payments?.bill != null) return { at: 'paid', receiptNumber: payments.bill.receiptNumber };
  const holding = payments?.holding ?? null;
  if (holding !== null) return holding.state === 'parked' ? { at: 'parked', about: latest?.parked === 'wallet presented' ? 'wallet' : latest?.parked === 'bank timeout' ? 'bank' : 'unknown' } : { at: 'waiting', rail: latest?.rail ?? 'card' };
  if (latest != null && latest.endedAfter !== null) return { at: 'order ended', tries: latest.endedAfter };
  // The next failed payment ends the order, so at least one try is left while it is open.
  const max = latest?.limit ?? DEFAULT_FAILED_PAYMENT_LIMIT;
  const left = Math.max(1, max - (payments?.failedPayments ?? 0));
  if (payments?.voidNotDone === true) return { at: 'void not done' };
  if (latest === undefined) return { at: 'choosing' };
  if (latest.state === 'not sent') return { at: 'not paid', attemptId: latest.attemptId, why: 'not sent', rail: latest.rail, left, max };
  if (latest.state === 'declined') return { at: 'not paid', attemptId: latest.attemptId, why: latest.declined === 'nothing presented' ? (latest.presented === null ? 'nothing presented' : 'card refused') : 'declined', rail: latest.rail, left, max };
  return { at: 'choosing' };
}
