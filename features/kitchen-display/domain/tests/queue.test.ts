import { beforeAll, describe, expect, it } from 'vitest';
import type { FixtureEvent } from '@makan/contracts/testing';
import { DEFAULT_KITCHEN_SETTINGS } from '../values.ts';
import { DEPARTMENTS, SOUP, STIR_FRY, TEA, at, kitchenOrder, ms, outlet, prioritised, queueFold, queueOf, random, receive, received, setupTaken, started, step, ticket, type QueueRow, type Tracked } from './kitchen.ts';

/** Kampong Mala's kitchen (Joel 18 Nov): Soup x2 (a bowl 4 min, takes unnamed items), Stir-fry x2 (5 min), Drinks x1 (1 min); dine in 8 min, takeaway 5 min. */
const department = (key: string, name: string, cooks: number, cookSeconds: number, takesUnnamed: boolean, own: { dineIn?: number; takeaway?: number } = {}): FixtureEvent => ({
  kind: 'kitchen department set',
  payload: { department: key, name, cooks, cookSeconds, takesUnnamed, dineInTargetMinutes: own.dineIn ?? null, takeawayTargetMinutes: own.takeaway ?? null },
  outlet,
});
const settings: FixtureEvent = { kind: 'kitchen settings set', payload: { settings: { ...DEFAULT_KITCHEN_SETTINGS, dineInTargetMinutes: 8, takeawayTargetMinutes: 5 }, was: DEFAULT_KITCHEN_SETTINGS }, outlet };
const cooking = (itemId: string, key: string): FixtureEvent => ({ kind: 'item cooking set', payload: { itemId, department: key, cookSeconds: null }, outlet });
const km = [settings, department('soup', 'Soup', 2, 240, true), department('stir-fry', 'Stir-fry', 2, 300, false), department('drinks', 'Drinks', 1, 60, false), cooking(STIR_FRY, 'stir-fry'), cooking(TEA, 'drinks')];

const a = kitchenOrder(21, 'dine in', at('12:00:00'), [SOUP], [TEA]);
const b = kitchenOrder(22, 'takeaway', at('12:00:30'), [STIR_FRY], [TEA]);
const c = kitchenOrder(23, 'takeaway', at('12:01:00'), [SOUP]);
const d = kitchenOrder(24, 'takeaway', at('12:02:30'), [SOUP]);
const e = kitchenOrder(25, 'takeaway', at('12:01:30'), [], [TEA]);
const positions = (row: QueueRow) => row.orders.map((order) => order.ticketId);

describe('a ticket the KDS receives (kds.md K24, K25)', () => {
  it('is due at its placed time plus the target for its order type', () => {
    expect(receive(km, a).deadline).toBe('2026-11-18T12:08:00.000+08:00');
    expect(receive(km, b).deadline).toBe('2026-11-18T12:05:30.000+08:00');
  });

  it("takes the longest target among its departments, so a stir-fry takeaway gets the stir-fry's own target and its tea still finishes with it", () => {
    const slowStirFry = [...km, department('stir-fry', 'Stir-fry', 2, 300, false, { takeaway: 9 })];
    const slow = receive(slowStirFry, kitchenOrder(22, 'takeaway', at('12:00:00'), [STIR_FRY], [TEA]));
    expect(slow.deadline).toBe('2026-11-18T12:09:00.000+08:00');
    expect(slow.units.map((unit) => unit.startBy)).toEqual(['2026-11-18T12:04:00.000+08:00', '2026-11-18T12:08:00.000+08:00']);
    // A soup-only takeaway keeps the outlet's target; a dine in stir-fry too, since the department sets only takeaway.
    expect(receive(slowStirFry, kitchenOrder(23, 'takeaway', at('12:00:00'), [SOUP])).deadline).toBe('2026-11-18T12:05:00.000+08:00');
    expect(receive(slowStirFry, kitchenOrder(24, 'dine in', at('12:00:00'), [STIR_FRY])).deadline).toBe('2026-11-18T12:08:00.000+08:00');
  });

  it("keeps a department's shorter target only when the whole order is in it: a drinks-only order can be quick, a soup with its tea keeps the soup's", () => {
    const quickDrinks = [...km, department('drinks', 'Drinks', 1, 60, false, { dineIn: 2 })];
    expect(receive(quickDrinks, kitchenOrder(25, 'dine in', at('12:00:00'), [], [TEA])).deadline).toBe('2026-11-18T12:02:00.000+08:00');
    expect(receive(quickDrinks, kitchenOrder(26, 'dine in', at('12:00:00'), [SOUP], [TEA])).deadline).toBe('2026-11-18T12:08:00.000+08:00');
  });

  it('starts each item by the deadline less its own cook time, in the department that makes it; an unnamed item goes to the one that takes them', () => {
    expect(receive(km, a).units).toEqual([
      { unit: { part: 'bowl', position: 1 }, department: 'soup', cookSeconds: 240, startBy: '2026-11-18T12:04:00.000+08:00' },
      { unit: { part: 'drink', position: 1 }, department: 'drinks', cookSeconds: 60, startBy: '2026-11-18T12:07:00.000+08:00' },
    ]);
  });
});

