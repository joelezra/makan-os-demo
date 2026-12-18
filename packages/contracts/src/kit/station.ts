import type { StationKindName } from '../client.ts';
import type { BusinessDay, KindTraits, StoredEvent } from '../envelope.ts';
import type { CommandId, Instant, OutletId, Sequence, Series, StationId } from '../ids.ts';
import type { AnyCommandKind } from './command.ts';
import type { AnyEventKind } from './event.ts';
import type { z } from 'zod';
import type { AnyProjection, RowOf } from './projection.ts';
import type { AnyDeclaration, CommandKindsOf, EventKindsOf } from './feature.ts';
import type { AdapterOf, AnySeam } from './seam.ts';

/**
 * The station's half of the kit (docs/design/2026-11-06-pos-architecture/RATIONALE.md):
 * trading mode, command authority, station context, station kinds, the adapter
 * check (F16) and settings. packages/station's runtime stamps the context and
 * the trading stamp on every event it appends; the cloud envelope and its
 * projection filter gain the trading stamp with station sync.
 */

// ---------------------------------------------------------------------------
// Trading mode (RATIONALE 3.4) [risk]

/** An outlet's trading mode, set when the outlet is added and fixed after: a test outlet never turns live. */
export const TRADING_MODES = ['live', 'test'] as const;
export type TradingMode = (typeof TRADING_MODES)[number];

/**
 * A test outlet's epoch: `wipe test outlet` closes the current one and opens
 * the next. A wipe never deletes (Joel 2026-11-06, Q5): the closed epoch's
 * events stay in the log, and the runtime filter hides them from every view.
 */
export type TestEpoch = number & { readonly __brand: 'TestEpoch' };

/** A test outlet's epoch until its first wipe. */
export const FIRST_TEST_EPOCH = 1 as TestEpoch;

/** The trading fact an outlet-scoped event carries: a test event names the epoch it was made in. */
export type TradingStamp = { readonly mode: 'live' } | { readonly mode: 'test'; readonly epoch: TestEpoch };

/**
 * What `OutletFields` (envelope.ts) gains: every outlet-scoped event carries
 * the trading stamp of its outlet, stamped by the executor, never by a decider.
 */
export interface TradingFields {
  readonly trading: TradingStamp;
}

/**
 * Which events a projection or a process reads. Absent means `live`: a
 * consumer that says nothing never sees a test sale (reports, points, visits,
 * e-invoice, the landlord feed, AutoCount). The station's own working views
 * (KDS board, token register, kitchen path) and the "test sales" view say `all`.
 * `every epoch` sees every test epoch too: only the station's own business
 * day, which a wipe of a test outlet must not reset.
 */
export type Trading = 'live' | 'all' | 'every epoch';

/** The field `defineProjection` and `defineProcess` gain. */
export interface ReadsTrading {
  readonly trading?: Trading;
}

/**
 * Whether a consumer that reads `trading` sees an event stamped `stamp`, given
 * its outlet's current test epoch. The one filter, applied by the runtime: a
 * live event is seen by all; a test event by `every epoch`, and by `all` only
 * while its epoch is the outlet's current one.
 */
export function seesTrading(reads: Trading | undefined, stamp: TradingStamp, currentEpoch: TestEpoch | undefined): boolean {
  if (stamp.mode === 'live') return true;
  // A station's own day (the open day and the orders it answered) is no sale: a wipe of a test outlet must not reopen a day it closed.
  if (reads === 'every epoch') return true;
  return reads === 'all' && currentEpoch !== undefined && stamp.epoch === currentEpoch;
}

// ---------------------------------------------------------------------------
// Where a command is decided (RATIONALE 3.1)

/**
 * `cloud`: the group runtime decides it, as every command today (the default).
 * `station`: the station that issues it decides it against its own event
 * store, offline if need be (ADR 0006), and appends to its own stream.
 */
export type CommandAuthority = 'cloud' | 'station';

/** The fields `defineCommand` gains; absent means `cloud`. */
export interface DecidedAt {
  readonly authority?: CommandAuthority;
  /**
   * Body fields a station fills from a device as it decides the command, by
   * seam name (`{ reading: 'scale' }`): the device's reading is decided,
   * whatever the caller sent, so no person types it (mvp.md rule 10).
   */
  readonly fromDevice?: Readonly<Record<string, string>>;
  /**
   * Whether a station runs the command while its business day is closed:
   * `refused` (the default, so a sale command forgotten in review is refused
   * on a closed day) or `runs` (the day steps, the KDS, a tender already in
   * flight, ending a draft). business-day-close.md section 2.
   */
  readonly whenClosed?: 'refused' | 'runs';
}

