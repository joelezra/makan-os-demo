import { BusinessDay, CommandId, OutletId, RecordId, Sequence, isBefore, type DayStep, type StationDayJoin, type StoredEvent } from '@makan/contracts';
import { BusinessDayClosed, BusinessDayCloseOrdered, BusinessDayOpened, BusinessDayReopenOrdered } from './events.ts';
import { openDay, type OpenDayRow } from './projections.ts';

/**
 * A manager's order the station holds from the cloud: the day it names, and
 * the step that answers it. An order the station cannot take (given by no
 * manager, or not parsing) is answered by `ignore business day order`, never
 * thrown, so one bad order never stops the station's sales (H4).
 */
function orderOf(event: StoredEvent): { readonly businessDay: string | null; readonly step: DayStep } {
  const outletId = OutletId.safeParse((event as { readonly outletId?: unknown }).outletId);
  const orderSequence = Sequence.safeParse(event.sequence);
  const payload = (event.kind === BusinessDayCloseOrdered.kind ? BusinessDayCloseOrdered.payload : BusinessDayReopenOrdered.payload).safeParse(event.payload);
  const id = payload.success ? payload.data.orderId : RecordId.parse(event.eventId);
  const seen = { orderedAt: event.eventTime, seenOn: 'cloud' as const };
  if (!outletId.success || !orderSequence.success) throw new Error(`the held order ${event.eventId} has no outlet or sequence: the replica handed over something that is no cloud event`);
  const at = { ...seen, outletId: outletId.data, orderSequence: orderSequence.data };
  const unreadable = (why: 'not from a manager' | 'unreadable') => ({ businessDay: null, step: { kind: 'ignore business day order', body: { order: id, why, ...at }, commandId: CommandId.parse(id) } });
  if (!payload.success) return unreadable('unreadable');
  if (event.actor.kind !== 'staff') return unreadable('not from a manager');
  const { orderId, businessDay, reason } = payload.data;
  const kind = event.kind === BusinessDayCloseOrdered.kind ? 'close' : 'reopen';
  return { businessDay, step: { kind: 'apply business day order', body: { order: orderId, kind, businessDay, reason, manager: event.actor.staffId, ...at }, commandId: CommandId.parse(orderId) } };
}

/**
 * How a station keeps its business day (business-day-close.md section 3),
 * the runtime asking before every command: open the first day; at the day's
 * end close it (unless a manager did) and open the next; then answer each
 * manager's order for this outlet the station has not answered yet, in the
 * order the cloud took them (a backlog after a boot or a lost link). An order
 * for a later day than the open one (the station's clock behind the cloud's)
 * waits until the station opens that day.
 */
export const stationDay: StationDayJoin = {
  projection: openDay,
  opens: BusinessDayOpened,
  closedRefusal: BusinessDayClosed.kind,
  dayOf: (opened, place) => {
    const { businessDay, reportingHour } = BusinessDayOpened.payload.parse(opened);
    return BusinessDay.parse({ date: businessDay, timezone: place.timezone, reportingHour });
  },
  openDay: (row) => {
    if (row === undefined) return null;
    const open = row as OpenDayRow;
    return { businessDay: open.businessDay, day: open.day, endsAt: open.endsAt };
  },
  orders: [BusinessDayCloseOrdered, BusinessDayReopenOrdered],
  cursorOf: (row) => {
    const cursor = row === undefined ? 0 : (row as OpenDayRow).cursor;
    return cursor === 0 ? 0 : Sequence.parse(cursor);
  },
  next: ({ row, now, held, head }) => {
    if (row === undefined) return { kind: 'open business day', body: { lastSequence: null } };
    const open = row as OpenDayRow;
    if (!isBefore(now, open.endsAt)) {
      if (open.day === 'open') return { kind: 'close at reporting hour', body: { businessDay: open.businessDay.date } };
      return { kind: 'open business day', body: { lastSequence: head === 0 ? null : head } };
    }
    const [first] = held;
    if (first === undefined) return null;
    const order = orderOf(first);
    return order.businessDay !== null && order.businessDay > open.businessDay.date ? null : order.step;
  },
};
