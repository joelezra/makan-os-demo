import type { Actor, AnyOneTimeValue, AnyProjection, AnyStationEffect, CommandId, EffectMarks, EffectRefusal, EffectStatus, Instant, Sequence, StationContext, StationId, StationStream, StoredEvent } from '@makan/contracts';
import type { StationAnswer } from './executor.ts';
import type { OneTimeValues } from './one-time-values.ts';

/**
 * The station effects runtime (@makan/contracts kit/station-effect.ts): one
 * loop per declared effect, off the executor's command queue, so a print or a
 * card charge never holds a sale. Each loop walks the station's own streams,
 * oldest first (a closed series before the current one), each in order
 * from the effect's `settled` mark on it, calls the effect for each event of its `on`
 * kinds, and settles it with the one command the effect names, issued through
 * the executor as the station's device under a command id derived from
 * (effect, event id). That command's events are the done mark: an event whose
 * settling command already ran is never called again.
 *
 * Marks (EffectMarks, in the station event store, per own stream): `started` is on disk once
 * the seam is free and before its call, so it names the last event whose call
 * may have gone out; `settled` after the settling command. While an effect
 * holds its seam its marks stay on the held attempt. At boot an event started
 * and not settled runs again in its effect's own loop with `afterCrash` (at
 * least once) or goes to `inquire` then `lost` with its seam held (at most
 * once): a card charge is never sent twice, and no effect's recovery waits on
 * another's device.
 *
 * A refused settling command (at least once, a throwing one too) is recorded
 * by the command the effect's `refused` names before the event is marked
 * settled; at most once a throw records nothing, as it decided nothing. When
 * nothing records it, the event stays started and not settled: never settled
 * silently. An event started and not settled is never called again at most
 * once, in this process or after a boot: it is recovered as a call with no
 * answer (`inquire`, else `lost` with the seam held), and the loop retries it
 * on its own timer with the effect backoff. At least once the loop stops
 * until the station restarts, its status saying why.
 *
 * One call at a time per seam (a printer prints one document, a terminal takes
 * one frame). An at-most-once call with no answer holds its seam, written down
 * (`heldSince`), until `holdAfterNoAnswerMs` passes, `idle` answers true, or an
 * `unlockOn` event that `unlocks` accepts is appended.
 */
export interface EffectsDeps {
  readonly effects: readonly AnyStationEffect[];
  readonly store: EffectsStore;
  /** The station: the effects walk its own streams and settle as its device. */
  readonly stationId: StationId;
  /** The executor's `execute`: the settling commands go through the one command queue. */
  execute(kind: string, body: unknown, actor: Actor, commandId: CommandId): Promise<StationAnswer>;
  /** The executor's `rows`: what an effect's `reads` sees. */
  rows(projection: AnyProjection): Promise<ReadonlyMap<string, unknown>>;
  context(): StationContext;
  /** The adapter the station chose for a seam, by seam name. */
  adapterFor(seam: string): unknown;
  derivedCommandId(namespace: string, name: string): CommandId;
  readonly clock: () => Instant;
  /** Resolves after `ms` of the station's time: the backoff and a call's timeout. Tests hand a timer they move by hand. */
  after(ms: number): Promise<void>;
  /** Where a fault the runtime carries on past is logged: a refused settling command, a run that threw. */
  readonly warn?: (line: string) => void;
  /** Told whenever what `status()` answers may have changed. */
  readonly changed?: () => void;
  /** The station's one-time values, in memory only: what an effect `gives` and `takes` (oneTimeValues). */
  readonly oneTimeValues: OneTimeValues;
  /** Where the group's public site is; none by default, as with no cloud to send a diner to. */
  readonly siteOrigin?: { readonly origin: string; readonly groupId: string } | null;
}

export type EffectsStore = {
  ownStreams(): Promise<readonly { readonly stream: StationStream; readonly head: Sequence | 0 }[]>;
  read(stream: StationStream, after: Sequence | 0, limit: number): Promise<readonly StoredEvent[]>;
  byCommand(commandId: CommandId): Promise<readonly StoredEvent[]>;
  effectMarks(stream: StationStream, effect: string): Promise<EffectMarks | null>;
  markEffect(stream: StationStream, effect: string, mark: 'started' | 'settled', to: Sequence | 0): Promise<void>;
  holdEffect(stream: StationStream, effect: string, since: Instant | null): Promise<void>;
};

