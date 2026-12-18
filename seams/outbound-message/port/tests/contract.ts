import { describe, expect, it } from 'vitest';
import { Email, Phone } from '@makan/contracts';
import { SIGN_IN_TOKEN_PATTERN, type OUTBOUND_MESSAGE_SCENARIOS, type InvitationDelivery, type OutboundMessageAdapter, type SignInLinkDelivery } from '../index.ts';

type Scenario = (typeof OUTBOUND_MESSAGE_SCENARIOS)[number];

/** An adapter under test, with the controls the contract needs; the emulator and each real adapter build one their own way. */
export interface OutboundMessageUnderTest {
  readonly adapter: OutboundMessageAdapter;
  /** The scenarios this adapter can play: the emulator every one, `off` only not-configured, `log` only delivered. */
  readonly plays: readonly Scenario[];
  arm(scenario: Scenario): void;
  /** How many messages went out. */
  sent(): number;
}

/** A supplier contact's address, made up for the contract. */
export const SAMPLE_ADDRESS = Email.parse('orders@supplier.example.com');

/** A supplier contact's WhatsApp number, made up for the contract. */
export const SAMPLE_NUMBER = Phone.parse('+60123450101');

const FAILURES: Readonly<Record<Exclude<Scenario, 'delivered'>, SignInLinkDelivery & InvitationDelivery>> = {
  'service-down': { status: 'not delivered', reason: 'service down' },
  'address-rejected': { status: 'not delivered', reason: 'address rejected' },
  'not-configured': { status: 'not delivered', reason: 'not configured' },
};

/**
 * The port's contract: the emulator (emulator/tests) and every real adapter
 * (adapters/tests) run these cases for each scenario it plays.
 */
export function outboundMessageContract(name: string, make: () => OutboundMessageUnderTest): void {
  describe(`${name}: the port's contract`, () => {
    it('sends one link per key: a repeat answers the same token and sends nothing more', async () => {
      const subject = make();
      for (const scenario of subject.plays) {
        subject.arm(scenario);
        const request = { to: SAMPLE_ADDRESS, path: `/supplier/sign-in?challenge=${scenario}`, idempotencyKey: `e-${scenario}` };
        const first = await subject.adapter.sendSignInLink(request);
        if (scenario === 'delivered') expect(first).toMatchObject({ status: 'sent', token: expect.stringMatching(SIGN_IN_TOKEN_PATTERN) as unknown });
        else expect(first).toEqual(FAILURES[scenario]);
        expect(await subject.adapter.sendSignInLink(request)).toEqual(first);
      }
      const delivered = subject.plays.includes('delivered') ? 1 : 0;
      expect(subject.sent()).toBe(delivered);
    });

    it('sends one invitation per key, with no token: a repeat answers the same and sends nothing more', async () => {
      const subject = make();
      for (const scenario of subject.plays) {
        subject.arm(scenario);
        const request = { to: SAMPLE_ADDRESS, path: `/supplier/sign-in`, idempotencyKey: `i-${scenario}` };
        const first = await subject.adapter.sendInvitation(request);
        expect(first).toEqual(scenario === 'delivered' ? { status: 'sent' } : FAILURES[scenario]);
        expect(await subject.adapter.sendInvitation(request)).toEqual(first);
      }
      expect(subject.sent()).toBe(subject.plays.includes('delivered') ? 1 : 0);
    });

    it('sends one order message per key by email and by WhatsApp: a repeat answers the same and sends nothing more', async () => {
      const subject = make();
      for (const scenario of subject.plays) {
        subject.arm(scenario);
        const request = { message: 'new order', orderNumber: 'PO-000001', path: '/supplier/g1', idempotencyKey: `o-${scenario}` } as const;
        const byEmail = await subject.adapter.sendOrderMessage({ ...request, to: SAMPLE_ADDRESS });
        const byWhatsApp = await subject.adapter.sendWhatsApp({ ...request, to: SAMPLE_NUMBER, idempotencyKey: `w-${scenario}` });
        const expected = scenario === 'delivered' ? { status: 'sent' } : FAILURES[scenario];
        expect(byEmail).toEqual(expected);
        expect(byWhatsApp).toEqual(expected);
        expect(await subject.adapter.sendOrderMessage({ ...request, to: SAMPLE_ADDRESS })).toEqual(byEmail);
        expect(await subject.adapter.sendWhatsApp({ ...request, to: SAMPLE_NUMBER, idempotencyKey: `w-${scenario}` })).toEqual(byWhatsApp);
      }
      expect(subject.sent()).toBe(subject.plays.includes('delivered') ? 2 : 0);
    });
  });
}
