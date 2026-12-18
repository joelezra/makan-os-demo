import { describe, expect, it } from 'vitest';
import { sen } from '@makan/contracts';
import type { OnlinePaymentAdapter, OpenRequest, PaymentAnswer, WebhookRequest } from '../index.ts';

/** What the payer does at the checkout. */
export type PayerChoice = 'card' | 'e-wallet' | 'declined' | 'cancelled';

/** How the gateway behaves for the calls that follow: answers; refuses at once; or does the work and loses the answer on the way back. */
export type GatewayBehaviour = 'answers' | 'down' | 'loses answers';

/** An adapter under test, with the controls the contract needs; the emulator and each real adapter (against a fake gateway) build one their own way. */
export interface OnlinePaymentUnderTest {
  readonly adapter: OnlinePaymentAdapter;
  /** The header, lower case, that carries a webhook's signature. */
  readonly signatureHeader: string;
  gateway(behaviour: GatewayBehaviour): void;
  /** The payer starts the checkout of this payment and has not finished it (an FPX or 3DS step). */
  payerStarts(railRef: string): void;
  /** The payer finishes the checkout of this payment. */
  payer(railRef: string, choice: PayerChoice): void;
  /** The gateway's capture timeout lapses on this payment while it is held. */
  lapse(railRef: string): void;
  /** The webhook the gateway sends for this payment's latest change, signed as the gateway signs. */
  webhook(railRef: string): WebhookRequest;
  /** How many checkouts the gateway has opened. */
  opened(): number;
  /** How many times the gateway took this payment's money, and how many refunds it made. */
  captures(railRef: string): number;
  refunds(railRef: string): number;
}

const request = (key: string, amount = 2_350): OpenRequest => ({
  paymentId: `sp-${key}`,
  amount: sen(amount),
  idempotencyKey: key,
});

const opened = async (subject: OnlinePaymentUnderTest, key: string, amount?: number): Promise<string> => {
  const answer = await subject.adapter.open(request(key, amount));
  if (answer.status !== 'opened') throw new Error(`expected opened, got ${answer.status}`);
  return answer.railRef;
};

const held = async (subject: OnlinePaymentUnderTest, key: string, choice: PayerChoice = 'card'): Promise<string> => {
  const ref = await opened(subject, key);
  subject.payer(ref, choice);
  return ref;
};

const signedBy = (webhook: WebhookRequest, header: string, value: string | null): WebhookRequest => ({
  rawBody: webhook.rawBody,
  headers: { get: (name) => (name.toLowerCase() === header ? value : webhook.headers.get(name)) },
});

/**
 * The port's contract: the emulator (emulator/tests) and every real adapter
 * (adapters/tests, against a fake gateway built from the gateway's documented
 * bodies) run these cases, so what holds on the emulator holds at the gateway.
 * The port's test entry (layout.json).
 */
