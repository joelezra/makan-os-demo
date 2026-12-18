import { defineEmulator, type EmulatorControls, type Sen } from '@makan/contracts';
import {
  onlinePayment,
  onlinePaymentTraits,
  type CheckoutHandle,
  type FailedReason,
  type HeardWebhook,
  type ONLINE_PAYMENT_SCENARIOS,
  type OnlinePaymentAdapter,
  type OnlineTenderFamily,
  type OnlineTenderScheme,
  type PaymentAnswer,
  type RefundAnswer,
  type WebhookRequest,
} from '../port/index.ts';

type Scenario = (typeof ONLINE_PAYMENT_SCENARIOS)[number];

/** What the payer does at the emulated checkout: the dev page's Pay, Pay by e-wallet, Decline and Cancel. */
export type EmulatedChoice = 'card' | 'e-wallet' | 'declined' | 'cancelled';

/** `scripted`: the payer does what the armed scenario says as soon as the checkout opens (a drill). `by hand`: the payer waits for `checkout(...)` (a person, or a test). */
export type EmulatedPayer = 'scripted' | 'by hand';

type Stage =
  | { readonly is: 'opened' }
  | { readonly is: 'started' }
  | { readonly is: 'held'; readonly family: OnlineTenderFamily; readonly scheme: OnlineTenderScheme }
  | { readonly is: 'captured' }
  | { readonly is: 'released' }
  | { readonly is: 'failed'; readonly reason: FailedReason };

export interface EmulatedPayment {
  readonly railRef: string;
  readonly paymentId: string;
  readonly idempotencyKey: string;
  readonly amount: Sen;
  readonly stage: Stage;
  /** Refund keys the emulated gateway took, oldest first. */
  readonly refunds: readonly string[];
  /** How many times the emulated gateway took the money: 0 or 1. */
  readonly captures: number;
  /** `late-answer`: the first resolve comes before the payer has finished. */
  readonly late: boolean;
}

export interface OnlinePaymentEmulatorState {
  readonly scenario: Scenario;
  readonly payer: EmulatedPayer;
  readonly payments: readonly EmulatedPayment[];
}

export interface OnlinePaymentEmulator extends OnlinePaymentAdapter, EmulatorControls<Scenario, EmulatedPayment> {
  /** The payer finishes this checkout (the dev page's buttons); a scripted payer's choice comes from the scenario. */
  checkout(railRef: string, choice: EmulatedChoice): void;
  /** The payer starts this checkout and has not finished (an FPX or 3DS step): resolve and release answer unresolved until `checkout(...)`. */
  startCheckout(railRef: string): void;
  /** The capture timeout lapses: a held payment is released. */
  lapse(railRef: string): void;
  /** The webhook the emulated gateway sends for this payment's latest change. */
  webhookFor(railRef: string): WebhookRequest;
  /** The webhooks sent since the last call, oldest first (none under `resolve-only`, each twice under `duplicate-webhook`): what the dev server posts to the inbound route. */
  deliveries(): readonly WebhookRequest[];
  state(): OnlinePaymentEmulatorState;
}

/** The header the emulated gateway signs its webhooks in. */
export const EMULATOR_SIGNATURE_HEADER = 'x-emulator-signature';
const SECRET = 'online-payment-emulator';

/**
 * A stand-in for the gateway's signature: FNV-1a over the secret and the raw
 * body, so a changed body or a missing header fails `hear` as the gateway's
 * HMAC would. It proves nothing to an attacker and needs to: the emulator
 * runs only where MAKAN_ENV is local or test.
 */
