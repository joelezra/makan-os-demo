import { addSeconds, isBefore, minutesBetween, type Instant, type RecordId, type StaffId } from '@makan/contracts';
import type { z } from 'zod';
import type { DepartmentKey as DepartmentKeySchema, KitchenOrder, KitchenSettings, Unit } from './commands.ts';
import type { QueuedUnit, TicketPriority } from './events.ts';
import { lineOf, sortQueue, sortUnits, startByOf, type QueueOrder } from './queue.ts';
import { DEFAULT_KITCHEN_DEPARTMENTS, DINING, FORECAST_MINUTES, type PRESSURE_LEVELS } from './values.ts';

type Department = z.output<typeof DepartmentKeySchema>;

/**
 * The kitchen queue's fold (kitchen-queue, design section 11): the open
 * orders as the KDS took them, re-sorted and re-forecast as of each event it
 * folds, never on the clock. Pure, so a rebuild gives the rows the live
 * writes gave.
 */
type Order = z.output<typeof KitchenOrder>;
type UnitOf = z.output<typeof Unit>;
type Priority = z.output<typeof TicketPriority>;

/** An open unit as the queue keeps it: its place and timing, what it makes, and since when it is Cook now. */
export interface OpenUnit extends z.output<typeof QueuedUnit> {
  readonly item: RecordId;
  readonly count: number;
  addOns: { readonly item: RecordId; readonly count: number }[];
  readonly cookNowSince: Instant | null;
}

/** An open order as the queue keeps it. */
interface OpenOrder extends QueueOrder {
  readonly callNumber: Order['callNumber'];
  readonly dining: Order['dining'];
  readonly online: boolean;
  units: OpenUnit[];
}

/** What the pressure signal reads of the outlet's settings (K28). */
type PressureRule = Pick<z.output<typeof KitchenSettings>, 'pressurePercent' | 'easedPercent' | 'criticalPercent' | 'criticalEasedPercent' | 'pressureHoldMinutes' | 'lateGraceMinutes' | 'pressureMinOpenOrders'>;

/** The pressure level the KDS last recorded, since when. */
interface PressureState {
  readonly level: (typeof PRESSURE_LEVELS)[number];
  readonly since: Instant;
}

export interface QueueState {
  readonly asOf: Instant;
  readonly rule: PressureRule;
  readonly pressure: PressureState | null;
  open: OpenOrder[];
  cooks: { readonly department: Department; readonly cooks: number }[];
  held: (Priority & { readonly ticketId: RecordId })[];
  received: Instant[];
  bumps: Instant[];
}

const WINDOW_SECONDS = FORECAST_MINUTES * 60;
const secondsBetween = (from: Instant, to: Instant) => Math.round(minutesBetween(from, to) * 60);
const later = (a: Instant, b: Instant) => (isBefore(a, b) ? b : a);
export const unitKey = (unit: UnitOf) => `${unit.part} ${String(unit.position)}`;

/** The units of an order the KDS just received, with what each makes. */
export function openUnitsOf(order: Order, units: readonly z.output<typeof QueuedUnit>[]): OpenUnit[] {
  return units.map((queued) => {
    const line = lineOf(order, queued.unit);
    // Only an order taken before snacks (K36) has add-ons on a bowl.
    const addOns = queued.unit.part === 'bowl' ? (order.bowls.find((b) => b.position === queued.unit.position)?.addOns ?? []) : [];
    return { ...queued, item: line?.item ?? order.orderId, count: line?.count ?? 1, addOns, cookNowSince: null };
  });
}

/** The cooks of a department: as the KDS took its setup, else the default kitchen's, else one. */
function cooksOf(state: Pick<QueueState, 'cooks'>, department: Department): number {
  return state.cooks.find((d) => d.department === department)?.cooks ?? DEFAULT_KITCHEN_DEPARTMENTS.find((d) => d.department === department)?.cooks ?? 1;
}

/**
 * The view of the queue as of `state.asOf`: orders in queue order with their
 * forecast, each department's queue with its Cook now items, all-day counts
 * and load, and the kitchen's miss share and in and out rates. Cook now is
 * recomputed here, keeping `cookNowSince` for a unit that already was.
 */
