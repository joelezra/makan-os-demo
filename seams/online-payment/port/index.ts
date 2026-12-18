import { defineSeam, type SeamTraits, type Sen } from '@makan/contracts';


/** How the diner's page reaches the checkout: a page to redirect to, or the rail's script opened in the page (Curlec Standard Checkout, where Apple Pay shows in Safari). */
export type CheckoutHandle =
  | { readonly kind: 'hosted'; readonly url: string }
  | { readonly kind: 'script'; readonly railOrderId: string; readonly key: string };

/** The tender family the payer used at the checkout (bill-and-receipt's TenderFamily but cash): the QR e-wallets are qr. */
export type OnlineTenderFamily = 'card' | 'qr' | 'online banking';

/**
 * The scheme within the family (bill-and-receipt's TenderScheme): a card's
 * network or Apple Pay (card); DuitNow QR or the e-wallet by name (qr); FPX or
 * DuitNow Pay (online banking). `other card` and `other qr`: one the rail
 * names but the seam does not know.
 */
export type OnlineTenderScheme =
  | 'apple pay'
  | 'visa'
  | 'mastercard'
  | 'amex'
  | 'other card'
  | 'duitnow qr'
  | 'grabpay'
  | 'touchngo'
  | 'boost'
  | 'shopeepay'
  | 'other qr'
  | 'fpx'
  | 'duitnow pay';

/** What releasing a held payment means for the payer: a card hold dropped at the bank, or a refund made by the rail (5 to 7 working days at Curlec). */
export type ReleaseIs = 'hold dropped' | 'refund';

export type FailedReason = 'declined' | 'cancelled' | 'expired';

/**
 * Where one share payment stands at the rail. `matchingKey` is the
 * rail's id for the money itself (Curlec: the payment id), what a
 * settlement report names. `unresolved`: the rail did not say, or said
 * nothing yet; ask again, never read it as failed.
 */
export type PaymentAnswer =
  | { readonly status: 'held'; readonly railRef: string; readonly family: OnlineTenderFamily; readonly scheme: OnlineTenderScheme; readonly releaseIs: ReleaseIs; readonly matchingKey: string }
  | { readonly status: 'captured'; readonly railRef: string; readonly matchingKey: string }
  | { readonly status: 'failed'; readonly reason: FailedReason }
  | { readonly status: 'released'; readonly railRef: string }
  | { readonly status: 'unresolved' };

/** What opening a checkout needs. What the checkout shows the payer and where it sends them back to are not here: the page passes them to the rail's checkout itself (Curlec: Standard Checkout's description and callback_url). */
export interface OpenRequest {
  /** The share payment's id. */
  readonly paymentId: string;
  readonly amount: Sen;
  /** The event id of `share payment started`: a repeat opens nothing new and answers the same checkout. */
  readonly idempotencyKey: string;
}

/**
 * `provider down`: the rail refused or did not answer; a later try may open one.
 * `online payment off`: this cloud takes no online payment (ONLINE_PAYMENT=off), so
 * no checkout opens, and none will until an adapter that takes payments is set.
 */
export type OpenAnswer = { readonly status: 'opened'; readonly railRef: string; readonly checkout: CheckoutHandle } | { readonly status: 'provider down' } | { readonly status: 'online payment off' };

/** `refunded`: the rail took the refund. `refused`: it never will as asked (not captured, more than was paid). `unresolved`: ask again under the same key. */
export type RefundAnswer = { readonly status: 'refunded' | 'refused' | 'unresolved' };

/** An inbound webhook as the cloud received it: the raw body, unparsed, because the signature is over its bytes. */
export interface WebhookRequest {
  readonly headers: { get(name: string): string | null };
  readonly rawBody: string;
}

/**
 * What a signed webhook says. `not about a payment`: signed by the rail,
 * but about something the seam does not follow (a downtime notice); the cloud
 * answers it 200 and does nothing.
 */
export type HeardWebhook = { readonly railRef: string; readonly answer: PaymentAnswer } | 'not about a payment';

