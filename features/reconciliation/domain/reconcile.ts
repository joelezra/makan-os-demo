import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { EventId, Instant, Sequence } from '@makan/contracts';
import type { Sen } from '@makan/contracts/client';
import { z } from 'zod';

/**
 * The nightly comparison of one station's business day (fnb-pos
 * docs/spec/nightly-reconcile.md section 3): pure, no I/O and no clock. The
 * cloud run gathers the inputs (the station's `day tallied` events, its own
 * copy of the station's stream, the KDS's view, the settlement statement) and
 * appends the result as `day reconciled` with its envelope (run id, time,
 * outlet, station, day, trigger). A rebuild from the log reproduces every run.
 */

export interface SequenceRange {
  readonly from: Sequence;
  readonly to: Sequence;
}

/** An event kind as a stream records it (`bill issued`): what a tally counts and a count gap names. */
export const KindName = z.string().min(1).brand<'KindName'>();
export type KindName = z.infer<typeof KindName>;

/** The key that matches a confirmed tender to its settlement statement row (mvp.md rule 8). */
export const SettlementKey = z.string().min(1).brand<'SettlementKey'>();
export type SettlementKey = z.infer<typeof SettlementKey>;

/** The payment rails that have a settlement statement. */
export type Rail = 'card' | 'qr';

/** A contiguous run of receipt counters. */
export interface CounterRange {
  readonly from: number;
  readonly to: number;
}

/** The bill and payment figures of a day: what the station tallies and what the cloud's projections recompute, field for field. */
export interface DayFigures {
  readonly bills: { readonly collected: Sen; readonly refunded: Sen };
  readonly payments: {
    readonly card: { readonly count: number; readonly amount: Sen };
    readonly qr: { readonly count: number; readonly amount: Sen };
    readonly cashback: { readonly count: number; readonly amount: Sen };
    readonly parked: number;
    readonly abandoned: number;
  };
}

/**
 * The station's own claim about its day, as a `day tallied` carries it (spec
 * section 2): `close` right after a manager's close or the auto-close, `day
 * end` when events followed the latest tally, `repair` after a re-send.
 */
export interface DayTally extends DayFigures {
  /** The sequence of the `day tallied` event itself. */
  readonly sequence: Sequence;
  readonly reason: 'close' | 'day end' | 'repair';
  /**
   * The earlier tally of the day this one replaces: the station's own audit
   * note. The run never reads it; it reads the latest tally by sequence, which
   * a missing or wrong `replaces` cannot change.
   */
  readonly replaces: Sequence | null;
  readonly range: SequenceRange;
  /** `eventsDigest` over the event ids of the range, in sequence order. */
  readonly eventsDigest: string;
  /** Events in the range, per kind. */
  readonly counts: Readonly<Record<KindName, number>>;
  /** Receipt counters of the day's bills, first to last; null on a day with no bill. */
  readonly receiptCounters: { readonly first: number; readonly last: number } | null;
  /** A kiosk: the orders it sent to the kitchen and how many were handled on paper; the KDS: null. */
  readonly kitchen: { readonly ordersSent: number; readonly handledOnPaper: number } | null;
}

/** What the cloud holds of the station's stream. */
export interface CloudCopy {
  /** The highest contiguous sequence of the station's stream the cloud holds, and when it last received from the station. */
  readonly heldThrough: Sequence | 0;
  readonly lastReceivedAt: Instant | null;
  /** The cloud's events of the station's stream stamped with the day, all it holds of them: those after the latest tally make it stale. */
  readonly events: readonly { readonly sequence: Sequence; readonly eventId: EventId; readonly kind: KindName }[];
  /** Receipt counters of the bills the cloud holds for the day, one per bill: a counter on two bills appears twice. */
  readonly receiptCounters: readonly number[];
  /** The day's figures as the cloud's projections recompute them. */
  readonly figures: DayFigures;
}

