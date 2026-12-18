import { defineSeam, type SeamTraits, type Sen } from '@makan/contracts';

/** TYPE SKETCH (docs/design/2026-11-06-pos-architecture/RATIONALE.md 3.6): the port only, types and signatures; the emulator and the device adapter come with the station shell. */

/**
 * DuitNow or e-wallet dynamic QR, shown on the station's screen. The provider
 * is Eugene's call (item E); its adapter runs in the cloud, so with no
 * internet the station hides QR payment (Joel 2026-11-06). [risk]
 */
export type QrOutcome =
  | { readonly status: 'paid'; readonly matchingKey: string; readonly wallet: string }
  | { readonly status: 'expired' }
  | { readonly status: 'unresolved' };

export interface QrPaymentAdapter {
  /** The QR to show for this attempt; the same key returns the same QR. */
  request(request: { readonly amount: Sen; readonly idempotencyKey: string }): Promise<{ readonly status: 'shown'; readonly qr: string; readonly expiresInSeconds: number } | { readonly status: 'provider down' }>;
  resolve(idempotencyKey: string): Promise<QrOutcome>;
  readonly mode: 'live' | 'test';
}

export const QR_PAYMENT_SCENARIOS = ['paid', 'expired', 'provider-down'] as const;
export const qrPayment = defineSeam<QrPaymentAdapter>()('qr payment', QR_PAYMENT_SCENARIOS);
export const qrPaymentTraits = { pays: true, runsOn: 'cloud' } as const satisfies SeamTraits;
