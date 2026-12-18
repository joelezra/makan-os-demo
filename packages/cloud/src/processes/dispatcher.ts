import { runsIn, type AnyProcess, type AnySeam, type FeaturePillar, type GroupId, type IdMinter, type Instant, type Registry, type Schedule, type StoredEvent } from '@makan/contracts';
import { receiptCutoff, type GroupRuntime } from '../runtime/group-runtime.ts';
import type { LockHeld, Store } from '../store/store.ts';
import { outcomeRetentionCutoff } from '../runtime/outcome-log.ts';
import { cloudSees, outletTradingModes } from '../trading.ts';

/**
 * Drives every process manager in the registry from a per-(group, process)
 * cursor over the group's events. Woken by the runtime after a commit and by
 * a poll every few seconds; both paths run the same `runOnce`, so a missed
 * wake costs latency, never a lost reaction.
 *
 * At least once: a crash after `react` and before the cursor advances re-runs
 * the reaction; the derived command id makes the second `execute` a no-op
 * replay, and the adapter's idempotency key lets a capable adapter skip the
 * second send. An adapter that cannot dedupe may send twice; the one-time
 * code adapters document which they are.
 *
 * A process starts where it first meets a group (`processCursors.start`,
 * on this instance's first run of the group): in a new group, at the
 * group's start; in a group the other processes already read, at the
 * group's last event. So a process a deploy adds reacts to what happens from
 * then on, never to the group's past (a notice process never sends for every
 * order already placed).
 *
 * A process or a schedule of a feature whose pillar the group's edition does
 * not run (`runtime.pillarsOn`) does nothing for that group: the process's
 * cursor moves past the events it would react to, as past a test outlet's,
 * its seam is never asked, and the schedule issues no command. Running that
 * pillar later reacts from then on, never to what came before. A kernel
 * feature's (pillar `none`) runs in every edition.
 *
 * Never blocked: every `react` runs under `reactTimeoutMs`; on a throw or a
 * timeout the dispatcher issues `process.fallback(event)` instead (CRM: `not
 * delivered`, `timed out`) and the cursor advances. Each run first appends
 * the events deferred commands left in the group's inbox (R-022), under the
 * lock, in one transaction. The poll first refreshes this revision's heartbeat
 * (`store.heartbeat`) and runs each feature's schedules at most once per
 * schedule's period per group, then the sweeps (expired records, outcomes,
 * rate limits, command receipts past their day), the backlog fold
 * (`store.foldBacklog`) and the store sweep (`store.sweepStores`). A step that
 * fails is reported and the rest still run.
 *
 * `stop` ends the timer, starts no new run or poll, and waits for the ones in
 * flight, so a cloud closes its database only after the last run let go of it.
 * A run in flight stops before its next event, schedule or poll step: it ends
 * after the send it is waiting on, its cursor at the last event it reacted
 * to, and the next instance's poll sends the rest.
 *
 * One run per group across every cloud instance: a run holds the group's
 * lock (`store.exclusively`, a Postgres advisory lock) and another instance's
 * run of the same group waits for it, then goes round once more. Two
 * instances never react to one event at once, so a seam adapter is asked
 * for a send twice only after a crash between its `react` and the cursor.
 * The poll runs a group's schedules under the same lock, taken only when one
 * is due, and skips the run of a group with nothing to do (its inbox empty,
 * every cursor at its last event) without taking the lock. A run checks it
 * still holds the lock (`held.check()`) before each `react` and each
 * schedule; a run whose lock went with its connection stops there, is
 * reported, and the next poll retries it under a fresh lock. What remains is
 * the window between a check and the send it guards: a lock lost inside it
 * lets another instance's run start while the send is in flight, so that one
 * send can happen twice, as after a crash.
 */
export interface Dispatcher {
  /** Run every process for one group up to the group's last event. Calls for a group already running join that run, which then goes round once more. */
  runOnce(groupId: GroupId): Promise<void>;
  poll(): Promise<void>;
  /** Run one schedule for one group now, whatever its period: what the emulator's checks drive. */
  tick(groupId: GroupId, schedule: string): Promise<void>;
  /** Poll now and every `pollMs`, until `stop`. */
  start(pollMs: number): void;
  /** Start no run, event, schedule or poll step from now on, and resolve once the ones in flight end (each after its current step). */
  stop(): Promise<void>;
  /** The seam adapters this dispatcher hands to processes, keyed by seam name. Emulators in tests; real adapters in production. */
  readonly adapters: ReadonlyMap<AnySeam['name'], unknown>;
}

