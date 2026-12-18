import { z } from 'zod';
import { GROUP_ROW, Instant, OutletId, RecordId, defineProjection } from '@makan/contracts';
import { BillIssued, PaymentConfirmed } from '../../bill-and-receipt/domain/index.ts';
import { CalendarDate, Machines } from './commands.ts';
import { EndedBecause, LandlordSalesFeedEnded, LandlordSalesFeedSet, LandlordSet, LandlordTerms } from './events.ts';
import { DayFigures, dayKey, withBill, withPayment } from './figures.ts';

/** The group's landlords, one row each: the terms as last set. */
export const landlords = defineProjection({
  name: 'landlords',
  intent: "The group's landlords: each one's protocol, tender codes, gross turnover selection, send time, deadline, window and correction days.",
  consumes: [LandlordSet],
  row: LandlordTerms.extend({ setAt: Instant }),
  query: z.object({ landlordId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  keyOf: (event) => event.payload.landlordId,
  apply: (_row, event) => ({ ...event.payload, setAt: event.eventTime }),
});

const FeedRow = z.object({ outletId: OutletId, landlordId: RecordId, machines: Machines, fromDay: CalendarDate, lastDay: CalendarDate.nullable(), reason: EndedBecause.nullable(), setAt: Instant });
type FeedRow = z.infer<typeof FeedRow>;

/**
 * Every outlet's landlord sales feed, in one row for the group: the decider
 * reads it whole to hold a machine id to one outlet per landlord. A test
 * outlet's feed is kept too (`all`); its sales never reach landlord-days.
 */
export const feeds = defineProjection({
  name: 'landlord-sales-feeds',
  intent: "Each outlet's landlord sales feed: the landlord, the machine ids, the first business day reported, and the last once ended, with why.",
  trading: 'all',
  consumes: [LandlordSalesFeedSet, LandlordSalesFeedEnded],
  row: z.object({ feeds: z.array(FeedRow) }),
  keyOf: () => GROUP_ROW,
  apply: (row, event) => {
    const others = (row?.feeds ?? []).filter((feed) => feed.outletId !== event.outletId);
    const held = row?.feeds.find((feed) => feed.outletId === event.outletId);
    if (event.kind === 'landlord sales feed set') {
      const { landlordId, machines, fromDay } = event.payload;
      return { feeds: [...others, { outletId: event.outletId, landlordId, machines, fromDay, lastDay: null, reason: null, setAt: event.eventTime }].sort((a, b) => (a.outletId < b.outletId ? -1 : 1)) };
    }
    if (held === undefined) throw new Error(`'landlord sales feed ended' for outlet ${event.outletId}, which has no feed`);
    return { feeds: [...others, { ...held, lastDay: event.payload.lastDay, reason: event.payload.reason, setAt: event.eventTime }].sort((a, b) => (a.outletId < b.outletId ? -1 : 1)) };
  },
});

/**
 * Each outlet's business days as a landlord sees them, one row per outlet and
 * day: per station, the hours with a bill, the bills, discounts, tax, service
 * charge and each tender scheme's share, folded from `bill issued` and the
 * `payment confirmed` that names its scheme. Live sales only: a test outlet
 * never reaches a landlord. What the daily send and a sample are built from.
 */
export const landlordDays = defineProjection({
  name: 'landlord-days',
  intent: "Each outlet's business days as the landlord sees them: per station and clock hour, the bills, discounts, tax, service charge and what each tender scheme paid.",
  /** An outlet manager reads the days of their outlets only (staff-roles R7). */
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  consumes: [BillIssued, PaymentConfirmed],
  row: DayFigures,
  query: z.object({ outletId: OutletId.optional(), businessDay: CalendarDate.optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  keyOf: (event) => dayKey(event.outletId, event.businessDay.date),
  apply: (row, event) => (event.kind === BillIssued.kind ? withBill(row, event) : withPayment(row, event)),
});

export const projections = [landlords, feeds, landlordDays] as const;
