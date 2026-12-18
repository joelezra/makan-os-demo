import { describe, expect, it } from 'vitest';
import { sen } from '@makan/contracts';
import { onlinePaymentContract } from '../../port/tests/contract.ts';
import { CURLEC_SIGNATURE_HEADER, curlecAdapter, curlecKey, curlecSignature } from '../curlec.ts';
import { WEBHOOK_AUTHORIZED_FPX, WEBHOOK_AUTHORIZED_FPX_SIGNATURE, WEBHOOK_DOWNTIME, WEBHOOK_SECRET } from './curlec-fixtures.ts';
import { fakeCurlec } from './fake-curlec.ts';

const KEY_ID = 'rzp_test_FixtureKey01';

const made = (warnings: string[] = []) => {
  const gateway = fakeCurlec(WEBHOOK_SECRET);
  const adapter = curlecAdapter({ keyId: KEY_ID, keySecret: 'fixture-key-secret', webhookSecret: WEBHOOK_SECRET, warn: (line) => warnings.push(line), fetch: gateway.fetch, baseUrl: 'https://curlec.example/v1' });
  return { gateway, adapter, warnings };
};

onlinePaymentContract('the Curlec adapter (fake gateway, documented bodies)', () => {
  const { gateway, adapter } = made();
  return {
    adapter,
    signatureHeader: CURLEC_SIGNATURE_HEADER,
    gateway: (behaviour) => {
      gateway.gateway(behaviour);
    },
    payerStarts: (ref) => {
      gateway.payerStarts(ref);
    },
    payer: (ref, choice) => {
      gateway.payer(ref, choice);
    },
    lapse: (ref) => {
      gateway.lapse(ref);
    },
    webhook: (ref) => gateway.webhook(ref),
    opened: () => gateway.orders(),
    captures: (ref) => gateway.captures(ref),
    refunds: (ref) => gateway.refunds(ref),
  };
});

/** The event id of `share payment started`, a UUID: it fits Curlec's receipt as it is. */
const EVENT_ID = '0f9e2c1a-6b1d-4e57-9a3c-2b8f1e6d4c70';
/** The docs' FPX payment id. */
const FPX_PAYMENT = 'pay_DESlfW9H8K9uqM';

const open = { paymentId: 'sp-1', amount: sen(1_400), idempotencyKey: EVENT_ID };

const signed = (rawBody: string, signature: string) => ({ rawBody, headers: new Headers({ [CURLEC_SIGNATURE_HEADER]: signature }) });

describe('the Curlec adapter: webhook signatures on fixed fixtures', () => {
  it("verifies the docs' payment.authorized body with a signature computed by openssl", () => {
    const { adapter } = made();
    expect(adapter.hear(signed(WEBHOOK_AUTHORIZED_FPX, WEBHOOK_AUTHORIZED_FPX_SIGNATURE))).toEqual({
      railRef: 'order_DESlLckIVRkHWj',
      answer: { status: 'held', railRef: 'order_DESlLckIVRkHWj', family: 'online banking', scheme: 'fpx', releaseIs: 'refund', matchingKey: FPX_PAYMENT },
    });
    expect(adapter.hear(signed(WEBHOOK_AUTHORIZED_FPX, WEBHOOK_AUTHORIZED_FPX_SIGNATURE.toUpperCase()))).not.toBeNull();
  });

  it('refuses the same body under another secret, a re-serialised body, and a malformed signature', () => {
    const other = curlecAdapter({ keyId: KEY_ID, keySecret: 's', webhookSecret: 'another-secret', warn: () => undefined, fetch: fakeCurlec('x').fetch });
    expect(other.hear(signed(WEBHOOK_AUTHORIZED_FPX, WEBHOOK_AUTHORIZED_FPX_SIGNATURE))).toBeNull();
    const { adapter } = made();
    const reserialised = JSON.stringify(JSON.parse(WEBHOOK_AUTHORIZED_FPX), null, 2);
    expect(adapter.hear(signed(reserialised, WEBHOOK_AUTHORIZED_FPX_SIGNATURE))).toBeNull();
    expect(adapter.hear(signed(WEBHOOK_AUTHORIZED_FPX, WEBHOOK_AUTHORIZED_FPX_SIGNATURE.slice(0, 63)))).toBeNull();
    expect(adapter.hear(signed(WEBHOOK_AUTHORIZED_FPX, 'not-hex'.padEnd(64, 'z')))).toBeNull();
  });

  it('a signed payment event the adapter cannot read is not about a payment, and warned by its kind', () => {
    const warnings: string[] = [];
    const { adapter } = made(warnings);
    const sign = (body: string) => signed(body, curlecSignature(WEBHOOK_SECRET, body));
    const event = JSON.parse(WEBHOOK_AUTHORIZED_FPX) as { payload: { payment: { entity: Record<string, unknown> } } };
    expect(adapter.hear(sign(JSON.stringify({ ...event, payload: { payment: { entity: { ...event.payload.payment.entity, created_at: undefined } } } })))).toBe('not about a payment');
    expect(adapter.hear(sign(JSON.stringify({ ...event, payload: { payment: { entity: { ...event.payload.payment.entity, order_id: null } } } })))).toBe('not about a payment');
    expect(warnings).toHaveLength(2);
    expect(warnings.every((line) => line.includes('payment.authorized event'))).toBe(true);
    expect(warnings.join('\n')).not.toContain('pay_DESlfW9H8K9uqM');
  });

  it('a signed event about no payment is heard as such, and a signed body that is not an event is null', () => {
    const { adapter } = made();
    const sign = (body: string) => signed(body, curlecSignature(WEBHOOK_SECRET, body));
    expect(adapter.hear(sign(WEBHOOK_DOWNTIME))).toBe('not about a payment');
    expect(adapter.hear(sign('{"hello":"world"}'))).toBeNull();
    expect(adapter.hear(sign('not json'))).toBeNull();
  });
});

