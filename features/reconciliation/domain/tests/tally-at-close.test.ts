import { sen } from '@makan/contracts/client';
import type { EventId, Instant, Sequence } from '@makan/contracts';
import { describe, expect, it } from 'vitest';
import { eventsDigest, reconcileDay, reconciliationInForce, runs, type CloudCopy, type DayFigures, type DayTally, type Gap, type KindName, type KitchenInput, type Reconciled, type ReconcileInputs } from '../index.ts';

/**
 * The tally at close, the wait until opening, the skip proof and the KDS off
 * all day: fnb-pos docs/spec/nightly-reconcile.md section 3 and
 * docs/spec/business-day-close.md section 7, as revised 2026-11-07 (d7e26b01).
 * A test names a spec case only when it proves that case on the check's side.
 *
 * Pending, not proven here (the code they need is not built): 3.22 (when the
 * hold ends with no opening time: the cloud run computes `holdEnded` from the
 * hours), 3.26 and 3.27 (the group and outlet settings; only the switch in
 * force is tested, unnamed), 3.28 (the owner-only refusal), 7.34 (the KDS
 * tallying at day end), 7.40 (fixed close).
 *
 * A day here is a run of `ticket bumped` events with no bill, so the figures
 * are zero and only the sequences, kinds and tallies matter. The day's own
 * close and day-end tallies are on the stream as `day tallied` (`marks`).
 */
const seq = (n: number) => n as Sequence;
const idOf = (n: number) => `0192a1b2-0000-7000-8000-${String(n).padStart(12, '0')}` as EventId;
const kind = (name: string) => name as KindName;
const span = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const at = '2026-11-13T00:01:00+08:00' as Instant;

const zero: DayFigures = {
  bills: { collected: sen(0), refunded: sen(0) },
  payments: { card: { count: 0, amount: sen(0) }, qr: { count: 0, amount: sen(0) }, cashback: { count: 0, amount: sen(0) }, parked: 0, abandoned: 0 },
};

const kindAt = (marks: readonly number[]) => (n: number) => kind(marks.includes(n) ? 'day tallied' : 'ticket bumped');

function countsOf(sequences: readonly number[], marks: readonly number[]): Record<KindName, number> {
  const counts: Record<KindName, number> = {};
  for (const n of sequences) counts[kindAt(marks)(n)] = (counts[kindAt(marks)(n)] ?? 0) + 1;
  return counts;
}

/** A tally at `sequence` over `from..to`, where `marks` are the earlier tallies of the day inside that range. */
const tallyAt = (sequence: number, from: number, to: number, marks: readonly number[] = [], over: Partial<DayTally> = {}): DayTally => ({
  sequence: seq(sequence),
  reason: 'close',
  replaces: null,
  range: { from: seq(from), to: seq(to) },
  eventsDigest: eventsDigest(span(from, to).map(idOf)),
  counts: countsOf(span(from, to), marks),
  receiptCounters: null,
  kitchen: null,
  ...zero,
  ...over,
});

/** The cloud's events of the station stamped with the day (`held`), and its highest contiguous sequence of the stream. */
const cloudOf = (held: readonly number[], marks: readonly number[], heldThrough: number): CloudCopy => ({
  heldThrough: seq(heldThrough),
  lastReceivedAt: at,
  events: held.map((n) => ({ sequence: seq(n), eventId: idOf(n), kind: kindAt(marks)(n) })),
  receiptCounters: [],
  figures: zero,
});

const inputs = (over: Partial<ReconcileInputs>): ReconcileInputs => ({
  previousDayEnd: seq(100),
  tallies: [],
  cloud: cloudOf([], [], 100),
  kitchen: null,
  card: { status: 'no oracle' },
  qr: { status: 'no oracle' },
  notHeld: [],
  closures: [],
  holdEnded: false,
  laterOpening: null,
  ...over,
});

const legsOf = (run: Reconciled) => {
  if (run.legs === null) throw new Error(`expected legs, got ${run.result}`);
  return run.legs;
};

/** u1's 12/11: sequences 101 to 159, its close tally at 160. */
const closedDay = (over: Partial<ReconcileInputs> = {}) => inputs({ tallies: [tallyAt(160, 101, 159)], cloud: cloudOf(span(101, 160), [160], 160), ...over });

