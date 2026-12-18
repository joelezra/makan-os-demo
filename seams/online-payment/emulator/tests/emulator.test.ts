import { describe, expect, it } from 'vitest';
import { sen } from '@makan/contracts';
import { ONLINE_PAYMENT_SCENARIOS, type OpenRequest } from '../../port/index.ts';
import { onlinePaymentContract } from '../../port/tests/contract.ts';
import { EMULATOR_SIGNATURE_HEADER, emulator, onlinePaymentEmulator, type OnlinePaymentEmulator } from '../index.ts';

onlinePaymentContract('the emulator', () => {
  const gateway = onlinePaymentEmulator({ payer: 'by hand' });
  const payment = (ref: string) => gateway.observed().find((p) => p.railRef === ref);
  return {
    adapter: gateway,
    signatureHeader: EMULATOR_SIGNATURE_HEADER,
    gateway: (behaviour) => {
      gateway.arm(behaviour === 'down' ? 'provider-down' : behaviour === 'loses answers' ? 'timeout' : 'held');
    },
    payerStarts: (ref) => {
      gateway.startCheckout(ref);
    },
    payer: (ref, choice) => {
      gateway.checkout(ref, choice);
    },
    lapse: (ref) => {
      gateway.lapse(ref);
    },
    webhook: (ref) => gateway.webhookFor(ref),
    opened: () => gateway.observed().length,
    captures: (ref) => payment(ref)?.captures ?? 0,
    refunds: (ref) => payment(ref)?.refunds.length ?? 0,
  };
});

const request = (key: string): OpenRequest => ({ paymentId: `sp-${key}`, amount: sen(1_400), idempotencyKey: key });

const armed = (scenario: (typeof ONLINE_PAYMENT_SCENARIOS)[number]): OnlinePaymentEmulator => {
  const gateway = onlinePaymentEmulator();
  gateway.arm(scenario);
  return gateway;
};

const open = async (gateway: OnlinePaymentEmulator, key = 'k-1'): Promise<string> => {
  const answer = await gateway.open(request(key));
  if (answer.status !== 'opened') throw new Error(answer.status);
  return answer.railRef;
};

describe('the emulator: each scenario a drill arms', () => {
  it('held: the scripted payer pays by card, a webhook says held, capture takes it', async () => {
    const gateway = armed('held');
    const ref = await open(gateway);
    expect(await gateway.resolve(ref)).toMatchObject({ status: 'held', family: 'card', releaseIs: 'hold dropped' });
    expect(gateway.deliveries().map((w) => gateway.hear(w))).toEqual([{ railRef: ref, answer: await gateway.resolve(ref) }]);
    expect(await gateway.capture({ railRef: ref, amount: sen(1_400), idempotencyKey: 'c' })).toMatchObject({ status: 'captured' });
  });

  it('held-wallet: held by e-wallet, so a release is a refund', async () => {
    const gateway = armed('held-wallet');
    expect(await gateway.resolve(await open(gateway))).toMatchObject({ status: 'held', family: 'qr', releaseIs: 'refund' });
  });

  it('declined and cancelled: failed with their reason', async () => {
    const declined = armed('declined');
    expect(await declined.resolve(await open(declined))).toEqual({ status: 'failed', reason: 'declined' });
    const cancelled = armed('cancelled');
    expect(await cancelled.resolve(await open(cancelled))).toEqual({ status: 'failed', reason: 'cancelled' });
  });

  it('released: the hold lapsed before capture, so capture answers released', async () => {
    const gateway = armed('released');
    const ref = await open(gateway);
    expect(await gateway.capture({ railRef: ref, amount: sen(1_400), idempotencyKey: 'c' })).toEqual({ status: 'released', railRef: ref });
  });

  it('provider-down: open answers so and opens nothing', async () => {
    const gateway = armed('provider-down');
    expect(await gateway.open(request('k-1'))).toEqual({ status: 'provider down' });
    expect(gateway.observed()).toEqual([]);
  });

  it('timeout: the checkout opens and is paid, but the answer is lost; the same key finds it again', async () => {
    const gateway = armed('timeout');
    expect(await gateway.open(request('k-1'))).toEqual({ status: 'provider down' });
    gateway.arm('held');
    const ref = await open(gateway);
    expect(gateway.observed()).toHaveLength(1);
    expect(await gateway.resolve(ref)).toMatchObject({ status: 'held' });
  });

  it('late-answer: the first resolve is unresolved, the payer pays after it', async () => {
    const gateway = armed('late-answer');
    const ref = await open(gateway);
    expect(gateway.deliveries()).toEqual([]);
    expect(await gateway.resolve(ref)).toEqual({ status: 'unresolved' });
    expect(await gateway.resolve(ref)).toMatchObject({ status: 'held' });
    expect(gateway.deliveries()).toHaveLength(1);
  });

  it('capture-fails: capture takes nothing and the payment stays held', async () => {
    const gateway = armed('capture-fails');
    const ref = await open(gateway);
    expect(await gateway.capture({ railRef: ref, amount: sen(1_400), idempotencyKey: 'c' })).toEqual({ status: 'unresolved' });
    expect(await gateway.resolve(ref)).toMatchObject({ status: 'held' });
  });

  it('webhook-only: resolve never knows, the webhook carries the answer', async () => {
    const gateway = armed('webhook-only');
    const ref = await open(gateway);
    expect(await gateway.resolve(ref)).toEqual({ status: 'unresolved' });
    expect(gateway.deliveries().map((w) => gateway.hear(w))).toEqual([{ railRef: ref, answer: expect.objectContaining({ status: 'held' }) as unknown }]);
  });

  it('resolve-only: no webhook is sent', async () => {
    const gateway = armed('resolve-only');
    const ref = await open(gateway);
    expect(await gateway.resolve(ref)).toMatchObject({ status: 'held' });
    expect(gateway.deliveries()).toEqual([]);
  });

  it('duplicate-webhook: each webhook arrives twice and both say the same', async () => {
    const gateway = armed('duplicate-webhook');
    const ref = await open(gateway);
    const [first, second, ...rest] = gateway.deliveries();
    expect(rest).toEqual([]);
    expect(first && gateway.hear(first)).toEqual(second && gateway.hear(second));
    expect(first && gateway.hear(first)).toMatchObject({ railRef: ref, answer: { status: 'held' } });
  });

  it('every scenario the port declares is armable, and no other', () => {
    for (const scenario of ONLINE_PAYMENT_SCENARIOS) expect(() => armed(scenario)).not.toThrow();
    expect(() => {
      onlinePaymentEmulator().arm('jammed' as never);
    }).toThrow("no script for 'jammed'");
  });
});

describe('the emulator: state', () => {
  it('continues from its state, and reset clears it', async () => {
    const first = armed('held-wallet');
    const ref = await open(first);
    const again = onlinePaymentEmulator(emulator.state(first));
    expect(await again.resolve(ref)).toMatchObject({ status: 'held', family: 'qr' });
    expect(await again.open(request('k-1'))).toMatchObject({ status: 'opened', railRef: ref });
    again.reset();
    expect(again.state()).toEqual({ scenario: 'held', payer: 'scripted', payments: [] });
  });
});
