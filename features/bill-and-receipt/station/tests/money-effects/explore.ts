import { ALL, ghostOf, told, verdictOf, type Ghost, type InvariantId } from './oracles.ts';
import type { Story } from './stories.ts';
import { runOnce, type RunResult, type Schedule, type Subject } from './world.ts';

export interface Bounds {
  /** Picks inside the window that take a step other than the default and are not an outside action (delay bounding). */
  readonly delays: number;
  /** Power cuts per run: none, or one before any write inside the window. */
  readonly cuts: 0 | 1;
  /** Disk refusals per run: none, or one at any write inside the window. */
  readonly failures: 0 | 1;
  /** Refuse to run past this many schedules, so a bound that grows fails red instead of slowing CI. */
  readonly maxRuns: number;
  /** The properties checked; all four by default. */
  readonly invariants: readonly InvariantId[];
}

interface Counterexample {
  readonly broke: InvariantId;
  readonly why: string;
  readonly schedule: Schedule;
  readonly steps: readonly string[];
}

export interface ExploreResult {
  readonly runs: number;
  readonly complete: boolean;
  readonly counterexample: Counterexample | null;
}

/** MONEY_EFFECTS_REPLAY='<Schedule as JSON>' runs that one schedule and prints its trace. */
export async function replay(story: Story, subject: Subject, schedule: Schedule): Promise<{ readonly run: RunResult; readonly ghost: Ghost; readonly lines: readonly string[] }> {
  const run = await runOnce(story, subject, schedule);
  const ghost = ghostOf(run);
  const verdict = await verdictOf(run, ALL, ghost);
  return { run, ghost, lines: verdict === null ? run.trace.map((line) => line.what) : told(run, verdict) };
}

/**
 * Every schedule of the story within the bounds (stateless model checking: a
 * live runtime cannot be forked, so each branch replays from the boot). A run
 * branches at each window stop on every other step, and before each window
 * write on a power cut or a disk refusal while the bounds allow one more.
 * Schedules with fewer delays run first, so the first counterexample is one of
 * the least delayed. Stops at the first counterexample and replays it once
 * more: a replay that differs is a harness defect, never a finding.
 */
export async function explore(story: Story, subject: Subject, bounds: Partial<Bounds> = {}): Promise<ExploreResult> {
  const b: Bounds = { delays: 1, cuts: 0, failures: 0, maxRuns: 600, invariants: ALL, ...bounds };
  const queues: Schedule[][] = Array.from({ length: b.delays + 1 }, (_, cost) => (cost === 0 ? [{ picks: [], cutBeforeWrite: null, failWrite: null }] : []));
  const seen = new Set<string>();
  const push = (cost: number, schedule: Schedule) => {
    const key = JSON.stringify(schedule);
    if (cost > b.delays || seen.has(key)) return;
    seen.add(key);
    queues[cost]?.push(schedule);
  };
  let runs = 0;
  for (let cost = 0; cost <= b.delays; cost += 1) {
    const queue = queues[cost] ?? [];
    while (queue.length > 0) {
      const schedule = queue.pop();
      if (schedule === undefined) break;
      if (runs >= b.maxRuns) return { runs, complete: false, counterexample: null };
      const run = await runOnce(story, subject, schedule);
      runs += 1;
      const verdict = await verdictOf(run, b.invariants);
      if (verdict !== null) {
        const again = await runOnce(story, subject, schedule);
        const steps = told(run, verdict);
        if (told(again, verdict).join('\n') !== steps.join('\n')) throw new Error(`harness: the counterexample did not replay the same way\n${steps.join('\n')}`);
        return { runs, complete: false, counterexample: { ...verdict, schedule: { ...schedule, picks: trimmed(run.stops.map((stop) => stop.picked)) }, steps } };
      }
      const taken = run.stops.map((stop) => stop.picked);
      for (let at = schedule.picks.length; at < run.stops.length; at += 1)
        for (let k = 1; k < (run.stops[at]?.steps.length ?? 0); k += 1) push(cost + (run.stops[at]?.steps[k]?.kind === 'act' ? 0 : 1), { ...schedule, picks: [...taken.slice(0, at), k] });
      const window = story.window(run.stream, run.startedAt);
      const faults = window === null ? [] : run.writes.filter((write) => write.at >= window.from && write.at <= window.to && write.afterStops >= schedule.picks.length);
      for (const write of faults) {
        const picks = trimmed(taken.slice(0, write.afterStops));
        if (b.failures === 1 && schedule.failWrite === null && schedule.cutBeforeWrite === null) push(cost, { picks, cutBeforeWrite: null, failWrite: write.index });
        if (b.cuts === 1 && schedule.cutBeforeWrite === null && (schedule.failWrite === null || write.index > schedule.failWrite)) push(cost, { picks, cutBeforeWrite: write.index, failWrite: schedule.failWrite });
      }
    }
  }
  return { runs, complete: true, counterexample: null };
}

const trimmed = (picks: readonly number[]): readonly number[] => {
  const kept = [...picks];
  while (kept.at(-1) === 0) kept.pop();
  return kept;
};
