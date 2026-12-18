import type { PayerChoice, GatewayBehaviour } from '../../port/tests/contract.ts';
import { curlecSignature } from '../curlec.ts';
import { CAPTURE_REFUSED, ORDER_CREATED, PAYMENT_AUTHORIZED_CARD, PAYMENT_FAILED_FPX, REFUND_KEY_REUSED, REFUND_PROCESSED } from './curlec-fixtures.ts';

type Entity = Record<string, unknown>;

interface FakeCall {
  readonly method: string;
  readonly path: string;
  readonly headers: Headers;
  readonly body: unknown;
}

export interface FakeCurlec {
  readonly fetch: typeof globalThis.fetch;
  readonly calls: readonly FakeCall[];
  gateway(next: GatewayBehaviour): void;
  orders(): number;
  payerStarts(orderId: string): void;
  payer(orderId: string, choice: PayerChoice): void;
  payByApplePay(orderId: string): void;
  pay(orderId: string, entity: Entity): void;
  lapse(orderId: string): void;
  webhook(orderId: string): { readonly rawBody: string; readonly headers: Headers };
  captures(orderId: string): number;
  refunds(orderId: string): number;
}

/**
 * Curlec's API as its docs describe it, in memory, behind an injected fetch:
 * every body it answers is a documented fixture with its ids, amounts and
 * states changed. No network.
 */