export interface StationEffects {
  /** Boot: mark new effects at the head, restore holds and note what a stop left started, then drain every loop; it waits on no device. */
  start(): Promise<void>;
  /** After every append: wake the loops, and free a seam an appended `unlockOn` event frees. */
  appended(events: readonly StoredEvent[]): void;
  /** Resolves once no loop is working: each is done, or waiting on a retry or a held seam. */
  idle(): Promise<void>;
  status(): readonly EffectStatus[];
}

/** The backoff between tries: 1 s, 2 s, 4 s, 8 s, then every 15 s. */
export const EFFECT_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;
const backoff = (attempt: number): number => EFFECT_BACKOFF_MS[Math.min(attempt, EFFECT_BACKOFF_MS.length - 1)] ?? 15_000;
const PAGE = 500;
const TIMED_OUT = Symbol('timed out');
/** The refusal a settling command that threw is recorded with: the error itself goes to the log only. */
const APPEND_FAILED = 'could not be appended';

interface Hold {
  readonly effect: AnyStationEffect & { readonly delivery: 'at most once' };
  /** The own stream whose marks keep the hold. */
  readonly stream: StationStream;
  /** The held attempt; undefined when a restart finds it forgotten, and then only time, `idle` or an `unlockOn` event of an effect without `unlocks` frees the seam. */
  readonly event: StoredEvent | undefined;
  readonly since: Instant;
}