/** Whether a station command runs on a closed business day, defaults applied. */
export function whenClosedOf(command: DecidedAt): 'refused' | 'runs' {
  return command.whenClosed ?? 'refused';
}

/**
 * The outlet and business day an outlet-scoped kind a station raises is
 * emitted with: the station's own, from the context the station executor
 * hands the command; on a closed day, the closed day (a KDS bump after the
 * close still belongs to it). Throws for a command decided anywhere else, or
 * before the station opened its first day.
 */
export function atStation(command: { readonly kind: string; readonly stationContext?: StationContext }): { readonly outletId: OutletId; readonly businessDay: BusinessDay } {
  const at = command.stationContext;
  if (at === undefined) throw new Error(`'${command.kind}' is decided at a station, and this one was not`);
  if (at.businessDay === null) throw new Error(`'${command.kind}' was decided before the station opened a business day`);
  return { outletId: at.outletId, businessDay: at.businessDay };
}

/** The authority of a command kind, defaults applied. */
export function authorityOf(command: AnyCommandKind & DecidedAt): CommandAuthority {
  return command.authority ?? 'cloud';
}

/**
 * T09: a `station` command emits only station-raised kinds; a `cloud` command
 * emits none. Resolves to `true` when the manifest holds it, else to the
 * offending event kinds, so `declareFeature` can require `StationEmitsCheck<D> extends true`.
 */
export type StationEmitsCheck<D extends AnyDeclaration> = {
  readonly [K in keyof D['commands']]: D['commands'][K] extends { readonly command: infer C; readonly emits: readonly (infer E)[] }
    ? C extends { readonly authority: 'station' }
      ? Exclude<E, StationRaisedKindOf<D>>
      : Extract<E, StationRaisedKindOf<D>>
    : never;
}[keyof D['commands']] extends never
  ? true
  : { readonly 'T09 station commands emit only station-raised kinds': true };

type StationRaisedKindOf<D extends AnyDeclaration> = Extract<EventKindsOf<D>, { readonly traits: { readonly stationRaised: true } }>['kind'];

/** The traits of a kind a station raises about its outlet; `salePath` and `money` added where the kind is on the sale path. */
export const STATION_KIND = { scope: 'outlet', stationRaised: true, salePath: false, money: false } as const satisfies KindTraits;
export const SALE_KIND = { scope: 'outlet', stationRaised: true, salePath: true, money: true } as const satisfies KindTraits;

// ---------------------------------------------------------------------------
// The station runtime's context (RATIONALE 3.1)

/**
 * What the station runtime knows from its binding and its open business day,
 * and stamps on every event it appends. A decider reads it as state (to refuse
 * a sale on a closed day), never writes it into a payload.
 */
export interface StationContext {
  readonly stationId: StationId;
  readonly kind: StationKindName;
  readonly outletId: OutletId;
  readonly trading: TradingStamp;
  /** Where the outlet's day is dated: its market's zone and the auto-close time its binding holds (`reportingHour`, B1). */
  readonly place: DayPlace;
  /** The series its store writes (the store's owner, fnb-pos station-stream-epoch.md 2.2): from series 2 on, its receipt numbers carry it after its receipt letters (`A2`). */
  readonly series: Series;
  /** Its receipt letters as `set station` gave them (`A`), null for a station with none: it prints no receipt (its bills are refused `no receipt letters`). */
  readonly stationCode: string | null;
  /** The station's open business day: every event it appends is stamped with it, closed or not; null only before the station opens its first. */
  readonly businessDay: BusinessDay | null;
  /** `closed` from a close until the auto-close time opens the next day, or a manager reopens it: the executor then refuses a command declared `whenClosed: 'refused'`. */
  readonly day: 'open' | 'closed';
  /** When the open day ends (the auto-close time), null before the first open: the station's timer runs the day steps then. */
  readonly endsAt: Instant | null;
}

/** What dates an outlet's business day: the zone of its market and its auto-close time. */
export interface DayPlace {
  readonly utcOffsetMinutes: number;
  readonly timezone: string;
  readonly reportingHour: number;
}

/**
 * How the station runtime keeps its business day (business-day-close.md
 * sections 2 and 3), declared by the one feature that owns it: the runtime
 * reads the open day from `projection` and runs the steps `next` names
 * before any other command, so no person issues them and no shell names them.
 */