/**
 * The kitchen leg's inputs, for a kiosk with a KDS peer; null for the KDS
 * itself. The kiosk's side (`kitchenThrough`, `sent`, `handledOnPaper`) is
 * read from the cloud's copy of the kiosk's day, which holds every event a
 * covering tally counted and those that followed a stale one; the tally
 * carries no receipt numbers or kitchen-bound sequence to read them from.
 */
export interface KitchenInput {
  /** The KDS's own stream leg for the day: the kitchen leg waits until it is matched or skipped. */
  readonly kdsStream: 'matched' | 'skipped' | 'not matched';
  /** The highest contiguous sequence of this kiosk's stream the KDS holds (its tally's `held`). */
  readonly kdsHeld: Sequence | 0;
  /** This kiosk's last kitchen-bound event of the day. */
  readonly kitchenThrough: Sequence | 0;
  /** Receipt numbers of the orders the kiosk sent to the kitchen that day. */
  readonly sent: readonly number[];
  /** Receipt numbers with a `ticket received` or a handled-on-paper record on the KDS's stream. */
  readonly accounted: readonly number[];
  /** Of the orders sent, how many the kiosk handled on paper. */
  readonly handledOnPaper: number;
}

/** One rail's settlement statement rows for this station's confirmed tenders (mvp.md rules 8, 9 and 11). */
export type SettlementInput =
  | { readonly status: 'no oracle' }
  | { readonly status: 'not fetched' }
  | { readonly status: 'fetched'; readonly rows: readonly { readonly key: SettlementKey; readonly match: 'matched' | 'ours only' | 'theirs only' | 'amount differs' }[] };

/** A gap a manager closed with a reason (`reconciliation gap closed`). */
export interface GapClosure {
  readonly gap: Gap;
  readonly reason: 'device lost' | 'device wiped' | 'accepted';
}

/** A later `business day opened` of the station whose `previous` names a day before this one: it shows the station skipped this day. */
export interface LaterOpening {
  readonly sequence: Sequence;
  /** Its `previous.lastSequence`: the last close or day-end tally of the day the station last traded. */
  readonly previousLastSequence: Sequence;
}

export interface ReconcileInputs {
  /**
   * The sequence of the station's previous day's last close or day-end tally,
   * which is that day's last event and the `previous.lastSequence` of this
   * day's `business day opened`; never a repair tally, which sits in a later
   * day's run. 0 on the stream's first day. A day starts at the sequence after
   * it, so a tally whose range starts anywhere else leaves sequences checked
   * by no day, or by two.
   */
  readonly previousDayEnd: Sequence | 0;
  /** Every `day tallied` of the station for the day the cloud holds, a repair tally stamped with a later day included; the run reads the latest by sequence. */
  readonly tallies: readonly DayTally[];
  /**
   * Whether the hold has ended: the outlet's next opening time after the
   * day's end has passed, or, with none known in the next seven days, the next
   * business day has ended. Until then a missing or stale tally is `waiting`,
   * which alerts nobody.
   */
  readonly holdEnded: boolean;
  /** A later `business day opened` the cloud holds that shows the skip; null when none does. */
  readonly laterOpening: LaterOpening | null;
  readonly cloud: CloudCopy;
  readonly kitchen: KitchenInput | null;
  readonly card: SettlementInput;
  readonly qr: SettlementInput;
  /** Ranges the station answered `range not held` for: a re-send cannot fill them. */
  readonly notHeld: readonly SequenceRange[];
  readonly closures: readonly GapClosure[];
}

/**
 * How a gap gets fixed: the station re-sends, a fixed build re-runs (or a
 * named manager closes it), a named manager closes it because the station no
 * longer holds the range or nothing can re-create it, or group finance under
 * rule 9.
 */
export type Repair = 're-send' | 'defect' | 'not held' | 'manager' | 'settlement';