describe('the latest tally of a station-day', () => {
  it('3.19 / 7.33 a close after a reopen replaces the first tally, and the run reads the second, in whatever order they arrive', () => {
    const first = tallyAt(141, 101, 140);
    const second = tallyAt(160, 101, 159, [141], { replaces: seq(141) });
    const cloud = cloudOf(span(101, 160), [141, 160], 160);
    for (const tallies of [[first, second], [second, first]]) {
      const run = reconcileDay(inputs({ tallies, cloud }));
      expect(run.result).toBe('matched');
      expect(run.tallySequence).toBe(160);
    }
  });

  it('3.19 a matched day read only the first tally; the second arriving re-runs it and the new run reads the second', () => {
    const first = tallyAt(141, 101, 140);
    expect(reconcileDay(inputs({ tallies: [first], cloud: cloudOf(span(101, 141), [141], 141) }))).toMatchObject({ result: 'matched', tallySequence: 141 });
    expect(runs('tally', 'matched', true)).toBe(true);
    const second = tallyAt(160, 101, 159, [141], { replaces: seq(141) });
    expect(reconcileDay(inputs({ tallies: [first, second], cloud: cloudOf(span(101, 160), [141, 160], 160) }))).toMatchObject({ result: 'matched', tallySequence: 160 });
  });

  it("3.19 the next day starts right after the second close tally, which its `business day opened` names in `previous`", () => {
    const next = inputs({ previousDayEnd: seq(160), tallies: [tallyAt(190, 161, 189)], cloud: cloudOf(span(161, 190), [190], 190) });
    expect(reconcileDay(next).result).toBe('matched');
    expect(legsOf(reconcileDay({ ...next, previousDayEnd: seq(141) })).stream).toEqual({ status: 'gaps', gaps: [{ kind: 'day not contiguous', previousDayEnd: 141, from: 161, repair: 'defect' }] });
  });
});

describe('a repair tally sits in the run of the day open when it is appended', () => {
  it('3.13 (ii) 12/11 reads its repair tally at 175, and 13/11 starts after the close tally at 160, never after 175', () => {
    const twelfth = closedDay({ tallies: [tallyAt(160, 101, 159), tallyAt(175, 101, 159, [], { reason: 'repair' })], cloud: { ...cloudOf(span(101, 160), [160], 175) } });
    expect(reconcileDay(twelfth)).toMatchObject({ result: 'matched', tallySequence: 175 });
    // 13/11's events include the repair tally of 12/11 at 175: it is stamped 13/11.
    const thirteenth = inputs({ previousDayEnd: seq(160), tallies: [tallyAt(190, 161, 189, [175])], cloud: cloudOf(span(161, 190), [175, 190], 190) });
    expect(reconcileDay(thirteenth)).toMatchObject({ result: 'matched', tallySequence: 190 });
    expect(legsOf(reconcileDay({ ...thirteenth, previousDayEnd: seq(175) })).stream).toMatchObject({ status: 'gaps', gaps: [{ kind: 'day not contiguous' }] });
  });

  it("3.13 (iii) a re-send on a closed day: no repair tally of 13/11, its day-end tally at 193 covers the range re-sent, and 14/11 starts at 194", () => {
    // 190 close tally of 13/11, 191 range re-sent, 192 repair tally of 12/11, 193 day-end tally of 13/11: all stamped 13/11.
    const cloud = cloudOf(span(161, 193), [190, 192, 193], 193);
    const closeOnly = inputs({ previousDayEnd: seq(160), tallies: [tallyAt(190, 161, 189)], cloud });
    expect(legsOf(reconcileDay(closeOnly)).stream).toEqual({ status: 'waiting', on: 'tally' });
    const dayEnd = tallyAt(193, 161, 192, [190, 192], { reason: 'day end', replaces: seq(190) });
    expect(reconcileDay({ ...closeOnly, tallies: [tallyAt(190, 161, 189), dayEnd] })).toMatchObject({ result: 'matched', tallySequence: 193 });
    expect(reconcileDay(inputs({ previousDayEnd: seq(193), tallies: [tallyAt(200, 194, 199)], cloud: cloudOf(span(194, 200), [200], 200) })).result).toBe('matched');
  });
});

