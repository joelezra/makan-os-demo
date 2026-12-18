import { sen } from '@makan/contracts/client';
import type { EventId, Instant, Sequence } from '@makan/contracts';
import { describe, expect, it } from 'vitest';
import { eventsDigest, reconcileDay, type CloudCopy, type DayFigures, type DayTally, type Gap, type KindName, type Reconciled, type ReconcileInputs, type SettlementKey } from '../index.ts';
import { BillIssued, PaymentConfirmed } from '../../../bill-and-receipt/domain/index.ts';

/** The two sale-path kinds a tally counts in these cases, read from their feature (F04). */
const BILL_ISSUED = BillIssued.kind;
const PAYMENT_CONFIRMED = PaymentConfirmed.kind;

/**
 * fnb-pos docs/spec/nightly-reconcile.md section 4, "Reconciliation tests":
 * one station u1, its day is sequences 101 to 160, one KDS kds-1. The day is
 * 32 bills (receipts 1 to 32, sequences 101 to 132) and 28 confirmed
 * payments (133 to 160).
 */
const seq = (n: number) => n as Sequence;
const idOf = (n: number) => `0192a1b2-0000-7000-8000-${String(n).padStart(12, '0')}` as EventId;
const kind = (name: string) => name as KindName;
const key = (name: string) => name as SettlementKey;
const kindOf = (n: number) => kind(n <= 132 ? BILL_ISSUED : PAYMENT_CONFIRMED);
const day = Array.from({ length: 60 }, (_, i) => 101 + i);
const receipts = Array.from({ length: 32 }, (_, i) => i + 1);

const figures: DayFigures = {
  bills: { collected: sen(98_765), refunded: sen(1_250) },
  payments: { card: { count: 20, amount: sen(70_000) }, qr: { count: 6, amount: sen(25_515) }, cashback: { count: 2, amount: sen(2_000) }, parked: 1, abandoned: 3 },
};

const tally = (over: Partial<DayTally> = {}): DayTally => ({
  sequence: seq(161),
  reason: 'close',
  replaces: null,
  range: { from: seq(101), to: seq(160) },
  eventsDigest: eventsDigest(day.map(idOf)),
  counts: { [kind(BILL_ISSUED)]: 32, [kind(PAYMENT_CONFIRMED)]: 28 },
  receiptCounters: { first: 1, last: 32 },
  kitchen: { ordersSent: 32, handledOnPaper: 0 },
  ...figures,
  ...over,
});

const cloud = (missing: readonly number[] = [], over: Partial<CloudCopy> = {}): CloudCopy => ({
  heldThrough: seq(161),
  lastReceivedAt: '2026-11-13T00:01:00+08:00' as Instant,
  events: day.filter((n) => !missing.includes(n)).map((n) => ({ sequence: seq(n), eventId: idOf(n), kind: kindOf(n) })),
  receiptCounters: receipts.filter((r) => !missing.includes(100 + r)),
  figures,
  ...over,
});

const clean = (): ReconcileInputs => ({
  previousDayEnd: seq(100),
  tallies: [tally()],
  cloud: cloud(),
  kitchen: { kdsStream: 'matched', handledOnPaper: 0, kdsHeld: seq(160), kitchenThrough: seq(160), sent: receipts, accounted: receipts },
  card: { status: 'fetched', rows: [{ key: key('ghl-0001'), match: 'matched' }] },
  qr: { status: 'fetched', rows: [{ key: key('qr-0001'), match: 'matched' }] },
  notHeld: [],
  closures: [],
  holdEnded: false,
  laterOpening: null,
});

/** No tally, and the outlet's next opening time has passed: the hold has ended. */
const noTally = (): ReconcileInputs => ({
  ...clean(),
  tallies: [],
  cloud: cloud(day.filter((n) => n > 152), { heldThrough: seq(152) }),
  holdEnded: true,
});

/** Every run but a skipped one has legs: the tests read them without a null check. */
const check = (inputs: ReconcileInputs): Extract<Reconciled, { legs: object }> => {
  const run = reconcileDay(inputs);
  if (run.legs === null) throw new Error(`expected legs, got ${run.result}`);
  return run;
};

