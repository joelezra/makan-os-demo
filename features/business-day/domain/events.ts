import { z } from 'zod';
import { Instant, OUTLET_KIND, RecordId, STATION_KIND, Sequence, StaffId, defineEvent, type EventOf } from '@makan/contracts';
import { CalendarDate, DayReason } from './commands.ts';
import { CLOSED_BY, IGNORED_BECAUSE, ORDER_KINDS } from './values.ts';

/**
 * The manager's close, on the group's cloud stream: the envelope carries the
 * manager (actor) and the time (event time). `closingTime` is the day's
 * closing time from its trading hours, null with none saved; `early` says the
 * close came before it, always true with no hours (B14).
 */
export const BusinessDayCloseOrdered = defineEvent({
  kind: 'business day close ordered',
  version: 1,
  intent: "A manager closed the outlet's business day, with the reason if one was given and whether it was before the closing time.",
  payload: z.object({ orderId: RecordId, businessDay: CalendarDate, reason: DayReason.nullable(), closingTime: Instant.nullable(), early: z.boolean() }),
  traits: OUTLET_KIND,
});

export const BusinessDayReopenOrdered = defineEvent({
  kind: 'business day reopen ordered',
  version: 1,
  intent: "A manager reopened the outlet's closed business day, with the reason.",
  payload: z.object({ orderId: RecordId, businessDay: CalendarDate, reason: DayReason }),
  traits: OUTLET_KIND,
});

/** The order's fields a station copies onto every answer, so a peer reading its stream has all of `apply business day order` (section 2). */
const OrderFields = { order: RecordId, manager: StaffId, orderedAt: Instant, orderSequence: Sequence };

/**
 * The station opened its day, stamped with the day it opens (the envelope's
 * business day names its zone): the label and the auto-close time in force
 * (B3), its end, and the last sequence
 * of the day before (`previous`), the hook nightly reconciliation proves a
 * skipped day with (section 4). `hours` arrive with the trading hours setting.
 */
export const BusinessDayOpened = defineEvent({
  kind: 'business day opened',
  version: 1,
  intent: 'The station opened its business day, with its end and the last sequence of the day before.',
  payload: z.object({
    businessDay: CalendarDate,
    reportingHour: z.number().int().min(0).max(23),
    endsAt: Instant,
    hours: z.object({ opensAt: Instant, closesAt: Instant }).nullable(),
    previous: z.object({ businessDay: CalendarDate, lastSequence: Sequence }).nullable(),
  }),
  traits: STATION_KIND,
});

/** The station stopped selling: by a manager's order (its fields copied), or by itself at the auto-close time, effective at the day's end even when appended later (B8). */
export const BusinessDayClosed = defineEvent({
  kind: 'business day closed',
  version: 1,
  intent: "The station closed its business day: a manager's order, or the auto-close time.",
  payload: z.object({
    businessDay: CalendarDate,
    by: z.enum(CLOSED_BY),
    order: RecordId.nullable(),
    manager: StaffId.nullable(),
    reason: DayReason.nullable(),
    orderedAt: Instant.nullable(),
    orderSequence: Sequence.nullable(),
    effectiveAt: Instant,
  }),
  traits: STATION_KIND,
});

export const BusinessDayReopened = defineEvent({
  kind: 'business day reopened',
  version: 1,
  intent: "The station applied a manager's reopen: it sells again on the same day.",
  payload: z.object({ businessDay: CalendarDate, ...OrderFields, reason: DayReason }),
  traits: STATION_KIND,
});

/** The station saw a manager's order and did not apply it, and says why: an order is never refused, so every station's answer to every order is on its stream (B12). */
export const DayOrderIgnored = defineEvent({
  kind: 'business day order ignored',
  version: 1,
  intent: "The station did not apply a manager's order: it names another day or another outlet, the day is already closed or not closed, a later order superseded it, or the station could not take it at all (no manager, unreadable).",
  // The day, kind and manager are null only for an order the station could not take (`not from a manager`, `unreadable`); `order` is then the order's id if it reads, else the cloud event's.
  payload: z.object({
    businessDay: CalendarDate.nullable(),
    kind: z.enum(ORDER_KINDS).nullable(),
    order: RecordId,
    manager: StaffId.nullable(),
    orderedAt: Instant,
    orderSequence: Sequence,
    orderReason: DayReason.nullable(),
    reason: z.enum(IGNORED_BECAUSE),
  }),
  traits: STATION_KIND,
});

export const events = [BusinessDayCloseOrdered, BusinessDayReopenOrdered, BusinessDayOpened, BusinessDayClosed, BusinessDayReopened, DayOrderIgnored] as const;
export type BusinessDayEvent = EventOf<(typeof events)[number]>;