describe('every event of the day sits in the tally range', () => {
  it('a close tally whose range stops short of it leaves events of the day unchecked: a defect, never matched', () => {
    // Close tally at 160 claims 101..150; the cloud holds 151..159 of the day too, which no range covers.
    const short = inputs({ tallies: [tallyAt(160, 101, 150)], cloud: cloudOf(span(101, 160), [160], 160), holdEnded: true });
    expect(legsOf(reconcileDay(short)).stream).toEqual({ status: 'gaps', gaps: [{ kind: 'events outside range', ranges: [{ from: 151, to: 159 }], repair: 'defect' }] });
    expect(legsOf(reconcileDay({ ...short, holdEnded: false })).stream).toMatchObject({ status: 'gaps', gaps: [{ kind: 'events outside range' }] });
  });

  it('an event stamped with the day before the range starts is outside it too', () => {
    const early = inputs({ previousDayEnd: seq(100), tallies: [tallyAt(160, 101, 159)], cloud: cloudOf([99, ...span(101, 160)], [160], 160) });
    expect(legsOf(reconcileDay(early)).stream).toEqual({ status: 'gaps', gaps: [{ kind: 'events outside range', ranges: [{ from: 99, to: 99 }], repair: 'defect' }] });
  });

  it("a repair tally covers the day up to the day's last close or day-end tally, which sits just after its range", () => {
    // 12/11: events 101..159, close tally 160; the repair tally at 175 (stamped 13/11) re-tallies 101..159.
    const repaired = inputs({ tallies: [tallyAt(160, 101, 159), tallyAt(175, 101, 159, [], { reason: 'repair' })], cloud: cloudOf(span(101, 160), [160], 175) });
    expect(reconcileDay(repaired)).toMatchObject({ result: 'matched', tallySequence: 175 });
    // A short repair range is not stale (nothing of the day follows 175), but 151..160 sit outside it: the close tally at 160 is not just after 150.
    const short = { ...repaired, tallies: [tallyAt(160, 101, 159), tallyAt(175, 101, 150, [], { reason: 'repair' })] };
    expect(legsOf(reconcileDay(short)).stream).toEqual({ status: 'gaps', gaps: [{ kind: 'events outside range', ranges: [{ from: 151, to: 160 }], repair: 'defect' }] });
  });

  it('a repair tally is allowed only the day tally just after its range, not any event there', () => {
    // The event at 160 is a sale, not the day's close tally: the repair range 101..159 leaves it out.
    const cloud = { ...cloudOf(span(101, 160), [], 175) };
    const run = reconcileDay(inputs({ tallies: [tallyAt(175, 101, 159, [], { reason: 'repair' })], cloud }));
    expect(legsOf(run).stream).toEqual({ status: 'gaps', gaps: [{ kind: 'events outside range', ranges: [{ from: 160, to: 160 }], repair: 'defect' }] });
  });
});

describe('waiting for a tally until the hold ends', () => {
  /** u1 closed 12/11 at 23:00 while off since 22:50: the cloud holds u1 through 152, no tally. */
  const offAtClose = (holdEnded: boolean) => inputs({ cloud: cloudOf(span(101, 152), [], 152), holdEnded });

  it('3.18 / 7.35 the 01:00 run waits on the tally: no gap, so no alert and no re-send', () => {
    const run = reconcileDay(offAtClose(false));
    expect(run).toEqual({ result: 'waiting', legs: { stream: { status: 'waiting', on: 'tally' }, kitchen: null, card: 'no oracle', qr: 'no oracle' }, tallySequence: null, closed: [] });
  });

  it('3.18 (i) / 7.35 (ii) the tally arriving at boot before the opening re-runs it to matched', () => {
    expect(reconcileDay({ ...offAtClose(false), tallies: [tallyAt(153, 101, 152)], cloud: cloudOf(span(101, 153), [153], 153) }).result).toBe('matched');
  });

  it("3.18 (ii) once the outlet's next opening time passes, the re-run is `no tally`, which alerts and requests the re-send", () => {
    expect(legsOf(reconcileDay(offAtClose(true))).stream).toEqual({ status: 'gaps', gaps: [{ kind: 'no tally', heldThrough: 152, lastReceivedAt: at, repair: 're-send' }] });
  });

});

