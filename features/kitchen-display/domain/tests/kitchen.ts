import { Instant, OutletId, StationId, addSeconds, rebuild, rowKeyOf, type FoldAt, type StationContext } from '@makan/contracts';
import { fixtureStream, given, type FixtureEvent } from '@makan/contracts/testing';
import { feature, kitchenQueue } from '../index.ts';
import { DEFAULT_KITCHEN_SETTINGS } from '../values.ts';

/** One KDS (kds-1) of one outlet on 18 Nov, fed by kiosk u1: what the queue and pressure tests fold and decide on. */
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const outletId = OutletId.parse('0192a1b2-0000-7000-8000-0000000de301');
export const outlet = { outletId, businessDay: { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } };
const MANAGER = '0192a1b2-0000-7000-8000-0000000ca5e2';
export const SOUP = '0192a1b2-0000-7000-8000-00000000b041';
export const STIR_FRY = '0192a1b2-0000-7000-8000-00000000b042';
export const TEA = '0192a1b2-0000-7000-8000-00000000b043';
const kds: FoldAt = { station: StationId.parse('kds-1'), kind: 'kds' };
export const kdsContext = { stationId: StationId.parse('kds-1'), kind: 'kds', outletId, businessDay: outlet.businessDay } as unknown as StationContext;
const device = { kind: 'device', stationId: 'kds-1' } as const;

export const at = (hms: string): string => Instant.parse(`2026-11-18T${hms}+08:00`);
export const ticket = (n: number): string => `0192a1b2-0000-7000-8000-00000000a${String(n).padStart(3, '0')}`;
const prioritisation = (n: number): string => `0192a1b2-0000-7000-8000-00000000d${String(n).padStart(3, '0')}`;

const PRESSURE_RULE = {
  pressurePercent: DEFAULT_KITCHEN_SETTINGS.pressurePercent,
  easedPercent: DEFAULT_KITCHEN_SETTINGS.easedPercent,
  criticalPercent: DEFAULT_KITCHEN_SETTINGS.criticalPercent,
  criticalEasedPercent: DEFAULT_KITCHEN_SETTINGS.criticalEasedPercent,
  pressureHoldMinutes: DEFAULT_KITCHEN_SETTINGS.pressureHoldMinutes,
  lateGraceMinutes: DEFAULT_KITCHEN_SETTINGS.lateGraceMinutes,
  pressureMinOpenOrders: DEFAULT_KITCHEN_SETTINGS.pressureMinOpenOrders,
};
export type Rule = { readonly [K in keyof typeof PRESSURE_RULE]: number };

/** A paid order as the kiosk sends it: bowls of the given soups, then drinks of the given items. */
export function kitchenOrder(n: number, dining: 'dine in' | 'takeaway', placedAt: string, soups: readonly string[], drinks: readonly string[] = []) {
  return {
    orderId: ticket(n),
    callNumber: n,
    dining,
    placedAt,
    receiptNumber: n,
    bowls: soups.map((soup, i) => ({ position: i + 1, clip: n, grams: 400, soup, spice: null, addOns: [] as { item: string; count: number }[], remarks: [] })),
    snacks: [] as { position: number; item: string; count: number }[],
    drinks: drinks.map((item, i) => ({ position: i + 1, item, count: 1 })),
  };
}
export type KitchenOrderFixture = ReturnType<typeof kitchenOrder>;

export const sent = (order: KitchenOrderFixture): FixtureEvent => ({ kind: 'order sent to kitchen', payload: { ...order, paperDueAt: order.placedAt }, at: order.placedAt, outlet, station: 'u1' });
export const onKds = (kind: string, payload: object, when: string): FixtureEvent => ({ kind, payload, at: when, outlet, station: 'kds-1' });
export const setupTaken = (departments: readonly { department: string; cooks: number }[], rule: Rule = PRESSURE_RULE, when = at('11:00:00')): FixtureEvent => onKds('kitchen setup taken', { departments, rule }, when);
export const started = (n: number, when: string): FixtureEvent => onKds('kds ticket started', { ticketId: ticket(n) }, when);
export const prioritised = (n: number, orderedAt: string, when = orderedAt): FixtureEvent =>
  onKds('kds ticket prioritised', { order: prioritisation(n), ticketId: ticket(n), manager: MANAGER, reason: { reason: 'rider waiting', note: null }, orderedAt, held: false }, when);
