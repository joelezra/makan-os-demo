import { z } from 'zod';
import { defineAdapters, realAdapter } from '@makan/contracts';
import { landlordEndpoint } from '../port/index.ts';
import { tangentAdapter } from './tangent.ts';

/** TANGENT_LOGINS: a JSON object of machine id to its login, `{"50100023":{"username":"...","password":"..."}}`. A secret, never logged. */
const TangentLogins = z
  .string()
  .transform((text, context) => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      context.addIssue({ code: 'custom', message: 'TANGENT_LOGINS must be a JSON object of machine id to { username, password }' });
      return z.NEVER;
    }
  })
  .pipe(z.record(z.string().regex(/^\d{1,8}$/, 'a Tangent machine id is up to 8 digits'), z.object({ username: z.string().min(1), password: z.string().min(1) }), { error: 'TANGENT_LOGINS must be a JSON object of machine id to { username, password }' }));

/**
 * The real adapters of the landlord endpoint seam, by the name an operator
 * picks with LANDLORD_ENDPOINT (seamVariable):
 *
 *   live  TANGENT_URL (required: Tangent's API root, staging and production
 *         differ), TANGENT_LOGINS (required, a secret: one login per machine id)
 *   off   no landlord is reached: every transmission answers `not configured`.
 *         The default outside local and test (`outsideDev`), so a cloud starts
 *         before a mall gives us a login, and the feed's status says why.
 */
export const adapters = defineAdapters(
  landlordEndpoint,
  {
    live: realAdapter({
      env: z.object({
        TANGENT_URL: z.url({ protocol: /^https$/, error: "TANGENT_URL must be Tangent's API root, https://..." }),
        TANGENT_LOGINS: TangentLogins,
      }),
      build: (env) => tangentAdapter({ url: new URL(env.TANGENT_URL), logins: new Map(Object.entries(env.TANGENT_LOGINS)) }),
    }),
    off: realAdapter({
      env: z.object({}),
      build: () => ({ transmit: () => Promise.resolve({ status: 'not transmitted', why: 'not configured' }) }),
    }),
  },
  { outsideDev: 'off' },
);
