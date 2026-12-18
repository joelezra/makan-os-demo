import { ACROSS_GROUPS, Instant, defineProcess, defineWebhook, minutesBetween, sen, type Schedule } from '@makan/contracts';
import { onlinePayment, type PaymentAnswer as RailAnswer } from '../../../seams/online-payment/port/index.ts';
import { AdvanceOnlineDrafts, CheckoutHandle, PaymentAnswer, RailRef, RecordCheckoutOpened, RecordPaymentAnswer } from './commands.ts';
import { OnlineBillIssued, OnlineDraftEnded, ReturnedFromCheckout, SharePaymentStarted } from './events.ts';
import { onlineDraftPayments, paymentRailRefs } from './projections.ts';

/**
 * What a payment rail's answer is as `record payment answer` takes it, the
 * rail named by its adapter's brand; null when the rail did not say
 * (`unresolved`) or said something the command cannot hold. The webhook route
 * reads a heard webhook's answer through it as the processes read theirs.
 */
export function railAnswerOf(answer: RailAnswer, railBrand: string): PaymentAnswer | null {
  const shaped = (() => {
    switch (answer.status) {
      case 'held':
        return { answer: 'held', railRef: answer.railRef, rail: railBrand, family: answer.family, scheme: answer.scheme, releaseIs: answer.releaseIs, matchingKey: answer.matchingKey };
      case 'captured':
        return { answer: 'captured', railRef: answer.railRef, matchingKey: answer.matchingKey };
      case 'released':
        return { answer: 'released', railRef: answer.railRef };
      case 'failed':
        return { answer: 'failed', reason: answer.reason };
      case 'unresolved':
        return null;
    }
  })();
  const parsed = PaymentAnswer.safeParse(shaped);
  return parsed.success ? parsed.data : null;
}

/**
 * open-checkout: `share payment started` -> online payment adapter ->
 * `record checkout opened`. The share payment's event id is the opener's key,
 * so a repeat after a crash answers the same checkout. With the rail down, an
 * answer the command cannot hold, a throw or a timeout, it records the
 * payment failed `not opened`: the share is owed again and the diner may pay
 * once more. With the cloud taking no online payment (`online payment off`), it
 * records the payment failed `online payment off`, and the page says payment is not
 * open yet.
 */
export const openCheckout = defineProcess({
  name: 'open-checkout',
  trading: 'all',
  intent: "Open the payment rail's checkout for a share payment and record how the diner's page reaches it, or that it did not open.",
  on: [SharePaymentStarted],
  seam: onlinePayment,
  issues: [RecordCheckoutOpened, RecordPaymentAnswer],
  async react(event, { adapter }) {
    const { paymentId, amount } = event.payload;
    const opening = await adapter.open({ paymentId, amount: sen(amount), idempotencyKey: event.eventId });
    const railRef = RailRef.safeParse(opening.status === 'opened' ? opening.railRef : undefined);
    const checkout = CheckoutHandle.safeParse(opening.status === 'opened' ? opening.checkout : undefined);
    if (railRef.success && checkout.success) return [{ kind: 'record checkout opened', body: { paymentId, railRef: railRef.data, checkout: checkout.data } }] as const;
    return [{ kind: 'record payment answer', body: { paymentId, answer: { answer: 'failed', reason: opening.status === 'online payment off' ? 'online payment off' : 'not opened' } } }] as const;
  },
  fallback(event) {
    return [{ kind: 'record payment answer', body: { paymentId: event.payload.paymentId, answer: { answer: 'failed', reason: 'not opened' } } }] as const;
  },
});

/**
 * follow-share-payments: asks the payment rail where a share payment stands
 * when the payer's page comes back (`resolve`), takes every held payment once
 * the online bill is issued (`capture`), and gives back every payment a draft
 * that ended unpaid still has at the rail (`release`), recording each answer
 * the rail gave. An unresolved answer records nothing: a webhook or the
 * payer's next return says more. A throw or a timeout records nothing either;
 * an uncaptured hold lapses at the rail by its capture timeout.
 */