export type Gap =
  | { readonly kind: 'no tally'; readonly heldThrough: Sequence | 0; readonly lastReceivedAt: Instant | null; readonly repair: Repair }
  | { readonly kind: 'skip not proven'; readonly opened: Sequence; readonly previousLastSequence: Sequence; readonly repair: Repair }
  | { readonly kind: 'events after tally'; readonly ranges: readonly SequenceRange[]; readonly repair: Repair }
  | { readonly kind: 'events outside range'; readonly ranges: readonly SequenceRange[]; readonly repair: Repair }
  | { readonly kind: 'day not contiguous'; readonly previousDayEnd: Sequence | 0; readonly from: Sequence; readonly repair: Repair }
  | { readonly kind: 'missing sequences'; readonly ranges: readonly SequenceRange[]; readonly repair: Repair }
  | { readonly kind: 'count differs'; readonly eventKind: KindName; readonly station: number; readonly cloud: number; readonly repair: Repair }
  | { readonly kind: 'receipt counters missing'; readonly ranges: readonly CounterRange[]; readonly repair: Repair }
  | { readonly kind: 'receipt counters repeated'; readonly counters: readonly number[]; readonly repair: Repair }
  | { readonly kind: 'total differs'; readonly field: FigureField; readonly station: number; readonly cloud: number; readonly repair: Repair }
  | { readonly kind: 'digest differs'; readonly repair: Repair }
  | { readonly kind: 'kds not holding'; readonly ranges: readonly SequenceRange[]; readonly repair: Repair }
  | { readonly kind: 'orders not received'; readonly receipts: readonly number[]; readonly repair: Repair }
  | { readonly kind: 'kds off all day'; readonly ordersSent: number; readonly handledOnPaper: number; readonly repair: Repair }
  | { readonly kind: 'settlement exception'; readonly rail: Rail; readonly key: SettlementKey; readonly match: 'ours only' | 'theirs only' | 'amount differs'; readonly repair: Repair };

export type LegResult = { readonly status: 'matched' } | { readonly status: 'waiting'; readonly on: 'tally' | 'kds stream' | 'settlement file' } | { readonly status: 'gaps'; readonly gaps: readonly Gap[] };

/**
 * `day reconciled` without its envelope. `skipped` (the skip proof holds: the
 * station traded no part of the day) has no legs and owes no tally.
 */
export type Reconciled =
  | {
      readonly result: 'matched' | 'waiting' | 'gaps';
      readonly legs: {
        readonly stream: LegResult;
        readonly kitchen: LegResult | null;
        readonly card: LegResult | 'no oracle';
        readonly qr: LegResult | 'no oracle';
      };
      /** The `day tallied` the run read, null on `no tally` or `skip not proven`. */
      readonly tallySequence: Sequence | null;
      /** Gaps a named manager closed, kept on the record instead of the open gaps. */
      readonly closed: readonly GapClosure[];
    }
  | { readonly result: 'skipped'; readonly legs: null; readonly tallySequence: null; readonly closed: readonly [] };

/** What starts a run of a station-day (`day reconciled` `trigger`). */
export type Trigger = 'scheduled' | 'tally' | 'opening time' | 'hold ended' | 'settlement' | 'gap closed' | 'day opened';

/** The reconcile switch in force for an outlet: its own value, else the group's (spec section 3, Joel 2026-11-07). */
export function reconciliationInForce(setting: { readonly group: boolean; readonly outlet: boolean | 'group' }): boolean {
  return setting.outlet === 'group' ? setting.group : setting.outlet;
}

/**
 * Whether a trigger runs a station-day, given its latest result (null when it
 * has none) and the switch in force at the day's reconcile time. The switch
 * decides only the scheduled run; a day that had one keeps re-running on its
 * triggers after the switch goes off, and a day that never had one never runs.
 * `skipped` is final, and only a newer tally re-runs a `matched` day.
 */