export function fakeCurlec(webhookSecret: string): FakeCurlec {
  let behaviour: GatewayBehaviour = 'answers';
  const orders: Entity[] = [];
  const payments: Entity[] = [];
  const refunds = new Map<string, { readonly body: string; readonly refund: Entity }>();
  const captured = new Map<string, number>();
  const calls: FakeCall[] = [];
  let sequence = 0;
  const id = (prefix: string) => `${prefix}_F${String(++sequence).padStart(12, '0')}`;

  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const paymentsOf = (orderId: string) => payments.filter((payment) => payment['order_id'] === orderId);
  const latest = (orderId: string): Entity => {
    const payment = paymentsOf(orderId).at(-1);
    if (payment === undefined) throw new Error(`fake Curlec: order ${orderId} has no payment`);
    return payment;
  };

  function route(method: string, url: URL, headers: Headers, body: Entity | undefined): Response {
    const path = url.pathname.replace(/^\/v1/, '');
    if (method === 'GET' && path === '/orders') {
      const receipt = url.searchParams.get('receipt');
      return json(200, { entity: 'collection', count: 0, items: orders.filter((order) => receipt === null || order['receipt'] === receipt) });
    }
    if (method === 'POST' && path === '/orders') {
      const order = { ...ORDER_CREATED, id: id('order'), amount: body?.['amount'], amount_due: body?.['amount'], currency: body?.['currency'], receipt: body?.['receipt'], notes: body?.['notes'] };
      orders.push(order);
      return json(200, order);
    }
    const orderPayments = /^\/orders\/([^/]+)\/payments$/.exec(path);
    if (method === 'GET' && orderPayments?.[1] !== undefined) {
      const items = paymentsOf(orderPayments[1]);
      return json(200, { entity: 'collection', count: items.length, items });
    }
    const capture = /^\/payments\/([^/]+)\/capture$/.exec(path);
    if (method === 'POST' && capture?.[1] !== undefined) {
      const payment = payments.find((p) => p['id'] === capture[1]);
      if (payment === undefined || payment['status'] !== 'authorized' || payment['amount'] !== body?.['amount']) return json(400, CAPTURE_REFUSED);
      Object.assign(payment, { status: 'captured', captured: true });
      captured.set(String(payment['order_id']), (captured.get(String(payment['order_id'])) ?? 0) + 1);
      return json(200, payment);
    }
    const refund = /^\/payments\/([^/]+)\/refund$/.exec(path);
    if (method === 'POST' && refund?.[1] !== undefined) {
      const key = headers.get('x-refund-idempotency') ?? '';
      const asked = JSON.stringify(body);
      const seen = refunds.get(key);
      if (seen) return seen.body === asked ? json(200, seen.refund) : json(400, REFUND_KEY_REUSED);
      const payment = payments.find((p) => p['id'] === refund[1]);
      if (payment === undefined || payment['status'] !== 'captured') return json(400, CAPTURE_REFUSED);
      const made = { ...REFUND_PROCESSED, id: id('rfnd'), amount: body?.['amount'], payment_id: payment['id'] };
      refunds.set(key, { body: asked, refund: made });
      return json(200, made);
    }
    return json(404, { error: { code: 'BAD_REQUEST_ERROR', description: 'The requested URL was not found on the server.' } });
  }

  const fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Entity) : undefined;
    calls.push({ method, path: url.pathname + url.search, headers, body });
    if (behaviour === 'down') return Promise.resolve(json(503, { error: { code: 'SERVER_ERROR', description: 'The server encountered an error.' } }));
    const response = route(method, url, headers, body);
    if (behaviour === 'loses answers' && method === 'POST') return Promise.reject(new TypeError('fetch failed'));
    return Promise.resolve(response);
  };

  return {
    fetch: fetch,
    calls,
    gateway(next: GatewayBehaviour) {
      behaviour = next;
    },
    orders: () => orders.length,
    /** The payer starts Standard Checkout on this order and has not finished: a payment in status created. */
    payerStarts(orderId: string) {
      const order = orders.find((o) => o['id'] === orderId);
      if (order === undefined) throw new Error(`fake Curlec: no order ${orderId}`);
      payments.push({ ...PAYMENT_AUTHORIZED_CARD, id: id('pay'), order_id: orderId, amount: order['amount'], created_at: 1764800000 + sequence, status: 'created' });
    },
    /** The payer finishes Standard Checkout on this order: the started payment moves on, or a new one is made. */
    payer(orderId: string, choice: PayerChoice) {
      const order = orders.find((o) => o['id'] === orderId);
      if (order === undefined) throw new Error(`fake Curlec: no order ${orderId}`);
      const started = paymentsOf(orderId).find((payment) => payment['status'] === 'created');
      const base = { id: started?.['id'] ?? id('pay'), order_id: orderId, amount: order['amount'], created_at: started?.['created_at'] ?? 1764800000 + sequence };
      const entity = ((): Entity => {
        switch (choice) {
          case 'card':
            return { ...PAYMENT_AUTHORIZED_CARD, ...base };
          case 'e-wallet':
            return { ...PAYMENT_AUTHORIZED_CARD, ...base, method: 'wallet', wallet: 'grabpay', card_id: null, card: null };
          case 'declined':
            return { ...PAYMENT_FAILED_FPX, ...base };
          case 'cancelled':
            return { ...PAYMENT_FAILED_FPX, ...base, error_reason: 'payment_cancelled' };
        }
      })();
      if (started === undefined) payments.push(entity);
      else Object.assign(started, entity);
    },
    /** Pay this order with Apple Pay: a card payment with notes.provider apple_pay (Curlec's Apple Pay page). */
    payByApplePay(orderId: string) {
      const order = orders.find((o) => o['id'] === orderId);
      payments.push({ ...PAYMENT_AUTHORIZED_CARD, id: id('pay'), order_id: orderId, amount: order?.['amount'], notes: { provider: 'apple_pay' }, created_at: 1764800000 + sequence });
    },
    /** Pay this order with a payment entity changed as the test says. */
    pay(orderId: string, entity: Entity) {
      const order = orders.find((o) => o['id'] === orderId);
      payments.push({ ...PAYMENT_AUTHORIZED_CARD, id: id('pay'), order_id: orderId, amount: order?.['amount'], created_at: 1764800000 + sequence, ...entity });
    },
    /** The manual capture timeout lapses: Curlec auto-refunds the authorised payment (docs/payments/refunds/auto-refunds.md). */
    lapse(orderId: string) {
      for (const payment of paymentsOf(orderId)) {
        if (payment['status'] === 'authorized') Object.assign(payment, { status: 'refunded', amount_refunded: payment['amount'], refund_status: 'full' });
      }
    },
    /** The webhook Curlec sends for this order's latest payment change, signed with the webhook secret. */
    webhook(orderId: string) {
      const payment = latest(orderId);
      const event = payment['captured'] === true ? 'payment.captured' : payment['status'] === 'failed' ? 'payment.failed' : payment['status'] === 'refunded' ? 'refund.processed' : 'payment.authorized';
      const rawBody = JSON.stringify({ entity: 'event', account_id: 'acc_BFQ7uQEaa7j2z7', event, contains: ['payment'], payload: { payment: { entity: payment } }, created_at: 1764800000 });
      const signature = curlecSignature(webhookSecret, rawBody);
      return { rawBody, headers: new Headers({ 'x-razorpay-signature': signature, 'x-razorpay-event-id': `evt_${orderId}` }) };
    },
    captures: (orderId: string) => captured.get(orderId) ?? 0,
    refunds: (orderId: string) => [...refunds.values()].filter((made) => paymentsOf(orderId).some((p) => p['id'] === made.refund['payment_id'])).length,
  };
}
