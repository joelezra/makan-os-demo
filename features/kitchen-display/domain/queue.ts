import { addSeconds, isBefore, type Instant, type RecordId } from '@makan/contracts';
import type { z } from 'zod';
import type { DepartmentKey as DepartmentKeySchema, KitchenBowl, KitchenDrink, KitchenSnack, Unit as UnitSchema } from './commands.ts';
import type { QueuedUnit } from './events.ts';
import type { DINING } from './values.ts';

type Department = z.output<typeof DepartmentKeySchema>;

/**
 * The kitchen queue's rule (kds.md K24-K27, design 2026-11-18 section 11),
 * pure: no clock, no store. The projections and the receive decision use it,
 * so the board, the agent's view and the ticket's snapshot agree.
 */
type Dining = (typeof DINING)[number];
type Unit = z.output<typeof QueuedUnit>;

/** What the queue reads of the outlet's kitchen: the target per order type, the departments (each with its own target per order type, null for the outlet's), and the items that name their department. */
export interface QueueSetup {
  readonly targets: Readonly<Record<Dining, number>>;
  readonly departments: readonly {
    readonly department: Department;
    readonly cooks: number;
    readonly cookSeconds: number;
    readonly takesUnnamed: boolean;
    readonly dineInTargetMinutes: number | null;
    readonly takeawayTargetMinutes: number | null;
  }[];
  readonly items: ReadonlyMap<string, { readonly department: Department; readonly cookSeconds: number | null }>;
}

/** An open order as the queue holds it: its deadline, when it started and when a manager prioritised it (null when not), and its open units. */
export interface QueueOrder {
  readonly ticketId: RecordId;
  readonly placedAt: Instant;
  readonly deadline: Instant;
  readonly started: Instant | null;
  readonly prioritised: Instant | null;
  units: Unit[];
}

type Bowl = z.output<typeof KitchenBowl>;
type Line = z.output<typeof KitchenDrink> | z.output<typeof KitchenSnack>;
type Lines = { readonly bowls: readonly Bowl[]; readonly snacks: readonly Line[]; readonly drinks: readonly Line[] };

/** What a unit of an order makes: its item and how many (a bowl is one, by its soup or base). */
export function lineOf(order: Lines, unit: z.output<typeof UnitSchema>): { readonly item: RecordId; readonly count: number } | undefined {
  switch (unit.part) {
    case 'bowl': {
      const bowl = order.bowls.find((b) => b.position === unit.position);
      return bowl === undefined ? undefined : { item: bowl.soup, count: 1 };
    }
    case 'snack':
      return order.snacks.find((s) => s.position === unit.position);
    case 'drink':
      return order.drinks.find((d) => d.position === unit.position);
  }
}

/**
 * An order's snacks, however the kitchen took it (K36, shape addendum 18):
 * its snack lines, and for an order taken before snacks its bowls' add-ons,
 * which were the same order lines put on a bowl. The one reader of `addOns`
 * for counting, so a count of snacks over history is right.
 */
export function snacksOf<Item extends string>(order: { readonly bowls: readonly { readonly addOns: readonly { readonly item: Item; readonly count: number }[] }[]; readonly snacks: readonly { readonly item: Item; readonly count: number }[] }): { readonly item: Item; readonly count: number }[] {
  return [...order.bowls.flatMap((bowl) => bowl.addOns), ...order.snacks.map(({ item, count }) => ({ item, count }))];
}

/**
 * K24, K25, K36: each bowl (by its soup or base), each snack line and each drink line in the
 * department that makes it, else the one that takes unnamed items, with its
 * own cook time or its department's. The deadline is the placed time plus
 * the longest target among the order's departments (a department's own for
 * the order type, else the outlet's); an online order's is its due time
 * when it has one. Each unit starts by the deadline less its cook time, so
 * an order's items finish together.
 */
