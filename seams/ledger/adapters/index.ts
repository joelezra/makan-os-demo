import { z } from 'zod';
import { defineAdapters, realAdapter } from '@makan/contracts';
import { ledger, postingFault, type LedgerAdapter } from '../port/index.ts';

/**
 * The file a batch becomes is the port's `importSheets`, laid out where the
 * pack is downloaded; this adapter only checks each posting would import and
 * answers with the document numbers the file carries. Nothing is kept, so a
 * repeated key answers the same.
 */
export function importFileAdapter(): LedgerAdapter {
  return {
    deliver(batch) {
      for (const posting of batch.postings) {
        const fault = postingFault(posting);
        if (fault !== null) return Promise.reject(new Error(`ledger: ${fault}`));
      }
      return Promise.resolve({ status: 'file made', documentNumbers: batch.postings.map((posting) => posting.documentNumber) });
    },
  };
}

/**
 * The real adapters of the ledger seam, by the name an operator picks with
 * LEDGER (seamVariable):
 *
 *   import-file  the month-end pack is a file the accountant imports into
 *                AutoCount (A11a): needs nothing, and is the default outside
 *                local and test (`outsideDev`).
 *   off          no book: every batch answers `not configured`.
 *
 * AutoCount Cloud and desktop posting come later, as adapters of this port.
 */
export const adapters = defineAdapters(
  ledger,
  {
    'import-file': realAdapter({ env: z.object({}), build: () => importFileAdapter() }),
    off: realAdapter({
      env: z.object({}),
      build: (): LedgerAdapter => ({ deliver: () => Promise.resolve({ status: 'not delivered', reason: 'not configured' }) }),
    }),
  },
  { outsideDev: 'import-file' },
);
