import { z } from 'zod';
import { Instant, OutletId, RecordId, StaffId, StationId, defineProjection } from '@makan/contracts';
import { KitchenCallNumber, NotComing, PriorityNote, Unit } from './commands.ts';
import { BumpTakenBack, KdsItemNotComing, KitchenAlertClosed } from './events.ts';
import { staffOf, unitKey } from './folds.ts';
import { ALERT_OUTCOMES } from './values.ts';

const alertKey = (outletId: string, ticketId: string, unit: z.output<typeof Unit>) => `${outletId} ${ticketId} ${unitKey(unit)}`;

/**
 * One row per item the kitchen can't make (K31), keyed by outlet, order and
 * bowl or drink: the alert as the cook raised it (the order, its buzzer, the
 * item, why, when and on which KDS) and how a manager settled it, swapped or
 * refunded. Open until settled. A manager may settle one whose alert has not
 * reached the cloud yet (the cook told them), so either half may come first.
 */
export const kitchenAlerts = defineProjection({
  name: 'kitchen-alerts',
  /** An outlet manager reads the alerts of their outlets only (staff-roles R7). */
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  intent: "Each item the kitchen can't make: the order, its buzzer, the item and why, and whether a manager swapped or refunded it.",
  trading: 'all',
  consumes: [KdsItemNotComing, KitchenAlertClosed, BumpTakenBack],
  row: z.object({
    outletId: OutletId,
    ticketId: RecordId,
    unit: Unit,
    raised: z.object({ callNumber: KitchenCallNumber, item: RecordId, why: NotComing, at: Instant, on: StationId }).nullable(),
    closed: z.object({ outcome: z.enum(ALERT_OUTCOMES), note: PriorityNote.nullable(), by: StaffId, at: Instant }).nullable(),
  }),
  query: z.object({ outletId: OutletId.optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  keyOf: (event) => (event.kind === 'bump taken back' && !event.payload.wasNotComing ? null : alertKey(event.outletId, event.payload.ticketId, event.payload.unit)),
  apply: (row, event) => {
    const base = row ?? { outletId: event.outletId, ticketId: event.payload.ticketId, unit: event.payload.unit, raised: null, closed: null };
    if (event.kind === 'kds item not coming') return { ...base, raised: { callNumber: event.payload.callNumber, item: event.payload.item, why: event.payload.why, at: event.eventTime, on: event.stationId } };
    // A cook who takes back a Can't make it mark withdraws the alert (a bump taken back that was no mark changes nothing).
    if (event.kind === 'bump taken back') return { ...base, raised: null };
    return { ...base, closed: { outcome: event.payload.outcome, note: event.payload.note, by: staffOf(event.actor), at: event.eventTime } };
  },
});