type Attempt = Record<string, unknown>;
const CREATED: Attempt = { status: 'created' };
const AUTHORIZED = (id: string): Attempt => ({ id, status: 'authorized' });
const FAILED = (errorReason: string | null): Attempt => ({ status: 'failed', method: 'fpx', card: null, card_id: null, error_reason: errorReason });
const REFUNDED: Attempt = { status: 'refunded', captured: false };
const CAPTURED = (id: string): Attempt => ({ id, status: 'captured', captured: true });

/**
 * Where a Curlec order stands from a mix of attempts (the payer may retry on
 * one order after a failure): the order of precedence the port's docs give,
 * captured, held, still at the checkout, released, the latest failure.
 */
const MIXES: readonly { readonly name: string; readonly attempts: readonly Attempt[]; readonly resolve: object; readonly release: string }[] = [
  { name: 'none', attempts: [], resolve: { status: 'unresolved' }, release: 'released' },
  { name: 'created', attempts: [CREATED], resolve: { status: 'unresolved' }, release: 'unresolved' },
  { name: 'failed', attempts: [FAILED(null)], resolve: { status: 'failed', reason: 'declined' }, release: 'released' },
  { name: 'failed + created', attempts: [FAILED(null), CREATED], resolve: { status: 'unresolved' }, release: 'unresolved' },
  { name: 'failed + authorized', attempts: [FAILED(null), AUTHORIZED('pay_Held1')], resolve: { status: 'held', matchingKey: 'pay_Held1' }, release: 'unresolved' },
  { name: 'authorized + created', attempts: [AUTHORIZED('pay_Held1'), CREATED], resolve: { status: 'held', matchingKey: 'pay_Held1' }, release: 'unresolved' },
  { name: 'authorized x2', attempts: [AUTHORIZED('pay_Held1'), AUTHORIZED('pay_Held2')], resolve: { status: 'held', matchingKey: 'pay_Held1' }, release: 'unresolved' },
  { name: 'refunded, not captured', attempts: [REFUNDED], resolve: { status: 'released' }, release: 'released' },
  { name: 'refunded + created', attempts: [REFUNDED, CREATED], resolve: { status: 'unresolved' }, release: 'unresolved' },
  { name: 'refunded + failed', attempts: [REFUNDED, FAILED(null)], resolve: { status: 'released' }, release: 'released' },
  { name: 'captured + authorized', attempts: [CAPTURED('pay_Took1'), AUTHORIZED('pay_Held2')], resolve: { status: 'captured', matchingKey: 'pay_Took1' }, release: 'captured' },
  { name: 'captured, then refunded', attempts: [{ id: 'pay_Took1', status: 'refunded', captured: true }], resolve: { status: 'captured', matchingKey: 'pay_Took1' }, release: 'captured' },
  { name: 'declined, then cancelled', attempts: [FAILED(null), FAILED('payment_cancelled')], resolve: { status: 'failed', reason: 'cancelled' }, release: 'released' },
  { name: 'cancelled, then declined', attempts: [FAILED('payment_cancelled'), FAILED(null)], resolve: { status: 'failed', reason: 'declined' }, release: 'released' },
];

describe('the Curlec adapter: an order read from every attempt on it', () => {
  it.each(MIXES)('$name', async ({ name, attempts, resolve, release }) => {
    const { adapter, gateway } = made();
    const opened = await adapter.open({ ...open, idempotencyKey: `mix-${name.replace(/[^a-z0-9]+/g, '-')}` });
    const ref = opened.status === 'opened' ? opened.railRef : '';
    for (const attempt of attempts) gateway.pay(ref, attempt);
    expect(await adapter.resolve(ref)).toMatchObject(resolve);
    expect((await adapter.release({ railRef: ref, idempotencyKey: 'r1' })).status).toBe(release);
  });
});

