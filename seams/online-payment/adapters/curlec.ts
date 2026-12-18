import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { FailedReason, HeardWebhook, OnlinePaymentAdapter, OnlineTenderFamily, OnlineTenderScheme, PaymentAnswer, RefundAnswer, WebhookRequest } from '../port/index.ts';

/**
 * The online payment seam through Curlec (Razorpay Malaysia), from its API
 * docs (curlec.com/docs/llms.txt, read 2026-12-04). Not yet run against
 * Curlec test mode: its tests run the port's contract against a fake gateway
 * that answers with the documented bodies (tests/curlec-fixtures.ts).
 *
 *  open     POST /v1/orders: one Curlec order per share payment, `receipt` the
 *           opener's key. Orders take no idempotency header, so a repeat first
 *           looks the key up (GET /v1/orders?receipt=) and answers that order.
 *  resolve  GET /v1/orders/:id/payments, read by the payments' own fields.
 *  capture  POST /v1/payments/:id/capture with the held amount. Capture takes
 *           no idempotency header either: the adapter reads the payment first
 *           and captures only an authorised one.
 *  release  Curlec has no void for an authorised payment. The account's manual
 *           capture timeout (60 minutes) auto-refunds it, so release answers
 *           unresolved while a payment is held or the payer is still at the
 *           checkout (a created payment), and released once no attempt can
 *           move money: none made, every one failed, or the hold lapsed.
 *  refund   POST /v1/payments/:id/refund with X-Refund-Idempotency.
 *  hear     X-Razorpay-Signature, HMAC-SHA256 of the raw body keyed with the
 *           webhook secret, then the payment entity in the event: held and
 *           captured as it says; a failed or refunded attempt is unresolved,
 *           since another attempt on the order may hold the money.
 *
 * Nothing is taken from an HTTP status alone: a 2xx counts only with a body
 * of the documented shape that names the same order or payment; a 4xx body is
 * read, and where it may mean "already done" the payment is read again.
 *
 * The account must be set to manual capture (Dashboard, Payment Capture) with
 * a 60-minute timeout: payment capture settings apply only to payments made
 * through the Orders API, which this adapter always uses. Detecting an
 * account left on auto-capture (a payment captured with no recorded capture
 * request) belongs to ordering-site, not to this adapter.
 */
export interface CurlecConfig {
  readonly keyId: string;
  readonly keySecret: string;
  readonly webhookSecret: string;
  readonly warn: (line: string) => void;
  /** Injected in tests; the global fetch in the cloud. */
  readonly fetch?: typeof globalThis.fetch;
  readonly baseUrl?: string;
  /** One operation's whole budget, every call it makes included. */
  readonly timeoutMs?: number;
}

export const CURLEC_API = 'https://api.razorpay.com/v1';
/** One operation's budget: under the cloud's default REACT_TIMEOUT_MS (5000) with a second to record the answer. */
export const CURLEC_TIMEOUT_MS = 4_000;
export const CURLEC_SIGNATURE_HEADER = 'x-razorpay-signature';
const CURRENCY = 'MYR';

const Notes = z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]);

const Order = z.object({
  id: z.string().startsWith('order_'),
  entity: z.literal('order'),
  amount: z.number().int(),
  currency: z.string(),
  receipt: z.string().nullable(),
  status: z.string(),
});
type Order = z.infer<typeof Order>;

const Payment = z.object({
  id: z.string().startsWith('pay_'),
  entity: z.literal('payment'),
  amount: z.number().int(),
  currency: z.string(),
  status: z.enum(['created', 'authorized', 'captured', 'refunded', 'failed']),
  order_id: z.string().nullable(),
  method: z.string(),
  captured: z.boolean(),
  wallet: z.string().nullish(),
  card: z.object({ network: z.string().nullish() }).nullish(),
  duitnow: z.object({ flow: z.string() }).nullish(),
  notes: Notes.nullish(),
  error_reason: z.string().nullish(),
  created_at: z.number(),
});
type Payment = z.infer<typeof Payment>;

const Refund = z.object({ id: z.string().startsWith('rfnd_'), entity: z.literal('refund'), payment_id: z.string(), status: z.enum(['pending', 'processed', 'failed']) });

const Collection = <T extends z.ZodType>(item: T) => z.object({ entity: z.literal('collection'), items: z.array(item) });

const ErrorBody = z.object({ error: z.object({ code: z.string(), description: z.string().nullish(), reason: z.string().nullish() }) });

