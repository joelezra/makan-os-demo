import { defineSeam, type Phone } from '@makan/contracts';

/**
 * The one-time code seam (proposal section 2): send a code to a phone number;
 * report delivery. Its port: the declaration and the adapter interface, pure.
 * Adapters: the emulator (../emulator), the SMS gateway (../adapters/sms-gateway.ts, iSMS its vendor in isms.ts),
 * a WhatsApp authentication template (same folder, after Meta verification).
 * Any feature that sends a code imports this entry; none imports another
 * feature for it.
 *
 * The adapter generates the code. Randomness is an effect, so it stays in the
 * adapter and out of the process manager; the process hashes what came back.
 * `idempotencyKey` is the event id of `sign-up code requested`, so a re-run
 * after a crash asks the adapter for the same send and an adapter that can
 * dedupe does.
 */
export type OneTimeCodeChannel = 'sms' | 'whatsapp';

export interface OneTimeCodeAdapter {
  send(request: {
    readonly to: Phone;
    readonly channel: OneTimeCodeChannel;
    readonly idempotencyKey: string;
  }): Promise<OneTimeCodeDelivery>;
}

export type OneTimeCodeDelivery =
  | { readonly status: 'sent'; readonly code: string }
  | { readonly status: 'not delivered'; readonly reason: OneTimeCodeFailure };

export type OneTimeCodeFailure = 'gateway down' | 'number rejected' | 'channel not configured';

export const ONE_TIME_CODE_SCENARIOS = ['delivered', 'gateway-down', 'number-rejected', 'delayed'] as const;

export const oneTimeCode = defineSeam<OneTimeCodeAdapter>()('one-time code', ONE_TIME_CODE_SCENARIOS);
export type OneTimeCodeSeam = typeof oneTimeCode;