export function dispatcher(deps: {
  store: Store;
  registry: Registry;
  runtime: GroupRuntime;
  adapters: ReadonlyMap<AnySeam['name'], unknown>;
  ids: IdMinter;
  clock: () => Instant;
  /** Upper bound on one `react`. Past it, the process's `fallback` is issued. */
  reactTimeoutMs: number;
  /** Where a reaction that failed to issue its command is reported (the composition root's stderr). Kinds and ids only, never bodies. */
  warn: (line: string) => void;
  /** Where an unexpected error is reported, with the step it stopped (the composition root's Error Reporting line). */
  report: (error: unknown, where: string) => void;
}): Dispatcher {
  const { store, registry, runtime, adapters, ids, clock, reactTimeoutMs, warn, report } = deps;
  const pillarOf = new Map<AnyProcess | Schedule, FeaturePillar>(registry.features.flatMap((feature) => [...feature.processes, ...(feature.schedules ?? [])].map((run) => [run, feature.pillar] as const)));
  const processes = registry.features.flatMap((feature) => feature.processes);
  for (const p of processes) {
    if (p.seam !== null && !adapters.has(p.seam.name)) throw new Error(`no adapter for the seam '${p.seam.name}' that the process '${p.name}' drives`);
  }
  const expiring = registry.features.flatMap((feature) => feature.records).filter((record) => record.retention.kind === 'expires');
  const schedules = registry.features.flatMap((feature) => feature.schedules ?? []);
  const lastRun = new Map<string, number>();

  const runsFor = async (groupId: GroupId, run: AnyProcess | Schedule): Promise<boolean> => {
    const pillar = pillarOf.get(run) ?? 'none';
    return pillar === 'none' || runsIn(pillar, await runtime.pillarsOn(groupId));
  };

  const runSchedule = async (groupId: GroupId, schedule: Schedule) => {
    if (!(await runsFor(groupId, schedule))) return;
    for (const command of schedule.commands(clock())) {
      const commandId = ids.derivedCommandId(schedule.name, `${command.kind}:${command.key}`);
      const outcome = await runtime.execute(groupId, { kind: 'system', process: schedule.name }, { kind: command.kind, body: command.body, commandId });
      if (outcome.outcome !== 'accepted') warn(`${schedule.name}: '${command.kind}' was ${outcome.outcome}${outcome.outcome === 'refused' ? ` (${outcome.refusal})` : ''}`);
    }
  };

  const dueSchedules = (groupId: GroupId) => {
    const now = Date.parse(clock());
    return schedules.filter((schedule) => now - (lastRun.get(`${groupId}:${schedule.name}`) ?? -Infinity) >= schedule.everyMinutes * 60_000);
  };

  const runSchedules = async (groupId: GroupId, due: readonly Schedule[], held: LockHeld) => {
    for (const schedule of due) {
      if (stopped) return;
      await held.check();
      lastRun.set(`${groupId}:${schedule.name}`, Date.parse(clock()));
      await runSchedule(groupId, schedule);
    }
  };
  const running = new Map<GroupId, Promise<void>>();
  const again = new Set<GroupId>();
  const started = new Set<GroupId>();
  let stopped = false;
  let polling: Promise<void> | undefined;
  let interval: ReturnType<typeof setInterval> | undefined;

  const commandsFor = async (p: AnyProcess, event: StoredEvent) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error('timed out'));
      }, reactTimeoutMs);
    });
    try {
      const reads = { records: store.records, projections: store.projections };
      const processDeps = p.seam === null ? reads : { ...reads, adapter: adapters.get(p.seam.name) };
      return await Promise.race([Promise.resolve().then(() => p.react(event, processDeps)), deadline]);
    } catch {
      return p.fallback(event);
    } finally {
      clearTimeout(timer);
    }
  };

  const react = async (groupId: GroupId, p: AnyProcess, event: StoredEvent, held: LockHeld) => {
    await held.check();
    const commands = await commandsFor(p, event);
    for (const [index, command] of commands.entries()) {
      const commandId = ids.derivedCommandId(p.name, command.key !== undefined ? `${event.eventId} ${command.key}` : index === 0 ? event.eventId : `${event.eventId}#${String(index)}`);
      const outcome = await runtime.execute(groupId, { kind: 'system', process: p.name }, { kind: command.kind, body: command.body, commandId });
      if (outcome.outcome !== 'accepted') {
        warn(`${p.name}: '${command.kind}' for event ${event.eventId} was ${outcome.outcome}${outcome.outcome === 'refused' ? ` (${outcome.refusal})` : ''}`);
      }
    }
  };

  const runProcess = async (groupId: GroupId, p: AnyProcess, held: LockHeld) => {
    let cursor = await store.processCursors.get(groupId, p.name);
    const runs = await runsFor(groupId, p);
    for (;;) {
      const { events, next } = await store.readGroup(groupId, cursor, PAGE);
      if (events.length === 0) return;
      const modeOf = await outletTradingModes(registry, store.projections, events);
      for (const [index, event] of events.entries()) {
        if (stopped) {
          if (index > 0) await store.processCursors.set(groupId, p.name, (await store.readGroup(groupId, cursor, index)).next);
          return;
        }
        if (runs && cloudSees(p.trading, event, modeOf) && p.on.some((kind) => kind.kind === event.kind && kind.kindVersion === event.kindVersion)) await react(groupId, p, event, held);
      }
      await store.processCursors.set(groupId, p.name, next);
      cursor = next;
    }
  };

  const idle = async (groupId: GroupId) => {
    if (await store.inbox.waiting(groupId)) return false;
    for (const p of processes) {
      const { events } = await store.readGroup(groupId, await store.processCursors.get(groupId, p.name), 1);
      if (events.length > 0) return false;
    }
    return true;
  };

  const runOnce = (groupId: GroupId): Promise<void> => {
    if (stopped) return Promise.resolve();
    const current = running.get(groupId);
    if (current) {
      again.add(groupId);
      return current;
    }
    const run = store
      .exclusively(`dispatch:${groupId}`, async (held) => {
        do {
          again.delete(groupId);
          if (!started.has(groupId)) {
            await store.processCursors.start(groupId, processes.map((p) => p.name));
            started.add(groupId);
          }
          await runtime.drainInbox(groupId);
          for (const p of processes) await runProcess(groupId, p, held);
        } while (again.has(groupId) && !stopped);
      })
      .finally(() => running.delete(groupId));
    running.set(groupId, run);
    return run;
  };

  const step = async (what: string, work: () => Promise<unknown>) => {
    if (stopped) return;
    try {
      await work();
    } catch (error) {
      report(error, `dispatcher: ${what} failed and is retried on the next poll`);
    }
  };

  const poll = async () => {
    await step('the heartbeat', () => store.heartbeat());
    await step('the group runs', async () => {
      for (const groupId of await store.groupsWithEvents()) {
        if (stopped) return;
        try {
          if (!(await idle(groupId))) await runOnce(groupId);
          const due = dueSchedules(groupId);
          if (due.length > 0) await store.exclusively(`dispatch:${groupId}`, (held) => runSchedules(groupId, due, held));
        } catch (error) {
          report(error, `dispatcher: group ${groupId} stopped at its cursor and is retried on the next poll`);
        }
      }
    });
    for (const record of expiring) await step(`the sweep of ${record.name}`, () => store.records.sweepExpired(record, clock()));
    await step('the outcome sweep', () => store.outcomes.sweep(outcomeRetentionCutoff(clock())));
    await step('the rate limit sweep', () => store.rateLimits.sweep(clock()));
    await step('the receipt sweep', () => store.receipts.sweep(receiptCutoff(clock())));
    await step('the backlog fold', () => store.foldBacklog());
    await step('the store sweep', () => store.sweepStores());
  };

  return {
    runOnce,
    poll,
    async tick(groupId, name) {
      const schedule = schedules.find((s) => s.name === name);
      if (schedule === undefined) throw new Error(`no schedule '${name}'`);
      await runSchedule(groupId, schedule);
    },
    start(pollMs) {
      const tick = () => {
        if (stopped) return;
        polling ??= poll()
          .catch((error: unknown) => {
            report(error, 'dispatcher: poll failed');
          })
          .finally(() => {
            polling = undefined;
          });
      };
      tick();
      interval = setInterval(tick, pollMs);
    },
    async stop() {
      stopped = true;
      clearInterval(interval);
      await polling;
      await Promise.allSettled(running.values());
    },
    adapters,
  };
}

const PAGE = 100;