describe('events after the latest tally', () => {
  /** u1's close tally of 12/11 at 150 (range 101 to 149); a parked attempt confirms after it as 151 to 153, stamped 12/11. */
  const stale = (holdEnded: boolean) => inputs({ tallies: [tallyAt(150, 101, 149)], cloud: cloudOf(span(101, 153), [150], 153), holdEnded });

  it('3.23 / 7.5 the 01:00 run waits on the tally and never reads matched on the stale one', () => {
    const run = reconcileDay(stale(false));
    expect(run.result).toBe('waiting');
    expect(legsOf(run).stream).toEqual({ status: 'waiting', on: 'tally' });
  });

  it('3.23 (i) / 7.5 after the opening time the gap is `events after tally`, naming the sequences after it, and the station re-sends', () => {
    const run = reconcileDay(stale(true));
    expect(legsOf(run).stream).toEqual({ status: 'gaps', gaps: [{ kind: 'events after tally', ranges: [{ from: 151, to: 153 }], repair: 're-send' }] });
    expect(run.tallySequence).toBe(150);
  });

  it('3.23 (ii) / 7.5 the day-end tally at boot replaces the close tally and the day matches', () => {
    const dayEnd = tallyAt(154, 101, 153, [150], { reason: 'day end', replaces: seq(150) });
    expect(reconcileDay({ ...stale(false), tallies: [tallyAt(150, 101, 149), dayEnd], cloud: cloudOf(span(101, 154), [150, 154], 154) })).toMatchObject({ result: 'matched', tallySequence: 154 });
  });

  it('an events-after-tally gap the station no longer holds is not re-sendable', () => {
    expect(legsOf(reconcileDay({ ...stale(true), notHeld: [{ from: seq(151), to: seq(160) }] })).stream).toEqual({ status: 'gaps', gaps: [{ kind: 'events after tally', ranges: [{ from: 151, to: 153 }], repair: 'not held' }] });
  });

});

describe('the skip proof', () => {
  /** u1 sent nothing since its 12/11 close tally at 160; 13/11 is the day under check. */
  const thirteenth = (over: Partial<ReconcileInputs> = {}) => inputs({ previousDayEnd: seq(160), cloud: cloudOf([], [], 160), ...over });
  /** u1's `business day opened` 15/11 at `sequence`, `previous` {12/11, 160}. */
  const opened = (sequence: number) => ({ sequence: seq(sequence), previousLastSequence: seq(160) });

  it('3.16 waiting at 01:00, `no tally` after the opening time, and `skipped` with no legs once the opening that shows the skip arrives', () => {
    expect(reconcileDay(thirteenth())).toMatchObject({ result: 'waiting', legs: { stream: { status: 'waiting', on: 'tally' } } });
    expect(legsOf(reconcileDay(thirteenth({ holdEnded: true }))).stream).toEqual({ status: 'gaps', gaps: [{ kind: 'no tally', heldThrough: 160, lastReceivedAt: at, repair: 're-send' }] });
    const skipped = { holdEnded: true, laterOpening: opened(161), cloud: cloudOf([], [], 161) };
    expect(reconcileDay(thirteenth(skipped))).toEqual({ result: 'skipped', legs: null, tallySequence: null, closed: [] });
  });

  it('3.17 (i) an event of the station stamped with the day: `skip not proven`, a defect, with no re-send, until a manager closes it', () => {
    const run = thirteenth({ holdEnded: true, laterOpening: opened(161), cloud: cloudOf([158], [], 161) });
    const gap: Gap = { kind: 'skip not proven', opened: seq(161), previousLastSequence: seq(160), repair: 'defect' };
    expect(legsOf(reconcileDay(run)).stream).toEqual({ status: 'gaps', gaps: [gap] });
    expect(reconcileDay(run).tallySequence).toBeNull();
    expect(reconcileDay({ ...run, closures: [{ gap, reason: 'accepted' }] })).toMatchObject({ result: 'matched', closed: [{ gap, reason: 'accepted' }] });
  });

  it('3.17 (ii) the cloud lacking sequences before the opening: `no tally` with a re-send, then `skipped` once the range re-sent fills them with none stamped with the day', () => {
    expect(legsOf(reconcileDay(thirteenth({ holdEnded: true, laterOpening: opened(161), cloud: cloudOf([], [], 152) }))).stream).toEqual({ status: 'gaps', gaps: [{ kind: 'no tally', heldThrough: 152, lastReceivedAt: at, repair: 're-send' }] });
    expect(reconcileDay(thirteenth({ holdEnded: true, laterOpening: opened(161), cloud: cloudOf([], [], 161) })).result).toBe('skipped');
  });

  it('3.17 (iii) an opening that does not follow `previous`: `no tally` while the cloud lacks 162 to 164, then `skip not proven` with no further re-send', () => {
    expect(legsOf(reconcileDay(thirteenth({ holdEnded: true, laterOpening: opened(165), cloud: cloudOf([], [], 161) }))).stream).toMatchObject({ status: 'gaps', gaps: [{ kind: 'no tally', repair: 're-send' }] });
    expect(legsOf(reconcileDay(thirteenth({ holdEnded: true, laterOpening: opened(165), cloud: cloudOf([], [], 165) }))).stream).toEqual({ status: 'gaps', gaps: [{ kind: 'skip not proven', opened: 165, previousLastSequence: 160, repair: 'defect' }] });
  });

  it("an opening whose `previous` is not the end of the day before this one leaves sequences unchecked: `skip not proven`", () => {
    // 13/11 starts after 160, but the opening names {12/11?, 180}: 161..180 belong to no checked day.
    const run = thirteenth({ holdEnded: true, laterOpening: { sequence: seq(181), previousLastSequence: seq(180) }, cloud: cloudOf([], [], 181) });
    expect(legsOf(reconcileDay(run)).stream).toEqual({ status: 'gaps', gaps: [{ kind: 'skip not proven', opened: 181, previousLastSequence: 180, repair: 'defect' }] });
  });

  it("the station's own `previous` never skips a day the cloud cannot yet prove, even before the hold ends", () => {
    expect(reconcileDay(thirteenth({ laterOpening: opened(161), cloud: cloudOf([], [], 152) }))).toMatchObject({ result: 'waiting', legs: { stream: { status: 'waiting', on: 'tally' } } });
  });
});

