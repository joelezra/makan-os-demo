import { beforeAll, describe, expect, it } from 'vitest';
import { addSeconds, type Instant } from '@makan/contracts';
import type { FixtureEvent } from '@makan/contracts/testing';
import { recordPressure } from '../reactions.ts';
import { DEPARTMENTS, SOUP, at, decideAtKds, kdsContext, kitchenOrder, ms, onKds, queueFold, queueOf, random, receivedAs, secondsIn, setupTaken, step, type QueueRow, type Rule, type Tracked } from './kitchen.ts';

/**
 * The one pressure signal (kds.md K28, fnb-pos #93), as the KDS records it:
 * its pressure reaction reads the kitchen queue aged to now and issues
 * `record kitchen pressure`, which the KDS decides. Late only past the grace
 * (1 min), never under pressure below the minimum open orders (5), under at
 * 20% predicted late, critical at 40%, eased below 10% (critical below 30%),
 * each state held 3 minutes.
 */
type Level = 'normal' | 'under pressure' | 'critical';

/** What the KDS records at `now` on the stream `events`: the decision on what its pressure reaction owes, or null when it owes nothing. */
function recorded(events: readonly FixtureEvent[], now: string) {
  const owed = recordPressure.owed(queueOf(events), kdsContext, now as Instant);
  const [command] = owed;
  if (command === undefined) return null;
  return decideAtKds(events, command.kind, command.body, now);
}

/** A dine-in soup order placed at `placed` (deadline 8 minutes on), one bowl of `cookSeconds`, received as it is placed. */
function soupOrder(n: number, placed: string, cookSeconds = 240): FixtureEvent {
  const deadline = addSeconds(placed as Instant, 8 * 60);
  return receivedAs(kitchenOrder(n, 'dine in', placed, [SOUP]), deadline, [{ unit: { part: 'bowl', position: 1 }, department: 'soup', cookSeconds, startBy: addSeconds(deadline, -cookSeconds) }], placed);
}
const soupCooks = (cooks: number) => setupTaken([{ department: 'soup', cooks }]);
const orders = (count: number, cookSeconds?: number) => Array.from({ length: count }, (_, n) => soupOrder(n + 1, at('12:00:00'), cookSeconds));
const pressureAt = (level: 'under pressure' | 'critical', since: string): FixtureEvent =>
  onKds('kitchen under pressure', { level, since, why: { missPercent: 50, bottleneck: { department: 'soup', waitingCookSeconds: 0, cooks: 1 }, overall: { waitingCookSeconds: 0, cooks: 1 }, ordersPerMinute: 0, bumpsPerMinute: 0 } }, since);
const rises = (level: 'under pressure' | 'critical', why: object = {}) => ({ outcome: 'accepted', events: [{ kind: 'kitchen under pressure', payload: { level, why } }] });
const eases = (to: 'under pressure' | 'normal') => ({ outcome: 'accepted', events: [{ kind: 'kitchen pressure eased', payload: { to } }] });

