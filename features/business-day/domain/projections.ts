import { z } from 'zod';
import { BusinessDay, Instant, OutletId, RecordId, Sequence, StaffId, StationId, defineProjection } from '@makan/contracts';
import { CalendarDate, DayReason } from './commands.ts';
import { OutletSet } from '../../organisation/domain/index.ts';
import { BusinessDayClosed, BusinessDayCloseOrdered, BusinessDayOpened, BusinessDayReopened, BusinessDayReopenOrdered, DayOrderIgnored } from './events.ts';
import { CLOSED_BY, IGNORED_BECAUSE, ORDER_KINDS } from './values.ts';

/** The cloud's row key for an outlet's day. */
export const dayKey = (outletId: string, businessDay: string): string => `${outletId}:${businessDay}`;

const Order = z.object({ kind: z.enum(ORDER_KINDS), orderId: RecordId, manager: StaffId.nullable(), reason: DayReason.nullable(), at: Instant, early: z.boolean().nullable() });

/**
 * Each outlet's business days as the cloud holds them: the manager's orders in
 * order, with manager, reason, time and whether a close was early, and the
 * latest. The close and reopen deciders read it; the stations' answers join it
 * with station sync.
 */
export const businessDays = defineProjection({
  name: 'business-day-orders',
  /** An outlet manager reads the days of their outlets only (staff-roles R7). */
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  // A test outlet's day is closed and reopened like any other; rows are per outlet.
  trading: 'all',
  intent: "Each outlet's business days: the manager's closes and reopens, in order, with their reasons.",
  consumes: [BusinessDayCloseOrdered, BusinessDayReopenOrdered],
  row: z.object({ outletId: OutletId, businessDay: CalendarDate, latest: z.enum(ORDER_KINDS), orders: z.array(Order) }),
  query: z.object({ outletId: OutletId.optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  keyOf: (event) => dayKey(event.outletId, event.payload.businessDay),
  apply: (current, event) => {
    const manager = event.actor.kind === 'staff' ? event.actor.staffId : null;
    const order =
      event.kind === 'business day close ordered'
        ? { kind: 'close' as const, orderId: event.payload.orderId, manager, reason: event.payload.reason, at: event.eventTime, early: event.payload.early }
        : { kind: 'reopen' as const, orderId: event.payload.orderId, manager, reason: event.payload.reason, at: event.eventTime, early: null };
    return { outletId: event.outletId, businessDay: event.payload.businessDay, latest: order.kind, orders: [...(current?.orders ?? []), order] };
  },
});

/**
 * The station's open business day, one row per station: what the runtime
 * reads its day from (the station context) and the day steps from. `cursor`
 * is the highest order sequence the station has answered, any day; `seenHigh`
 * the highest for the open day, applied or ignored, so a late order is
 * `superseded` (section 2).
 */
export const openDay = defineProjection({
  name: 'open-business-day',
  staffReads: { 'operations-manager': 'all' },
  // The station's own day, no sale: it reads every test epoch, so a wipe of a test outlet never reopens a day the station closed (M6).
  trading: 'every epoch',
  intent: "The station's open business day: open or closed, by whom and why, when it ends, and the orders it has answered.",
  consumes: [BusinessDayOpened, BusinessDayClosed, BusinessDayReopened, DayOrderIgnored],
  row: z.object({
    stationId: StationId,
    businessDay: BusinessDay,
    endsAt: Instant,
    day: z.enum(['open', 'closed']),
    closedBy: z.enum(CLOSED_BY).nullable(),
    reason: DayReason.nullable(),
    previous: z.object({ businessDay: CalendarDate, lastSequence: Sequence }).nullable(),
    cursor: z.number().int().min(0),
    seenHigh: z.number().int().min(0),
  }),
  stationField: 'stationId',
  keyOf: (event) => event.stationId,
  apply: (current, event) => {
    if (event.kind === 'business day opened') {
      const { endsAt, previous } = event.payload;
      return { stationId: event.stationId, businessDay: event.businessDay, endsAt, day: 'open' as const, closedBy: null, reason: null, previous, cursor: current?.cursor ?? 0, seenHigh: 0 };
    }
    if (current === undefined) throw new Error(`'${event.kind}' on station ${event.stationId}, which never opened a day`);
    const sequence = event.payload.orderSequence ?? 0;
    const seen = { cursor: Math.max(current.cursor, sequence), seenHigh: event.payload.businessDay === current.businessDay.date ? Math.max(current.seenHigh, sequence) : current.seenHigh };
    switch (event.kind) {
      case 'business day closed':
        return { ...current, ...seen, day: 'closed' as const, closedBy: event.payload.by, reason: event.payload.reason };
      case 'business day reopened':
        return { ...current, ...seen, day: 'open' as const, closedBy: null, reason: null };
      case 'business day order ignored':
        return { ...current, ...seen };
    }
  },
});

const Answer = z.object({
  answer: z.enum(['closed', 'reopened', 'ignored']),
  by: z.enum(CLOSED_BY).nullable(),
  order: RecordId.nullable(),
  manager: StaffId.nullable(),
  reason: DayReason.nullable(),
  ignored: z.enum(IGNORED_BECAUSE).nullable(),
  effectiveAt: Instant,
});

/** Each business day a station traded, keyed by station and day: when it opened and ended, and its answer to each close, reopen and order, in order (B12). */
export const stationDays = defineProjection({
  name: 'business-day-answers',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: 'Each business day of the station: when it ends, and every close, reopen and ignored order, in order, with who and why.',
  consumes: [BusinessDayOpened, BusinessDayClosed, BusinessDayReopened, DayOrderIgnored],
  row: z.object({ stationId: StationId, businessDay: CalendarDate, endsAt: Instant.nullable(), answers: z.array(Answer) }),
  stationField: 'stationId',
  // An order the station could not read names no day: it is kept under the day the station had open.
  keyOf: (event) => `${event.stationId}:${event.payload.businessDay ?? event.businessDay.date}`,
  apply: (current, event) => {
    if (event.kind === 'business day opened') return { stationId: event.stationId, businessDay: event.payload.businessDay, endsAt: event.payload.endsAt, answers: current?.answers ?? [] };
    const answers = current?.answers ?? [];
    const row = { stationId: event.stationId, businessDay: event.payload.businessDay ?? CalendarDate.parse(event.businessDay.date), endsAt: current?.endsAt ?? null };
    switch (event.kind) {
      case 'business day closed':
        return { ...row, answers: [...answers, { answer: 'closed' as const, by: event.payload.by, order: event.payload.order, manager: event.payload.manager, reason: event.payload.reason, ignored: null, effectiveAt: event.payload.effectiveAt }] };
      case 'business day reopened':
        return { ...row, answers: [...answers, { answer: 'reopened' as const, by: null, order: event.payload.order, manager: event.payload.manager, reason: event.payload.reason, ignored: null, effectiveAt: event.eventTime }] };
      case 'business day order ignored':
        return { ...row, answers: [...answers, { answer: 'ignored' as const, by: null, order: event.payload.order, manager: event.payload.manager, reason: event.payload.orderReason, ignored: event.payload.reason, effectiveAt: event.eventTime }] };
    }
  },
});

/**
 * Each outlet's auto-close time (`reportingHour`) as it changed, from
 * organisation's `outlet set`: the hour given at creation, then each edit that
 * moved it, with the time it was made. The deciders derive from it the hour in
 * force for each business day (B3): an edit takes effect from the business day
 * after the one it was made in, never mid-day.
 */
export const reportingHours = defineProjection({
  name: 'business-day-reporting-hours',
  /** An outlet manager reads the reporting hours of their outlets only (staff-roles R7). */
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  trading: 'all',
  intent: "Each outlet's auto-close time as it changed, with when, so each business day is dated by the hour in force for it.",
  consumes: [OutletSet],
  row: z.object({ outletId: OutletId, changes: z.array(z.object({ hour: z.number().int().min(0).max(23), at: Instant })) }),
  keyOf: (event) => event.payload.outletId,
  apply: (current, event) => {
    const { outletId, reportingHour } = event.payload;
    const changes = current?.changes ?? [];
    if (changes.at(-1)?.hour === reportingHour) return current ?? { outletId, changes };
    return { outletId, changes: [...changes, { hour: reportingHour, at: event.eventTime }] };
  },
});

export type OpenDayRow = z.infer<typeof openDay.row>;
export type ReportingHoursRow = z.infer<typeof reportingHours.row>;

export const projections = [businessDays, openDay, stationDays, reportingHours] as const;