export function viewQueue(state: QueueState) {
  const sorted = sortQueue(state.open);
  const departments = [...new Set([...state.cooks.map((d) => d.department), ...sorted.flatMap((order) => order.units.map((unit) => unit.department))])];
  const finishes = new Map<RecordId, Instant>();
  const nextOpen = new Map<RecordId, OpenOrder>(sorted.map((order) => [order.ticketId, order]));

  const departmentViews = departments.map((department) => {
    const cooks = cooksOf(state, department);
    const places = sortUnits(sorted.flatMap((order) => order.units.filter((unit) => unit.department === department).map((unit) => ({ order, unit }))));
    const lanes = Array.from({ length: cooks }, () => state.asOf);
    const queue = places.map(({ order, unit }, i) => {
      const cookNow = i < cooks;
      const since = cookNow ? (unit.cookNowSince ?? state.asOf) : null;
      // The lane free first takes the next item: forecast, not a promise.
      const lane = lanes.reduce((best, free, j) => (isBefore(free, lanes[best] ?? free) ? j : best), 0);
      const finish = addSeconds(later(lanes[lane] ?? state.asOf, state.asOf), unit.cookSeconds);
      lanes[lane] = finish;
      const known = finishes.get(order.ticketId);
      finishes.set(order.ticketId, known === undefined || isBefore(known, finish) ? finish : known);
      const kept = nextOpen.get(order.ticketId);
      if (kept !== undefined) nextOpen.set(order.ticketId, { ...kept, units: kept.units.map((u) => (unitKey(u.unit) === unitKey(unit.unit) ? { ...u, cookNowSince: since } : u)) });
      return { ticketId: order.ticketId, callNumber: order.callNumber, unit: unit.unit, item: unit.item, startBy: unit.startBy, cookSeconds: unit.cookSeconds, cookNow, cookNowSince: since };
    });
    const counts = new Map<string, { item: RecordId; role: UnitOf['part'] | 'add-on'; count: number }>();
    const add = (item: RecordId, role: UnitOf['part'] | 'add-on', count: number) => {
      const key = `${role} ${item}`;
      counts.set(key, { item, role, count: (counts.get(key)?.count ?? 0) + count });
    };
    for (const { unit } of places) {
      add(unit.item, unit.unit.part, unit.count);
      for (const addOn of unit.addOns) add(addOn.item, 'add-on', addOn.count);
    }
    const waitingCookSeconds = places.reduce((sum, { unit }) => sum + unit.cookSeconds, 0);
    return { department, cooks, queue, allDay: [...counts.values()], waitingCookSeconds, load: waitingCookSeconds / (cooks * WINDOW_SECONDS) };
  });

  const orders = sorted.map((order, i) => {
    const predictedReadyAt = finishes.get(order.ticketId) ?? state.asOf;
    const slackSeconds = secondsBetween(predictedReadyAt, order.deadline);
    // K28: late only past the grace, so a minute's slip is no miss.
    return { ticketId: order.ticketId, position: i + 1, callNumber: order.callNumber, dining: order.dining, online: order.online, placedAt: order.placedAt, deadline: order.deadline, startBy: startByOf(order), started: order.started !== null, prioritised: order.prioritised !== null, predictedReadyAt, slackSeconds, predictedMiss: slackSeconds < -state.rule.lateGraceMinutes * 60 };
  });
  const waitingCookSeconds = departmentViews.reduce((sum, d) => sum + d.waitingCookSeconds, 0);
  const allCooks = departmentViews.reduce((sum, d) => sum + d.cooks, 0);
  const recent = (times: readonly Instant[]) => times.filter((t) => secondsBetween(t, state.asOf) <= WINDOW_SECONDS).length / FORECAST_MINUTES;
  return {
    open: sorted.map((order) => nextOpen.get(order.ticketId) ?? order),
    orders,
    departments: departmentViews,
    waitingCookSeconds,
    load: allCooks === 0 ? 0 : waitingCookSeconds / (allCooks * WINDOW_SECONDS),
    openByDining: DINING.map((dining) => ({ dining, count: sorted.filter((order) => order.dining === dining).length })),
    missPercent: orders.length === 0 ? 0 : Math.round((orders.filter((o) => o.predictedMiss).length / orders.length) * 100),
    ordersPerMinute: recent(state.received),
    bumpsPerMinute: recent(state.bumps),
  };
}

/** Keep only the times inside the forecast window as of `asOf`: the rates never need older ones. */
export const withinWindow = (times: readonly Instant[], asOf: Instant): Instant[] => times.filter((t) => secondsBetween(t, asOf) <= WINDOW_SECONDS);

/** An order leaves the queue's open list, or a unit leaves its order. */
export function withoutUnit(open: readonly OpenOrder[], ticketId: RecordId, unit: UnitOf): OpenOrder[] {
  return open.map((order) => (order.ticketId !== ticketId ? order : { ...order, units: order.units.filter((u) => unitKey(u.unit) !== unitKey(unit)) }));
}

/** The manager behind a command-center setting: only staff set one (the command's actor kinds). */
export function staffOf(actor: { readonly kind: string; readonly staffId?: z.output<typeof StaffId> }): z.output<typeof StaffId> {
  if (actor.staffId === undefined) throw new Error('kitchen-display: a view is set by a manager');
  return actor.staffId;
}