export const followSharePayments = defineProcess({
  name: 'follow-share-payments',
  trading: 'all',
  intent: 'Ask the payment rail where a share payment stands when the diner comes back from the checkout, take the held money once the bill is issued, and give it back when the order ended unpaid.',
  on: [ReturnedFromCheckout, OnlineBillIssued, OnlineDraftEnded],
  seam: onlinePayment,
  issues: [RecordPaymentAnswer],
  async react(event, { adapter, projections }) {
    const draft = await projections.get(onlineDraftPayments, event.groupId, event.payload.draftId);
    if (draft === undefined) return [];
    const asked = draft.payments.flatMap((payment) => {
      const { railRef } = payment;
      if (railRef === null) return [];
      switch (event.kind) {
        case 'returned from checkout':
          return payment.paymentId === event.payload.paymentId ? [{ payment, ask: () => adapter.resolve(railRef) }] : [];
        case 'online bill issued':
          return payment.state === 'held' ? [{ payment, ask: () => adapter.capture({ railRef, amount: sen(payment.amount), idempotencyKey: `${event.eventId}-${payment.paymentId}` }) }] : [];
        case 'online draft ended':
          return payment.state === 'captured' || payment.state === 'released' ? [] : [{ payment, ask: () => adapter.release({ railRef, idempotencyKey: `${event.eventId}-${payment.paymentId}` }) }];
      }
    });
    const commands = [];
    for (const { payment, ask } of asked) {
      const answer = railAnswerOf(await ask(), adapter.railBrand);
      if (answer !== null) commands.push({ kind: 'record payment answer' as const, body: { paymentId: payment.paymentId, answer } });
    }
    return commands;
  },
  fallback() {
    return [];
  },
});

export const processes = [openCheckout, followSharePayments] as const;

function sameAnswerKey(railRef: string, answer: PaymentAnswer): string {
  switch (answer.answer) {
    case 'held':
    case 'captured':
      return `${railRef}:${answer.answer}:${answer.matchingKey}`;
    case 'released':
      return `${railRef}:released`;
    case 'failed':
      return `${railRef}:failed:${answer.reason}`;
  }
}

/**
 * online-payment: the payment rail's webhook, heard at
 * POST /webhooks/online-payment/<adapter>. The adapter checks the signature
 * (refused when it does not hold) and says which checkout it is about and
 * what it says; the checkout is found across every group by its reference
 * (`payment-rail-refs`), and a webhook for one no share payment holds is
 * nothing to do, never a call to the rail. An attempt that failed or was
 * released comes as unresolved, so the rail is asked where the whole checkout
 * stands (`resolve`); what it then says is recorded as `record payment answer`,
 * keyed by the reference and the answer, so a repeated delivery records
 * nothing new, and the decider's own no-change check stays the second guard.
 */
export const onlinePaymentWebhook = defineWebhook({
  name: 'online-payment',
  intent: "Record what the payment rail's webhook says about a share payment, in the group whose payment it is.",
  seam: onlinePayment,
  issues: [RecordPaymentAnswer],
  async hear(request, { adapter, projections }) {
    const heard = adapter.hear(request);
    if (heard === null) return { heard: 'refused' };
    if (heard === 'not about a payment') return { heard: 'nothing to do', why: 'not about a payment' };
    const railRef = RailRef.safeParse(heard.railRef);
    if (!railRef.success) return { heard: 'nothing to do', why: 'a reference no share payment can hold' };
    const held = await projections.get(paymentRailRefs, ACROSS_GROUPS, railRef.data);
    if (held === undefined) return { heard: 'nothing to do', why: `no share payment holds ${railRef.data}` };
    const said = heard.answer.status === 'unresolved' ? await adapter.resolve(railRef.data) : heard.answer;
    const answer = railAnswerOf(said, adapter.railBrand);
    if (answer === null) return { heard: 'nothing to do', why: `the rail said ${said.status} about ${railRef.data}` };
    return { heard: 'heard', groupId: held.groupId, commands: [{ kind: RecordPaymentAnswer.kind, body: { paymentId: held.paymentId, answer }, key: sameAnswerKey(railRef.data, answer) }] };
  },
});

export const webhooks = [onlinePaymentWebhook] as const;

const EPOCH = Instant.parse('1970-01-01T00:00:00Z');

/** The clock behind `advance online drafts`: each minute is its own key, so a repeat inside one minute is a replay. */
export const advanceOnlineDrafts: Schedule = {
  name: 'advance-online-drafts',
  intent: 'Every minute, end the online drafts nobody touched for 3 hours and those whose pay windows ran out.',
  everyMinutes: 1,
  commands: (at) => [{ kind: AdvanceOnlineDrafts.kind, body: {}, key: String(Math.floor(minutesBetween(EPOCH, at))) }],
};