const unprioritised = (n: number, orderedAt: string, when = orderedAt): FixtureEvent => onKds('kds ticket unprioritised', { order: prioritisation(n + 500), ticketId: ticket(n), manager: MANAGER, orderedAt, held: false }, when);
export const lineBumped = (n: number, unit: { part: 'bowl' | 'snack' | 'drink'; position: number }, department: string, when: string): FixtureEvent =>
  onKds('line bumped', { ticketId: ticket(n), unit, department, cookNowSince: null, bumpedOn: 'kds-1', bumpedAt: when, notComing: null }, when);
export const ready = (n: number, when: string): FixtureEvent => onKds('kds ticket ready', { ticketId: ticket(n), readyAt: when, first: true, alreadyServed: false, readyOn: 'kds-1' }, when);

/** A received ticket as a fold input, with its deadline and units given directly (the generated streams). */
export const receivedAs = (order: KitchenOrderFixture, deadline: string, units: readonly object[], when: string): FixtureEvent =>
  onKds('kds ticket received', { ticketId: order.orderId, kiosk: 'u1', order, receivedAt: when, restored: false, deadline, units, priority: null }, when);

/** The KDS takes an order the kiosk sent: the receive decision, as the runtime issues it, against the outlet's kitchen in `before`. */
export function receive(before: readonly FixtureEvent[], order: KitchenOrderFixture, when = order.placedAt) {
  const { decision } = given(feature, groupId)
    .events([...before, sent(order)])
    .when({ kind: 'receive kds ticket', body: { orderId: order.orderId, kiosk: 'u1' } }, { actor: device, at: when, stationContext: kdsContext });
  if (decision.outcome !== 'accepted') throw new Error(`receive refused: ${decision.refusal}`);
  const [event] = decision.events;
  if (event?.kind !== 'kds ticket received') throw new Error('receive emitted no ticket');
  return event.payload as { readonly deadline: string; readonly units: readonly { unit: { part: string; position: number }; department: string; cookSeconds: number; startBy: string }[] };
}

/** The same, as the event the KDS stores. */
export function received(before: readonly FixtureEvent[], order: KitchenOrderFixture, when = order.placedAt): FixtureEvent {
  const { deadline, units } = receive(before, order, when);
  return receivedAs(order, deadline, units, when);
}

/** A station command decided at kds-1 at `when` on the stream `before`. */
export const decideAtKds = (before: readonly FixtureEvent[], kind: string, body: unknown, when: string) => given(feature, groupId).events(before).when({ kind, body }, { actor: device, at: when, stationContext: kdsContext }).decision;

export const queueOf = (events: readonly FixtureEvent[]) => {
  const row = rebuild(kitchenQueue, fixtureStream(feature, groupId, events), kds).get('kds-1');
  if (row === undefined) throw new Error('kds-1 holds no queue');
  return row;
};
export type QueueRow = ReturnType<typeof queueOf>;

/** kds-1's kitchen-queue row folded one event at a time, as the station store folds it on each append. */
export function queueFold() {
  let row: QueueRow | undefined;
  return (event: FixtureEvent): QueueRow => {
    const [stored] = fixtureStream(feature, groupId, [event]);
    if (stored !== undefined && rowKeyOf(kitchenQueue, stored, kds) !== null) row = kitchenQueue.apply(row, stored as Parameters<typeof kitchenQueue.apply>[1], kds);
    if (row === undefined) throw new Error('kds-1 holds no queue');
    return row;
  };
}

