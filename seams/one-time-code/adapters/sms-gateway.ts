import { reveal } from '@makan/contracts/reveal';
import type { OneTimeCodeAdapter, OneTimeCodeDelivery, OneTimeCodeFailure } from '../port/index.ts';

/**
 * SMS through a gateway over HTTPS: the adapter behind the one-time code seam,
 * with the vendor's wire format as a part (`SmsGatewayVendor`). The only files
 * in the repository allowed to call the network are seam adapters (rule R06).
 *
 * Generates the six-digit code with `crypto.getRandomValues`, sends it in the
 * configured template, returns `{ sent, code }`. Dedupes on `idempotencyKey`
 * for 15 minutes in memory, so a dispatcher re-run after a crash within that
 * window does not send twice; across a restart it may. A failed send is not
 * remembered, so the next try sends. A request on another channel than SMS is
 * `channel not configured`.
 *
 * Not yet here: the sandbox-group refusal (ADR 0005 consequences). The seam's
 * request carries no group id, so the adapter cannot tell; see RATIONALE.md,
 * "Implementation reconciliation", unit 2.
 *
 * Vendor choice and credentials are configuration (the environment, read by
 * index.ts beside this file), not code.
 */
export interface SmsGatewayConfig {
  /** The message around the code. NGJ approves the wording. */
  readonly template: (code: string) => string;
  readonly vendor: SmsGatewayVendor;
}

/**
 * A vendor's wire format: how one SMS becomes HTTP calls, and how the answers
 * read as a verdict. `deliver` never throws: a network failure, a timeout or an
 * answer it cannot read is a verdict too. `to` is E.164 (`+60123456789`).
 */
export interface SmsGatewayVendor {
  deliver(sms: { readonly to: string; readonly text: string; readonly reference: string }): Promise<'sent' | OneTimeCodeFailure>;
}

/** The settings every HTTP vendor shares. */
export interface HttpVendorOptions {
  /** Upper bound on one gateway call; past it the call failed. */
  readonly timeoutMs?: number;
  /** Injected in tests; the global `fetch` otherwise. */
  readonly fetch?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 4_000;

/**
 * A generic JSON gateway: posts `{ to, from, message, reference }` with a
 * bearer key and reads 2xx as sent, 400 and 422 as a rejected number, anything
 * else (or no answer) as the gateway being down. iSMS, the vendor chosen for
 * Malaysia, is isms.ts beside this one.
 */
export function genericJsonGateway(config: HttpVendorOptions & { readonly endpoint: URL; readonly apiKey: string; readonly senderId: string }): SmsGatewayVendor {
  const send = config.fetch ?? fetch;
  return {
    async deliver({ to, text, reference }) {
      let status: number;
      try {
        const response = await send(config.endpoint, {
          method: 'POST',
          headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ to, from: config.senderId, message: text, reference }),
          signal: AbortSignal.timeout(config.timeoutMs ?? DEFAULT_TIMEOUT_MS),
        });
        status = response.status;
      } catch {
        return 'gateway down';
      }
      return status >= 200 && status < 300 ? 'sent' : status === 400 || status === 422 ? 'number rejected' : 'gateway down';
    },
  };
}

const DEDUPE_MS = 15 * 60_000;

export function smsGatewayAdapter(config: SmsGatewayConfig): OneTimeCodeAdapter {
  const recent = new Map<string, { readonly delivery: OneTimeCodeDelivery; readonly at: number }>();

  return {
    async send({ to, channel, idempotencyKey }) {
      if (channel !== 'sms') return { status: 'not delivered', reason: 'channel not configured' };
      const now = Date.now();
      for (const [key, entry] of recent) if (now - entry.at > DEDUPE_MS) recent.delete(key);
      const seen = recent.get(idempotencyKey);
      if (seen) return seen.delivery;

      const code = sixDigitCode();
      const verdict = await config.vendor.deliver({ to: reveal(to), text: config.template(code), reference: idempotencyKey });
      if (verdict !== 'sent') return { status: 'not delivered', reason: verdict };
      const delivery: OneTimeCodeDelivery = { status: 'sent', code };
      recent.set(idempotencyKey, { delivery, at: now });
      return delivery;
    },
  };
}

/** Uniform over 000000..999999: draws above the last whole million of 2^32 are redrawn. */
function sixDigitCode(): string {
  const limit = 4_294_000_000;
  for (;;) {
    const [draw = limit] = crypto.getRandomValues(new Uint32Array(1));
    if (draw < limit) return String(draw % 1_000_000).padStart(6, '0');
  }
}