function sign(rawBody: string): string {
  let hash = 0x811c9dc5;
  for (const char of `${SECRET}:${rawBody}`) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** What the scripted payer does under each scenario at the checkout. A scenario the port declares and this record lacks fails tsc. */
const PAYER: Readonly<Record<Scenario, EmulatedChoice>> = {
  held: 'card',
  'held-wallet': 'e-wallet',
  declined: 'declined',
  cancelled: 'cancelled',
  released: 'card',
  'provider-down': 'card',
  timeout: 'card',
  'late-answer': 'card',
  'capture-fails': 'card',
  'webhook-only': 'card',
  'resolve-only': 'card',
  'duplicate-webhook': 'card',
};

const answerOf = (payment: EmulatedPayment): PaymentAnswer => {
  const { railRef, stage } = payment;
  switch (stage.is) {
    case 'opened':
    case 'started':
      return { status: 'unresolved' };
    case 'held':
      return { status: 'held', railRef, family: stage.family, scheme: stage.scheme, releaseIs: stage.family === 'card' ? 'hold dropped' : 'refund', matchingKey: `emu-pay-${railRef}` };
    case 'captured':
      return { status: 'captured', railRef, matchingKey: `emu-pay-${railRef}` };
    case 'released':
      return { status: 'released', railRef };
    case 'failed':
      return { status: 'failed', reason: stage.reason };
  }
};

const stageOf = (choice: EmulatedChoice): Stage => {
  switch (choice) {
    case 'card':
      return { is: 'held', family: 'card', scheme: 'visa' };
    case 'e-wallet':
      return { is: 'held', family: 'qr', scheme: 'grabpay' };
    case 'declined':
      return { is: 'failed', reason: 'declined' };
    case 'cancelled':
      return { is: 'failed', reason: 'cancelled' };
  }
};

/**
 * The gateway with no network. It keeps every checkout it opened under the
 * opener's key, plays each scenario of the port, and signs the webhooks it
 * sends, so the inbound route and `hear` run in checks and in `pnpm dev`.
 *
 *  held, held-wallet, declined, cancelled  what the scripted payer does
 *  released          capture finds the hold lapsed: answers released
 *  provider-down     open answers provider down and opens nothing; the rest unresolved
 *  timeout           every call does its work and answers as if lost (open: provider down; the rest unresolved)
 *  late-answer       the payer finishes only after the first resolve, which answers unresolved
 *  capture-fails     capture takes nothing and answers unresolved; the payment stays held
 *  webhook-only      resolve answers unresolved; the webhook carries the answer
 *  resolve-only      no webhook is sent
 *  duplicate-webhook each webhook is sent twice
 *
 * As the port says, `hear` answers a failed or released payment's webhook
 * unresolved: only `resolve` says failed or released.
 *
 * A scenario stays armed until the next `arm` or `reset`; the scripted
 * payer's choice is read when the checkout opens. Release answers released at
 * once (Curlec answers unresolved until its capture timeout lapses; the
 * contract allows both).
 */
export function onlinePaymentEmulator(restored?: Partial<OnlinePaymentEmulatorState>): OnlinePaymentEmulator {
  let scenario: Scenario = restored?.scenario ?? 'held';
  const payer: EmulatedPayer = restored?.payer ?? 'scripted';
  let payments = new Map<string, EmulatedPayment>((restored?.payments ?? []).map((payment) => [payment.railRef, payment]));
  let outbox: WebhookRequest[] = [];

  const webhookFor = (payment: EmulatedPayment): WebhookRequest => {
    const rawBody = JSON.stringify({ railRef: payment.railRef, answer: answerOf(payment) });
    const signature = sign(rawBody);
    return { rawBody, headers: { get: (name) => (name.toLowerCase() === EMULATOR_SIGNATURE_HEADER ? signature : null) } };
  };

  const change = (payment: EmulatedPayment, next: Partial<EmulatedPayment>): EmulatedPayment => {
    const changed = { ...payment, ...next };
    payments.set(changed.railRef, changed);
    if (next.stage !== undefined && scenario !== 'resolve-only') {
      const webhook = webhookFor(changed);
      outbox.push(webhook);
      if (scenario === 'duplicate-webhook') outbox.push(webhook);
    }
    return changed;
  };

  const find = (railRef: string): EmulatedPayment | undefined => payments.get(railRef);
  const known = (railRef: string): EmulatedPayment => {
    const payment = find(railRef);
    if (payment === undefined) throw new Error(`the ${onlinePayment.name} emulator opened no checkout '${railRef}'`);
    return payment;
  };
  const down = (): boolean => scenario === 'provider-down';
  const lost = (): boolean => scenario === 'timeout';

  return {
    railBrand: 'emulator',
    mode: 'test',

    open(request) {
      if (down()) return Promise.resolve({ status: 'provider down' });
      const existing = [...payments.values()].find((payment) => payment.idempotencyKey === request.idempotencyKey);
      const payment =
        existing ??
        change(
          {
            railRef: `emu-order-${String(payments.size + 1)}`,
            paymentId: request.paymentId,
            idempotencyKey: request.idempotencyKey,
            amount: request.amount,
            stage: { is: 'opened' },
            refunds: [],
            captures: 0,
            late: scenario === 'late-answer',
          },
          {},
        );
      if (existing === undefined && payer === 'scripted' && !payment.late) change(payment, { stage: stageOf(PAYER[scenario]) });
      if (lost()) return Promise.resolve({ status: 'provider down' });
      const checkout: CheckoutHandle = { kind: 'hosted', url: `/__emulator/online-payment/checkout/${payment.railRef}` };
      return Promise.resolve({ status: 'opened', railRef: payment.railRef, checkout });
    },

    resolve(railRef) {
      const payment = find(railRef);
      if (payment === undefined || down() || lost() || scenario === 'webhook-only') return Promise.resolve({ status: 'unresolved' });
      if (payment.late) {
        // The payer finishes just after this first ask.
        change(payment, payer === 'scripted' ? { late: false, stage: stageOf(PAYER[scenario]) } : { late: false });
        return Promise.resolve({ status: 'unresolved' });
      }
      return Promise.resolve(answerOf(payment));
    },

    capture(request) {
      const found = find(request.railRef);
      if (found === undefined || down()) return Promise.resolve({ status: 'unresolved' });
      let payment = found;
      if (payment.stage.is === 'held' && scenario === 'released') payment = change(payment, { stage: { is: 'released' } });
      if (payment.stage.is === 'held' && scenario !== 'capture-fails' && request.amount === payment.amount) {
        payment = change(payment, { stage: { is: 'captured' }, captures: payment.captures + 1 });
      }
      return Promise.resolve(lost() || payment.stage.is === 'held' ? { status: 'unresolved' } : answerOf(payment));
    },

    release(request) {
      const found = find(request.railRef);
      if (found === undefined || down()) return Promise.resolve({ status: 'unresolved' });
      if (found.stage.is === 'started') return Promise.resolve({ status: 'unresolved' });
      const payment = found.stage.is === 'held' || found.stage.is === 'opened' || found.stage.is === 'failed' ? change(found, { stage: { is: 'released' } }) : found;
      return Promise.resolve(lost() ? { status: 'unresolved' } : answerOf(payment));
    },

    refund(request) {
      const found = find(request.railRef);
      if (found === undefined || down()) return Promise.resolve({ status: 'unresolved' });
      if (found.refunds.includes(request.idempotencyKey)) return Promise.resolve({ status: lost() ? 'unresolved' : 'refunded' });
      if (found.stage.is !== 'captured' || request.amount > found.amount) return Promise.resolve({ status: 'refused' });
      change(found, { refunds: [...found.refunds, request.idempotencyKey] });
      const answer: RefundAnswer = { status: lost() ? 'unresolved' : 'refunded' };
      return Promise.resolve(answer);
    },

    hear(request): HeardWebhook | null {
      const signature = request.headers.get(EMULATOR_SIGNATURE_HEADER);
      if (signature === null || signature !== sign(request.rawBody)) return null;
      const body = JSON.parse(request.rawBody) as { readonly railRef: string; readonly answer: PaymentAnswer };
      const attemptEnded = body.answer.status === 'failed' || body.answer.status === 'released';
      return { railRef: body.railRef, answer: attemptEnded ? { status: 'unresolved' } : body.answer };
    },

    checkout(railRef, choice) {
      const payment = known(railRef);
      if (payment.stage.is !== 'opened' && payment.stage.is !== 'started' && payment.stage.is !== 'failed') throw new Error(`the ${onlinePayment.name} emulator's checkout '${railRef}' is already ${payment.stage.is}`);
      change(payment, { late: false, stage: stageOf(choice) });
    },

    startCheckout(railRef) {
      const payment = known(railRef);
      if (payment.stage.is !== 'opened' && payment.stage.is !== 'failed') throw new Error(`the ${onlinePayment.name} emulator's checkout '${railRef}' is already ${payment.stage.is}`);
      payments.set(railRef, { ...payment, late: false, stage: { is: 'started' } });
    },

    lapse(railRef) {
      const payment = known(railRef);
      if (payment.stage.is === 'held') change(payment, { stage: { is: 'released' } });
    },

    webhookFor: (railRef) => webhookFor(known(railRef)),

    deliveries() {
      const sent = outbox;
      outbox = [];
      return sent;
    },

    arm(armed) {
      if (!Object.hasOwn(PAYER, armed)) throw new Error(`the ${onlinePayment.name} emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => [...payments.values()],
    state: () => ({ scenario, payer, payments: [...payments.values()] }),
    reset() {
      scenario = 'held';
      payments = new Map();
      outbox = [];
    },
  };
}

/** The part packages/emulators composes (its generated src/seams.gen.ts). */
export const emulator = defineEmulator({
  seam: onlinePayment,
  traits: onlinePaymentTraits,
  create: (restored?: OnlinePaymentEmulatorState) => onlinePaymentEmulator(restored),
  state: (emulator: OnlinePaymentEmulator) => emulator.state(),
});
