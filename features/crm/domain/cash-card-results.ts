import { z } from 'zod';
import { OutletId, RecordId, defineProjection, type EventOf } from '@makan/contracts';
import { CalendarDate } from './commands.ts';
import { CardRedeemed } from './events.ts';

const CashCardRangeRow = z.object({
  from: z.number().int().nullable(),
  to: z.number().int().nullable(),
  offerId: RecordId,
  redeemed: z.number().int().min(0),
  discountSen: z.number().int().min(0),
  redeemedAgain: z.number().int().min(0),
  discountSenAgain: z.number().int().min(0),
});

const CashCardResultsRow = z.object({
  printRunId: RecordId,
  outletId: OutletId,
  businessDay: CalendarDate,
  ranges: z.array(CashCardRangeRow),
});

type CashCardRange = z.infer<typeof CashCardRangeRow>;
type CashCardResults = z.infer<typeof CashCardResultsRow>;

const sameRange = (range: CashCardRange, from: number | null, offerId: string): boolean => range.from === from && (from !== null || range.offerId === offerId);

const rangeOrder = (a: CashCardRange, b: CashCardRange): number => {
  if (a.from !== null && b.from !== null) return a.from - b.from;
  if (a.from !== null || b.from !== null) return a.from === null ? 1 : -1;
  return a.offerId.localeCompare(b.offerId);
};

function withRedemption(row: CashCardResults, event: EventOf<typeof CardRedeemed>): CashCardResults {
  const { range, offer, discountSen, again } = event.payload;
  const from = range?.from ?? null;
  const held = row.ranges.find((entry) => sameRange(entry, from, offer.offerId)) ?? { from, to: range?.to ?? null, offerId: offer.offerId, redeemed: 0, discountSen: 0, redeemedAgain: 0, discountSenAgain: 0 };
  const counted = again ? { ...held, redeemedAgain: held.redeemedAgain + 1, discountSenAgain: held.discountSenAgain + discountSen } : { ...held, redeemed: held.redeemed + 1, discountSen: held.discountSen + discountSen };
  return { ...row, ranges: [...row.ranges.filter((entry) => entry !== held), counted].sort(rangeOrder) };
}

/**
 * A cash voucher run's results, one row per print run, business day and
 * outlet, like landlord-days: the grain an owner reconciles a cash-up by, and
 * the one a scoped read filters on (`outletId` is a top-level field). The
 * row's key is (`printRunId`, `businessDay`, `outletId`), in that order.
 * Every field comes from `card redeemed` v2 alone (a fold sees one row and
 * one event, packages/contracts/src/kit/projection.ts), which stamps the
 * card's range when the card is used. The row names no campaign: a campaign
 * page lists its runs from print-runs (which a campaign query reads) and
 * reads results by printRunId, so no campaign query can silently miss a row
 * of v1 uses, which name none. A range's label is
 * print-runs': the page joins it by printRunId and `from`, as display text,
 * never a sum. `card redeemed` is raised for cash voucher cards only, so a
 * claim card run has no row.
 *
 * - A v1 `card redeemed`, recorded before v2, carries no campaign or range
 *   (both null after its one upcast). It still counts, in its offer's
 *   "range not recorded" entry (`from` and `to` null), so totals match
 *   print-runs'. Its range is still found from its serial and the run's
 *   ranges, which never change, should one ever need placing. A v2 event
 *   always carries both: the decider throws rather than write a null.
 * - Business day: the outlet's, as stamped on `card redeemed`, so a card used
 *   after midnight and before the reporting hour counts to the day before.
 * - Test outlets: an outlet marked `trading: test` (`outlet set`) is meant
 *   never to reach the owner's results. `card redeemed` is raised in the
 *   cloud and carries no trading stamp today, so the cloud's live filter
 *   does not drop it: this holds once #200 (PR 427) stamps it with its
 *   outlet's mode, and the logic PR's recipe cannot pass before 427 merges.
 * - Discount: the discount the card took off at redemption, as `card
 *   redeemed` holds it. A later void or refund of the bill never changes it,
 *   and never gives the card back (fnb-pos cash-voucher-cards.md, F1).
 * - Order: rows by their key, descending: the newest print run first, within
 *   it the latest business day first, then by outlet id. A row's ranges by
 *   `from`; ranges not recorded last, by offer id. Only the ranges with a use
 *   at that outlet that day.
 * - Readers: the owner only. An outlet manager's read of their outlets is
 *   the planned one-line change, `staffReads: { 'outlet-manager': {
 *   outletField: 'outletId' } }` (#181).
 * - Per-run totals are not summed from these rows in a page: they are
 *   defined once, in code, by the logic PR.
 */
export const cashCardResults = defineProjection({
  name: 'cash-card-results',
  intent:
    "Each cash voucher run's results per outlet and business day: per range and the reward it gives, the cards used there that day and the discount they took off, and a second use of a used card counted apart. Live outlets only, once #200 (PR 427) stamps `card redeemed` with its outlet's mode. Claim card runs and member vouchers have none: their results are print-runs' and campaign-results'.",
  consumes: [CardRedeemed],
  row: CashCardResultsRow,
  query: z.object({
    printRunId: RecordId.optional(),
    outletId: OutletId.optional(),
    businessDay: CalendarDate.optional(),
    limit: z.number().int().min(1).max(500).default(100),
    after: z.string().optional(),
  }),
  order: 'descending',
  keyOf: (event) => `${event.payload.printRunId}:${event.businessDay.date}:${event.outletId}`,
  apply: (row, event) => withRedemption(row ?? { printRunId: event.payload.printRunId, outletId: event.outletId, businessDay: CalendarDate.parse(event.businessDay.date), ranges: [] }, event),
});