const Event = z.object({ entity: z.literal('event'), event: z.string(), payload: z.object({ payment: z.object({ entity: z.unknown() }).optional() }) });

/** What one call answered: a body of the documented shape, the gateway's refusal, or nothing usable (down, timed out, lost, a body of another shape). */
type Reply<T> = { readonly is: 'ok'; readonly body: T } | { readonly is: 'refused'; readonly status: number; readonly code: string } | { readonly is: 'no answer'; readonly why: string };

/**
 * A caller's key as Curlec takes it: `receipt` holds at most 40 characters and
 * X-Refund-Idempotency wants 10 or more of letters, digits, - and _. A key that
 * fits is kept; any other becomes the first 40 hex digits of its SHA-256, the
 * same every time.
 */
export function curlecKey(key: string): string {
  return /^[A-Za-z0-9_-]{10,40}$/.test(key) ? key : createHash('sha256').update(key).digest('hex').slice(0, 40);
}

interface Tender {
  readonly family: OnlineTenderFamily;
  readonly scheme: OnlineTenderScheme;
}

const CARD_NETWORKS: Readonly<Record<string, OnlineTenderScheme>> = { visa: 'visa', mastercard: 'mastercard', 'american express': 'amex', amex: 'amex' };
const WALLETS: Readonly<Record<string, OnlineTenderScheme>> = { grabpay: 'grabpay', touchngo: 'touchngo', boost: 'boost', shopeepay: 'shopeepay' };

/** The tender a payment was made with, in the port's words; undefined for a method the adapter does not know, which is never guessed. Apple Pay is a card payment with `notes.provider` apple_pay (Curlec's Apple Pay page). */
function tenderOf(payment: Payment): Tender | undefined {
  switch (payment.method) {
    case 'card': {
      const notes = payment.notes;
      const provider = notes !== null && notes !== undefined && !Array.isArray(notes) ? notes['provider'] : undefined;
      const network = payment.card?.network?.toLowerCase() ?? '';
      return { family: 'card', scheme: provider === 'apple_pay' ? 'apple pay' : (CARD_NETWORKS[network] ?? 'other card') };
    }
    case 'fpx':
      return { family: 'online banking', scheme: 'fpx' };
    case 'wallet':
      return { family: 'qr', scheme: WALLETS[payment.wallet?.toLowerCase() ?? ''] ?? 'other qr' };
    case 'duitnow':
      if (payment.duitnow?.flow === 'qr') return { family: 'qr', scheme: 'duitnow qr' };
      if (payment.duitnow?.flow === 'online_banking') return { family: 'online banking', scheme: 'duitnow pay' };
      return undefined;
    default:
      return undefined;
  }
}

/** Razorpay's error reasons for a payer who left and a checkout that ran out (unverified on Curlec test mode); every other failure is a decline. */
function failedReason(payment: Payment): FailedReason {
  if (payment.error_reason === 'payment_cancelled') return 'cancelled';
  if (payment.error_reason === 'payment_timed_out' || payment.error_reason === 'payment_expired') return 'expired';
  return 'declined';
}

interface Standing {
  readonly answer: PaymentAnswer;
  /** The payment the answer is about; none when the order has no attempt. */
  readonly payment?: Payment;
}

/**
 * Where an order stands, from every one of its payments. An order can hold
 * several attempts (a decline, then a retry that held): captured wins, then
 * held, then one the payer is still at (unresolved), then released, then the
 * latest failure; no attempt at all is unresolved. A second authorised payment
 * on one order is never captured: the capture timeout refunds it.
 */
function standing(orderId: string, payments: readonly Payment[], warn: (line: string) => void): Standing {
  const own = payments.filter((payment) => payment.order_id === orderId);
  const captured = own.find((payment) => payment.captured);
  if (captured) return { answer: { status: 'captured', railRef: orderId, matchingKey: captured.id }, payment: captured };
  const authorised = own.filter((payment) => payment.status === 'authorized');
  const held = authorised[0];
  if (held) {
    if (authorised.length > 1) warn(`curlec: order ${orderId} holds ${String(authorised.length)} authorised payments; only ${held.id} is captured, the capture timeout refunds the rest`);
    const tender = tenderOf(held);
    if (tender === undefined) {
      warn(`curlec: payment ${held.id} has method '${held.method}', which the adapter does not know; answered unresolved`);
      return { answer: { status: 'unresolved' }, payment: held };
    }
    return { answer: { status: 'held', railRef: orderId, ...tender, releaseIs: tender.family === 'card' ? 'hold dropped' : 'refund', matchingKey: held.id }, payment: held };
  }
  const started = own.find((payment) => payment.status === 'created');
  if (started) return { answer: { status: 'unresolved' }, payment: started };
  const released = own.find((payment) => payment.status === 'refunded');
  if (released) return { answer: { status: 'released', railRef: orderId }, payment: released };
  const failed = own.filter((payment) => payment.status === 'failed').sort((a, b) => b.created_at - a.created_at)[0];
  if (failed) return { answer: { status: 'failed', reason: failedReason(failed) }, payment: failed };
  return { answer: { status: 'unresolved' } };
}