export function runs(trigger: Trigger, last: Reconciled['result'] | null, switchInForce: boolean): boolean {
  if (trigger === 'scheduled') return last === null && switchInForce;
  switch (last) {
    case null:
    case 'skipped':
      return false;
    case 'matched':
      return trigger === 'tally';
    case 'waiting':
    case 'gaps':
      return true;
  }
}

/** sha256, hex, over the event ids joined by a line feed, in the order given (sequence order). The station's tally and the cloud's run both use it. */
export function eventsDigest(ids: readonly EventId[]): string {
  return bytesToHex(sha256(utf8ToBytes(ids.join('\n'))));
}

/**
 * The runs of `from..to` that `present` does not cover: 101..110 with 101-103,
 * 107 present -> 104..106, 108..110. Computed from the present numbers alone,
 * so a range of a billion costs no more than the numbers the cloud holds.
 */
function holes(from: number, to: number, present: readonly number[]): readonly CounterRange[] {
  const runs: CounterRange[] = [];
  let next = from;
  for (const n of [...new Set(present)].filter((p) => p >= from && p <= to).sort((a, b) => a - b)) {
    if (n > next) runs.push({ from: next, to: n - 1 });
    next = n + 1;
  }
  if (next <= to) runs.push({ from: next, to });
  return runs;
}

/** Splits runs at the edges of `cut`: the parts inside some cut range, and the parts outside every one. */
function split(runs: readonly CounterRange[], cut: readonly CounterRange[]): { readonly inside: readonly CounterRange[]; readonly outside: readonly CounterRange[] } {
  const inside: CounterRange[] = [];
  const outside: CounterRange[] = [];
  const sorted = [...cut].sort((a, b) => a.from - b.from);
  for (const run of runs) {
    let next = run.from;
    for (const c of sorted) {
      if (c.to < next || c.from > run.to) continue;
      if (c.from > next) outside.push({ from: next, to: c.from - 1 });
      const end = Math.min(c.to, run.to);
      inside.push({ from: Math.max(c.from, next), to: end });
      next = end + 1;
      if (next > run.to) break;
    }
    if (next <= run.to) outside.push({ from: next, to: run.to });
  }
  const merged = (list: readonly CounterRange[]) => list.reduce<CounterRange[]>((acc, r) => {
    const last = acc.at(-1);
    if (last !== undefined && r.from === last.to + 1) acc[acc.length - 1] = { from: last.from, to: r.to };
    else acc.push(r);
    return acc;
  }, []);
  return { inside: merged(inside), outside: merged(outside) };
}

/** Present numbers as runs of consecutive ones: 151, 152, 153, 160 -> 151..153, 160..160. */
function runsOf(present: readonly number[]): readonly SequenceRange[] {
  const runs: SequenceRange[] = [];
  for (const n of [...new Set(present)].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last !== undefined && n === last.to + 1) runs[runs.length - 1] = { from: last.from, to: n as Sequence };
    else runs.push({ from: n as Sequence, to: n as Sequence });
  }
  return runs;
}

/** The kind a tally is recorded as on the station's stream. */
const DAY_TALLIED = KindName.parse('day tallied');

const asSequences = (runs: readonly CounterRange[]): readonly SequenceRange[] => runs.map((run) => ({ from: run.from as Sequence, to: run.to as Sequence }));
const overlaps = (a: SequenceRange, b: SequenceRange) => a.from <= b.to && b.from <= a.to;

/** One of the day's figures, by name. */
export type FigureField =
  | 'bills.collected'
  | 'bills.refunded'
  | 'payments.card.count'
  | 'payments.card.amount'
  | 'payments.qr.count'
  | 'payments.qr.amount'
  | 'payments.cashback.count'
  | 'payments.cashback.amount'
  | 'payments.parked'
  | 'payments.abandoned';

