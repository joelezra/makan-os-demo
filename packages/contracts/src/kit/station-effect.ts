import { z } from 'zod';
import type { StoredEvent } from '../envelope.ts';
import { EventId, type Instant } from '../ids.ts';
import type { AnyCommandKind } from './command.ts';
import type { AnyEventKind, EventOf } from './event.ts';
import type { AnyProjection, RowOf } from './projection.ts';
import type { AnyOneTimeValue, OneTimeValue } from './one-time-value.ts';
import type { AdapterOf, AnySeam } from './seam.ts';
import type { StationKindName } from '../client.ts';
import type { StationContext, StationIssue, StationIssuer } from './station.ts';

/**
 * A station effect: the station's twin of the cloud's process manager
 * (process.ts). An event of the station's own stream in, one seam call, the
 * settling command out. Used for the receipt and the kitchen slip (printer)
 * and the card charge, void and refund (card terminal).
 *
 * Why not a station reaction (station.ts): reactions run inside the
 * executor's one-at-a-time queue, before every command. A seam call there (a
 * printer taking 3 s, a terminal taking 60 s) would hold every sale behind it.
 * An effect runs in its own loop, off the queue, and only its settling command
 * goes through the executor, as the station's `device` actor.
 *
 * The record that the effect happened is the settling command's events in the
 * station's own stream: its command id is derived from (effect name, trigger
 * event id), so before any seam call the runtime asks the store whether that
 * command ran (byCommand), and if it did, makes no call. Two marks per effect
 * per own stream in the station event store keep its place (`EffectMarks`):
 * `started`, written and on disk once the seam is free and before its call,
 * and `settled`, after the settling command. The effect walks the own streams
 * oldest first, so an event left on a closed series runs before the
 * current stream's.
 * A new effect's marks start at every own stream's head, so it never acts on history.
 *
 * A refused settling command (at least once, one that throws too: a full
 * disk) never settles silently: the runtime issues the command `refused`
 * names, which records the refusal (EffectRefusal) as an event of the
 * station's own stream, and only then marks the event settled. Its command id
 * is derived from (effect name, trigger event id, refused), so it is a done
 * mark too. At most once a throw decided nothing, so no refusal is recorded:
 * the event stays in doubt. If nothing records it, the event is not settled:
 * at most once the next run (the loop's own retry on the effect backoff, the
 * next append, or the boot) recovers it through `inquire` or `lost` with the
 * seam held, never calling the seam again; at least once the effect's loop
 * stops, its status saying why, until the station restarts.
 *
 * Delivery:
 * - `at least once` (printing): an event started and not settled when the
 *   station stopped is run again at boot, with `afterCrash: true`, so the
 *   document can say "POSSIBLE DUPLICATE". The adapter gets the event id as its
 *   idempotency key; a printer that cannot dedupe may print a second copy.
 * - `at most once` (a card charge, a void, a refund: the GHL terminal has no
 *   idempotency key, so a resend may charge twice): such an event is never run
 *   again. At boot it goes to `inquire` when declared, else to `lost`, and
 *   its seam is held (`holdAfterNoAnswerMs`).
 *
 * Order: one loop per effect, events in stream order. `{ retry }` holds that
 * effect's queue (the slips come out in order) with backoff; other effects go
 * on. A throw from `run` (the event cannot be made into a call: a bug, a bad
 * payload) goes straight to `fallback` and never holds the queue; for at most
 * once only a throw before any adapter call does, and one after the call went
 * out counts as no answer (`lost`). One call at a time per seam: every effect
 * takes the seam's lock around its adapter call.
 *
 * Station only: the cloud never runs one, on ingest or on replay.
 */
export type EffectDelivery = 'at least once' | 'at most once';

/**
 * The one settling command (its events are the done mark), or none. Never two:
 * a stop between them would leave the second unissued forever, since the first
 * already marks the event done.
 */
export type EffectSettles<C extends AnyCommandKind> = readonly [] | readonly [StationIssue<C>];

/** What `run` hands the runtime: the settling command, or a hardware reason to try again. */
export type EffectAnswer<C extends AnyCommandKind> =
  | { readonly settled: EffectSettles<C> }
  /** The hardware is not ready (paper out, offline): try again with backoff. Staff read `why` (station.effects()). At least once only. */
  | { readonly retry: string };

/** A fact of a refused settle: a declared name (an effect, an event or command kind) or a refusal, never a value typed by a person. */
const RefusalFact = z.string().min(1).max(120);

/**
 * A settling command the station refused, as the runtime hands it to
 * `refused`: which effect, the event it was settling, the command and its
 * refusal. The recording command's body carries it whole.
 */
export const EffectRefusal = z.object({
  effect: RefusalFact.brand<'EffectName'>(),
  settling: z.object({ eventId: EventId, kind: RefusalFact.brand<'EventKindName'>() }),
  command: RefusalFact.brand<'CommandKindName'>(),
  refusal: RefusalFact.brand<'Refusal'>(),
});
export type EffectRefusal = z.infer<typeof EffectRefusal>;