describe('the Curlec adapter: what it sends', () => {
  it('opens an order in MYR with the key as receipt, after looking the key up, and hands the page the script checkout', async () => {
    const { adapter, gateway } = made();
    const answer = await adapter.open(open);
    expect(answer).toMatchObject({ status: 'opened', checkout: { kind: 'script', key: KEY_ID } });
    expect(gateway.calls.map((c) => `${c.method} ${c.path}`)).toEqual([`GET /v1/orders?receipt=${open.idempotencyKey}&count=100`, 'POST /v1/orders']);
    const [lookup, create] = gateway.calls;
    expect(create?.body).toEqual({ amount: 1_400, currency: 'MYR', receipt: open.idempotencyKey, notes: { payment: 'sp-1' } });
    expect(lookup?.headers.get('authorization')).toBe(`Basic ${Buffer.from(`${KEY_ID}:fixture-key-secret`).toString('base64')}`);
    expect(adapter.mode).toBe('test');
  });

  it('refuses to open a second order under a key that opened one for another amount', async () => {
    const { adapter, gateway, warnings } = made();
    await adapter.open(open);
    expect(await adapter.open({ ...open, amount: sen(1_500) })).toEqual({ status: 'provider down' });
    expect(gateway.orders()).toBe(1);
    expect(warnings).toEqual([expect.stringContaining('another amount') as unknown]);
  });

  it('captures with the held amount and currency, and sends a refund key Curlec accepts', async () => {
    const { adapter, gateway } = made();
    const opened = await adapter.open(open);
    const ref = opened.status === 'opened' ? opened.railRef : '';
    gateway.payer(ref, 'card');
    await adapter.capture({ railRef: ref, amount: sen(1_400), idempotencyKey: 'c1' });
    const capture = gateway.calls.find((c) => c.path.endsWith('/capture'));
    expect(capture?.body).toEqual({ amount: 1_400, currency: 'MYR' });
    await adapter.refund({ railRef: ref, amount: sen(400), idempotencyKey: 'f1' });
    const refund = gateway.calls.find((c) => c.path.endsWith('/refund'));
    expect(refund?.body).toEqual({ amount: 400 });
    expect(refund?.headers.get('x-refund-idempotency')).toBe(curlecKey('f1'));
    expect(curlecKey('f1')).toMatch(/^[0-9a-f]{40}$/);
    expect(curlecKey(open.idempotencyKey)).toBe(open.idempotencyKey);
  });
});

