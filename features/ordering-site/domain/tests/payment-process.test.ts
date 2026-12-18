import { describe, expect, it } from 'vitest';
import { Instant, rebuild, sen, type AnyProjection, type GroupId, type StoredEvent } from '@makan/contracts';
import { fixtureStream, memoryRecords } from '@makan/contracts/testing';
import { onlinePaymentEmulator } from '../../../../seams/online-payment/emulator/index.ts';
import { onlinePayment } from '../../../../seams/online-payment/port/index.ts';
import { feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { advanceOnlineDrafts, followSharePayments, openCheckout, railAnswerOf } from '../payment-process.ts';
import { ONLINE_PAYMENT_SEAM } from '../values.ts';
import { atTrx, draftId, groupId, heldAnswer, host, paying, paymentId, trx } from './fixtures.ts';

type FollowedEvent = Parameters<typeof followSharePayments.react>[0];
type StartedEvent = Parameters<typeof openCheckout.react>[0];

const streamOf = (events: readonly object[]) => fixtureStream(feature, groupId, [...trx, ...events] as Parameters<typeof fixtureStream>[2], organisation);
const projectionsOf = (stream: readonly StoredEvent[]) => ({
  get: <P extends AnyProjection>(projection: P, _group: GroupId, key: string) => Promise.resolve(rebuild(projection, stream).get(key) as ReturnType<P['apply']> | undefined),
  list: () => Promise.resolve([]),
});
const deps = (adapter: ReturnType<typeof onlinePaymentEmulator>, stream: readonly StoredEvent[]) => ({ adapter, records: memoryRecords(), projections: projectionsOf(stream) });

const started = () => {
  const stream = streamOf(paying());
  return { stream, event: stream.at(-1) as StartedEvent };
};

describe('open-checkout', () => {
  it("opens the payment rail's checkout under the payment's event id and records how the page reaches it", async () => {
    const adapter = onlinePaymentEmulator();
    const { stream, event } = started();
    const commands = await openCheckout.react(event, deps(adapter, stream));
    expect(commands).toEqual([{ kind: 'record checkout opened', body: { paymentId, railRef: 'emu-order-1', checkout: { kind: 'hosted', url: '/__emulator/online-payment/checkout/emu-order-1' } } }]);
    expect(adapter.observed()).toMatchObject([{ paymentId, amount: 1250, idempotencyKey: event.eventId }]);
    expect(await openCheckout.react(event, deps(adapter, stream))).toEqual(commands);
  });

  it('records the payment failed, not opened, when the rail is down or its answer is lost, and as its fallback', async () => {
    const { stream, event } = started();
    const notOpened = [{ kind: 'record payment answer', body: { paymentId, answer: { answer: 'failed', reason: 'not opened' } } }];
    for (const scenario of ['provider-down', 'timeout'] as const) {
      const adapter = onlinePaymentEmulator();
      adapter.arm(scenario);
      expect(await openCheckout.react(event, deps(adapter, stream))).toEqual(notOpened);
    }
    expect(openCheckout.fallback(event)).toEqual(notOpened);
  });

  it('records the payment failed, online payment off, when the cloud takes no online payment', async () => {
    const { stream, event } = started();
    const off = Object.assign(onlinePaymentEmulator(), { open: () => Promise.resolve({ status: 'online payment off' as const }) });
    expect(await openCheckout.react(event, deps(off, stream))).toEqual([
      { kind: 'record payment answer', body: { paymentId, answer: { answer: 'failed', reason: 'online payment off' } } },
    ]);
  });
});

describe('follow-share-payments', () => {
  const opened = async (scenario: Parameters<ReturnType<typeof onlinePaymentEmulator>['arm']>[0]) => {
    const adapter = onlinePaymentEmulator({ payer: 'by hand' });
    adapter.arm(scenario);
    const { stream, event } = started();
    const [command] = await openCheckout.react(event, deps(adapter, stream));
    if (command?.kind !== 'record checkout opened') throw new Error('the emulator opened no checkout');
    const checkoutOpened = { kind: 'checkout opened', outlet: atTrx, payload: { paymentId, draftId, payer: host, railRef: command.body.railRef, checkout: command.body.checkout } };
    return { adapter, railRef: command.body.railRef, checkoutOpened };
  };
  const react = async (adapter: ReturnType<typeof onlinePaymentEmulator>, events: readonly object[]) => {
    const stream = streamOf([...paying(), ...events]);
    return followSharePayments.react(stream.at(-1) as FollowedEvent, deps(adapter, stream));
  };
  const of = { paymentId, draftId, payer: host };

  it('asks the rail when the payer comes back, and records what it says once it says something', async () => {
    const { adapter, railRef, checkoutOpened } = await opened('held');
    const returned = { kind: 'returned from checkout', outlet: atTrx, payload: of };
    expect(await react(adapter, [checkoutOpened, returned])).toEqual([]);
    adapter.checkout(railRef, 'card');
    expect(await react(adapter, [checkoutOpened, returned])).toEqual([{ kind: 'record payment answer', body: { paymentId, answer: { ...heldAnswer, railRef, matchingKey: `emu-pay-${railRef}` } } }]);
  });

  it('records a declined checkout the payer came back from', async () => {
    const { adapter, railRef, checkoutOpened } = await opened('declined');
    adapter.checkout(railRef, 'declined');
    expect(await react(adapter, [checkoutOpened, { kind: 'returned from checkout', outlet: atTrx, payload: of }])).toEqual([{ kind: 'record payment answer', body: { paymentId, answer: { answer: 'failed', reason: 'declined' } } }]);
  });

  it('takes the held money once the bill is issued, and records nothing when the rail will not take it yet', async () => {
    const { adapter, railRef } = await opened('held');
    adapter.checkout(railRef, 'card');
    const billEvent = billIssuedEvent(railRef);
    const commands = await followSharePayments.react(billEvent.event, deps(adapter, billEvent.stream));
    expect(commands).toEqual([{ kind: 'record payment answer', body: { paymentId, answer: { answer: 'captured', railRef, matchingKey: `emu-pay-${railRef}` } } }]);
    expect(adapter.observed()).toMatchObject([{ captures: 1 }]);

    const refusing = await opened('capture-fails');
    refusing.adapter.checkout(refusing.railRef, 'card');
    const refused = billIssuedEvent(refusing.railRef);
    expect(await followSharePayments.react(refused.event, deps(refusing.adapter, refused.stream))).toEqual([]);
    expect(followSharePayments.fallback(refused.event)).toEqual([]);
  });

  it('gives back the payment of a draft that ended unpaid, and asks nothing for one never opened', async () => {
    const { adapter, railRef, checkoutOpened } = await opened('held');
    adapter.checkout(railRef, 'card');
    const ended = { kind: 'online draft ended', outlet: atTrx, payload: { draftId, host, reason: 'unpaid' } };
    expect(await react(adapter, [checkoutOpened, ended])).toEqual([{ kind: 'record payment answer', body: { paymentId, answer: { answer: 'released', railRef } } }]);
    expect(await react(adapter, [ended])).toEqual([]);
  });
});

function billIssuedEvent(railRef: string): { readonly stream: readonly StoredEvent[]; readonly event: FollowedEvent } {
  const held = { kind: 'share payment held', outlet: atTrx, payload: { paymentId, draftId, payer: host, railRef, rail: 'emulator', family: 'card', scheme: 'visa', releaseIs: 'hold dropped', matchingKey: `emu-pay-${railRef}` } };
  const before = streamOf([...paying(), { kind: 'checkout opened', outlet: atTrx, payload: { paymentId, draftId, payer: host, railRef, checkout: { kind: 'hosted', url: `/x/${railRef}` } } }, held]);
  const locked = before.find((event) => event.kind === 'online draft locked')?.payload as { lines: unknown; serviceCharge: unknown; totals: unknown; offers: unknown };
  const bill = {
    kind: 'online bill issued',
    outlet: atTrx,
    payload: {
      billId: draftId,
      draftId,
      host,
      receipt: { number: 'ONLINE-20261208-0001', businessDate: '2026-12-08', counter: 1 },
      callNumber: { kind: 'online', number: 1 },
      placedAt: '2026-12-08T12:11:00+08:00',
      fulfilment: 'pickup',
      when: { kind: 'asap' },
      due: null,
      lines: locked.lines,
      discounts: [],
      serviceCharge: locked.serviceCharge,
      totals: locked.totals,
      offers: locked.offers,
      tenders: [{ payer: host, memberId: null, tender: { kind: 'rail', rail: 'emulator', family: 'card', scheme: 'visa', paymentId, matchingKey: `emu-pay-${railRef}`, amount: 1250 } }],
    },
  };
  const stream = streamOf([...paying(), { kind: 'checkout opened', outlet: atTrx, payload: { paymentId, draftId, payer: host, railRef, checkout: { kind: 'hosted', url: `/x/${railRef}` } } }, held, bill]);
  return { stream, event: stream.at(-1) as FollowedEvent };
}

describe('the payment rail answer as the command takes it', () => {
  it('names the rail by its adapter, and holds nothing the rail left unresolved', () => {
    expect(railAnswerOf({ status: 'held', railRef: 'order_1', family: 'qr', scheme: 'grabpay', releaseIs: 'refund', matchingKey: 'pay_1' }, 'curlec')).toEqual({ answer: 'held', railRef: 'order_1', rail: 'curlec', family: 'qr', scheme: 'grabpay', releaseIs: 'refund', matchingKey: 'pay_1' });
    expect(railAnswerOf({ status: 'unresolved' }, 'curlec')).toBeNull();
    expect(railAnswerOf({ status: 'held', railRef: 'order 1', family: 'card', scheme: 'grabpay', releaseIs: 'refund', matchingKey: 'pay_1' }, 'curlec')).toBeNull();
  });

  it("reads a heard webhook's answer as the route will", () => {
    const adapter = onlinePaymentEmulator();
    const railRef = 'emu-order-1';
    void adapter.open({ paymentId, amount: sen(1250), idempotencyKey: 'k' });
    const heard = adapter.hear(adapter.webhookFor(railRef));
    if (heard === null || heard === 'not about a payment') throw new Error('the emulator signed no webhook');
    expect(railAnswerOf(heard.answer, adapter.railBrand)).toEqual({ ...heldAnswer, railRef, matchingKey: `emu-pay-${railRef}` });
  });
});

describe('advance-online-drafts', () => {
  it('issues the command once a minute, keyed by its minute', () => {
    const at = (time: string) => advanceOnlineDrafts.commands(Instant.parse(time));
    expect(at('2026-12-08T12:10:05+08:00')).toMatchObject([{ kind: 'advance online drafts', body: {} }]);
    expect(at('2026-12-08T12:10:05+08:00')[0]?.key).toBe(at('2026-12-08T12:10:55+08:00')[0]?.key);
    expect(at('2026-12-08T12:10:05+08:00')[0]?.key).not.toBe(at('2026-12-08T12:11:00+08:00')[0]?.key);
  });
});

describe('ONLINE_PAYMENT_SEAM', () => {
  it("is the online payment seam's declared name, the one GET /api/seams-off lists", () => {
    expect(ONLINE_PAYMENT_SEAM).toBe(onlinePayment.name);
  });
});
