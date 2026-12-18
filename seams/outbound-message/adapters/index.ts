import { z } from 'zod';
import { defineAdapters, realAdapter } from '@makan/contracts';
import { outboundMessage, type OutboundMessageAdapter } from '../port/index.ts';

const STAGING_TOKEN_SAME_AS_EMULATOR = 'emulatorsignintoken0000000000000';

/**
 * The real adapters of the outbound message seam, by the name an operator
 * picks with OUTBOUND_MESSAGE (seamVariable):
 *
 *   off      no email or WhatsApp service: every send answers `not
 *            configured`, so a supplier signs in, and hears of an order, only
 *            once one is chosen. The default outside local and test.
 *   staging  sends nothing, answers the emulator's token to anyone and every
 *            order message as sent, for a staging cloud; production refuses it.
 *
 * An email service and a WhatsApp one are adapters here once Joel picks them
 * (fnb-pos docs/spec/procurement.md Q-PR-7). Nothing is signed up for.
 */
export const adapters = defineAdapters(
  outboundMessage,
  {
    off: realAdapter({
      env: z.object({}),
      build: (): OutboundMessageAdapter => ({
        sendInvitation: () => Promise.resolve({ status: 'not delivered', reason: 'not configured' }),
        sendSignInLink: () => Promise.resolve({ status: 'not delivered', reason: 'not configured' }),
        sendOrderMessage: () => Promise.resolve({ status: 'not delivered', reason: 'not configured' }),
        sendWhatsApp: () => Promise.resolve({ status: 'not delivered', reason: 'not configured' }),
      }),
    }),
    staging: realAdapter({
      env: z.object({}),
      runsIn: { environments: ['local', 'test', 'staging'], because: 'it answers the same sign-in token to anyone' },
      build: (): OutboundMessageAdapter => ({
        sendInvitation: () => Promise.resolve({ status: 'sent' }),
        sendSignInLink: () => Promise.resolve({ status: 'sent', token: STAGING_TOKEN_SAME_AS_EMULATOR }),
        sendOrderMessage: () => Promise.resolve({ status: 'sent' }),
        sendWhatsApp: () => Promise.resolve({ status: 'sent' }),
      }),
    }),
  },
  { outsideDev: 'off' },
);