/** What `run` knows beside the event. */
export interface EffectRun<P extends AnyProjection> {
  readonly context: StationContext;
  /** At least once only: this event was started before the station stopped and never settled; the call may already have happened. */
  readonly afterCrash: boolean;
  /** Tell the station the call has reached the device (a sale frame written whole): what it reports as `reached`, so a pay screen counts the device's own wait from it. Once, and only while the call is under way. */
  sent(): void;
  /** A projection's rows as the station sees them now (station.executor.rows), for one the effect lists in `reads` only. */
  rows<R extends P>(projection: R): Promise<ReadonlyMap<string, RowOf<R>>>;
  /** Keep a one-time value the effect `gives` under a record id, in the station's memory only; null says there is none for that record, so whoever waits on it stops waiting. */
  give<T>(value: OneTimeValue<T>, key: string, held: T | null): void;
  /** A one-time value the effect `takes`, under a record id: what was given, or null when none was or `waitMs` of station time passes first. */
  take<T>(value: OneTimeValue<T>, key: string, waitMs: number): Promise<T | null>;
  /** Where the group's public site is (its origin and the group), so a link on paper opens it; null with no cloud to send a diner to. */
  readonly siteOrigin: { readonly origin: string; readonly groupId: string } | null;
}

interface EffectBase<E extends AnyEventKind, S extends AnySeam, C extends AnyCommandKind, P extends AnyProjection> {
  readonly name: string;
  readonly intent: string;
  /** Station-raised kinds of the station's own stream. */
  readonly on: readonly E[];
  readonly seam: S;
  /** The station kinds it runs on (a receipt prints on the kiosk, not the KDS): each of them runs its seam, so a binding of that kind must pick an adapter for it (F16). */
  readonly kinds: readonly StationKindName[];
  /** Station commands of the declaring feature, `whenClosed: 'runs'`; every answer issues one, and its events are the done mark. */
  readonly issues: readonly C[];
  /**
   * Who the settling commands are issued as: the station's device unless this
   * names a system process, for a command no device may issue (a void the
   * kiosk sends by itself). The registry refuses an actor a command does not allow.
   */
  readonly actor?: StationIssuer;
  /**
   * While an at-most-once call holds the seam: `waits` (the default) until the
   * hold ends; `runs` goes past it, still one call at a time, for a read-only
   * call that may be what frees it (asking a terminal what it heard).
   */
  readonly whileHeld?: 'waits' | 'runs';
  /**
   * Projections the effect reads as it builds the call: its own (a reprint reads
   * the bill it reprints) or one its feature consumes from the cloud (the menu's
   * item names on a slip). Read-only; never a record.
   */
  readonly reads?: readonly P[];
  readonly gives?: readonly AnyOneTimeValue[];
  readonly takes?: readonly AnyOneTimeValue[];
  /** The one seam call. The adapter call is bounded by `timeoutMs`; the idempotency key is `event.eventId`. */
  run(event: EventOf<E>, adapter: AdapterOf<S>, at: EffectRun<P>): Promise<EffectAnswer<C>>;
  /** How long one adapter call may take before it counts as unanswered. */
  readonly timeoutMs: number;
  /**
   * What to issue when `run` throws, or (at least once) when it has retried past
   * `giveUpAfterMs`. At most once: only for a throw before any adapter call, and
   * `lastRetry` is always null. Pure.
   */
  fallback(event: EventOf<E>, lastRetry: string | null): EffectSettles<C>;
  /**
   * The command that records a refused settling command (one of `issues`,
   * whose events say what is still owed: a charge whose answer was refused
   * still owes a bill or a void). Issued before the event is marked settled;
   * nothing settles it silently. Pure.
   */
  refused(event: EventOf<E>, refusal: EffectRefusal): EffectSettles<C>;
}

export interface AtLeastOnceEffect<E extends AnyEventKind, S extends AnySeam, C extends AnyCommandKind, P extends AnyProjection> extends EffectBase<E, S, C, P> {
  readonly delivery: 'at least once';
  /** Retried longer than this since the event's time: `fallback` is issued and the effect moves on. A timeout counts as a retry and frees the seam. */
  readonly giveUpAfterMs: number;
  /**
   * What the settling command's id is derived from: the trigger event (the
   * default), or the settling issue's `key`, for an effect whose events can
   * name the same thing twice (an order ended after its voucher came off):
   * the second settle under that key is a replay, so it is recorded once. The
   * runtime cannot tell before the call that a key settled, so a restart
   * calls the seam again: only for a seam call that is safe to repeat.
   */
  readonly settlesBy?: 'event' | 'key';
}

