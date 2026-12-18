import { defineEmulator, type Email, type EmulatorControls, type Phone } from '@makan/contracts';
import { outboundMessage, type InvitationDelivery, type OUTBOUND_MESSAGE_SCENARIOS, type OrderMessage, type OrderMessageDelivery, type OutboundMessageAdapter, type SignInLinkDelivery } from '../port/index.ts';

type Scenario = (typeof OUTBOUND_MESSAGE_SCENARIOS)[number];

interface SentLink {
  readonly message: 'invitation' | 'sign-in link' | OrderMessage;
  readonly channel: 'email' | 'whatsapp';
  readonly to: Email | Phone;
  readonly idempotencyKey: string;
  readonly link: string;
  readonly token: string | null;
  readonly orderNumber: string | null;
}

export interface OutboundMessageEmulator extends OutboundMessageAdapter, EmulatorControls<Scenario, SentLink> {
  /** The last link "sent" to an address, for a browser test and `pnpm dev` to open. */
  lastLinkFor(to: Email | Phone): string | undefined;
  state(): OutboundMessageEmulatorState;
}

export interface OutboundMessageEmulatorState {
  readonly scenario: Scenario;
  readonly sent: readonly SentLink[];
}

/** The token every emulated link carries, so a tester, a recipe and a browser test open the same link. Never sent by a real adapter. */
export const EMULATOR_TOKEN = 'emulatorsignintoken0000000000000';

const EMULATOR_ORIGIN = 'http://localhost';

const FAILURES: Readonly<Record<Exclude<Scenario, 'delivered'>, { readonly status: 'not delivered'; readonly reason: 'service down' | 'address rejected' | 'not configured' }>> = {
  'service-down': { status: 'not delivered', reason: 'service down' },
  'address-rejected': { status: 'not delivered', reason: 'address rejected' },
  'not-configured': { status: 'not delivered', reason: 'not configured' },
};

const linkOf = (path: string, token: string | null): string => (token === null ? `${EMULATOR_ORIGIN}${path}` : `${EMULATOR_ORIGIN}${path}${path.includes('?') ? '&' : '?'}token=${token}`);

/**
 * Scripted per scenario: `delivered` keeps the message's link (and an order
 * message's number and channel) and answers EMULATOR_TOKEN on a sign-in link,
 * the others keep nothing. A repeated idempotency key answers as the first
 * time; a failed send's answer is not kept across a restore, so its key is
 * answered afresh.
 */
export function outboundMessageEmulator(restored?: OutboundMessageEmulatorState): OutboundMessageEmulator {
  let scenario: Scenario = restored?.scenario ?? 'delivered';
  let sent: SentLink[] = [...(restored?.sent ?? [])];
  type Failure = (typeof FAILURES)[keyof typeof FAILURES];
  let byKey = new Map<string, SentLink | Failure>(sent.map((link) => [link.idempotencyKey, link]));
  type Request = { readonly to: Email | Phone; readonly path: string; readonly idempotencyKey: string; readonly orderNumber?: string };
  const send = (message: SentLink['message'], channel: SentLink['channel'], request: Request): SentLink | Failure => {
    const seen = byKey.get(request.idempotencyKey);
    if (seen) return seen;
    if (scenario !== 'delivered') {
      byKey.set(request.idempotencyKey, FAILURES[scenario]);
      return FAILURES[scenario];
    }
    const token = message === 'sign-in link' ? EMULATOR_TOKEN : null;
    const link: SentLink = { message, channel, to: request.to, idempotencyKey: request.idempotencyKey, link: linkOf(request.path, token), token, orderNumber: request.orderNumber ?? null };
    sent.push(link);
    byKey.set(request.idempotencyKey, link);
    return link;
  };
  return {
    sendInvitation(request) {
      const outcome = send('invitation', 'email', request);
      return Promise.resolve<InvitationDelivery>('status' in outcome ? outcome : { status: 'sent' });
    },
    sendSignInLink(request) {
      const outcome = send('sign-in link', 'email', request);
      return Promise.resolve<SignInLinkDelivery>('status' in outcome ? outcome : { status: 'sent', token: outcome.token ?? EMULATOR_TOKEN });
    },
    sendOrderMessage(request) {
      const outcome = send(request.message, 'email', request);
      return Promise.resolve<OrderMessageDelivery>('status' in outcome ? outcome : { status: 'sent' });
    },
    sendWhatsApp(request) {
      const outcome = send(request.message, 'whatsapp', request);
      return Promise.resolve<OrderMessageDelivery>('status' in outcome ? outcome : { status: 'sent' });
    },
    arm(armed) {
      if (armed !== 'delivered' && !Object.hasOwn(FAILURES, armed)) throw new Error(`the outbound message emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => [...sent],
    lastLinkFor: (to) => sent.findLast((link) => link.to === to)?.link,
    state: () => ({ scenario, sent: [...sent] }),
    reset() {
      scenario = 'delivered';
      sent = [];
      byKey = new Map();
    },
  };
}

/** The part packages/emulators composes (its generated src/seams.gen.ts). */
export const emulator = defineEmulator({
  seam: outboundMessage,
  create: (restored?: OutboundMessageEmulatorState) => outboundMessageEmulator(restored),
  state: (emulator: OutboundMessageEmulator) => emulator.state(),
  banner: `Supplier invitations, sign-in links and order messages: token ${EMULATOR_TOKEN} (local emulator, no email or WhatsApp is sent)`,
});