const UNRESOLVED: PaymentAnswer = { status: 'unresolved' };

export function curlecAdapter(config: CurlecConfig): OnlinePaymentAdapter {
  const { keyId, keySecret, webhookSecret, warn, fetch = globalThis.fetch, baseUrl = CURLEC_API, timeoutMs = CURLEC_TIMEOUT_MS } = config;
  const authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
  const secret = Buffer.from(webhookSecret, 'utf8');

  async function call<T>(signal: AbortSignal, method: 'GET' | 'POST', path: string, shape: z.ZodType<T>, body?: object, headers: Record<string, string> = {}): Promise<Reply<T>> {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method,
        signal,
        headers: { authorization, accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      return { is: 'no answer', why: signal.aborted ? 'timed out' : 'unreachable' };
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      return { is: 'no answer', why: `${String(response.status)} with a body that is not JSON` };
    }
    if (response.status >= 500) return { is: 'no answer', why: String(response.status) };
    if (response.ok) {
      const parsed = shape.safeParse(json);
      return parsed.success ? { is: 'ok', body: parsed.data } : { is: 'no answer', why: `${String(response.status)} with a body of another shape` };
    }
    const refused = ErrorBody.safeParse(json);
    return refused.success ? { is: 'refused', status: response.status, code: refused.data.error.code } : { is: 'no answer', why: `${String(response.status)} with a body of another shape` };
  }

  const said = (operation: string, reply: Reply<unknown>): void => {
    if (reply.is === 'no answer') warn(`curlec: ${operation}: no answer (${reply.why})`);
    if (reply.is === 'refused') warn(`curlec: ${operation}: refused ${String(reply.status)} ${reply.code}`);
  };

  async function current(signal: AbortSignal, orderId: string): Promise<Standing | undefined> {
    const reply = await call(signal, 'GET', `/orders/${encodeURIComponent(orderId)}/payments`, Collection(Payment));
    said(`resolve ${orderId}`, reply);
    return reply.is === 'ok' ? standing(orderId, reply.body.items, warn) : undefined;
  }

  const budget = (): AbortSignal => AbortSignal.timeout(timeoutMs);

  return {
    railBrand: 'curlec',
    mode: keyId.startsWith('rzp_live_') ? 'live' : 'test',

    async open(request) {
      const signal = budget();
      const receipt = curlecKey(request.idempotencyKey);
      const looked = await call(signal, 'GET', `/orders?receipt=${encodeURIComponent(receipt)}&count=100`, Collection(Order));
      said('open: look up the key', looked);
      if (looked.is !== 'ok') return { status: 'provider down' };
      const matches = (order: Order) => order.receipt === receipt && order.amount === request.amount && order.currency === CURRENCY;
      const existing = looked.body.items.find(matches);
      if (existing === undefined && looked.body.items.some((order) => order.receipt === receipt)) {
        warn(`curlec: open: key ${receipt} already opened an order for another amount; refused to open a second`);
        return { status: 'provider down' };
      }
      const order =
        existing ??
        (await (async () => {
          const created = await call(signal, 'POST', '/orders', Order, { amount: request.amount, currency: CURRENCY, receipt, notes: { payment: request.paymentId } });
          said('open', created);
          return created.is === 'ok' && matches(created.body) ? created.body : undefined;
        })());
      if (order === undefined) return { status: 'provider down' };
      return { status: 'opened', railRef: order.id, checkout: { kind: 'script', railOrderId: order.id, key: keyId } };
    },

    async resolve(railRef) {
      return (await current(budget(), railRef))?.answer ?? UNRESOLVED;
    },

    async capture(request) {
      const signal = budget();
      const now = await current(signal, request.railRef);
      if (now === undefined) return UNRESOLVED;
      if (now.answer.status !== 'held' || now.payment === undefined) return now.answer;
      const held = now.payment;
      if (held.amount !== request.amount) {
        warn(`curlec: capture ${request.railRef}: held ${String(held.amount)} sen, asked to capture ${String(request.amount)}; captured nothing`);
        return UNRESOLVED;
      }
      const reply = await call(signal, 'POST', `/payments/${encodeURIComponent(held.id)}/capture`, Payment, { amount: request.amount, currency: held.currency });
      said(`capture ${request.railRef}`, reply);
      if (reply.is === 'ok') return reply.body.id === held.id && reply.body.captured ? { status: 'captured', railRef: request.railRef, matchingKey: held.id } : UNRESOLVED;
      if (reply.is === 'no answer') return UNRESOLVED;
      // Refused: "already captured", "not in authorized state" and the rest. The payment says which.
      const after = await current(signal, request.railRef);
      return after === undefined || after.answer.status === 'held' ? UNRESOLVED : after.answer;
    },

    async release(request) {
      const now = await current(budget(), request.railRef);
      if (now === undefined) return UNRESOLVED;
      switch (now.answer.status) {
        case 'captured':
        case 'released':
          return now.answer;
        case 'held':
          // No void API: the account's capture timeout refunds it; asked again later, this answers released.
          return UNRESOLVED;
        case 'unresolved':
          // A payment the payer is still at may yet be paid. With no attempt at all, nothing can move money.
          return now.payment === undefined ? { status: 'released', railRef: request.railRef } : UNRESOLVED;
        case 'failed':
          // Every attempt failed. A retry authorised after this is refunded by the same timeout.
          return { status: 'released', railRef: request.railRef };
      }
    },

    async refund(request): Promise<RefundAnswer> {
      const signal = budget();
      const now = await current(signal, request.railRef);
      if (now === undefined) return { status: 'unresolved' };
      if (now.answer.status !== 'captured' || now.payment === undefined) return { status: now.answer.status === 'unresolved' ? 'unresolved' : 'refused' };
      if (request.amount > now.payment.amount) return { status: 'refused' };
      const reply = await call(signal, 'POST', `/payments/${encodeURIComponent(now.payment.id)}/refund`, Refund, { amount: request.amount }, { 'x-refund-idempotency': curlecKey(request.idempotencyKey) });
      said(`refund ${request.railRef}`, reply);
      switch (reply.is) {
        case 'ok':
          if (reply.body.payment_id !== now.payment.id) return { status: 'unresolved' };
          return { status: reply.body.status === 'failed' ? 'refused' : 'refunded' };
        case 'refused':
          // 409: the same key is still being processed; 429: asked too often. Ask again.
          return { status: reply.status === 409 || reply.status === 429 ? 'unresolved' : 'refused' };
        case 'no answer':
          return { status: 'unresolved' };
      }
    },

    hear(request: WebhookRequest): HeardWebhook | null {
      const signature = request.headers.get(CURLEC_SIGNATURE_HEADER)?.trim().toLowerCase();
      if (signature === undefined || !/^[0-9a-f]{64}$/.test(signature)) return null;
      const expected = createHmac('sha256', secret).update(request.rawBody, 'utf8').digest();
      if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return null;
      let json: unknown;
      try {
        json = JSON.parse(request.rawBody);
      } catch {
        return null;
      }
      const event = Event.safeParse(json);
      if (!event.success) return null;
      if (event.data.payload.payment === undefined) return 'not about a payment';
      const payment = Payment.safeParse(event.data.payload.payment.entity);
      if (!payment.success || payment.data.order_id === null) {
        warn(`curlec: hear: a signed ${event.data.event} event carries a payment the adapter cannot read (${payment.success ? 'no order' : 'not the documented shape'}); answered not about a payment`);
        return 'not about a payment';
      }
      const attempt = standing(payment.data.order_id, [payment.data], warn).answer;
      const attemptEnded = attempt.status === 'failed' || attempt.status === 'released';
      return { railRef: payment.data.order_id, answer: attemptEnded ? UNRESOLVED : attempt };
    },
  };
}

/** The signature Curlec puts on a webhook body: what a test fixture signs with. */
export function curlecSignature(webhookSecret: string, rawBody: string): string {
  return createHmac('sha256', webhookSecret).update(rawBody, 'utf8').digest('hex');
}