/** The day's figures as named fields: `bills.collected`, `payments.card.count`, ... */
function fields(figures: DayFigures): readonly (readonly [FigureField, number])[] {
  const { card, qr, cashback, parked, abandoned } = figures.payments;
  return [
    ['bills.collected', figures.bills.collected],
    ['bills.refunded', figures.bills.refunded],
    ['payments.card.count', card.count],
    ['payments.card.amount', card.amount],
    ['payments.qr.count', qr.count],
    ['payments.qr.amount', qr.amount],
    ['payments.cashback.count', cashback.count],
    ['payments.cashback.amount', cashback.amount],
    ['payments.parked', parked],
    ['payments.abandoned', abandoned],
  ];
}

const waitingOnTally = { status: 'waiting', on: 'tally' } as const;

/** The stream leg before closures: waiting on the tally while the hold lasts, else its gaps. */
function streamGaps(inputs: ReconcileInputs, tally: DayTally | null): typeof waitingOnTally | readonly Gap[] {
  const { previousDayEnd, cloud, notHeld, holdEnded } = inputs;
  const unheld = (range: SequenceRange) => notHeld.some((lost) => overlaps(lost, range));
  if (tally === null) {
    if (!holdEnded) return waitingOnTally;
    const after = { from: (cloud.heldThrough + 1) as Sequence, to: Number.MAX_SAFE_INTEGER as Sequence };
    return [{ kind: 'no tally', heldThrough: cloud.heldThrough, lastReceivedAt: cloud.lastReceivedAt, repair: unheld(after) ? 'not held' : 're-send' }];
  }
  const gaps: Gap[] = [];
  // An event of the day after the latest tally makes it stale: the day-end tally will cover it, so the leg waits for that while the hold lasts and never reads matched on the stale one.
  const after = cloud.events.filter((e) => e.sequence > tally.sequence).map((e) => e.sequence);
  if (after.length > 0) {
    if (!holdEnded) return waitingOnTally;
    const stale = { from: (tally.sequence + 1) as Sequence, to: after.reduce<Sequence>((a, b) => (b > a ? b : a), tally.sequence) };
    gaps.push({ kind: 'events after tally', ranges: [stale], repair: unheld(stale) ? 'not held' : 're-send' });
  }
  // Every event of the day before the tally sits in its range, so the tally checks all of it: a close or day-end tally's range ends just before it (7.32), and a repair tally's range ends just before the day's last close or day-end tally, which it may leave out. Anything else is checked by no tally, and the station's own tally disagrees with its stream: a defect, never a re-send.
  const besideRepair = (e: CloudCopy['events'][number]) => tally.reason === 'repair' && e.sequence === tally.range.to + 1 && e.kind === DAY_TALLIED;
  const outside = cloud.events.filter((e) => e.sequence < tally.sequence && (e.sequence < tally.range.from || e.sequence > tally.range.to) && !besideRepair(e));
  if (outside.length > 0) gaps.push({ kind: 'events outside range', ranges: runsOf(outside.map((e) => e.sequence)), repair: 'defect' });
  // The day starts at the sequence after the previous day's end: anywhere else, a run of sequences is checked by no day (or by two), whatever the cloud holds. The station's own tallies disagree, so no re-send fixes it.
  if (tally.range.from !== previousDayEnd + 1) gaps.push({ kind: 'day not contiguous', previousDayEnd, from: tally.range.from, repair: 'defect' });
  const inRange = cloud.events.filter((e) => e.sequence >= tally.range.from && e.sequence <= tally.range.to).sort((a, b) => a.sequence - b.sequence);
  const absent = holes(tally.range.from, tally.range.to, inRange.map((e) => e.sequence));
  const { inside: lost, outside: held } = split(absent, notHeld);
  const resendable = asSequences(held);
  const unrecoverable = asSequences(lost);
  if (resendable.length > 0) gaps.push({ kind: 'missing sequences', ranges: resendable, repair: 're-send' });
  if (unrecoverable.length > 0) gaps.push({ kind: 'missing sequences', ranges: unrecoverable, repair: 'not held' });
  // With events missing, the re-send is the likely fix of every other difference, unless the station holds none of them; with none missing, a difference is a defect.
  const repair: Repair = absent.length === 0 ? 'defect' : resendable.length === 0 ? 'not held' : 're-send';

  const counted = new Map<KindName, number>();
  for (const event of inRange) counted.set(event.kind, (counted.get(event.kind) ?? 0) + 1);
  for (const kind of [...new Set([...(Object.keys(tally.counts) as KindName[]), ...counted.keys()])].sort()) {
    const station = tally.counts[kind] ?? 0;
    const theirs = counted.get(kind) ?? 0;
    if (station !== theirs) gaps.push({ kind: 'count differs', eventKind: kind, station, cloud: theirs, repair });
  }

  if (tally.receiptCounters !== null) {
    const missing = holes(tally.receiptCounters.first, tally.receiptCounters.last, cloud.receiptCounters);
    if (missing.length > 0) gaps.push({ kind: 'receipt counters missing', ranges: missing, repair });
  }
  // Two bills on one counter: the station never issues a counter twice, so the cloud's copy holds a duplicate or a stray bill.
  const seen = new Set<number>();
  const repeated = new Set<number>();
  for (const counter of cloud.receiptCounters) (seen.has(counter) ? repeated : seen).add(counter);
  if (repeated.size > 0) gaps.push({ kind: 'receipt counters repeated', counters: [...repeated].sort((a, b) => a - b), repair: 'defect' });

  const theirs = new Map<FigureField, number>(fields(cloud.figures));
  for (const [field, station] of fields(tally)) {
    const figure = theirs.get(field) ?? 0;
    if (station !== figure) gaps.push({ kind: 'total differs', field, station, cloud: figure, repair });
  }

  if (gaps.length === 0 && eventsDigest(inRange.map((e) => e.eventId)) !== tally.eventsDigest) gaps.push({ kind: 'digest differs', repair: 'defect' });
  return gaps;
}

