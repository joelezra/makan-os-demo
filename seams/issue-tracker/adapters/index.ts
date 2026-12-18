import { z } from 'zod';
import { defineAdapters, realAdapter } from '@makan/contracts';
import { issueTracker } from '../port/index.ts';
import { githubAdapter } from './github.ts';

/**
 * The real adapters of the issue tracker seam, by the name an operator picks
 * with ISSUE_TRACKER (seamVariable):
 *
 *   github  GITHUB_TOKEN (required), GITHUB_REPOSITORY (default joelezra/makan-os),
 *           APP_URL (required: the app's address, for the link back to the item)
 *   off     no tracker: every request answers `not configured`. The default
 *           outside local and test (`outsideDev`), so a cloud starts before a
 *           token exists, and the inbox says why no issue opened.
 */
export const adapters = defineAdapters(
  issueTracker,
  {
    github: realAdapter({
      env: z.object({
        GITHUB_TOKEN: z.string().min(1),
        GITHUB_REPOSITORY: z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'GITHUB_REPOSITORY is owner/name').default('joelezra/makan-os'),
        APP_URL: z.url({ protocol: /^https?$/, error: 'APP_URL must be the app address, https://...' }),
      }),
      build: (env) => githubAdapter({ repository: env.GITHUB_REPOSITORY, token: env.GITHUB_TOKEN, appUrl: new URL(env.APP_URL) }),
    }),
    off: realAdapter({
      env: z.object({}),
      build: () => ({ open: () => Promise.resolve({ status: 'not opened', reason: 'not configured' }) }),
    }),
  },
  { outsideDev: 'off' },
);