describe('kitchen pressure (K28)', () => {
  it('never comes under pressure below the minimum open orders, however late they are', () => {
    // Four bowls for one cook, ready 12:04, 12:08, 12:12, 12:16 against 12:08: two of four late.
    expect(recorded([soupCooks(1), ...orders(4)], at('12:00:00'))).toBeNull();
  });

  it('comes under pressure at the minimum open orders once the late share reaches the setting, naming the bottleneck', () => {
    // Five bowls for one cook: 12:12, 12:16 and 12:20 are past 12:08 and its grace: 60%.
    expect(recorded([soupCooks(1), ...orders(5)], at('12:00:00'))).toMatchObject(rises('critical', { missPercent: 60, bottleneck: { department: 'soup', waitingCookSeconds: 1_200, cooks: 1 } }));
  });

  it('counts an order late only past the grace: one a minute past its deadline is not', () => {
    // Two cooks, five 4-minute bowls: the fifth is ready at 12:12 against 12:08, past the grace: 20%.
    expect(recorded([soupCooks(2), ...orders(5)], at('12:00:00'))).toMatchObject(rises('under pressure', { missPercent: 20 }));
    // Two cooks, five 3-minute bowls: the fifth is ready at 12:09, a minute past 12:08 and within the grace, so nothing is late.
    expect(recorded([soupCooks(2), ...orders(5, 180)], at('12:00:00'))).toBeNull();
  });

  it('ages the queue to now: a kitchen that stops cooking still comes under pressure', () => {
    // Three cooks clear five bowls by 12:08, all on time; nothing done by 12:05, the last two are ready at 12:13.
    const quiet = [soupCooks(3), ...orders(5)];
    expect(recorded(quiet, at('12:00:00'))).toBeNull();
    expect(recorded(quiet, at('12:05:00'))).toMatchObject(rises('critical', { missPercent: 40 }));
  });

  it('eases only after holding the hold time, and only once the share is below the eased setting or too few orders are open', () => {
    expect(recorded([pressureAt('under pressure', at('12:00:00'))], at('12:02:00'))).toBeNull();
    expect(recorded([pressureAt('under pressure', at('12:00:00'))], at('12:03:00'))).toMatchObject(eases('normal'));
    expect(recorded([soupCooks(1), ...orders(5), pressureAt('under pressure', at('12:00:00'))], at('12:03:00'))).toMatchObject(rises('critical'));
  });

  it('comes under pressure at the warn share and is critical at the critical share; critical drops back to warn below its own eased share', () => {
    // Two cooks, five bowls: one late, 20%: warn, not critical.
    expect(recorded([soupCooks(2), ...orders(5)], at('12:00:00'))).toMatchObject(rises('under pressure'));
    // One cook, five bowls: three late, 60%: critical at once.
    expect(recorded([soupCooks(1), ...orders(5)], at('12:00:00'))).toMatchObject(rises('critical'));
    // Critical at 20% holds below 30% only as warn, not normal (10% eases to normal).
    expect(recorded([pressureAt('critical', at('11:50:00')), soupCooks(2), ...orders(5)], at('12:00:00'))).toMatchObject(eases('under pressure'));
  });
});

/**
 * The pressure state machine over random kitchens: orders arrive, start,
 * get prioritised and bumped, and time passes with nothing done, with a
 * random rule (shares, hold time, grace, minimum open orders) and random
 * cooks. After each step the KDS runs its pressure reaction at that moment
 * and decides what it owes, as the runtime does, and the recorded events
 * join the stream.
 */
const RUNS = 120;
const STEPS = 80;
const RANK: Readonly<Record<Level, number>> = { normal: 0, 'under pressure': 1, critical: 2 };

interface Moment {
  /** When the KDS ran its reaction, and whether an event had just folded then (so the row's share is the share as of now). */
  readonly now: string;
  readonly atEvent: boolean;
  readonly row: QueueRow;
  readonly before: Level;
  readonly after: Level;
  /** What the KDS recorded: the event kind and payload, or null. */
  readonly recorded: { readonly kind: string; readonly payload: { readonly why: { readonly missPercent: number }; readonly since: string; readonly until?: string } } | null;
  readonly refused: string | null;
}
interface Run {
  readonly seed: number;
  readonly rule: Rule;
  readonly moments: readonly Moment[];
}

function ruleOf(rnd: ReturnType<typeof random>): Rule {
  const pressurePercent = rnd.between(10, 35);
  const criticalPercent = rnd.between(pressurePercent + 5, 70);
  const easedPercent = rnd.between(1, pressurePercent - 1);
  return { pressurePercent, easedPercent, criticalPercent, criticalEasedPercent: rnd.between(easedPercent + 1, criticalPercent - 1), pressureHoldMinutes: rnd.between(1, 4), lateGraceMinutes: rnd.between(0, 2), pressureMinOpenOrders: rnd.between(2, 6) };
}