export interface OnlinePaymentAdapter {
  open(request: OpenRequest): Promise<OpenAnswer>;
  /**
   * Where the checkout stands, from every attempt on it. `failed` does not end
   * a checkout: the payer may retry on it, so a `held` after `failed` is that
   * retry succeeding. The caller takes it as held while the draft is still
   * open; otherwise it is a late payment to log, never captured (the capture
   * timeout refunds it), as for `held` after `released`.
   */
  resolve(railRef: string): Promise<PaymentAnswer>;
  /** Takes a held payment's money. A repeat answers captured again and takes nothing more. */
  capture(request: { readonly railRef: string; readonly amount: Sen; readonly idempotencyKey: string }): Promise<PaymentAnswer>;
  /**
   * Gives a held payment back. Curlec has no void: it answers `unresolved`
   * while a payment is still held or the payer is still at the checkout, and
   * `released` once no attempt can move money. A `held` heard after `released`
   * is never captured (the capture timeout refunds it): the caller treats it
   * as a late payment to log, not to fulfil.
   */
  release(request: { readonly railRef: string; readonly idempotencyKey: string }): Promise<PaymentAnswer>;
  /** Refunds a captured payment, staff only. */
  refund(request: { readonly railRef: string; readonly amount: Sen; readonly idempotencyKey: string }): Promise<RefundAnswer>;
  /**
   * Verifies a webhook and says what it means. Null when its signature does not
   * hold or its body is not the rail's. A repeat delivery answers the same.
   * A webhook is about one attempt of the checkout, not the whole of it: it
   * answers `held` or `captured` as that attempt says, and `unresolved` for an
   * attempt that failed or was released, so the cloud calls `resolve`, which
   * reads every attempt; `failed` and `released` come only from `resolve`.
   * Webhooks arrive late and out of order: the caller treats `held` after
   * `captured` as doing nothing, and `held` after `released` as a late payment
   * to log, not to fulfil: it is never captured, the capture timeout refunds it.
   * A `held` after `failed` is the payer's retry on the same checkout: held
   * while the draft is still open, else a late payment to log (see `resolve`).
   */
  hear(request: WebhookRequest): HeardWebhook | null;
  /** The rail this adapter reaches, as a lowercase id (`curlec`, `emulator`): what a rail tender records as its `rail`, so a reconciliation knows whose settlement report to read (the card terminal's `railBrand` alike). */
  readonly railBrand: string;
  readonly mode: 'live' | 'test';
}

/**
 * Every state the emulator plays (F08: each one armable for a drill).
 *
 *  held              the payer pays by card; capture takes it (held, then captured)
 *  held-wallet       the payer pays by e-wallet, so a release is a refund
 *  declined          the bank declines
 *  cancelled         the payer cancels at the checkout
 *  released          the capture timeout lapses before capture: the hold is released
 *  provider-down     the rail refuses every call at once
 *  timeout           the rail does the work but its answer never arrives
 *  late-answer       the payer pays only after the cloud first asks
 *  capture-fails     the rail will not capture; the payment stays held
 *  webhook-only      resolve never knows; only the webhook says
 *  resolve-only      no webhook arrives; only resolve says
 *  duplicate-webhook every webhook arrives twice
 */
export const ONLINE_PAYMENT_SCENARIOS = [
  'held',
  'held-wallet',
  'declined',
  'cancelled',
  'released',
  'provider-down',
  'timeout',
  'late-answer',
  'capture-fails',
  'webhook-only',
  'resolve-only',
  'duplicate-webhook',
] as const;

export const onlinePayment = defineSeam<OnlinePaymentAdapter>()('online payment', ONLINE_PAYMENT_SCENARIOS);
export type OnlinePaymentSeam = typeof onlinePayment;
/** `pays`: a wrong adapter costs money. `runsOn: 'cloud'`: its real adapters are in adapters/, composed by packages/cloud. */
export const onlinePaymentTraits = { pays: true, runsOn: 'cloud' } as const satisfies SeamTraits;
