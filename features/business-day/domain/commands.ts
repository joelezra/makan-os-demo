import { z } from 'zod';
import { Instant, OUTLET_ID_GATE, OutletId, RecordId, Sequence, StaffId, defineCommand, type CommandOf } from '@makan/contracts';
import { ORDER_KINDS, REASON_MOST, UNREADABLE_BECAUSE } from './values.ts';

/** A business day's label, `YYYY-MM-DD`: the date its window opened (business-day-close.md B2). */
export const CalendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).brand<'CalendarDate'>();

/**
 * A reason as the manager typed it. Held to its rule by the decider, not the
 * schema, so a blank one is refused `reason required` and a long one
 * `reason too long` (B14); the schema only bounds what a request carries.
 */
export const TypedReason = z.string().max(2_000).brand<'TypedReason'>();

/** A reason as it is kept: trimmed, 1 to 200 characters (B14). */
export const DayReason = z.string().min(1).max(REASON_MOST).brand<'DayReason'>();

const station = { authority: 'station', whenClosed: 'runs' } as const;

export const CloseBusinessDay = defineCommand({
  kind: 'close business day',
  intent: "A manager closes the outlet's current business day from the command center: every station of the outlet stops selling until the auto-close time. A close before the day's closing time needs a reason; with no trading hours saved, every close does.",
  actorKinds: ['staff'],
  /** An owner, or an outlet manager of the outlet it names (staff-roles R6). */
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, businessDay: CalendarDate, reason: TypedReason.optional() }),
});

export const ReopenBusinessDay = defineCommand({
  kind: 'reopen business day',
  intent: "A manager reopens the outlet's closed business day before its auto-close time, with a reason: the stations sell again on the same day.",
  actorKinds: ['staff'],
  /** An owner, or an outlet manager of the outlet it names (staff-roles R6). */
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, businessDay: CalendarDate, reason: TypedReason }),
});

export const OpenBusinessDay = {
  ...defineCommand({
    kind: 'open business day',
    intent: "The station opens its business day: at its first start, and at the auto-close time after it closed the day before. The station's runtime issues it, never a person. `lastSequence` is the last sequence of the station's stream, the end of the day before.",
    actorKinds: ['device'],
    schema: z.object({ lastSequence: Sequence.nullable() }),
  }),
  ...station,
};

export const CloseAtReportingHour = {
  ...defineCommand({
    kind: 'close at reporting hour',
    intent: 'The station closes its open day itself at the auto-close time, by its own clock, with no network; nothing when a manager already closed it. The runtime issues it, never a person.',
    actorKinds: ['device'],
    schema: z.object({ businessDay: CalendarDate }),
  }),
  ...station,
};

export const ApplyDayOrder = {
  ...defineCommand({
    kind: 'apply business day order',
    intent: "The station answers a manager's close or reopen the first time it sees it: it applies the order, or records why it did not. The runtime issues it with the order's id as the command id, so a second sighting is a replay.",
    actorKinds: ['device'],
    schema: z.object({
      order: RecordId,
      /** The outlet the order names: the station ignores one for another outlet, whatever its replica handed over. */
      outletId: OutletId,
      kind: z.enum(ORDER_KINDS),
      businessDay: CalendarDate,
      manager: StaffId,
      reason: DayReason.nullable(),
      orderedAt: Instant,
      /** The order's position on the cloud stream: two orders for a day are taken in this order. */
      orderSequence: Sequence,
      /** Where the station saw it first: the cloud today; a peer's stream with peer sync (B11). */
      seenOn: z.literal('cloud'),
    }),
  }),
  ...station,
};

export const IgnoreBusinessDayOrder = {
  ...defineCommand({
    kind: 'ignore business day order',
    intent: "The station records an order it holds but cannot take: it was given by no manager, or it does not parse. Answered, never thrown, so one bad order never stops the station's sales. The runtime issues it, never a person.",
    actorKinds: ['device'],
    schema: z.object({ order: RecordId, outletId: OutletId, orderedAt: Instant, orderSequence: Sequence, why: z.enum(UNREADABLE_BECAUSE), seenOn: z.literal('cloud') }),
  }),
  ...station,
};

export const commands = [CloseBusinessDay, ReopenBusinessDay, OpenBusinessDay, CloseAtReportingHour, ApplyDayOrder, IgnoreBusinessDayOrder] as const;
export type BusinessDayCommand = CommandOf<(typeof commands)[number]>;
