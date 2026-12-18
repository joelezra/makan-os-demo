import { marketFormat } from '@makan/command-center/kit';
import { marketAt } from '@makan/contracts/client';

/**
 * An outlet's business day open at `now`: the date in its market's zone (its own, else the group's) `reportingHour`
 * hours before, since a business day closes at its reporting hour. The page's copy of the decider's rule
 * (contracts `businessDayAt`), which a page cannot import.
 */
export function openDayAt(outlet: Parameters<typeof marketAt>[0] & { readonly reportingHour: number }, group: Parameters<typeof marketAt>[1], now: Date): string {
  return marketFormat(marketAt(outlet, group)).today(new Date(now.getTime() - outlet.reportingHour * 60 * 60 * 1000));
}