describe('the Curlec adapter: reading the body, not the status', () => {
  it('reads the tender family and scheme: card by network, Apple Pay from notes.provider, DuitNow by its flow, an e-wallet by name', async () => {
    const { adapter, gateway } = made();
    const ref = async (key: string) => {
      const answer = await adapter.open({ ...open, idempotencyKey: key });
      return answer.status === 'opened' ? answer.railRef : '';
    };
    const paid = async (key: string, entity: Record<string, unknown>) => {
      const order = await ref(key);
      gateway.pay(order, entity);
      return adapter.resolve(order);
    };
    expect(await paid('key-card-visa', {})).toMatchObject({ status: 'held', family: 'card', scheme: 'visa', releaseIs: 'hold dropped' });
    expect(await paid('key-card-mastercard', { card: { network: 'MasterCard' } })).toMatchObject({ family: 'card', scheme: 'mastercard' });
    expect(await paid('key-card-amex', { card: { network: 'American Express' } })).toMatchObject({ family: 'card', scheme: 'amex' });
    expect(await paid('key-card-rupay', { card: { network: 'RuPay' } })).toMatchObject({ family: 'card', scheme: 'other card' });
    const apple = await ref('key-apple-pay');
    gateway.payByApplePay(apple);
    expect(await adapter.resolve(apple)).toMatchObject({ status: 'held', family: 'card', scheme: 'apple pay', releaseIs: 'hold dropped' });
    expect(await paid('key-duitnow-qr', { method: 'duitnow', duitnow: { flow: 'qr' }, card: null, card_id: null })).toMatchObject({ status: 'held', family: 'qr', scheme: 'duitnow qr', releaseIs: 'refund' });
    expect(await paid('key-duitnow-pay', { method: 'duitnow', duitnow: { flow: 'online_banking' }, card: null, card_id: null })).toMatchObject({ status: 'held', family: 'online banking', scheme: 'duitnow pay', releaseIs: 'refund' });
    expect(await paid('key-wallet-tng', { method: 'wallet', wallet: 'touchngo', card: null, card_id: null })).toMatchObject({ family: 'qr', scheme: 'touchngo', releaseIs: 'refund' });
    expect(await paid('key-wallet-other', { method: 'wallet', wallet: 'somewallet', card: null, card_id: null })).toMatchObject({ family: 'qr', scheme: 'other qr' });
  });

  it('a method it does not know is unresolved and warned, never guessed', async () => {
    const warnings: string[] = [];
    const { adapter, gateway } = made(warnings);
    const answer = await adapter.open(open);
    const ref = answer.status === 'opened' ? answer.railRef : '';
    gateway.pay(ref, { method: 'bnpl' });
    expect(await adapter.resolve(ref)).toEqual({ status: 'unresolved' });
    expect(await adapter.release({ railRef: ref, idempotencyKey: 'r1' })).toEqual({ status: 'unresolved' });
    expect(warnings.some((line) => line.includes("method 'bnpl'"))).toBe(true);
  });

  it('a 200 whose body is not the documented shape is no answer', async () => {
    const answers = [new Response('{"entity":"collection","items":[]}', { status: 200 }), new Response('{"ok":true}', { status: 200 })];
    const fetch = () => Promise.resolve(answers.shift() ?? new Response('{}', { status: 200 }));
    const adapter = curlecAdapter({ keyId: KEY_ID, keySecret: 's', webhookSecret: 'w', warn: () => undefined, fetch: fetch });
    expect(await adapter.open(open)).toEqual({ status: 'provider down' });
    expect(await adapter.resolve('order_X')).toEqual({ status: 'unresolved' });
  });

  it('payments of another order in the body are not read as this one', async () => {
    const { adapter, gateway } = made();
    const answer = await adapter.open(open);
    const ref = answer.status === 'opened' ? answer.railRef : '';
    gateway.pay(ref, { order_id: 'order_SomeoneElse' });
    expect(await adapter.resolve(ref)).toEqual({ status: 'unresolved' });
  });

  it('a refused capture reads the payment again: one captured meanwhile answers captured', async () => {
    const { adapter, gateway } = made();
    const answer = await adapter.open(open);
    const ref = answer.status === 'opened' ? answer.railRef : '';
    gateway.payer(ref, 'card');
    // Another capture (the dashboard, a second worker) lands between the adapter's read and its capture.
    const raced = curlecAdapter({ keyId: KEY_ID, keySecret: 's', webhookSecret: 'w', warn: () => undefined, fetch: ((input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      return url.endsWith('/capture') ? gateway.fetch(input, init).then(() => gateway.fetch(input, init)) : gateway.fetch(input, init);
    }) });
    expect(await raced.capture({ railRef: ref, amount: sen(1_400), idempotencyKey: 'c1' })).toMatchObject({ status: 'captured', railRef: ref });
    expect(gateway.captures(ref)).toBe(1);
  });

  it('a payment that is not captured cannot be refunded; a refund key reused for another amount is refused', async () => {
    const { adapter, gateway } = made();
    const answer = await adapter.open(open);
    const ref = answer.status === 'opened' ? answer.railRef : '';
    gateway.payer(ref, 'card');
    await adapter.capture({ railRef: ref, amount: sen(1_400), idempotencyKey: 'c1' });
    expect(await adapter.refund({ railRef: ref, amount: sen(400), idempotencyKey: 'f1' })).toEqual({ status: 'refunded' });
    expect(await adapter.refund({ railRef: ref, amount: sen(500), idempotencyKey: 'f1' })).toEqual({ status: 'refused' });
    expect(await adapter.refund({ railRef: ref, amount: sen(1_500), idempotencyKey: 'f2' })).toEqual({ status: 'refused' });
  });

  it('a rate-limited refund is unresolved, to ask again under the same key', async () => {
    const { gateway } = made();
    const limited = curlecAdapter({ keyId: KEY_ID, keySecret: 's', webhookSecret: 'w', warn: () => undefined, fetch: ((input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      return url.endsWith('/refund') ? Promise.resolve(new Response('{"error":{"code":"BAD_REQUEST_ERROR","description":"Too many requests"}}', { status: 429 })) : gateway.fetch(input, init);
    }) });
    const answer = await limited.open(open);
    const ref = answer.status === 'opened' ? answer.railRef : '';
    gateway.payer(ref, 'card');
    await limited.capture({ railRef: ref, amount: sen(1_400), idempotencyKey: 'c1' });
    expect(await limited.refund({ railRef: ref, amount: sen(400), idempotencyKey: 'f1' })).toEqual({ status: 'unresolved' });
    expect(gateway.refunds(ref)).toBe(0);
  });

  it('a mode of live for a live key', () => {
    expect(curlecAdapter({ keyId: 'rzp_live_X', keySecret: 's', webhookSecret: 'w', warn: () => undefined }).mode).toBe('live');
  });
});
