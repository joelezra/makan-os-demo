import { defineSeam, type Email, type Phone } from '@makan/contracts';

interface InvitationRequest {
  readonly to: Email;
  readonly path: string;
  readonly idempotencyKey: string;
}

export type InvitationDelivery = { readonly status: 'sent' } | { readonly status: 'not delivered'; readonly reason: OutboundMessageFailure };

interface SignInLinkRequest {
  readonly to: Email;
  readonly path: string;
  readonly idempotencyKey: string;
}

export type SignInLinkDelivery = { readonly status: 'sent'; readonly token: string } | { readonly status: 'not delivered'; readonly reason: OutboundMessageFailure };

type OutboundMessageFailure = 'service down' | 'address rejected' | 'not configured';

/** The messages to a supplier's people about an order (fnb-pos docs/spec/procurement.md 6): each says which, names the order and links to it, and holds nothing else. */
export type OrderMessage = 'new order' | 'order changed' | 'change answered' | 'reminder' | 'invoice disputed' | 'invoice signed off';

interface OrderMessageRequest<To> {
  readonly to: To;
  readonly message: OrderMessage;
  readonly orderNumber: string;
  readonly path: string;
  readonly idempotencyKey: string;
}

export type OrderMessageDelivery = { readonly status: 'sent' } | { readonly status: 'not delivered'; readonly reason: OutboundMessageFailure };

/**
 * The outbound message seam: messages from the business to people outside it,
 * by email and WhatsApp. Its first uses are a supplier contact's invitation to
 * the portal and sign-in link (fnb-pos docs/spec/procurement.md section 7),
 * and the messages about an order (section 6), which carry its number and a
 * link to it and nothing else: no price, amount or attachment.
 *
 * The adapter draws the link's token, as the one-time code seam's adapter draws
 * its code: randomness is an effect, so it stays here and out of the process
 * manager, which hashes what came back. `idempotencyKey` is the event id that
 * asked, so a re-run after a crash asks for the same send and answers the same
 * token. `path` is where the link opens on the business's own site, with the
 * challenge in it; the adapter adds its origin and the token.
 */
export interface OutboundMessageAdapter {
  /** An invitation to the portal: a link to its sign-in page, which asks for the email. */
  sendInvitation(request: InvitationRequest): Promise<InvitationDelivery>;
  sendSignInLink(request: SignInLinkRequest): Promise<SignInLinkDelivery>;
  /** A message about an order by email: which message, the order's number and a link to it on the portal. */
  sendOrderMessage(request: OrderMessageRequest<Email>): Promise<OrderMessageDelivery>;
  /** The same message by WhatsApp, to the contact's number. */
  sendWhatsApp(request: OrderMessageRequest<Phone>): Promise<OrderMessageDelivery>;
}

/** A token as an adapter draws it: 32 characters of base64url, about 190 bits. */
export const SIGN_IN_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export const OUTBOUND_MESSAGE_SCENARIOS = ['delivered', 'service-down', 'address-rejected', 'not-configured'] as const;

export const outboundMessage = defineSeam<OutboundMessageAdapter>()('outbound message', OUTBOUND_MESSAGE_SCENARIOS);