export function onlinePaymentContract(name: string, make: () => OnlinePaymentUnderTest): void {
  describe(`${name}: the port's contract`, () => {
    it('declares its rail as an id a rail tender can record', () => {
      expect(make().adapter.railBrand).toMatch(/^[a-z][a-z0-9.-]{0,31}$/);
    });

    it('open: a checkout per key; a repeated key answers the same checkout and opens nothing new', async () => {
      const subject = make();
      const first = await subject.adapter.open(request('k-0001'));
      expect(first.status).toBe('opened');
      expect(await subject.adapter.open(request('k-0001'))).toEqual(first);
      const second = await subject.adapter.open(request('k-0002'));
      expect(second.status === 'opened' && first.status === 'opened' && second.railRef !== first.railRef).toBe(true);
      expect(subject.opened()).toBe(2);
    });

    it('resolve: unresolved until the payer finishes, then held with the tender family and what a release means', async () => {
      const subject = make();
      const card = await opened(subject, 'k-0001');
      expect(await subject.adapter.resolve(card)).toEqual({ status: 'unresolved' });
      subject.payer(card, 'card');
      expect(await subject.adapter.resolve(card)).toMatchObject({ status: 'held', railRef: card, family: 'card', releaseIs: 'hold dropped' });
      const wallet = await held(subject, 'k-0002', 'e-wallet');
      const answer = await subject.adapter.resolve(wallet);
      expect(answer).toMatchObject({ status: 'held', railRef: wallet, family: 'qr', releaseIs: 'refund' });
      expect(answer.status === 'held' && answer.matchingKey.length > 0).toBe(true);
    });

    it('resolve: a decline and a cancel are failed with their reason', async () => {
      const subject = make();
      expect(await subject.adapter.resolve(await held(subject, 'k-0001', 'declined'))).toEqual({ status: 'failed', reason: 'declined' });
      expect(await subject.adapter.resolve(await held(subject, 'k-0002', 'cancelled'))).toEqual({ status: 'failed', reason: 'cancelled' });
    });

    it('capture: takes a held payment once; a repeat answers captured and takes nothing more', async () => {
      const subject = make();
      const ref = await held(subject, 'k-0001');
      const first = await subject.adapter.capture({ railRef: ref, amount: sen(2_350), idempotencyKey: 'c-0001' });
      expect(first).toMatchObject({ status: 'captured', railRef: ref });
      expect(await subject.adapter.capture({ railRef: ref, amount: sen(2_350), idempotencyKey: 'c-0001' })).toEqual(first);
      expect(await subject.adapter.resolve(ref)).toEqual(first);
      expect(subject.captures(ref)).toBe(1);
    });

    it('capture: takes nothing from a payment that is not held, nor for another amount; a declined one answers failed', async () => {
      const subject = make();
      const unpaid = await opened(subject, 'k-0001');
      expect((await subject.adapter.capture({ railRef: unpaid, amount: sen(2_350), idempotencyKey: 'c-0001' })).status).not.toBe('captured');
      const declined = await held(subject, 'k-0002', 'declined');
      expect(await subject.adapter.capture({ railRef: declined, amount: sen(2_350), idempotencyKey: 'c-0002' })).toEqual({ status: 'failed', reason: 'declined' });
      const ref = await held(subject, 'k-0003');
      expect((await subject.adapter.capture({ railRef: ref, amount: sen(2_000), idempotencyKey: 'c-0003' })).status).not.toBe('captured');
      expect([unpaid, declined, ref].map((r) => subject.captures(r))).toEqual([0, 0, 0]);
    });

    it('release: a held payment is released, at once or when the capture timeout lapses; after that nothing captures it', async () => {
      const subject = make();
      const ref = await held(subject, 'k-0001');
      const answer = await subject.adapter.release({ railRef: ref, idempotencyKey: 'r-0001' });
      expect(['released', 'unresolved']).toContain(answer.status);
      subject.lapse(ref);
      expect(await subject.adapter.resolve(ref)).toEqual({ status: 'released', railRef: ref });
      expect(await subject.adapter.release({ railRef: ref, idempotencyKey: 'r-0001' })).toEqual({ status: 'released', railRef: ref });
      expect(await subject.adapter.capture({ railRef: ref, amount: sen(2_350), idempotencyKey: 'c-0001' })).toEqual({ status: 'released', railRef: ref });
      expect(subject.captures(ref)).toBe(0);
    });

    it('a failure does not end the checkout: the payer retries and the retry holds and captures', async () => {
      const subject = make();
      const ref = await held(subject, 'k-0001', 'declined');
      expect(await subject.adapter.resolve(ref)).toEqual({ status: 'failed', reason: 'declined' });
      subject.payerStarts(ref);
      expect(await subject.adapter.resolve(ref)).toEqual({ status: 'unresolved' });
      expect(await subject.adapter.release({ railRef: ref, idempotencyKey: 'r-0001' })).toEqual({ status: 'unresolved' });
      subject.payer(ref, 'card');
      expect(await subject.adapter.resolve(ref)).toMatchObject({ status: 'held', railRef: ref, family: 'card' });
      expect(await subject.adapter.capture({ railRef: ref, amount: sen(2_350), idempotencyKey: 'c-0001' })).toMatchObject({ status: 'captured', railRef: ref });
      expect(subject.captures(ref)).toBe(1);
    });

    it('release: unresolved while the payer is at the checkout; released only once nothing can move money, and never captured after', async () => {
      const subject = make();
      const ref = await opened(subject, 'k-0001');
      subject.payerStarts(ref);
      expect(await subject.adapter.release({ railRef: ref, idempotencyKey: 'r-0001' })).toEqual({ status: 'unresolved' });
      subject.payer(ref, 'card');
      expect(['released', 'unresolved']).toContain((await subject.adapter.release({ railRef: ref, idempotencyKey: 'r-0001' })).status);
      subject.lapse(ref);
      expect(await subject.adapter.release({ railRef: ref, idempotencyKey: 'r-0001' })).toEqual({ status: 'released', railRef: ref });
      expect(await subject.adapter.resolve(ref)).toEqual({ status: 'released', railRef: ref });
      expect(await subject.adapter.capture({ railRef: ref, amount: sen(2_350), idempotencyKey: 'c-0001' })).toEqual({ status: 'released', railRef: ref });
      expect(subject.captures(ref)).toBe(0);
    });

    it('release: a captured payment stays captured', async () => {
      const subject = make();
      const ref = await held(subject, 'k-0001');
      const captured = await subject.adapter.capture({ railRef: ref, amount: sen(2_350), idempotencyKey: 'c-0001' });
      expect(await subject.adapter.release({ railRef: ref, idempotencyKey: 'r-0001' })).toEqual(captured);
    });

    it('refund: a captured payment once per key; a held one is refused', async () => {
      const subject = make();
      const ref = await held(subject, 'k-0001');
      expect(await subject.adapter.refund({ railRef: ref, amount: sen(2_350), idempotencyKey: 'f-0001' })).toEqual({ status: 'refused' });
      await subject.adapter.capture({ railRef: ref, amount: sen(2_350), idempotencyKey: 'c-0001' });
      expect(await subject.adapter.refund({ railRef: ref, amount: sen(2_350), idempotencyKey: 'f-0001' })).toEqual({ status: 'refunded' });
      expect(await subject.adapter.refund({ railRef: ref, amount: sen(2_350), idempotencyKey: 'f-0001' })).toEqual({ status: 'refunded' });
      expect(subject.refunds(ref)).toBe(1);
    });

    it('hear: a signed webhook says held or captured as resolve does, the same on a repeat delivery', async () => {
      const subject = make();
      const ref = await held(subject, 'k-0001');
      const webhook = subject.webhook(ref);
      const heard = subject.adapter.hear(webhook);
      expect(heard).toEqual({ railRef: ref, answer: await subject.adapter.resolve(ref) });
      expect(subject.adapter.hear(webhook)).toEqual(heard);
      await subject.adapter.capture({ railRef: ref, amount: sen(2_350), idempotencyKey: 'c-0001' });
      expect(subject.adapter.hear(subject.webhook(ref))).toEqual({ railRef: ref, answer: await subject.adapter.resolve(ref) });
    });

    it('hear: a declined or released attempt is unresolved, for resolve to read every attempt', async () => {
      const subject = make();
      const declined = await held(subject, 'k-0001', 'declined');
      expect(subject.adapter.hear(subject.webhook(declined))).toEqual({ railRef: declined, answer: { status: 'unresolved' } });
      const released = await held(subject, 'k-0002');
      subject.lapse(released);
      expect(subject.adapter.hear(subject.webhook(released))).toEqual({ railRef: released, answer: { status: 'unresolved' } });
      expect(await subject.adapter.resolve(released)).toEqual({ status: 'released', railRef: released });
    });

    it('hear: null for a missing or wrong signature and for a body changed after signing', async () => {
      const subject = make();
      const ref = await held(subject, 'k-0001');
      const webhook = subject.webhook(ref);
      const header = subject.signatureHeader;
      expect(subject.adapter.hear(signedBy(webhook, header, null))).toBeNull();
      expect(subject.adapter.hear(signedBy(webhook, header, '0'.repeat(64)))).toBeNull();
      expect(subject.adapter.hear({ headers: webhook.headers, rawBody: webhook.rawBody.replace('"', '" ') })).toBeNull();
      expect(subject.adapter.hear({ headers: webhook.headers, rawBody: `${webhook.rawBody} ` })).toBeNull();
    });

    it('provider down: open answers so and opens nothing; the rest are unresolved', async () => {
      const subject = make();
      const ref = await held(subject, 'k-0001');
      subject.gateway('down');
      expect(await subject.adapter.open(request('k-0002'))).toEqual({ status: 'provider down' });
      expect(subject.opened()).toBe(1);
      const unresolved: PaymentAnswer = { status: 'unresolved' };
      expect(await subject.adapter.resolve(ref)).toEqual(unresolved);
      expect(await subject.adapter.capture({ railRef: ref, amount: sen(2_350), idempotencyKey: 'c-0001' })).toEqual(unresolved);
      expect(await subject.adapter.release({ railRef: ref, idempotencyKey: 'r-0001' })).toEqual(unresolved);
      expect(await subject.adapter.refund({ railRef: ref, amount: sen(2_350), idempotencyKey: 'f-0001' })).toEqual({ status: 'unresolved' });
      expect(subject.captures(ref)).toBe(0);
    });

    it('a lost answer is unresolved, and asking again finds what the gateway did', async () => {
      const subject = make();
      subject.gateway('loses answers');
      expect(await subject.adapter.open(request('k-0001'))).toEqual({ status: 'provider down' });
      subject.gateway('answers');
      const ref = await opened(subject, 'k-0001');
      expect(subject.opened()).toBe(1);
      subject.payer(ref, 'card');
      subject.gateway('loses answers');
      expect(await subject.adapter.capture({ railRef: ref, amount: sen(2_350), idempotencyKey: 'c-0001' })).toEqual({ status: 'unresolved' });
      subject.gateway('answers');
      expect(await subject.adapter.resolve(ref)).toMatchObject({ status: 'captured', railRef: ref });
      expect(await subject.adapter.capture({ railRef: ref, amount: sen(2_350), idempotencyKey: 'c-0001' })).toMatchObject({ status: 'captured' });
      expect(subject.captures(ref)).toBe(1);
    });
  });
}