function generate(seed: number): Run {
  const rnd = random(seed);
  const rule = ruleOf(rnd);
  const events: FixtureEvent[] = [setupTaken(DEPARTMENTS.map((department) => ({ department, cooks: rnd.between(1, 2) })), rule, secondsIn(0))];
  const fold = queueFold();
  let row = fold(events[0] as FixtureEvent);
  const open = new Map<number, Tracked>();
  let next = 0;
  let now = 0;
  const moments: Moment[] = [];
  for (let i = 0; i < STEPS; i += 1) {
    now += rnd.between(5, 75);
    const when = secondsIn(now);
    const atEvent = rnd.int(4) !== 0;
    if (atEvent) {
      const event = step(rnd, open, () => (next += 1), now);
      events.push(event);
      row = fold(event);
    }
    const seen = row;
    const before: Level = seen.pressure?.level ?? 'normal';
    const [command] = recordPressure.owed(seen, kdsContext, when as Instant);
    let recordedEvent: Moment['recorded'] = null;
    let refused: string | null = null;
    if (command !== undefined) {
      const decision = decideAtKds(events, command.kind, command.body, when);
      if (decision.outcome === 'refused') refused = decision.refusal;
      else {
        for (const emitted of decision.events) {
          const event = onKds(emitted.kind, emitted.payload as object, when);
          events.push(event);
          row = fold(event);
          recordedEvent = { kind: emitted.kind, payload: emitted.payload as NonNullable<Moment['recorded']>['payload'] };
        }
      }
    }
    moments.push({ now: when, atEvent, row: seen, before, after: row.pressure?.level ?? 'normal', recorded: recordedEvent, refused });
  }
  return { seed, rule, moments };
}

let generated: readonly Run[] | undefined;
const runs = (): readonly Run[] => (generated ??= Array.from({ length: RUNS }, (_, i) => generate(i + 1)));

/** Every moment of every run; a failure names the seed, the step and the rule, so the run replays. */
function everyMoment(check: (moment: Moment, run: Run, index: number) => string | null) {
  for (const run of runs()) {
    run.moments.forEach((moment, index) => {
      const broken = check(moment, run, index);
      if (broken !== null) throw new Error(`seed ${String(run.seed)}, step ${String(index + 1)} at ${moment.now}: ${broken}\n  rule: ${JSON.stringify(run.rule)}`);
    });
  }
}

/** Whether the level has held its hold time at `now`, or there is none to hold. */
const held = (moment: Moment, rule: Rule) => moment.row.pressure === null || (ms(moment.now) - ms(moment.row.pressure.since)) / 60_000 >= rule.pressureHoldMinutes;

/** The level a late share calls for from the current level, as the settings describe them (K28): each level is reached at its share and eased below its own eased share. */
function calledFor(current: Level, share: number, openOrders: number, rule: Rule): Level {
  if (openOrders < rule.pressureMinOpenOrders) return 'normal';
  if (share >= rule.criticalPercent || (current === 'critical' && share >= rule.criticalEasedPercent)) return 'critical';
  if (share >= rule.pressurePercent || (current !== 'normal' && share >= rule.easedPercent)) return 'under pressure';
  return 'normal';
}