/** A small seeded generator (mulberry32), so a failing run names the seed that replays it. */
export function random(seed: number) {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (below: number): number => Math.floor(next() * below);
  const between = (low: number, high: number): number => low + int(high - low + 1);
  return { next, int, between, pick: <T>(from: readonly T[]): T => from[int(from.length)] as T };
}
export type Random = ReturnType<typeof random>;

export const DEPARTMENTS = ['soup', 'stir-fry', 'drinks'] as const;
const OPENING = at('12:00:00');
export const secondsIn = (seconds: number): string => addSeconds(OPENING as Instant, seconds);
export const ms = (instant: string): number => Date.parse(instant);

/** An open order as the generator tracks it, from the events it made: the model the queue's rules are checked against. */
export interface Tracked {
  readonly n: number;
  readonly placedAt: string;
  readonly deadline: string;
  units: { readonly unit: { readonly part: 'bowl' | 'drink'; readonly position: number }; readonly department: string; readonly startBy: string }[];
  started: string | null;
  prioritised: string | null;
}

/**
 * One random step of a kitchen's life at `now`: a paid order arrives (with
 * up to three bowls and two drinks in random departments and cook times, and
 * a deadline 3 to 15 minutes after it was placed), a cook starts an order or
 * bumps one of its items (the last bump makes it ready), or a manager
 * prioritises an order or takes the priority off. Placed and ordered times
 * fall on a 30-second grid so ties happen.
 */
export function step(rnd: Random, open: Map<number, Tracked>, nextTicket: () => number, now: number): FixtureEvent {
  const when = secondsIn(now);
  const grid = (seconds: number) => secondsIn(Math.floor(seconds / 30) * 30);
  const orders = [...open.values()];
  const roll = orders.length === 0 ? 0 : rnd.int(10);
  if (roll < 4) {
    const n = nextTicket();
    const placedAt = grid(Math.max(0, now - rnd.int(120)));
    const deadline = addSeconds(placedAt as Instant, rnd.between(3, 15) * 60);
    const drinks = rnd.int(3);
    const bowls = Math.max(rnd.int(4), drinks === 0 ? 1 : 0);
    const parts = [...Array.from({ length: bowls }, (_, i) => ({ part: 'bowl' as const, position: i + 1 })), ...Array.from({ length: drinks }, (_, i) => ({ part: 'drink' as const, position: i + 1 }))];
    const units = parts.map((unit) => {
      const cookSeconds = rnd.between(1, 8) * 60;
      return { unit, department: rnd.pick(DEPARTMENTS), cookSeconds, startBy: addSeconds(deadline, -cookSeconds) };
    });
    const order = kitchenOrder(n, rnd.pick(['dine in', 'takeaway'] as const), placedAt, parts.filter((p) => p.part === 'bowl').map(() => SOUP), parts.filter((p) => p.part === 'drink').map(() => TEA));
    open.set(n, { n, placedAt, deadline, units: units.map(({ unit, department, startBy }) => ({ unit, department, startBy })), started: null, prioritised: null });
    return receivedAs(order, deadline, units, when);
  }
  const target = rnd.pick(orders);
  if (roll < 5 && target.started === null) {
    target.started = when;
    return started(target.n, when);
  }
  if (roll < 6) {
    const orderedAt = grid(now);
    if (target.prioritised !== null && rnd.int(2) === 0) {
      target.prioritised = null;
      return unprioritised(target.n, orderedAt, when);
    }
    target.prioritised = orderedAt;
    return prioritised(target.n, orderedAt, when);
  }
  const unit = rnd.pick(target.units);
  target.units = target.units.filter((u) => u !== unit);
  if (target.units.length === 0) {
    open.delete(target.n);
    return ready(target.n, when);
  }
  return lineBumped(target.n, unit.unit, unit.department, when);
}