describe('the kitchen queue (kds.md K26, K27)', () => {
  const arrived = (...orders: ReturnType<typeof kitchenOrder>[]) => orders.map((order) => received(km, order));

  it('orders by start-by, so a takeaway placed later goes before an earlier dine in; a started order goes first and never moves', () => {
    expect(positions(queueOf(arrived(a, b, c)))).toEqual([ticket(22), ticket(23), ticket(21)]);
    expect(positions(queueOf([...arrived(a, b, c), started(21, at('12:02:00')), ...arrived(d)]))).toEqual([ticket(21), ticket(22), ticket(23), ticket(24)]);
  });

  it('puts a prioritised order first behind orders already started, by when the manager set it', () => {
    expect(positions(queueOf([...arrived(a, b, c), prioritised(23, at('12:01:30'))]))).toEqual([ticket(23), ticket(22), ticket(21)]);
    expect(positions(queueOf([...arrived(a, b, c), started(21, at('12:01:00')), prioritised(23, at('12:01:30'))]))).toEqual([ticket(21), ticket(23), ticket(22)]);
  });

  it("queues each department's own items by start-by, so a later takeaway's tea due sooner goes before a dine in's tea", () => {
    const row = queueOf([setupTaken([{ department: 'drinks', cooks: 1 }]), ...arrived(a, e)]);
    expect(positions(row)).toEqual([ticket(21), ticket(25)]);
    const teas = row.departments.find((dept) => dept.department === 'drinks')?.queue;
    expect(teas?.map((place) => [place.ticketId, place.startBy, place.cookNow])).toEqual([
      [ticket(25), '2026-11-18T12:05:30.000+08:00', true],
      [ticket(21), '2026-11-18T12:07:00.000+08:00', false],
    ]);
  });
});

/**
 * The queue's rules over random kitchens: orders arrive, start, get
 * prioritised and unprioritised and have their items bumped, one event at a
 * time, each a second to 90 seconds after the last. After every event the
 * kitchen-queue row is checked against what the events said.
 */
const RUNS = 150;
const STEPS = 60;

type Band = 'started' | 'prioritised' | 'by start-by';
const bandOf = (order: Tracked): Band => (order.started !== null ? 'started' : order.prioritised !== null ? 'prioritised' : 'by start-by');
const BAND_RANK: Record<Band, number> = { started: 0, prioritised: 1, 'by start-by': 2 };
const earliest = (order: Tracked) => order.units.reduce((first, unit) => Math.min(first, ms(unit.startBy)), ms(order.deadline));

/** Why `x` (starting by `sx`) may not come right before `y` (by `sy`) in a queue, or null when it may: the rule as K26 and K27 state it. */
function outOfOrder(x: Tracked, sx: number, y: Tracked, sy: number): string | null {
  const [bx, by] = [bandOf(x), bandOf(y)];
  if (bx !== by) return BAND_RANK[bx] < BAND_RANK[by] ? null : `${by} order ${String(y.n)} behind ${bx} order ${String(x.n)}`;
  if (bx === 'started') return ms(x.started ?? '') <= ms(y.started ?? '') ? null : `started ${String(y.n)} behind ${String(x.n)}, which started later`;
  const [kx, ky] = bx === 'prioritised' ? [ms(x.prioritised ?? ''), ms(y.prioritised ?? '')] : [sx, sy];
  if (kx !== ky) return kx < ky ? null : `${bx} ${String(y.n)} behind ${String(x.n)}, which is due later`;
  return ms(x.placedAt) <= ms(y.placedAt) ? null : `${bx} tie: ${String(y.n)} behind ${String(x.n)}, which was placed later`;
}

interface After {
  readonly row: QueueRow;
  readonly open: ReadonlyMap<string, Tracked>;
}
interface Run {
  readonly seed: number;
  readonly events: readonly FixtureEvent[];
  readonly after: readonly After[];
  readonly cooks: ReadonlyMap<string, number>;
}

function generate(seed: number): Run {
  const rnd = random(seed);
  const cooks = new Map(DEPARTMENTS.map((key) => [key, rnd.between(1, 3)]));
  const events: FixtureEvent[] = [setupTaken([...cooks].map(([key, n]) => ({ department: key, cooks: n })))];
  const fold = queueFold();
  fold(events[0] as FixtureEvent);
  const open = new Map<number, Tracked>();
  let next = 0;
  let now = 0;
  const after: After[] = [];
  for (let i = 0; i < STEPS; i += 1) {
    now += rnd.between(1, 90);
    const event = step(rnd, open, () => (next += 1), now);
    events.push(event);
    const row = fold(event);
    after.push({ row, open: new Map([...open.values()].map((order) => [ticket(order.n), { ...order, units: [...order.units] }])) });
  }
  return { seed, events, after, cooks };
}

