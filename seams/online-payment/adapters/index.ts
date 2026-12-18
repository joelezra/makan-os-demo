import { z } from 'zod';
import { ENVIRONMENTS, defineAdapters, realAdapter } from '@makan/contracts';
import { onlinePayment } from '../port/index.ts';
import { CURLEC_TIMEOUT_MS, curlecAdapter } from './curlec.ts';
import { offAdapter } from './off.ts';

/**
 * The real adapters of the online payment seam, by the name an operator picks
 * with ONLINE_PAYMENT (seamVariable). packages/cloud composes this part (its
 * generated src/seams.gen.ts); each adapter reads its own settings.
 *
 * `curlec` reads CURLEC_KEY_ID, CURLEC_KEY_SECRET and CURLEC_WEBHOOK_SECRET
 * (Secret Manager, never logged). A key pair is test or live by its id
 * (rzp_test_..., rzp_live_...), and the adapter's `mode` says which. Local
 * and test clouds take only test keys, production only live keys; staging
 * takes either, because the Apple Pay leg of the demo runs on live keys there
 * for one morning (Curlec has no Apple Pay test mode).
 */
const CurlecEnv = z
  .object({
    MAKAN_ENV: z.enum(ENVIRONMENTS),
    CURLEC_KEY_ID: z.string().regex(/^rzp_(test|live)_[A-Za-z0-9]+$/, 'CURLEC_KEY_ID must be a Curlec key id, rzp_test_... or rzp_live_...'),
    CURLEC_KEY_SECRET: z.string().min(1),
    CURLEC_WEBHOOK_SECRET: z.string().min(1),
    /** The cloud's bound on a process reaction (packages/cloud/src/main.ts, default 5000), read only to refuse one that would cut a Curlec call short and record timed out while the gateway still acts. */
    REACT_TIMEOUT_MS: z.coerce
      .number()
      .default(5_000)
      .refine(
        (ms) => ms >= CURLEC_TIMEOUT_MS + 1_000,
        `a Curlec operation takes up to ${String(CURLEC_TIMEOUT_MS)} ms, so REACT_TIMEOUT_MS must be at least ${String(CURLEC_TIMEOUT_MS + 1_000)}`,
      ),
  })
  .refine((env) => env.MAKAN_ENV !== 'production' || env.CURLEC_KEY_ID.startsWith('rzp_live_'), 'CURLEC_KEY_ID must be a live key (rzp_live_...) when MAKAN_ENV=production: a test key takes no money')
  .refine(
    (env) => (env.MAKAN_ENV !== 'local' && env.MAKAN_ENV !== 'test') || env.CURLEC_KEY_ID.startsWith('rzp_test_'),
    'CURLEC_KEY_ID must be a test key (rzp_test_...) when MAKAN_ENV is local or test: a live key takes real money',
  );

/**
 * Curlec, or `off`: off takes no payment and reads nothing, and is the default
 * outside local and test, so a staging or live cloud starts before Curlec's
 * keys exist and the ordering site says online payment isn't open yet.
 */
export const adapters = defineAdapters(onlinePayment, {
  curlec: realAdapter({
    env: CurlecEnv,
    build: (env, { warn }) => curlecAdapter({ keyId: env.CURLEC_KEY_ID, keySecret: env.CURLEC_KEY_SECRET, webhookSecret: env.CURLEC_WEBHOOK_SECRET, warn }),
  }),
  off: realAdapter({ env: z.object({}), build: () => offAdapter }),
}, { outsideDev: 'off' });
