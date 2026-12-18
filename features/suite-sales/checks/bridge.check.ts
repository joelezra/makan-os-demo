import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

/** On any target the day's sales read, whatever the outlets hold. */
export const bridgeChecks = defineChecks(feature, (check) => [
  check("each outlet's business day sales read", { writes: false }, async (t) => {
    t.expect(Array.isArray(await t.show('outlet-business-day-sales'))).toBe(true);
  }),
]);