describe('the kitchen leg', () => {
  const receipts = span(1, 32);
  const kitchen = (over: Partial<KitchenInput>): KitchenInput => ({ kdsStream: 'matched', kdsHeld: seq(160), kitchenThrough: seq(159), sent: receipts, accounted: receipts, handledOnPaper: 0, ...over });

  it('3.20 a KDS off all day while the kiosk sent it orders is `kds off all day`, counted from the kiosk tally, with no other kitchen gap and no re-send', () => {
    const offAllDay = closedDay({ tallies: [tallyAt(160, 101, 159, [], { kitchen: { ordersSent: 12, handledOnPaper: 12 } })], kitchen: kitchen({ kdsStream: 'skipped', kdsHeld: seq(0), sent: span(1, 12), accounted: [], handledOnPaper: 3 }) });
    const gap: Gap = { kind: 'kds off all day', ordersSent: 12, handledOnPaper: 12, repair: 'manager' };
    expect(legsOf(reconcileDay(offAllDay)).kitchen).toEqual({ status: 'gaps', gaps: [gap] });
    expect(reconcileDay(offAllDay).result).toBe('gaps');
    expect(reconcileDay({ ...offAllDay, closures: [{ gap, reason: 'accepted' }] }).result).toBe('matched');
  });

  it('3.20 with no order sent, a skipped KDS day is matched', () => {
    const none = closedDay({ tallies: [tallyAt(160, 101, 159, [], { kitchen: { ordersSent: 0, handledOnPaper: 0 } })], kitchen: kitchen({ kdsStream: 'skipped', kdsHeld: seq(0), kitchenThrough: seq(0), sent: [], accounted: [] }) });
    expect(legsOf(reconcileDay(none)).kitchen).toEqual({ status: 'matched' });
  });

  it('3.24 the kitchen leg waits while the kiosk waits on its tally, then reads the cloud copy of the kiosk once the hold ends', () => {
    const shortKds = kitchen({ kdsHeld: seq(150), kitchenThrough: seq(152), accounted: receipts.filter((r) => r < 31) });
    const waiting = reconcileDay(inputs({ cloud: cloudOf(span(101, 152), [], 152), kitchen: shortKds }));
    expect(waiting).toMatchObject({ result: 'waiting', legs: { stream: { status: 'waiting', on: 'tally' }, kitchen: { status: 'waiting', on: 'tally' } } });
    const ended = legsOf(reconcileDay(inputs({ cloud: cloudOf(span(101, 152), [], 152), kitchen: shortKds, holdEnded: true })));
    expect(ended.stream).toMatchObject({ status: 'gaps', gaps: [{ kind: 'no tally' }] });
    expect(ended.kitchen).toEqual({
      status: 'gaps',
      gaps: [
        { kind: 'kds not holding', ranges: [{ from: 151, to: 152 }], repair: 're-send' },
        { kind: 'orders not received', receipts: [31, 32], repair: 're-send' },
      ],
    });
  });

  it('3.25 past a stale tally the kitchen leg waits with the stream, then reads past the tally from the cloud copy', () => {
    // 151 attempt confirmed, 152 bill issued, 153 ticket sent (receipt 33), after the close tally at 150; kds-1 holds u1 through 150.
    const late = kitchen({ kdsHeld: seq(150), kitchenThrough: seq(153), sent: [...receipts, 33] });
    const base = inputs({ tallies: [tallyAt(150, 101, 149)], cloud: cloudOf(span(101, 153), [150], 153), kitchen: late });
    expect(legsOf(reconcileDay(base)).kitchen).toEqual({ status: 'waiting', on: 'tally' });
    expect(legsOf(reconcileDay({ ...base, holdEnded: true })).kitchen).toEqual({
      status: 'gaps',
      gaps: [
        { kind: 'kds not holding', ranges: [{ from: 151, to: 153 }], repair: 're-send' },
        { kind: 'orders not received', receipts: [33], repair: 're-send' },
      ],
    });
  });

  it('a skipped KDS day past a stale kiosk tally counts the orders from the cloud copy of the kiosk, not the tally', () => {
    const run = reconcileDay(inputs({ tallies: [tallyAt(150, 101, 149, [], { kitchen: { ordersSent: 2, handledOnPaper: 2 } })], cloud: cloudOf(span(101, 153), [150], 153), holdEnded: true, kitchen: kitchen({ kdsStream: 'skipped', kdsHeld: seq(0), sent: [1, 2, 3], accounted: [], handledOnPaper: 2 }) }));
    expect(legsOf(run).kitchen).toEqual({ status: 'gaps', gaps: [{ kind: 'kds off all day', ordersSent: 3, handledOnPaper: 2, repair: 'manager' }] });
  });
});