/**
 * The kitchen leg waits on the KDS's own stream leg and on the kiosk's tally,
 * so it never alerts before the kiosk's hold ends. On a day the KDS skipped it
 * runs only the `kds off all day` check, counted from the kiosk's tally while
 * that tally covers the day (`covering`), else from the cloud's copy.
 */
function kitchenLeg(kitchen: KitchenInput, kioskWaiting: boolean, covering: DayTally | null): LegResult {
  if (kitchen.kdsStream === 'not matched') return { status: 'waiting', on: 'kds stream' };
  if (kioskWaiting) return waitingOnTally;
  if (kitchen.kdsStream === 'skipped') {
    const counted = covering?.kitchen ?? { ordersSent: new Set(kitchen.sent).size, handledOnPaper: kitchen.handledOnPaper };
    return counted.ordersSent === 0 ? { status: 'matched' } : { status: 'gaps', gaps: [{ kind: 'kds off all day', ...counted, repair: 'manager' }] };
  }
  const gaps: Gap[] = [];
  if (kitchen.kdsHeld < kitchen.kitchenThrough) gaps.push({ kind: 'kds not holding', ranges: [{ from: (kitchen.kdsHeld + 1) as Sequence, to: kitchen.kitchenThrough as Sequence }], repair: 're-send' });
  const accounted = new Set(kitchen.accounted);
  const unreceived = [...new Set(kitchen.sent)].filter((receipt) => !accounted.has(receipt)).sort((a, b) => a - b);
  if (unreceived.length > 0) gaps.push({ kind: 'orders not received', receipts: unreceived, repair: 're-send' });
  return gaps.length === 0 ? { status: 'matched' } : { status: 'gaps', gaps };
}

function railLeg(name: Rail, rail: SettlementInput): LegResult | 'no oracle' {
  switch (rail.status) {
    case 'no oracle':
      return 'no oracle';
    case 'not fetched':
      return { status: 'waiting', on: 'settlement file' };
    case 'fetched': {
      const gaps: Gap[] = [];
      for (const row of rail.rows) if (row.match !== 'matched') gaps.push({ kind: 'settlement exception', rail: name, key: row.key, match: row.match, repair: 'settlement' });
      return gaps.length === 0 ? { status: 'matched' } : { status: 'gaps', gaps };
    }
  }
}