describe('kitchen pressure over random kitchens (model check)', () => {
  // Generating the seeded kitchens is the slow part: build them once, outside any one test's time limit.
  beforeAll(() => {
    runs();
  }, 60_000);

  it('records a change only once per change, and the KDS never refuses one its reaction owes', () => {
    everyMoment((moment) => {
      if (moment.refused !== null) return `the KDS refused what its reaction owed: ${moment.refused}`;
      if ((moment.recorded === null) !== (moment.before === moment.after)) return `recorded ${moment.recorded?.kind ?? 'nothing'} going ${moment.before} to ${moment.after}`;
      return null;
    });
  });

  it('never comes under pressure below the minimum open orders, and eases to normal once fewer are open and the level has held', () => {
    everyMoment((moment, run) => {
      const openOrders = moment.row.open.length;
      if (moment.after !== moment.before && moment.after !== 'normal' && openOrders < run.rule.pressureMinOpenOrders) return `went ${moment.after} with ${String(openOrders)} open orders`;
      if (openOrders < run.rule.pressureMinOpenOrders && held(moment, run.rule) && moment.after !== 'normal') return `stayed ${moment.after} with ${String(openOrders)} open orders after its hold`;
      return null;
    });
  });

  it('holds each level at least its hold time before it changes, so it never flaps', () => {
    for (const run of runs()) {
      const changes = run.moments.filter((moment) => moment.recorded !== null);
      changes.forEach((change, i) => {
        const previous = changes[i - 1];
        if (previous === undefined) return;
        const minutes = (ms(change.now) - ms(previous.now)) / 60_000;
        expect(minutes, `seed ${String(run.seed)}: ${previous.after} at ${previous.now} changed after ${String(minutes)} min`).toBeGreaterThanOrEqual(run.rule.pressureHoldMinutes);
        if (change.recorded?.kind === 'kitchen pressure eased') expect(change.recorded.payload.since, `seed ${String(run.seed)}: eased names when the level it left began`).toBe(previous.now);
      });
    }
  });

  it("rises only once the late share reaches the level's setting, and eases only below the eased setting of the level it leaves or with too few orders open", () => {
    everyMoment((moment, run) => {
      if (moment.recorded === null) return null;
      const share = moment.recorded.payload.why.missPercent;
      const few = moment.row.open.length < run.rule.pressureMinOpenOrders;
      if (RANK[moment.after] > RANK[moment.before]) {
        const setting = moment.after === 'critical' ? run.rule.criticalPercent : run.rule.pressurePercent;
        return share >= setting && !few ? null : `rose to ${moment.after} at ${String(share)}% (setting ${String(setting)}%) with ${String(moment.row.open.length)} open`;
      }
      const eased = moment.before === 'critical' && moment.after === 'under pressure' ? run.rule.criticalEasedPercent : run.rule.easedPercent;
      return few || share < eased ? null : `eased ${moment.before} to ${moment.after} at ${String(share)}% (eased setting ${String(eased)}%)`;
    });
  });

  it('follows the late share: once the level has held, the KDS records the level the share calls for, and keeps it otherwise', () => {
    everyMoment((moment, run) => {
      if (!held(moment, run.rule)) return moment.after === moment.before ? null : `changed ${moment.before} to ${moment.after} inside its hold`;
      if (!moment.atEvent) return null;
      if (moment.recorded !== null && moment.recorded.payload.why.missPercent !== moment.row.missPercent) return `recorded a share of ${String(moment.recorded.payload.why.missPercent)}%, the queue shows ${String(moment.row.missPercent)}%`;
      const want = calledFor(moment.before, moment.row.missPercent, moment.row.open.length, run.rule);
      return moment.after === want ? null : `at ${String(moment.row.missPercent)}% with ${String(moment.row.open.length)} open went ${moment.before} to ${moment.after}, the rule calls for ${want}`;
    });
  });

  it('reaches every change in the generated kitchens: each rise, each ease, and an ease for too few open orders', () => {
    const changes = runs().flatMap((run) => run.moments.filter((m) => m.recorded !== null).map((m) => ({ ...m, few: m.row.open.length < run.rule.pressureMinOpenOrders })));
    const seen = new Set(changes.map((m) => `${m.before} to ${m.after}`));
    expect([...seen].sort()).toEqual(['critical to normal', 'critical to under pressure', 'normal to critical', 'normal to under pressure', 'under pressure to critical', 'under pressure to normal']);
    expect(changes.some((m) => m.few && m.after === 'normal')).toBe(true);
    expect(changes.some((m) => !m.atEvent)).toBe(true);
  });
});
