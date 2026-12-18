import { describe, expect, it } from 'vitest';
import { OUTBOUND_MESSAGE_SCENARIOS } from '../../port/index.ts';
import { outboundMessageContract, SAMPLE_ADDRESS, SAMPLE_NUMBER } from '../../port/tests/contract.ts';
import { EMULATOR_TOKEN, emulator, outboundMessageEmulator } from '../index.ts';

outboundMessageContract('outbound message emulator', () => {
  const subject = outboundMessageEmulator();
  return { adapter: subject, plays: OUTBOUND_MESSAGE_SCENARIOS, arm: (scenario) => { subject.arm(scenario); }, sent: () => subject.observed().length };
});

describe('outbound message emulator', () => {
  it('keeps the link it sent: the path it was given, then the token', async () => {
    const subject = outboundMessageEmulator();
    await subject.sendSignInLink({ to: SAMPLE_ADDRESS, path: '/supplier/sign-in?challenge=c1', idempotencyKey: 'e1' });
    expect(subject.lastLinkFor(SAMPLE_ADDRESS)).toBe(`http://localhost/supplier/sign-in?challenge=c1&token=${EMULATOR_TOKEN}`);
  });

  it('keeps an invitation link as given, with no token', async () => {
    const subject = outboundMessageEmulator();
    await subject.sendInvitation({ to: SAMPLE_ADDRESS, path: '/supplier/g1/sign-in', idempotencyKey: 'i1' });
    expect(subject.lastLinkFor(SAMPLE_ADDRESS)).toBe('http://localhost/supplier/g1/sign-in');
  });

  it('keeps an order message with its number and channel, and its link with no token', async () => {
    const subject = outboundMessageEmulator();
    await subject.sendWhatsApp({ to: SAMPLE_NUMBER, message: 'order changed', orderNumber: 'PO-000007', path: '/supplier/g1', idempotencyKey: 'w1' });
    expect(subject.observed().at(-1)).toMatchObject({ message: 'order changed', channel: 'whatsapp', orderNumber: 'PO-000007', token: null });
    expect(subject.lastLinkFor(SAMPLE_NUMBER)).toBe('http://localhost/supplier/g1');
  });

  it('has no script for an unknown scenario', () => {
    expect(() => {
      outboundMessageEmulator().arm('flood' as 'delivered');
    }).toThrow("no script for 'flood'");
  });

  it('continues from its state through JSON, and reset forgets', async () => {
    const first = emulator.create();
    await first.sendSignInLink({ to: SAMPLE_ADDRESS, path: '/p', idempotencyKey: 'e1' });
    first.arm('service-down');
    const again = emulator.create(JSON.parse(JSON.stringify(emulator.state(first))) as ReturnType<typeof emulator.state>);
    expect(await again.sendSignInLink({ to: SAMPLE_ADDRESS, path: '/p', idempotencyKey: 'e2' })).toEqual({ status: 'not delivered', reason: 'service down' });
    expect(await again.sendSignInLink({ to: SAMPLE_ADDRESS, path: '/p', idempotencyKey: 'e1' })).toEqual({ status: 'sent', token: EMULATOR_TOKEN });
    again.reset();
    expect(again.observed()).toEqual([]);
  });
});