/**
 * What identifies a gap for a closure: every field, except a no-tally gap's
 * `lastReceivedAt`. That is when the cloud last heard from the station, and a
 * reset or replaced kiosk keeps being heard on its new stream; a closed gap
 * must not reopen on every run for it. A rise in `heldThrough` still reopens it.
 */
const identity = (gap: Gap): Gap => (gap.kind === 'no tally' ? { ...gap, lastReceivedAt: null } : gap);

/** Two values are the same when every field agrees. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

/**
 * The skip proof (spec section 3): a later opening shows the skip, the cloud
 * holds no event of the station stamped with the day, and the stream is
 * contiguous across it. Null when no opening shows a skip, or while the cloud
 * still lacks a sequence through that opening (the re-send of `no tally` fills
 * it, and its re-run checks again); otherwise skipped or not proven.
 */
function skipProof(inputs: ReconcileInputs): 'skipped' | Gap | null {
  const opening = inputs.laterOpening;
  if (opening === null || inputs.cloud.heldThrough < opening.sequence) return null;
  // The opening must name the end of the day before this one as its `previous`, and follow it at once: otherwise sequences between them belong to no checked day.
  if (inputs.cloud.events.length === 0 && opening.previousLastSequence === inputs.previousDayEnd && opening.sequence === opening.previousLastSequence + 1) return 'skipped';
  return { kind: 'skip not proven', opened: opening.sequence, previousLastSequence: opening.previousLastSequence, repair: 'defect' };
}

export function reconcileDay(inputs: ReconcileInputs): Reconciled {
  const proof = skipProof(inputs);
  if (proof === 'skipped') return { result: 'skipped', legs: null, tallySequence: null, closed: [] };
  const closed: GapClosure[] = [];
  /** Drops the gaps a manager closed; only `reconciliation gap closed` takes a gap off. */
  const open = (gaps: readonly Gap[]): LegResult => {
    const remaining = gaps.filter((gap) => {
      const closure = inputs.closures.find((c) => same(identity(c.gap), identity(gap)));
      if (closure !== undefined) closed.push(closure);
      return closure === undefined;
    });
    return remaining.length === 0 ? { status: 'matched' } : { status: 'gaps', gaps: remaining };
  };
  const reopen = (leg: LegResult): LegResult => (leg.status === 'gaps' ? open(leg.gaps) : leg);
  const reopenRail = (leg: LegResult | 'no oracle'): LegResult | 'no oracle' => (leg === 'no oracle' ? leg : reopen(leg));

  const tally = proof === null ? inputs.tallies.reduce<DayTally | null>((latest, t) => (latest === null || t.sequence > latest.sequence ? t : latest), null) : null;
  const stream = proof === null ? streamGaps(inputs, tally) : [proof];
  const kioskWaiting = !Array.isArray(stream);
  const covering = tally !== null && !inputs.cloud.events.some((e) => e.sequence > tally.sequence) ? tally : null;
  const legs = {
    stream: Array.isArray(stream) ? open(stream) : waitingOnTally,
    kitchen: inputs.kitchen === null ? null : reopen(kitchenLeg(inputs.kitchen, kioskWaiting, covering)),
    card: reopenRail(railLeg('card', inputs.card)),
    qr: reopenRail(railLeg('qr', inputs.qr)),
  };
  const statuses = [legs.stream, legs.kitchen, legs.card, legs.qr].flatMap((leg) => (leg === null || leg === 'no oracle' ? [] : [leg.status]));
  const result = statuses.includes('gaps') ? 'gaps' : statuses.includes('waiting') ? 'waiting' : 'matched';
  return { result, legs, tallySequence: tally?.sequence ?? null, closed };
}