export interface StationDayJoin {
  /** One row per station, keyed by its station id: the open day and the orders the station has answered. */
  readonly projection: AnyProjection;
  /** The event kind that opens a day: the executor stamps it with the day its payload opens (`dayOf`, dated in the station's place), every other event with the open day. */
  readonly opens: AnyEventKind;
  dayOf(opened: unknown, place: DayPlace): BusinessDay;
  /** What the runtime answers a command it refuses on a closed day (`whenClosed: 'refused'`). */
  readonly closedRefusal: string;
  /** The open day the row holds, or null before the station's first. */
  openDay(row: object | undefined): { readonly businessDay: BusinessDay; readonly day: 'open' | 'closed'; readonly endsAt: Instant } | null;
  /** The cloud's event kinds that are a manager's orders: the runtime reads only these from what the station holds. */
  readonly orders: readonly AnyEventKind[];
  /** The highest order sequence the station has answered (0 before any): the runtime reads only the orders after it, so a step costs the same however long the held history. */
  cursorOf(row: object | undefined): Sequence | 0;
  /**
   * The next day step due, or null when none is: open the first day, close
   * and end the day at its end, apply a manager's order the station has not
   * answered. `held` is the orders (`orders`) for the station's outlet it
   * holds after `cursorOf(row)`, oldest first; `head` the last sequence of
   * the station's own stream. The command id makes a step seen twice a replay.
   */
  next(at: { readonly row: object | undefined; readonly now: Instant; readonly place: DayPlace; readonly held: readonly StoredEvent[]; readonly head: Sequence | 0 }): DayStep | null;
}

/** What a station reads of the cloud's events it holds: those of `kinds` after the sequence `after`, at `outletId` when one is named, oldest first. */
export interface HeldRead {
  readonly kinds: readonly string[];
  readonly after: Sequence | 0;
  readonly outletId?: OutletId;
}

export interface DayStep {
  readonly kind: string;
  readonly body: unknown;
  readonly commandId?: CommandId;
}

/** A command a station reaction issues: one of its `issues` kinds, with that kind's body, and the key that names it (the runtime derives the command id from the reaction's name and the key). */
export type StationIssue<C extends AnyCommandKind> = C extends AnyCommandKind ? { readonly kind: C['kind']; readonly body: z.input<C['schema']>; readonly key: string } : never;

/**
 * Work a feature's station owes on the state it holds (business-day-close.md
 * B6: a close ends the drafts of the closed day). The station runtime asks
 * `owed` before every command and at boot, before the next day step, with
 * the row of `reads` keyed by the station id, the station context and the
 * station's clock (`now`), and issues the first command it names, as the station's device, until it names
 * none. Due from state, never from an event seen once, so a station stopped
 * between the event and the step still takes it at its next boot. The command
 * id is derived from (`name`, `key`), so a step issued twice is a replay.
 * A command the station refuses, or one owed again after it ran, is logged
 * and its key skipped until the station restarts: one bad row never stops
 * the station's sales or the rest of what the reaction owes.
 * The runtime also asks after every peer batch it ingests and on its 1 s
 * tick, so work due from the clock (30 s with no answer from the KDS) is
 * taken with no command and no event to start it.
 * Station only: the cloud never runs one, on ingest or on replay.
 */
export interface StationReaction<P extends AnyProjection = AnyProjection, C extends AnyCommandKind = AnyCommandKind> {
  readonly name: string;
  readonly intent: string;
  /** A projection keyed by the station id: one the station raises, or one that also folds cloud kinds the station holds (rebuilt from them and its own stream at each ask). */
  readonly reads: P;
  readonly issues: readonly C[];
  /** The station kinds it runs on, when not every kind: the runtime never reads its row on another, so a kiosk's work costs a KDS nothing. */
  readonly runsOn?: readonly StationKindName[];
  /**
   * For a reaction whose command leaves the row it reads as it was: an issue
   * whose derived command already ran is settled, skipped with no log, where
   * any other reaction's issue owed again after it ran is logged and skipped.
   */
  readonly settledOnceRun?: true;
  /** Who its commands are issued as: the station's device unless this names a system process (a park window's abandon). */
  readonly actor?: StationIssuer;
  /** Every command owed now, first due first; empty when none is. `now` is the station's clock, for work due at a time (a park window's end); it never reaches a decider. */
  owed(row: RowOf<P> | undefined, context: StationContext, now: Instant): readonly StationIssue<C>[];
}

/** A system process a station effect or reaction issues its commands as, in place of the station's device. */
export interface StationIssuer {
  readonly kind: 'system';
  readonly process: string;
}

export type AnyStationReaction = StationReaction;

export function defineStationReaction<P extends AnyProjection, const C extends AnyCommandKind>(spec: StationReaction<P, C>): StationReaction<P, C> {
  return Object.freeze({ ...spec });
}

// ---------------------------------------------------------------------------
// Station kinds (ADR 0007, RATIONALE 3.2)