let generated: readonly Run[] | undefined;
const runs = (): readonly Run[] => (generated ??= Array.from({ length: RUNS }, (_, i) => generate(i + 1)));

/** Every step of every run; a failure names the seed, the step and the events around it, so the run replays. */
function everyStep(check: (now: After, before: After | undefined, run: Run) => string | null) {
  for (const run of runs()) {
    run.after.forEach((now, index) => {
      const broken = check(now, run.after[index - 1], run);
      if (broken !== null) throw new Error(`seed ${String(run.seed)}, step ${String(index + 1)}: ${broken}\n  events: ${run.events.slice(Math.max(1, index - 2), index + 2).map((event) => event.kind).join(' | ')}`);
    });
  }
}

const trackedOf = (now: After, ticketId: string): Tracked => {
  const found = now.open.get(ticketId);
  if (found === undefined) throw new Error(`the queue holds ${ticketId}, which the events closed`);
  return found;
};

describe('the kitchen queue over random kitchens (model check)', () => {
  // Generating the seeded kitchens is the slow part: build them once, outside any one test's time limit.
  beforeAll(() => {
    runs();
  }, 60_000);

  it('holds exactly the open orders, each starting by the earliest start-by of what is left of it', () => {
    everyStep((now) => {
      const want = [...now.open.keys()].sort();
      const have = positions(now.row).slice().sort();
      if (JSON.stringify(want) !== JSON.stringify(have)) return `holds ${have.join(',')}, the events leave ${want.join(',')}`;
      for (const order of now.row.orders) {
        const tracked = trackedOf(now, order.ticketId);
        if (ms(order.startBy) !== earliest(tracked)) return `order ${String(tracked.n)} starts by ${order.startBy}`;
        if (order.started !== (tracked.started !== null) || order.prioritised !== (tracked.prioritised !== null)) return `order ${String(tracked.n)} shows started ${String(order.started)}, prioritised ${String(order.prioritised)}`;
      }
      return null;
    });
  });

  it('puts started orders first, by when they started; then prioritised orders, by when the manager set it; then the rest by start-by; ties by placed time', () => {
    everyStep((now) => {
      const queue = now.row.orders.map((order) => trackedOf(now, order.ticketId));
      for (let i = 1; i < queue.length; i += 1) {
        const [x, y] = [queue[i - 1] as Tracked, queue[i] as Tracked];
        const broken = outOfOrder(x, earliest(x), y, earliest(y));
        if (broken !== null) return broken;
      }
      return null;
    });
  });

  it('never moves a started order: nothing that was behind it, or arrives later, goes ahead of it', () => {
    everyStep((now, before) => {
      if (before === undefined) return null;
      const ahead = (row: QueueRow, ticketId: string) => new Set<string>(positions(row).slice(0, positions(row).findIndex((id) => id === ticketId)));
      for (const order of now.row.orders) {
        if (before.row.orders.find((o) => o.ticketId === order.ticketId)?.started !== true) continue;
        const was = ahead(before.row, order.ticketId);
        const moved = [...ahead(now.row, order.ticketId)].filter((id) => !was.has(id));
        if (moved.length > 0) return `${moved.join(',')} went ahead of started ${order.ticketId}`;
      }
      return null;
    });
  });

  it("queues each department's open items by the same rule, each by its own start-by, the first as many as it has cooks marked Cook now", () => {
    everyStep((now, _before, run) => {
      for (const dept of now.row.departments) {
        const want = [...now.open.entries()].flatMap(([id, order]) => order.units.filter((unit) => unit.department === dept.department).map((unit) => `${id} ${unit.unit.part} ${String(unit.unit.position)}`)).sort();
        const have = dept.queue.map((place) => `${place.ticketId} ${place.unit.part} ${String(place.unit.position)}`);
        if (JSON.stringify(want) !== JSON.stringify(have.slice().sort())) return `${dept.department} queues ${have.join(',')}, the events leave ${want.join(',')}`;
        const cooks = run.cooks.get(dept.department) ?? 0;
        if (dept.queue.some((place, i) => place.cookNow !== i < cooks)) return `${dept.department} with ${String(cooks)} cooks marks Cook now ${dept.queue.map((p) => String(p.cookNow)).join(',')}`;
        for (let i = 1; i < dept.queue.length; i += 1) {
          const [x, y] = [dept.queue[i - 1], dept.queue[i]];
          if (x === undefined || y === undefined) continue;
          const broken = outOfOrder(trackedOf(now, x.ticketId), ms(x.startBy), trackedOf(now, y.ticketId), ms(y.startBy));
          if (broken !== null) return `${dept.department}: ${broken}`;
        }
      }
      return null;
    });
  });

  it('reaches every band: started, prioritised and by start-by orders queue together in the generated kitchens', () => {
    const mixed = runs().filter((run) => run.after.some((now) => now.row.orders.some((o) => o.started) && now.row.orders.some((o) => o.prioritised && !o.started) && now.row.orders.some((o) => !o.started && !o.prioritised)));
    expect(mixed.length).toBeGreaterThan(RUNS / 2);
  });
});