export function stationEffects(deps: EffectsDeps): StationEffects {
  const { store, stationId, clock } = deps;
  const warn = deps.warn ?? (() => undefined);
  const device: Actor = { kind: 'device', stationId };
  /** The seam each effect calls, and the at-most-once hold on it, by seam name. */
  const holds = new Map<string, Hold>();
  /** One call at a time per seam: the tail of each seam's chain. */
  const seamTail = new Map<string, Promise<unknown>>();
  /** `inFlight`: the events a stop left started and not settled, oldest stream first, which the effect's loop recovers before anything else. `stopped`: why the loop stopped on a refusal it could not record, until the station restarts. `unrecorded`: an event nothing has recorded yet, which the loop tries again on its own timer (`retrying`, `tries`). */
  const state = new Map<string, { running: boolean; working: boolean; dirty: boolean; held: string | null; since: Instant | null; waiting: number; inFlight: StoredEvent[]; stopped: { readonly line: string; readonly since: Instant } | null; unrecorded: { readonly line: string; readonly since: Instant } | null; retrying: boolean; tries: number; calling: Instant | null; reached: Instant | null }>();
  let idleWaiters: (() => void)[] = [];
  /** Nothing runs before `start` has marked new effects at the head: an append before it is history. */
  let started = false;
  /** The station's own streams, oldest first, as `start` read them: a store rolls only when it opens, before the effects start. */
  let own: readonly StationStream[] = [];
  const notify = () => deps.changed?.();

  for (const effect of deps.effects) state.set(effect.name, { running: false, working: false, dirty: false, held: null, since: null, waiting: 0, inFlight: [], stopped: null, unrecorded: null, retrying: false, tries: 0, calling: null, reached: null });

  const nowMs = () => Date.parse(clock());
  const kinds = (effect: AnyStationEffect) => new Set(effect.on.map((kind) => kind.kind));
  const firstCommandOf = (effect: AnyStationEffect, event: StoredEvent) => deps.derivedCommandId(`station effect ${effect.name}`, `${event.eventId} 0`);
  /** The settling command's id: by its key for an effect that settles by key, else the event's first command. */
  const settlingCommandOf = (effect: AnyStationEffect, event: StoredEvent, key: string) => (effect.delivery === 'at least once' && effect.settlesBy === 'key' ? deps.derivedCommandId(`station effect ${effect.name}`, `${key} 0`) : firstCommandOf(effect, event));
  /** The command that records a refused settle: a done mark too, so a restart never runs that event again. */
  const refusalCommandOf = (effect: AnyStationEffect, event: StoredEvent) => deps.derivedCommandId(`station effect ${effect.name}`, `${event.eventId} refused`);
  /** Whether the effect holds its seam: its marks stay on the held attempt, which a restart reads back from `started`. */
  const holding = (effect: AnyStationEffect) => holds.get(effect.seam.name)?.effect === effect;
  const settledBefore = async (effect: AnyStationEffect, event: StoredEvent) => (await store.byCommand(firstCommandOf(effect, event))).length > 0 || (await store.byCommand(refusalCommandOf(effect, event))).length > 0;

  /** The stream an own event sits in: an own event's stream id is always a station stream. */
  const streamOf = (event: StoredEvent) => event.streamId as StationStream;
  const eventAt = async (stream: StationStream, sequence: Sequence | 0): Promise<StoredEvent | undefined> => {
    if (sequence === 0) return undefined;
    const found = (await store.read(stream, (sequence - 1) as Sequence | 0, 1))[0];
    return found?.sequence === sequence ? found : undefined;
  };

  /** The next event of the effect's kinds on `stream` after `settled`, moving the marks past events it does not take. */
  const nextEvent = async (effect: AnyStationEffect, stream: StationStream, settled: Sequence | 0): Promise<StoredEvent | null> => {
    const takes = kinds(effect);
    for (let after = settled; ; ) {
      const page = await store.read(stream, after, PAGE);
      const found = page.find((event) => takes.has(event.kind));
      if (found !== undefined) {
        if (found.sequence - 1 > settled && !holding(effect)) await skipTo(effect, stream, (found.sequence - 1) as Sequence);
        return found;
      }
      const end = page.at(-1);
      if (end === undefined) return null;
      if (!holding(effect)) await skipTo(effect, stream, end.sequence);
      after = end.sequence;
      if (page.length < PAGE) return null;
    }
  };
  /** How many events of the effect's kinds wait after `settled` on `stream` and on every later own stream, the one in hand included: the staff screen's queue length. Reads only the backlog. */
  const waitingAfter = async (effect: AnyStationEffect, stream: StationStream, settled: Sequence | 0): Promise<number> => {
    const takes = kinds(effect);
    let count = 0;
    for (const each of own.slice(Math.max(0, own.indexOf(stream)))) {
      for (let after = each === stream ? settled : 0; ; ) {
        const page = await store.read(each, after, PAGE);
        count += page.filter((event) => takes.has(event.kind)).length;
        const end = page.at(-1);
        if (end === undefined || page.length < PAGE) break;
        after = end.sequence;
      }
    }
    return count;
  };
  const count = (effect: AnyStationEffect, waiting: number) => {
    const s = state.get(effect.name);
    if (s === undefined || s.waiting === waiting) return;
    s.waiting = waiting;
    notify();
  };
  const skipTo = async (effect: AnyStationEffect, stream: StationStream, to: Sequence | 0) => {
    const marks = await store.effectMarks(stream, effect.name);
    if (marks === null || marks.started < to) await store.markEffect(stream, effect.name, 'started', to);
    await store.markEffect(stream, effect.name, 'settled', to);
  };

  /**
   * Issue the one settling command; true once the event is marked settled. A
   * refused one (at least once, a throwing one too) is recorded by the
   * effect's `refused` command and the effect moves on, so one bad event never
   * stops the loop; one nothing records, or at most once a throw, leaves the
   * event unsettled (false): in doubt at most once, the loop stopped at least
   * once when its refusal could not be recorded.
   */
  const settle = async (effect: AnyStationEffect, event: StoredEvent, issues: readonly { readonly kind: string; readonly body: unknown; readonly key: string }[]) => {
    const [issue, ...past] = issues;
    if (past.length > 0) warn(`the station effect '${effect.name}' settled '${event.kind}' ${event.eventId} with ${String(issues.length)} commands; only '${issue?.kind ?? ''}' is issued, as it alone is the done mark`);
    if (issue === undefined) {
      if (effect.issues.length > 0) warn(`the station effect '${effect.name}' settled '${event.kind}' ${event.eventId} with no command: nothing records it`);
    } else {
      // A throw (a full disk, a decider that throws) is no record either, and never a second call.
      const answer = await deps.execute(issue.kind, issue.body, effect.actor ?? device, settlingCommandOf(effect, event, issue.key)).catch((error: unknown) => ({ outcome: 'refused' as const, refusal: APPEND_FAILED, thrown: error }));
      if (answer.outcome === 'refused') {
        const thrown = 'thrown' in answer;
        const line = `the station effect '${effect.name}' settled '${event.kind}' ${event.eventId} with '${issue.kind}', which was refused: ${thrown ? String(answer.thrown) : answer.refusal}`;
        warn(line);
        // At most once a throw decided nothing about the answer: the event stays in doubt and its recovery (a park, then asking again) can still make the bill.
        if (thrown && effect.delivery === 'at most once') return false;
        if (!(await recordRefusal(effect, event, { effect: effect.name, settling: { eventId: event.eventId, kind: event.kind }, command: issue.kind, refusal: answer.refusal } as EffectRefusal))) {
          // At most once the event stays in doubt: the next run recovers it (hold, inquire, lost), never the seam. At least once a rerun would call the device again: it stops.
          if (effect.delivery === 'at least once') stop(effect, line);
          return false;
        }
      }
    }
    await skipTo(effect, streamOf(event), event.sequence);
    return true;
  };

  /** Issue the effect's `refused` command; false when it names none or is refused too. */
  const recordRefusal = async (effect: AnyStationEffect, event: StoredEvent, refusal: EffectRefusal): Promise<boolean> => {
    let record: { readonly kind: string; readonly body: unknown } | undefined;
    try {
      record = effect.refused(event, refusal)[0];
    } catch (error) {
      warn(`the station effect '${effect.name}' could not name the command that records the refusal: ${String(error)}`);
      return false;
    }
    if (record === undefined) return false;
    const answer = await deps.execute(record.kind, record.body, effect.actor ?? device, refusalCommandOf(effect, event)).catch((error: unknown) => ({ outcome: 'refused' as const, refusal: String(error) }));
    if (answer.outcome === 'accepted') return true;
    warn(`the station effect '${effect.name}' recorded the refusal with '${record.kind}', which was refused too: ${answer.refusal}`);
    return false;
  };

  /** The loop stops on an event whose refusal nothing recorded: it stays started and not settled, so the next boot recovers it (never sent again at most once). */
  const stop = (effect: AnyStationEffect, line: string) => {
    const s = state.get(effect.name);
    if (s === undefined) return;
    s.stopped = { line: `stopped until the station restarts: ${line}`, since: clock() };
    notify();
  };

  /** The effect's seam call under way since now, or none: what `status().calling` says (a pay screen times its ring from it). */
  const calling = (effect: AnyStationEffect, since: Instant | null) => {
    const s = state.get(effect.name);
    if (s === undefined || s.calling === since) return;
    s.calling = since;
    s.reached = null;
    notify();
  };

  /** Runs `call` alone on the seam, after every call queued before it; while it waits its turn the loop counts as waiting, not working. */
  const onSeam = <T>(effect: AnyStationEffect, call: () => Promise<T>): Promise<T> => {
    const seam = effect.seam.name;
    const turn = (seamTail.get(seam) ?? Promise.resolve()).then(
      () => undefined,
      () => undefined,
    );
    const run = sleeping(effect, turn).then(call);
    seamTail.set(seam, run.catch(() => undefined));
    return run;
  };

  /** Wraps the adapter so the runtime knows whether a call went out, and turns a throw from it into `offline`. */
  const watched = (effect: AnyStationEffect) => {
    const adapter = deps.adapterFor(effect.seam.name) as Record<string, unknown>;
    const seen = { called: false, threw: false };
    const proxy = new Proxy(adapter, {
      get(target, property, receiver) {
        const value: unknown = Reflect.get(target, property, receiver);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          seen.called = true;
          try {
            const result: unknown = (value as (...a: unknown[]) => unknown).apply(target, args);
            return result instanceof Promise
              ? result.catch((error: unknown) => {
                  seen.threw = true;
                  throw error;
                })
              : result;
          } catch (error) {
            seen.threw = true;
            throw error;
          }
        };
      },
    });
    return { adapter: proxy, seen };
  };

  const values = deps.oneTimeValues;
  const declared = (effect: AnyStationEffect, list: 'gives' | 'takes', value: AnyOneTimeValue) => {
    if (!(effect[list] ?? []).includes(value)) throw new Error(`the station effect '${effect.name}' does not declare '${value.name}' in \`${list}\``);
  };
  const atRun = (effect: AnyStationEffect, afterCrash: boolean, sent: () => void = () => undefined) => ({
    context: deps.context(),
    afterCrash,
    sent,
    rows: (projection: AnyProjection) => deps.rows(projection) as Promise<ReadonlyMap<string, never>>,
    give: (value: AnyOneTimeValue, key: string, held: unknown) => {
      declared(effect, 'gives', value);
      values.give(value, key, held);
    },
    take: (value: AnyOneTimeValue, key: string, waitMs: number) => {
      declared(effect, 'takes', value);
      return values.take(value, key, waitMs);
    },
    siteOrigin: deps.siteOrigin ?? null,
  });

  /** A call bounded by `ms`: while it waits, the loop counts as waiting, not working (a hung terminal leaves the station idle). */
  const timed = async <T>(effect: AnyStationEffect, work: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> => {
    let answer: T | typeof TIMED_OUT = TIMED_OUT;
    await sleeping(effect, Promise.race([work.then((value) => (answer = value)), deps.after(ms)]).then(() => undefined));
    return answer;
  };

  const mark = (effect: AnyStationEffect, held: string | null, since: Instant | null) => {
    const s = state.get(effect.name);
    if (s === undefined || (s.held === held && s.since === since)) return;
    s.held = held;
    s.since = since;
    notify();
  };

  // ---------------------------------------------------------------------------
  // At least once: retry with backoff until it settles or gives up.

  const runAtLeastOnce = async (effect: AnyStationEffect & { readonly delivery: 'at least once' }, event: StoredEvent, afterCrash: boolean) => {
    let lastRetry: string | null = null;
    for (let attempt = 0; ; attempt += 1) {
      const giveUpIn = Date.parse(event.eventTime) + effect.giveUpAfterMs - nowMs();
      if (giveUpIn <= 0) {
        mark(effect, null, null);
        return settle(effect, event, effect.fallback(event, lastRetry));
      }
      const { adapter, seen } = watched(effect);
      const answer = await onSeam(effect, async () => {
        await waitForSeam(effect);
        await store.markEffect(streamOf(event), effect.name, 'started', event.sequence);
        try {
          return await timed(effect, effect.run(event as never, adapter as never, atRun(effect, afterCrash || attempt > 0) as never), effect.timeoutMs);
        } catch (error) {
          return { thrown: error };
        }
      });
      if (answer !== TIMED_OUT && 'settled' in answer) {
        mark(effect, null, null);
        return settle(effect, event, answer.settled);
      }
      if (answer !== TIMED_OUT && 'thrown' in answer && !seen.threw) {
        warn(`the station effect '${effect.name}' could not run on '${event.kind}' ${event.eventId}: ${String(answer.thrown)}`);
        mark(effect, null, null);
        return settle(effect, event, effect.fallback(event, lastRetry));
      }
      lastRetry = answer === TIMED_OUT || 'thrown' in answer ? `the ${effect.seam.name} did not answer` : answer.retry;
      mark(effect, lastRetry, state.get(effect.name)?.since ?? clock());
      // Never sleep past the give-up time: the fallback lands on time.
      await sleeping(effect, deps.after(Math.min(backoff(attempt), Math.max(0, Date.parse(event.eventTime) + effect.giveUpAfterMs - nowMs()))));
    }
  };

  // ---------------------------------------------------------------------------
  // At most once: one call, ever; no answer holds the seam and goes to `lost`.

  /** Takes the hold in memory, and ends it by time even when no call waits on the seam: released at once when its time already passed. */
  const keepHold = async (hold: Hold) => {
    const seam = hold.effect.seam.name;
    holds.set(seam, hold);
    mark(hold.effect, `waiting for the ${seam} to be free`, hold.since);
    const left = Date.parse(hold.since) + hold.effect.holdAfterNoAnswerMs - nowMs();
    if (left <= 0) return releaseSeam(seam);
    void deps
      .after(left)
      .then(() => (holds.get(seam) === hold ? releaseSeam(seam) : undefined))
      .catch((error: unknown) => {
        warn(`the ${seam} hold could not end: ${String(error)}`);
      });
  };
  /**
   * When the hold after an interrupted call starts: the call reached the seam
   * at `startedAt` (its `started` mark) and the device may stay on it for the
   * effect's own `timeoutMs` (the X990 waits 180 s for staff on a void), so
   * the hold runs `holdAfterNoAnswerMs` past that bound, never from less than now.
   * A reach time it cannot trust (none, unreadable, or after now: a store that
   * kept another clock) counts as now, so the whole bound is still held.
   */
  const heldFrom = (effect: AnyStationEffect, startedAt: Instant | null): Instant => {
    const now = nowMs();
    const reached = startedAt === null ? Number.NaN : Date.parse(startedAt);
    const bound = (Number.isFinite(reached) && reached <= now ? reached : now) + effect.timeoutMs;
    return bound <= now ? clock() : (new Date(bound).toISOString() as Instant);
  };
  const holdSeam = async (effect: AnyStationEffect & { readonly delivery: 'at most once' }, event: StoredEvent, since: Instant) => {
    await store.holdEffect(streamOf(event), effect.name, since);
    await keepHold({ effect, stream: streamOf(event), event, since });
  };
  const releaseSeam = async (seam: string) => {
    const hold = holds.get(seam);
    if (hold === undefined) return;
    holds.delete(seam);
    await store.holdEffect(hold.stream, hold.effect.name, null);
    mark(hold.effect, null, null);
    wakeAll();
  };

  /** The hold is taken inside the seam's turn, so the next call queued on the seam always meets it. */
  const runAtMostOnce = async (effect: AnyStationEffect & { readonly delivery: 'at most once' }, event: StoredEvent) => {
    const { adapter, seen } = watched(effect);
    // The call stays under way until its answer is recorded: a pay screen reads it, and a diner just answered is never told the terminal is getting ready.
    try {
      const settled = await onSeam(effect, async () => {
        await waitForSeam(effect);
        await store.markEffect(streamOf(event), effect.name, 'started', event.sequence);
        let answer: Awaited<ReturnType<typeof effect.run>> | typeof TIMED_OUT | { readonly thrown: unknown };
        const startedAt = clock();
        calling(effect, startedAt);
        // The device's own wait starts when the call reaches it (the frame written whole), not when the line is opened for it.
        let reached = false;
        const sent = () => {
          const s = state.get(effect.name);
          if (reached || s === undefined) return;
          reached = true;
          s.reached = clock();
          notify();
        };
        try {
          answer = await timed(effect, effect.run(event as never, adapter as never, atRun(effect, false, sent) as never), effect.timeoutMs);
        } catch (error) {
          answer = { thrown: error };
        }
        // The call is over (answered, timed out or thrown): a device that says it reached the terminal after this sets nothing, so the seam never reads busy again.
        reached = true;
        if (answer !== TIMED_OUT && 'settled' in answer) {
          // A device that answered unresolved by itself (a link lost 2 s in): hold the seam before saying so, as with no answer, from the call's own bound, as a restart does: the device may stay on the call that long.
          if (answer.hold === true) await holdSeam(effect, event, heldFrom(effect, startedAt));
          return answer.settled;
        }
        if (answer !== TIMED_OUT && !seen.called) {
          warn(`the station effect '${effect.name}' could not run on '${event.kind}' ${event.eventId}: ${String(answer.thrown)}`);
          return effect.fallback(event, null);
        }
        // The call went out and no answer came back: hold the seam before saying so.
        await holdSeam(effect, event, heldFrom(effect, startedAt));
        return effect.lost(event, 'no answer');
      });
      return await settle(effect, event, settled);
    } finally {
      calling(effect, null);
    }
  };

  /** A call started and not settled (found at boot, or left in doubt by a settle nothing recorded): ask the terminal what happened, bounded like a call, else hold the seam and settle it lost. Never sent again. */
  const recoverAtMostOnce = async (effect: AnyStationEffect & { readonly delivery: 'at most once' }, event: StoredEvent, why: 'station restarted' | 'no answer') => {
    const settled = await onSeam(effect, async () => {
      const inquire = effect.inquire?.bind(effect);
      if (inquire !== undefined) {
        let known: Awaited<ReturnType<typeof inquire>> | typeof TIMED_OUT;
        try {
          known = await timed(effect, inquire(event as never, deps.adapterFor(effect.seam.name) as never), effect.timeoutMs);
        } catch {
          known = 'unknown';
        }
        if (known !== 'unknown' && known !== TIMED_OUT) return known.settled;
      }
      await holdSeam(effect, event, heldFrom(effect, (await store.effectMarks(streamOf(event), effect.name))?.startedAt ?? null));
      return effect.lost(event, why);
    });
    return settle(effect, event, settled);
  };

  /** Wait while a hold is on the effect's seam, polling `idle` and the clock with the backoff; an effect that runs while held goes past it. */
  const waitForSeam = async (effect: AnyStationEffect) => {
    if (effect.whileHeld === 'runs') return;
    for (let attempt = 0; ; attempt += 1) {
      const hold = holds.get(effect.seam.name);
      if (hold === undefined) return;
      if (nowMs() - Date.parse(hold.since) >= hold.effect.holdAfterNoAnswerMs) {
        await releaseSeam(effect.seam.name);
        return;
      }
      const idle = hold.effect.idle?.bind(hold.effect);
      if (idle !== undefined) {
        const free = await idle(deps.adapterFor(effect.seam.name) as never).catch(() => false);
        if (free) {
          await releaseSeam(effect.seam.name);
          return;
        }
      }
      if (hold.effect !== effect) mark(effect, `waiting for the ${effect.seam.name} to be free`, hold.since);
      await sleeping(effect, deps.after(Math.min(backoff(attempt), hold.effect.holdAfterNoAnswerMs)));
    }
  };

  // ---------------------------------------------------------------------------
  // The loops.

  /** Read through a call: an append during the drain sets it, which the loop's own narrowing cannot see. */
  const dirty = (s: { readonly dirty: boolean }) => s.dirty;
  /** Read through a call too: a settle in the loop's last run sets it. */
  const stopped = (s: { readonly stopped: unknown }) => s.stopped !== null;

  const sleeping = async (effect: AnyStationEffect, wait: Promise<void>) => {
    const s = state.get(effect.name);
    if (s !== undefined) s.working = false;
    settleIdle();
    try {
      await wait;
    } finally {
      if (s !== undefined) s.working = true;
    }
  };

  const drain = async (effect: AnyStationEffect) => {
    const s = state.get(effect.name);
    if (s === undefined) return;
    if (s.running) {
      s.dirty = true;
      return;
    }
    s.running = true;
    s.working = true;
    try {
      if (s.stopped !== null) return;
      for (let crashed = s.inFlight[0]; crashed !== undefined; crashed = s.inFlight[0]) {
        const done = effect.delivery === 'at least once' ? await runAtLeastOnce(effect, crashed, true) : await recoverAtMostOnce(effect, crashed, 'station restarted');
        s.inFlight.shift();
        if (!done) {
          notRecorded(effect, crashed);
          return;
        }
        recorded(effect);
      }
      do {
        s.dirty = false;
        for (const stream of own) {
          for (;;) {
            if (stopped(s)) return;
            const marks = await store.effectMarks(stream, effect.name);
            const event = await nextEvent(effect, stream, (marks?.settled ?? 0) as Sequence | 0);
            if (event === null) break;
            count(effect, await waitingAfter(effect, stream, (event.sequence - 1) as Sequence | 0));
            if (await settledBefore(effect, event)) {
              await skipTo(effect, stream, event.sequence);
              continue;
            }
            // Started and not settled: the call may have gone out, so at most once it is never made again, only recovered.
            const inDoubt = (marks?.started ?? 0) >= event.sequence;
            const done = effect.delivery === 'at least once' ? await runAtLeastOnce(effect, event, inDoubt) : inDoubt ? await recoverAtMostOnce(effect, event, 'no answer') : await runAtMostOnce(effect, event);
            // Nothing recorded it: try again on the loop's own timer, or at the next append, rather than spin on it.
            if (!done) {
              notRecorded(effect, event);
              return;
            }
            recorded(effect);
          }
        }
        count(effect, 0);
        recorded(effect);
      } while (dirty(s));
    } catch (error) {
      warn(`the station effect '${effect.name}' stopped: ${String(error)}; it carries on at the next append, or by itself after a backoff`);
      notRecorded(effect, null);
    } finally {
      s.running = false;
      s.working = false;
      settleIdle();
    }
  };

  /**
   * An event nothing recorded (its settle refused or thrown, its recovery too):
   * staff see it (`status`), and the loop tries again by itself on the backoff,
   * so an idle kiosk still ends the charge in a bill, a park or a recorded
   * refusal. At most once the retry only records or recovers; it never calls
   * the seam again. A stopped loop waits for the restart.
   */
  const notRecorded = (effect: AnyStationEffect, event: StoredEvent | null) => {
    const s = state.get(effect.name);
    if (s === undefined || s.stopped !== null) return;
    if (s.unrecorded === null) {
      s.unrecorded = { line: event === null ? 'not recorded yet: trying again' : `the answer to '${event.kind}' ${event.eventId} is not recorded yet: trying again`, since: clock() };
      notify();
    }
    if (s.retrying) return;
    s.retrying = true;
    const wait = backoff(s.tries);
    s.tries += 1;
    void deps
      .after(wait)
      .then(() => {
        s.retrying = false;
        return drain(effect);
      })
      .catch((error: unknown) => {
        warn(`the station effect '${effect.name}' could not try again: ${String(error)}`);
      });
  };
  const recorded = (effect: AnyStationEffect) => {
    const s = state.get(effect.name);
    if (s === undefined || s.unrecorded === null) return;
    s.unrecorded = null;
    s.tries = 0;
    notify();
  };

  const wakeAll = () => {
    if (!started) return;
    for (const effect of deps.effects) void drain(effect);
  };

  const settleIdle = () => {
    if (idleWaiters.length === 0 || [...state.values()].some((s) => s.working)) return;
    // Answer after a macrotask, and only if still nothing works: a call answering in a microtask is work, not idleness.
    setTimeout(() => {
      if ([...state.values()].some((s) => s.working)) return;
      const waiting = idleWaiters;
      idleWaiters = [];
      for (const resolve of waiting) resolve();
    }, 0);
  };

  return {
    async start() {
      const streams = await store.ownStreams();
      own = streams.map((each) => each.stream);
      for (const effect of deps.effects) {
        const marked = await Promise.all(streams.map(async ({ stream, head }) => ({ stream, head, marks: await store.effectMarks(stream, effect.name) })));
        if (marked.every(({ marks }) => marks === null)) {
          // A new effect never acts on history. One marked before a roll walks the new stream from its start.
          for (const { stream, head } of marked) await skipTo(effect, stream, head);
          continue;
        }
        for (const { stream, marks } of marked) {
          if (marks === null) continue;
          if (effect.delivery === 'at most once' && marks.heldSince !== null) {
            await keepHold({ effect, stream, event: await eventAt(stream, marks.started as Sequence), since: marks.heldSince });
          }
          if (marks.started <= marks.settled) continue;
          const event = await eventAt(stream, marks.started as Sequence);
          if (event === undefined) {
            // A forgotten attempt may still be live on the terminal: hold the seam, then move past it.
            if (effect.delivery === 'at most once') {
              const since = heldFrom(effect, marks.startedAt);
              await store.holdEffect(stream, effect.name, since);
              await keepHold({ effect, stream, event: undefined, since });
            }
            await store.markEffect(stream, effect.name, 'settled', marks.started as Sequence);
            continue;
          }
          // `started` also moves past events the effect skips; nothing was in flight on one of those.
          if (!kinds(effect).has(event.kind) || (await settledBefore(effect, event))) {
            await store.markEffect(stream, effect.name, 'settled', event.sequence);
            continue;
          }
          // The effect's own loop takes it first, so a device that keeps it waiting holds no other effect.
          state.get(effect.name)?.inFlight.push(event);
        }
      }
      started = true;
      wakeAll();
    },
    appended(events) {
      for (const [seam, hold] of [...holds]) {
        const unlocks = hold.effect.unlocks?.bind(hold.effect);
        const held = hold.event;
        let frees = false;
        try {
          frees = events.some((event) => hold.effect.unlockOn.some((kind) => kind.kind === event.kind) && (unlocks === undefined || (held !== undefined && unlocks(held, event))));
        } catch (error) {
          warn(`the station effect '${hold.effect.name}' could not tell whether an append frees the ${seam}: ${String(error)}`);
        }
        if (frees) void releaseSeam(seam);
      }
      // A loop in a retry or behind a held seam reads its backlog only when it moves on: count the new ones now.
      if (started)
        for (const effect of deps.effects) {
          const takes = kinds(effect);
          const more = events.filter((event) => takes.has(event.kind)).length;
          const s = state.get(effect.name);
          if (more > 0 && s !== undefined && s.running) count(effect, s.waiting + more);
        }
      wakeAll();
    },
    idle: () =>
      new Promise<void>((resolve) => {
        idleWaiters.push(resolve);
        settleIdle();
      }),
    status: () =>
      deps.effects.map((effect) => {
        const s = state.get(effect.name);
        const stuck = s?.stopped ?? s?.unrecorded ?? null;
        return { effect: effect.name, seam: effect.seam.name, waiting: s?.waiting ?? 0, held: stuck?.line ?? s?.held ?? null, since: stuck?.since ?? s?.since ?? null, unrecorded: stuck !== null, calling: s?.calling ?? null, reached: s?.reached ?? null };
      }),
  };
}