/** A station kind as packages/station/src/kinds/* declares it: the seams it needs and who may act on it. */
export interface StationKindDecl<K extends StationKindName = StationKindName> {
  readonly kind: K;
  readonly intent: string;
  /** The seam names (`seam.name`) of its own devices; the station adds every kind's seams and its effects', and opens no sales while one has no adapter that starts. */
  readonly seams: readonly string[];
  readonly actorKinds: readonly ('customer' | 'member' | 'staff' | 'device')[];
}

export function defineStationKind<const K extends StationKindName>(decl: StationKindDecl<K>): StationKindDecl<K> {
  return decl;
}

// ---------------------------------------------------------------------------
// Seams on a station: which adapter, and the live rule (RATIONALE 3.4, F16) [risk]

/** What a seam port declares beside `defineSeam`: whether a wrong adapter costs money, and which shell runs its real adapters. */
export interface SeamTraits {
  readonly pays: boolean;
  /** `device`: seams/<s>/device, composed by packages/station; `cloud`: seams/<s>/adapters, composed by packages/cloud. */
  readonly runsOn: 'device' | 'cloud';
}

/** A station's adapter per seam, by the names the seam's adapters part lists (`emulator` or a real one's). Set by a manager, per station. */
export type ChosenAdapters = Readonly<Record<string, string>>;

/** Each chosen device adapter's own settings, by seam name: what its `realAdapter` env schema reads (the cloud link's origin, a cable's address). */
export type AdapterSettingsBySeam = Readonly<Record<string, Readonly<Record<string, string>>>>;

/**
 * A seam as a station runs it (seams/<s>/port/station.ts, composed by
 * packages/station's generated ports.gen.ts): its port, its traits, and the
 * offline adapter, what the station holds when the adapter its binding picks
 * cannot start. The offline adapter answers as hardware that is not there
 * (a scale that reads nothing, a printer that is offline), never as one that
 * works, and the station opens no sales while it holds one.
 */
export interface StationPort<S extends AnySeam> {
  readonly seam: S;
  readonly traits: SeamTraits;
  readonly offline: AdapterOf<S>;
}

export type AnyStationPort = StationPort<AnySeam>;

export function defineStationPort<S extends AnySeam>(port: StationPort<S>): StationPort<S> {
  return port;
}

/** A real adapter's own mode, where the hardware has one (the GHL terminal's test host). */
export type AdapterMode = 'live' | 'test';

export type AdapterCheck = { readonly ok: true } | { readonly ok: false; readonly problems: readonly string[] };

/**
 * F16: on a live outlet every seam runs a real adapter in its live mode; on a
 * test outlet anything goes. The station runs it at start and at every
 * settings change and opens no sales while it fails; `set station adapters`
 * runs it to refuse.
 */
export function checkAdapters(trading: TradingMode, chosen: ChosenAdapters, seams: readonly { readonly seam: AnySeam; readonly traits: SeamTraits; readonly modeOf: (adapter: string) => AdapterMode | 'emulator' }[]): AdapterCheck {
  const problems: string[] = [];
  for (const { seam, traits, modeOf } of seams) {
    const adapter = chosen[seam.name];
    if (adapter === undefined) {
      problems.push(`${seam.name} has no adapter chosen`);
      continue;
    }
    if (trading === 'test') continue;
    const costs = traits.pays ? ', where a wrong adapter costs money' : '';
    switch (modeOf(adapter)) {
      case 'live':
        break;
      case 'emulator':
        problems.push(`${seam.name} runs its emulator on a live outlet${costs}`);
        break;
      case 'test':
        problems.push(`${seam.name} runs ${adapter} in its test mode on a live outlet${costs}`);
        break;
    }
  }
  return problems.length === 0 ? { ok: true } : { ok: false, problems };
}

// ---------------------------------------------------------------------------
// Settings that flow down (ADR 0012, RATIONALE 3.5)

/** One feature's outlet settings with their defaults; the station runtime merges every feature's into the outlet's settings document. */
export interface FeatureSettings<Name extends string, S extends Readonly<Record<string, unknown>>> {
  readonly feature: Name;
  readonly defaults: S;
  /** One line per setting for the command center's form and the showroom (F13). */
  readonly words: { readonly [K in keyof S]: string };
}

export function defineSettings<const Name extends string, const S extends Readonly<Record<string, unknown>>>(spec: FeatureSettings<Name, S>): FeatureSettings<Name, S> {
  return spec;
}

/** The outlet's settings document as a station holds it: versioned, applied at a safe point, never mid-order. */
export interface SettingsDocument {
  readonly outletId: OutletId;
  readonly version: number;
  readonly byFeature: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

/** The commands of a feature that a station decides: what the CLI routes to `--station` and the station runtime registers. */
export type StationCommandsOf<D extends AnyDeclaration> = Extract<CommandKindsOf<D>, { readonly authority: 'station' }>;