describe('which days run, and when', () => {
  it('the switch in force is the outlet value, else the group value', () => {
    expect(reconciliationInForce({ group: true, outlet: 'group' })).toBe(true);
    expect(reconciliationInForce({ group: false, outlet: 'group' })).toBe(false);
    expect(reconciliationInForce({ group: false, outlet: true })).toBe(true);
    expect(reconciliationInForce({ group: true, outlet: false })).toBe(false);
  });

  it("3.21 a day whose reconcile time falls while the switch is off gets no scheduled run, and so never re-runs on any trigger", () => {
    expect(runs('scheduled', null, false)).toBe(false);
    for (const trigger of ['tally', 'opening time', 'hold ended', 'settlement', 'gap closed', 'day opened'] as const) expect(runs(trigger, null, true)).toBe(false);
  });

  it('3.21 a day checked while on keeps re-running on its triggers after the switch goes off', () => {
    expect(runs('scheduled', null, true)).toBe(true);
    expect(runs('tally', 'gaps', false)).toBe(true);
    expect(runs('opening time', 'waiting', false)).toBe(true);
  });

  it('`skipped` is final, and only a newer tally re-runs a `matched` day', () => {
    for (const trigger of ['scheduled', 'tally', 'opening time', 'hold ended', 'settlement', 'gap closed', 'day opened'] as const) {
      expect(runs(trigger, 'skipped', true)).toBe(false);
      expect(runs(trigger, 'matched', true)).toBe(trigger === 'tally');
    }
    expect(runs('scheduled', 'gaps', true)).toBe(false);
  });
});