export interface AtMostOnceEffect<E extends AnyEventKind, S extends AnySeam, C extends AnyCommandKind, P extends AnyProjection> extends EffectBase<E, S, C, P> {
  readonly delivery: 'at most once';
  /**
   * Never `{ retry }`: the answer must settle (confirmed, declined, unresolved).
   * `hold: true` holds the seam as a call with no answer does (written down
   * before the settling command, `holdAfterNoAnswerMs`, `idle`, `unlockOn`):
   * for a device that answers unresolved by itself (the X990 at its rail
   * timeout), so the next charge never meets a terminal still on the old one,
   * and the settling command keeps the device's own why.
   */
  run(event: EventOf<E>, adapter: AdapterOf<S>, at: EffectRun<P>): Promise<{ readonly settled: EffectSettles<C>; readonly hold?: true }>;
  /**
   * The call may have gone out and no answer was recorded: the station stopped
   * mid-call, or the call ran past `timeoutMs`. Nobody can tell whether money
   * moved, so this settles it as unresolved (payments parks the attempt). Also
   * issued when `run` throws after the adapter call went out ('no answer'). Pure.
   */
  lost(event: EventOf<E>, why: 'station restarted' | 'no answer'): EffectSettles<C>;
  /** Asked before `lost` when the hardware can say what happened to a call (a last-transaction inquiry); 'unknown' falls through to `lost`. */
  inquire?(event: EventOf<E>, adapter: AdapterOf<S>): Promise<{ readonly settled: EffectSettles<C> } | 'unknown'>;
  /**
   * How long the seam stays held after a call got no answer: it ran past
   * `timeoutMs`, threw after the call went out, or a restart sent the
   * started-but-unsettled call to `lost`. The hold is written down
   * (EffectMarks.heldSince) before `lost` is issued, so it survives a restart:
   * at boot a held effect stays held until `heldSince + holdAfterNoAnswerMs`.
   * Released sooner when `idle` answers true, polled with the backoff, or an
   * event of `unlockOn` is appended that `unlocks` accepts (a late answer for
   * the same attempt, a staff `mark terminal free`). A void never starts over a
   * charge still live on the terminal, and every hold ends by time.
   */
  readonly holdAfterNoAnswerMs: number;
  /** Whether the terminal is free now; absent when the hardware cannot say (GHL X990). */
  idle?(adapter: AdapterOf<S>): Promise<boolean>;
  readonly unlockOn: readonly AnyEventKind[];
  /** Whether an appended `unlockOn` event frees the seam held by `locked`; absent, any such event does. Pure. */
  unlocks?(locked: EventOf<E>, appended: StoredEvent): boolean;
}

export type StationEffect<E extends AnyEventKind = AnyEventKind, S extends AnySeam = AnySeam, C extends AnyCommandKind = AnyCommandKind, P extends AnyProjection = AnyProjection> =
  | AtLeastOnceEffect<E, S, C, P>
  | AtMostOnceEffect<E, S, C, P>;

export type AnyStationEffect = StationEffect;

export function defineStationEffect<const E extends AnyEventKind, S extends AnySeam, const C extends AnyCommandKind, P extends AnyProjection = AnyProjection>(spec: StationEffect<E, S, C, P>): StationEffect<E, S, C, P> {
  return Object.freeze({ ...spec });
}

/** Where an effect stands in one of the station's own streams: both 0 or more, `started` never below `settled`. Null where the store has never marked the effect on that stream. */
export interface EffectMarks {
  readonly started: number;
  readonly settled: number;
  /** When `started` last moved, by the station's clock; null before the first. */
  readonly startedAt: Instant | null;
  /**
   * At most once: when the seam hold began (a call with no answer), by the
   * station's clock; null when not held. At boot a held effect stays held until
   * `heldSince + holdAfterNoAnswerMs`, or `idle` or an `unlocks` match first:
   * the terminal may still be waiting for a card on the old amount, and the
   * next diner must not tap on it.
   */
  readonly heldSince: Instant | null;
}

/** What staff see of one effect (station.effects()): a waiting queue, why it is held, and since when. */
export interface EffectStatus {
  readonly effect: string;
  readonly seam: string;
  /** Events of `on` not settled yet. */
  readonly waiting: number;
  /** The last `{ retry }` reason while the queue is held, 'waiting for the <seam> to be free' while an at-most-once seam stays locked, or why the loop stopped on a refusal it could not record; null when running. */
  readonly held: string | null;
  readonly since: Instant | null;
  /**
   * An event of it nothing has recorded: its settling command refused or
   * thrown and the refusal not recorded either (a full disk). The loop tries
   * again by itself; while true a money effect's attempt still owes a bill or a
   * void, and the manager is alerted.
   */
  readonly unrecorded: boolean;
  /** When its seam call now under way went out (the sale frame written), by the station's clock; null while it waits its turn or makes no call. */
  readonly calling: Instant | null;
  /** When the device said that call reached it (a sale frame written whole: a pay screen counts the terminal's own wait from it), by the station's clock; null before, after the call, or for a call that never says so. */
  readonly reached: Instant | null;
}