describe('reconcileDay', () => {
  it('3.1 a clean day is matched on every leg', () => {
    expect(check(clean())).toEqual({
      result: 'matched',
      legs: { stream: { status: 'matched' }, kitchen: { status: 'matched' }, card: { status: 'matched' }, qr: { status: 'matched' } },
      tallySequence: 161,
      closed: [],
    });
  });

  it('3.2 no tally names the highest contiguous sequence the cloud holds and when it last heard from the station', () => {
    const run = check(noTally());
    expect(run.result).toBe('gaps');
    expect(run.legs.stream).toEqual({ status: 'gaps', gaps: [{ kind: 'no tally', heldThrough: 152, lastReceivedAt: '2026-11-13T00:01:00+08:00', repair: 're-send' }] });
    expect(run.tallySequence).toBeNull();
  });

  it('3.3 a middle gap names the exact missing range', () => {
    const run = check({ ...clean(), cloud: cloud([141, 142, 143], { heldThrough: seq(140) }) });
    expect(run.result).toBe('gaps');
    expect(run.legs.stream.status === 'gaps' ? run.legs.stream.gaps[0] : run.legs.stream).toEqual({ kind: 'missing sequences', ranges: [{ from: 141, to: 143 }], repair: 're-send' });
  });

  it('3.4 a kind count that differs names the kind and both figures', () => {
    const run = check({ ...clean(), cloud: { ...cloud(), events: cloud().events.map((e) => (e.sequence === 132 ? { ...e, kind: kind('bill voided') } : e)) } });
    // Sequence 132 reached the cloud as another kind: every sequence is present, so the difference is a defect.
    expect(run.legs.stream).toEqual({
      status: 'gaps',
      gaps: [
        { kind: 'count differs', eventKind: BILL_ISSUED, station: 32, cloud: 31, repair: 'defect' },
        { kind: 'count differs', eventKind: 'bill voided', station: 0, cloud: 1, repair: 'defect' },
      ],
    });
  });

  it('3.5 a receipt counter with no bill in the cloud is named', () => {
    const run = check({ ...clean(), cloud: { ...cloud(), receiptCounters: receipts.filter((r) => r !== 17) } });
    expect(run.legs.stream).toEqual({ status: 'gaps', gaps: [{ kind: 'receipt counters missing', ranges: [{ from: 17, to: 17 }], repair: 'defect' }] });
  });

  it('3.6 a total that differs while every event is present is a defect, not a re-send', () => {
    const run = check({ ...clean(), cloud: cloud([], { figures: { ...figures, bills: { ...figures.bills, collected: sen(98_760) } } }) });
    expect(run.legs.stream).toEqual({ status: 'gaps', gaps: [{ kind: 'total differs', field: 'bills.collected', station: 98_765, cloud: 98_760, repair: 'defect' }] });
  });

  it('3.7 a short KDS names the ranges it lacks and the orders it never received', () => {
    const run = check({ ...clean(), kitchen: { kdsStream: 'matched', handledOnPaper: 0, kdsHeld: seq(154), kitchenThrough: seq(160), sent: receipts, accounted: receipts.filter((r) => r < 31) } });
    expect(run.result).toBe('gaps');
    expect(run.legs.stream).toEqual({ status: 'matched' });
    expect(run.legs.kitchen).toEqual({
      status: 'gaps',
      gaps: [
        { kind: 'kds not holding', ranges: [{ from: 155, to: 160 }], repair: 're-send' },
        { kind: 'orders not received', receipts: [31, 32], repair: 're-send' },
      ],
    });
  });

  it('3.8 orders handled on paper and recorded on the KDS are accounted for', () => {
    // Receipts 9 and 10 went on paper while the KDS was down: no ticket received, a handled-on-paper record instead, both in `accounted`.
    const run = check({ ...clean(), kitchen: { kdsStream: 'matched', handledOnPaper: 0, kdsHeld: seq(160), kitchenThrough: seq(160), sent: receipts, accounted: [...receipts.filter((r) => r !== 9 && r !== 10), 10, 9] } });
    expect(run.legs.kitchen).toEqual({ status: 'matched' });
    expect(run.result).toBe('matched');
  });

  it("3.9 the kitchen leg waits while the KDS's own stream leg has a gap", () => {
    const run = check({ ...clean(), kitchen: { kdsStream: 'not matched', handledOnPaper: 0, kdsHeld: seq(154), kitchenThrough: seq(160), sent: receipts, accounted: [] } });
    expect(run.legs.kitchen).toEqual({ status: 'waiting', on: 'kds stream' });
    expect(run.result).toBe('waiting');
  });

  it('3.10 a settlement file not yet fetched waits, and waiting alone is not a gap', () => {
    const run = check({ ...clean(), card: { status: 'not fetched' } });
    expect(run.legs.card).toEqual({ status: 'waiting', on: 'settlement file' });
    expect(run.result).toBe('waiting');
  });

  it("3.11 a settlement exception on the station's card tenders names its matching key", () => {
    const run = check({ ...clean(), card: { status: 'fetched', rows: [{ key: key('ghl-0001'), match: 'matched' }, { key: key('ghl-0002'), match: 'amount differs' }] } });
    expect(run.legs.card).toEqual({ status: 'gaps', gaps: [{ kind: 'settlement exception', rail: 'card', key: 'ghl-0002', match: 'amount differs', repair: 'settlement' }] });
    expect(run.result).toBe('gaps');
  });

  it('3.12 a rail with no settlement file is no oracle, and counts as matched', () => {
    const run = check({ ...clean(), qr: { status: 'no oracle' } });
    expect(run.legs.qr).toBe('no oracle');
    expect(run.result).toBe('matched');
  });

  it('3.13 after a repair tally and the re-sent range, the day matches', () => {
    expect(check({ ...clean(), cloud: cloud([141, 142, 143], { heldThrough: seq(140) }) }).result).toBe('gaps');
    const run = check({ ...clean(), tallies: [tally({ sequence: seq(170), reason: 'repair' })] });
    expect(run.result).toBe('matched');
    expect(run.tallySequence).toBe(170);
  });

  it('3.14 a range the station no longer holds stays a gap until a named manager closes it', () => {
    const lost = { ...noTally(), notHeld: [{ from: seq(153), to: seq(161) }] };
    const gap: Gap = { kind: 'no tally', heldThrough: seq(152), lastReceivedAt: '2026-11-13T00:01:00+08:00' as Instant, repair: 'not held' };
    expect(check(lost).legs.stream).toEqual({ status: 'gaps', gaps: [gap] });
    // Nothing else clears it: the settlement file, a matched KDS, a later receipt from the station.
    expect(check({ ...lost, card: { status: 'fetched', rows: [] }, cloud: { ...lost.cloud, lastReceivedAt: '2026-11-14T09:00:00+08:00' as Instant } }).result).toBe('gaps');
    // A closure of another gap leaves it open.
    expect(check({ ...lost, closures: [{ gap: { kind: 'digest differs', repair: 'defect' }, reason: 'accepted' }] }).result).toBe('gaps');
    const closed = check({ ...lost, closures: [{ gap, reason: 'device lost' }] });
    expect(closed.legs.stream).toEqual({ status: 'matched' });
    expect(closed.closed).toEqual([{ gap, reason: 'device lost' }]);
    expect(closed.result).toBe('matched');
  });

  it('a closed no-tally gap stays closed when the cloud later hears from the station, and reopens only when the cloud holds more', () => {
    const lost = { ...noTally(), notHeld: [{ from: seq(153), to: seq(161) }] };
    const gap: Gap = { kind: 'no tally', heldThrough: seq(152), lastReceivedAt: '2026-11-13T00:01:00+08:00' as Instant, repair: 'not held' };
    const closures = [{ gap, reason: 'device lost' as const }];
    // The reset kiosk keeps talking to the cloud on its new stream: lastReceivedAt moves, the gap it closed does not.
    const later = check({ ...lost, closures, cloud: { ...lost.cloud, lastReceivedAt: '2026-11-14T09:00:00+08:00' as Instant } });
    expect(later.result).toBe('matched');
    expect(later.closed).toEqual(closures);
    // The cloud now holds more of the old stream than when the manager closed it: a different gap, open again.
    expect(check({ ...lost, closures, cloud: { ...lost.cloud, heldThrough: seq(155) } }).result).toBe('gaps');
  });

  it('3.15 the same inputs give the same result, field for field', () => {
    const inputs = (): ReconcileInputs => ({ ...clean(), cloud: cloud([141, 142, 143, 150]), kitchen: { kdsStream: 'matched', handledOnPaper: 0, kdsHeld: seq(154), kitchenThrough: seq(160), sent: receipts, accounted: [] }, card: { status: 'not fetched' } });
    const once = inputs();
    expect(JSON.stringify(check(once))).toBe(JSON.stringify(check(inputs())));
    expect(JSON.stringify(check(once))).toBe(JSON.stringify(check(once)));
  });

  it('reports a digest that differs only when every other stream check passed', () => {
    const swapped = { ...clean(), cloud: { ...cloud(), events: cloud().events.map((e) => (e.sequence === 150 ? { ...e, eventId: idOf(999) } : e)) } };
    expect(check(swapped).legs.stream).toEqual({ status: 'gaps', gaps: [{ kind: 'digest differs', repair: 'defect' }] });
    const alsoMissing = check({ ...swapped, cloud: { ...swapped.cloud, events: swapped.cloud.events.filter((e) => e.sequence !== 120) } });
    expect(alsoMissing.legs.stream).toMatchObject({ status: 'gaps' });
    expect(JSON.stringify(alsoMissing.legs.stream)).not.toContain('digest differs');
  });

  it('a count gap beside a missing range is repaired by the re-send, not marked a defect', () => {
    const run = check({ ...clean(), cloud: cloud([141, 142, 143]) });
    expect(run.legs.stream).toEqual({
      status: 'gaps',
      gaps: [
        { kind: 'missing sequences', ranges: [{ from: 141, to: 143 }], repair: 're-send' },
        { kind: 'count differs', eventKind: PAYMENT_CONFIRMED, station: 28, cloud: 25, repair: 're-send' },
      ],
    });
  });

  describe('missing sequences the station may no longer hold', () => {
    const short = (notHeld: ReconcileInputs['notHeld']): ReconcileInputs => ({
      ...clean(),
      cloud: cloud([120, 121, 122, 141, 142, 143], { figures: { ...figures, bills: { ...figures.bills, collected: sen(90_000) } } }),
      notHeld,
    });
    const beside = (repair: Gap['repair']): readonly Gap[] => [
      { kind: 'count differs', eventKind: kind(BILL_ISSUED), station: 32, cloud: 29, repair },
      { kind: 'count differs', eventKind: kind(PAYMENT_CONFIRMED), station: 28, cloud: 25, repair },
      { kind: 'receipt counters missing', ranges: [{ from: 20, to: 22 }], repair },
      { kind: 'total differs', field: 'bills.collected', station: 98_765, cloud: 90_000, repair },
    ];

    it('every missing range held: one re-send gap, and the gaps beside it are re-sends too', () => {
      expect(check(short([{ from: seq(200), to: seq(210) }])).legs.stream).toEqual({
        status: 'gaps',
        gaps: [{ kind: 'missing sequences', ranges: [{ from: 120, to: 122 }, { from: 141, to: 143 }], repair: 're-send' }, ...beside('re-send')],
      });
    });

    it('no missing range held: one not-held gap, and the count, receipt and total gaps beside it are not held either', () => {
      const run = check(short([{ from: seq(115), to: seq(125) }, { from: seq(141), to: seq(143) }]));
      expect(run.legs.stream).toEqual({
        status: 'gaps',
        gaps: [{ kind: 'missing sequences', ranges: [{ from: 120, to: 122 }, { from: 141, to: 143 }], repair: 'not held' }, ...beside('not held')],
      });
    });

    it('some missing ranges held: a re-send gap for the held ranges and a not-held gap for the rest, so the re-sendable ranges cannot be closed as device lost', () => {
      const lost: Gap = { kind: 'missing sequences', ranges: [{ from: seq(141), to: seq(143) }], repair: 'not held' };
      const inputs = short([{ from: seq(141), to: seq(150) }]);
      expect(check(inputs).legs.stream).toEqual({
        status: 'gaps',
        gaps: [{ kind: 'missing sequences', ranges: [{ from: 120, to: 122 }], repair: 're-send' }, lost, ...beside('re-send')],
      });
      const closed = check({ ...inputs, closures: [{ gap: lost, reason: 'device lost' }] });
      expect(closed.closed).toEqual([{ gap: lost, reason: 'device lost' }]);
      expect(closed.legs.stream).toEqual({ status: 'gaps', gaps: [{ kind: 'missing sequences', ranges: [{ from: 120, to: 122 }], repair: 're-send' }, ...beside('re-send')] });
    });

    it('a range the station holds only in part splits at the edge of what it lost', () => {
      expect(check({ ...clean(), cloud: cloud([141, 142, 143]), notHeld: [{ from: seq(143), to: seq(150) }] }).legs.stream).toEqual({
        status: 'gaps',
        gaps: [
          { kind: 'missing sequences', ranges: [{ from: 141, to: 142 }], repair: 're-send' },
          { kind: 'missing sequences', ranges: [{ from: 143, to: 143 }], repair: 'not held' },
          { kind: 'count differs', eventKind: PAYMENT_CONFIRMED, station: 28, cloud: 25, repair: 're-send' },
        ],
      });
    });
  });

  describe('the day starts right after the previous day ended', () => {
    // The previous day ended at 100; this tally claims 105..160, and the cloud holds all of it. Nothing checked 101..104.
    const skipped = (): ReconcileInputs => ({ ...clean(), tallies: [tally({ range: { from: seq(105), to: seq(160) }, eventsDigest: eventsDigest(day.filter((n) => n >= 105).map(idOf)), counts: { [kind(BILL_ISSUED)]: 28, [kind(PAYMENT_CONFIRMED)]: 28 }, receiptCounters: { first: 5, last: 32 } })], cloud: cloud([101, 102, 103, 104]) });

    it('a tally that starts after the sequence following the previous day is a gap naming the unchecked range', () => {
      expect(check(skipped()).legs.stream).toEqual({ status: 'gaps', gaps: [{ kind: 'day not contiguous', previousDayEnd: 100, from: 105, repair: 'defect' }] });
    });

    it('a tally that starts inside the previous day is a gap too', () => {
      expect(check({ ...clean(), previousDayEnd: seq(102) }).legs.stream).toEqual({ status: 'gaps', gaps: [{ kind: 'day not contiguous', previousDayEnd: 102, from: 101, repair: 'defect' }] });
    });

    it("the stream's first day starts at sequence 1", () => {
      const first = { ...clean(), previousDayEnd: 0 as const };
      expect(check(first).legs.stream).toEqual({ status: 'gaps', gaps: [{ kind: 'day not contiguous', previousDayEnd: 0, from: 101, repair: 'defect' }] });
      const all = Array.from({ length: 160 }, (_, i) => i + 1);
      const fromOne: ReconcileInputs = {
        ...first,
        tallies: [tally({ range: { from: seq(1), to: seq(160) }, eventsDigest: eventsDigest(all.map(idOf)), counts: { [kind(BILL_ISSUED)]: 132, [kind(PAYMENT_CONFIRMED)]: 28 } })],
        cloud: { ...cloud(), events: all.map((n) => ({ sequence: seq(n), eventId: idOf(n), kind: kindOf(n) })) },
      };
      expect(check(fromOne).legs.stream).toEqual({ status: 'matched' });
    });
  });

  it('a closure of a settlement exception on one rail leaves the same key on the other rail open', () => {
    const exception = [{ key: key('0001'), match: 'ours only' as const }];
    const card: Gap = { kind: 'settlement exception', rail: 'card', key: key('0001'), match: 'ours only', repair: 'settlement' };
    const run = check({ ...clean(), card: { status: 'fetched', rows: exception }, qr: { status: 'fetched', rows: exception }, closures: [{ gap: card, reason: 'accepted' }] });
    expect(run.legs.card).toEqual({ status: 'matched' });
    expect(run.legs.qr).toEqual({ status: 'gaps', gaps: [{ kind: 'settlement exception', rail: 'qr', key: '0001', match: 'ours only', repair: 'settlement' }] });
    expect(run.result).toBe('gaps');
  });

  it('a day of a billion sequences and receipt counters the cloud lacks is named as ranges, without listing each one', () => {
    const huge = check({
      ...clean(),
      previousDayEnd: 0,
      tallies: [tally({ range: { from: seq(1), to: seq(1_000_000_000) }, receiptCounters: { first: 1, last: 1_000_000_000 } })],
      cloud: cloud([], { events: [], receiptCounters: [] }),
    });
    expect(huge.legs.stream.status === 'gaps' ? huge.legs.stream.gaps.slice(0, 2) : huge.legs.stream).toEqual([
      { kind: 'missing sequences', ranges: [{ from: 1, to: 1_000_000_000 }], repair: 're-send' },
      { kind: 'count differs', eventKind: BILL_ISSUED, station: 32, cloud: 0, repair: 're-send' },
    ]);
    const gaps = huge.legs.stream.status === 'gaps' ? huge.legs.stream.gaps : [];
    expect(gaps.find((gap) => gap.kind === 'receipt counters missing')).toEqual({ kind: 'receipt counters missing', ranges: [{ from: 1, to: 1_000_000_000 }], repair: 're-send' });
  });

  it('a receipt counter the cloud holds on two bills is a gap, not merged into one', () => {
    const run = check({ ...clean(), cloud: { ...cloud(), receiptCounters: [...receipts, 17, 9, 17] } });
    expect(run.legs.stream).toEqual({ status: 'gaps', gaps: [{ kind: 'receipt counters repeated', counters: [9, 17], repair: 'defect' }] });
  });

  it('gap names are branded, never free text', () => {
    // @ts-expect-error an event kind is a KindName
    const count: Gap = { kind: 'count differs', eventKind: BILL_ISSUED, station: 1, cloud: 0, repair: 'defect' };
    // @ts-expect-error a settlement key is a SettlementKey
    const exception: Gap = { kind: 'settlement exception', rail: 'qr', key: 'qr-1', match: 'ours only', repair: 'settlement' };
    // @ts-expect-error a total's field is one of the day's figures
    const total: Gap = { kind: 'total differs', field: 'bills.tips', station: 1, cloud: 0, repair: 'defect' };
    expect([count, exception, total]).toHaveLength(3);
  });
});