export function placeOrder(
  order: Lines & { readonly dining: Dining; readonly placedAt: Instant; readonly online?: { readonly dueAt: Instant | null } | undefined },
  setup: QueueSetup,
): { readonly deadline: Instant; readonly units: Unit[] } {
  const unnamed = setup.departments.find((department) => department.takesUnnamed);
  if (unnamed === undefined) throw new Error('kitchen-display: no department takes unnamed items');
  const place = (part: z.output<typeof UnitSchema>['part'], position: number, item: RecordId) => {
    const named = setup.items.get(item);
    const department = setup.departments.find((d) => d.department === named?.department) ?? unnamed;
    return { part, position, department, cookSeconds: named?.cookSeconds ?? department.cookSeconds };
  };
  const placed = [...order.bowls.map((bowl) => place('bowl', bowl.position, bowl.soup)), ...order.snacks.map((snack) => place('snack', snack.position, snack.item)), ...order.drinks.map((drink) => place('drink', drink.position, drink.item))];
  const own = (department: QueueSetup['departments'][number]) => (order.dining === 'dine in' ? department.dineInTargetMinutes : department.takeawayTargetMinutes) ?? setup.targets[order.dining];
  const minutes = placed.length === 0 ? setup.targets[order.dining] : Math.max(...placed.map((p) => own(p.department)));
  const deadline = order.online?.dueAt ?? addSeconds(order.placedAt, minutes * 60);
  const units = placed.map((p): Unit => ({ unit: { part: p.part, position: p.position }, department: p.department.department, cookSeconds: p.cookSeconds, startBy: addSeconds(deadline, -p.cookSeconds) }));
  return { deadline, units };
}

/** An order's start-by: the earliest start-by of what is left of it. */
export function startByOf(order: Pick<QueueOrder, 'deadline' | 'units'>): Instant {
  return order.units.reduce<Instant>((earliest, unit) => (isBefore(unit.startBy, earliest) ? unit.startBy : earliest), order.deadline);
}

const compareInstants = (a: Instant, b: Instant): number => (isBefore(a, b) ? -1 : isBefore(b, a) ? 1 : 0);

/** What the queue orders by: when it started, when a manager prioritised it, its start-by and its placed time. */
interface Place {
  readonly started: Instant | null;
  readonly prioritised: Instant | null;
  readonly startBy: Instant;
  readonly placedAt: Instant;
}

/**
 * K26, K27: started first, by when they started, never moved; then
 * prioritised, by when the manager set it; then by start-by, ties by placed
 * time. A late order keeps its deadline, so it only rises.
 */
function compareQueued(a: Place, b: Place): number {
  const band = (place: Place) => (place.started !== null ? 0 : place.prioritised !== null ? 1 : 2);
  const byBand = band(a) - band(b);
  if (byBand !== 0) return byBand;
  if (a.started !== null && b.started !== null) return compareInstants(a.started, b.started) || compareInstants(a.placedAt, b.placedAt) || compareInstants(a.startBy, b.startBy);
  if (a.prioritised !== null && b.prioritised !== null) return compareInstants(a.prioritised, b.prioritised) || compareInstants(a.placedAt, b.placedAt) || compareInstants(a.startBy, b.startBy);
  return compareInstants(a.startBy, b.startBy) || compareInstants(a.placedAt, b.placedAt);
}

/** The orders in queue order, each by its own start-by (the earliest of what is left of it). */
export function sortQueue<O extends QueueOrder>(orders: readonly O[]): O[] {
  return [...orders].sort((a, b) => compareQueued({ ...a, startBy: startByOf(a) }, { ...b, startBy: startByOf(b) }));
}

/** A department's units in queue order, each by its own start-by, so a later order's item due sooner goes first. */
export function sortUnits<P extends { readonly order: QueueOrder; readonly unit: Unit }>(places: readonly P[]): P[] {
  return [...places].sort((a, b) => compareQueued({ ...a.order, startBy: a.unit.startBy }, { ...b.order, startBy: b.unit.startBy }));
}
