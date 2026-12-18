import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { deriveCommandId, defineEvent, defineSeam, STATION_KIND, stationStream, type Actor, type AnyStationEffect, type CommandId, type Instant, type NewEvent, type StationContext, type StationId, type StationStream, type StoredEvent, type Series } from '@makan/contracts';
import { emulators, type EmulatorsState } from '@makan/emulators';
import { stationEffects, type StationEffects } from '../effects.ts';
import { oneTimeValues } from '../one-time-values.ts';

/**
 * The station effects runtime on the station event store emulator, with a
 * clock and timers moved by hand: what a print or a card charge does after
 * its event, after a retry, a timeout, a crash and a restart.
 */
const u1 = 'u1' as StationId;
const u1e1 = stationStream(u1, 1 as Series);
const u1e2 = stationStream(u1, 2 as Series);
const Paid = defineEvent({ kind: 'toy paid', version: 1, intent: 'x', payload: z.object({ bill: z.number() }), traits: STATION_KIND });
const Charged = defineEvent({ kind: 'toy charge asked', version: 1, intent: 'x', payload: z.object({ bill: z.number() }), traits: STATION_KIND });
const TerminalFree = defineEvent({ kind: 'toy terminal free', version: 1, intent: 'x', payload: z.object({ bill: z.number() }), traits: STATION_KIND });
const Other = defineEvent({ kind: 'toy other', version: 1, intent: 'x', payload: z.object({}), traits: STATION_KIND });

type Printed = 'printed' | 'paper out' | 'offline';
interface ToyPrinter {
  print(bill: number, key: string): Promise<Printed>;
}
interface ToyTerminal {
  charge(bill: number): Promise<'approved' | 'declined'>;
  idle?(): Promise<boolean>;
}
const printer = defineSeam<ToyPrinter>()('toy printer', ['printed']);
const terminal = defineSeam<ToyTerminal>()('toy terminal', ['approved']);
const issue = (kind: string, body: object) => ({ kind, body, key: kind });
type StoreState = NonNullable<EmulatorsState['station event store']>;

// The store emulator records times by the system clock; the hand clock moves it, so the store and the runtime share one time.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** A clock and timers moved by hand: `after` resolves only when `advance` passes its time. */
function handClock(start = '2026-11-19T12:00:00.000Z') {
  let now = Date.parse(start);
  vi.setSystemTime(now);
  let timers: { at: number; resolve: () => void }[] = [];
  return {
    clock: () => new Date(now).toISOString() as Instant,
    after: (ms: number) => new Promise<void>((resolve) => timers.push({ at: now + ms, resolve })),
    async advance(ms: number, effects: StationEffects) {
      const until = now + ms;
      // Let what is already moving reach its next wait before the clock moves.
      await effects.idle();
      for (;;) {
        const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
        if (due === undefined) break;
        now = due.at;
        vi.setSystemTime(now);
        timers = timers.filter((t) => t !== due);
        due.resolve();
        await effects.idle();
      }
      now = until;
      vi.setSystemTime(now);
      await effects.idle();
    },
  };
}

/** `slowExecute`: each settling command takes a real timer turn, as the device's SQLite write does. `refuses`: the refusal the station answers a command kind with, if any. */
function station(effects: readonly AnyStationEffect[], devices: { printer?: ToyPrinter; terminal?: ToyTerminal }, saved?: StoreState, time = handClock(), slowExecute = false, refuses: (kind: string) => string | undefined = () => undefined) {
  const store = emulators(saved === undefined ? {} : { 'station event store': saved })['station event store'];
  const issued: { kind: string; body: unknown; commandId: CommandId; actor: Actor }[] = [];
  const warnings: string[] = [];
  let n = saved === undefined ? 0 : Math.max(0, ...Object.values(saved.streams).flat().map((event) => event.sequence));
  /** The stream the station appends to: the one its last `open` named. */
  let current: StationStream = u1e1;
  const append = async (kind: string, payload: object, commandId = `0192a1b2-0000-7000-8000-${String(900_000_000_000 + n).slice(-12)}`) => {
    n += 1;
    const event = { kind, kindVersion: 1, payload, eventId: `0192a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`, streamId: current, commandId, groupId: '0192a1b2-0000-7000-8000-000000000001', actor: { kind: 'device', stationId: u1 }, eventTime: time.clock(), stationId: u1, trading: { mode: 'live' } } as unknown as NewEvent;
    const stored = await store.append([event], () => undefined);
    runtime.appended(stored);
    return stored[0] as StoredEvent;
  };
  const execute = async (kind: string, body: unknown, actor: Actor, commandId: CommandId) => {
      if (slowExecute) await new Promise((resolve) => setTimeout(resolve, 5));
      issued.push({ kind, body, commandId, actor });
      const refusal = refuses(kind);
      if (refusal !== undefined) return { outcome: 'refused' as const, refusal };
      const events = await store.byCommand(commandId);
      if (events.length === 0) await append('toy settled', { kind }, commandId);
      return { outcome: 'accepted' as const, events: [] };
  };
  /** What the runtime issues through: `setExecute` puts a failing store or decider in front of it. */
  let executing = execute;
  const runtime = stationEffects({
    effects,
    store,
    stationId: u1,
    execute: (kind, body, actor, commandId) => executing(kind, body, actor, commandId),
    rows: () => Promise.resolve(new Map()),
    context: () => ({ stationId: u1 }) as StationContext,
    adapterFor: (seam) => (seam === printer.name ? devices.printer : devices.terminal),
    derivedCommandId: deriveCommandId,
    clock: time.clock,
    after: time.after,
    oneTimeValues: oneTimeValues(time.after),
    warn: (line) => warnings.push(line),
  });
  return { store, runtime, issued, warnings, append, time, execute, setExecute: (next: typeof execute) => (executing = next), open: (series = 1) => {
      current = stationStream(u1, series as Series);
      return store.open({ stationId: u1, series: series as Series });
    },
  };
}

/** Prints each paid bill; paper out or offline retries; gives up after a minute with the last reason. */
const printReceipt = {
  name: 'toy print receipt',
  intent: 'x',
  delivery: 'at least once',
  on: [Paid],
  seam: printer,
  issues: [],
  timeoutMs: 10_000,
  giveUpAfterMs: 60_000,
  run: async (event: { payload: { bill: number }; eventId: string }, device: ToyPrinter, at: { afterCrash: boolean }) => {
    if (event.payload.bill < 0) throw new Error('a bill below zero cannot be printed');
    const outcome = await device.print(event.payload.bill, event.eventId);
    return outcome === 'printed' ? { settled: [issue('toy record printed', { bill: event.payload.bill, afterCrash: at.afterCrash })] } : { retry: outcome };
  },
  fallback: (event: { payload: { bill: number } }, lastRetry: string | null) => [issue('toy record not printed', { bill: event.payload.bill, why: lastRetry ?? 'gave up' })],
} as unknown as AnyStationEffect;

/** Charges each asked bill once; no answer in 90 s is lost and holds the terminal for 90 s. */
const chargeCard = (extra: object = {}) =>
  ({
    name: 'toy charge card',
    intent: 'x',
    delivery: 'at most once',
    on: [Charged],
    seam: terminal,
    issues: [],
    timeoutMs: 90_000,
    holdAfterNoAnswerMs: 90_000,
    unlockOn: [TerminalFree],
    unlocks: (locked: { payload: { bill: number } }, appended: StoredEvent) => (appended.payload as { bill: number }).bill === locked.payload.bill,
    run: async (event: { payload: { bill: number } }, device: ToyTerminal) => ({ settled: [issue('toy record answer', { bill: event.payload.bill, answer: await device.charge(event.payload.bill) })] }),
    lost: (event: { payload: { bill: number } }, why: string) => [issue('toy record answer', { bill: event.payload.bill, answer: 'unresolved', why })],
    fallback: (event: { payload: { bill: number } }) => [issue('toy record answer', { bill: event.payload.bill, answer: 'not sent' })],
    refused: (event: { payload: { bill: number } }, refusal: object) => [issue('toy record refusal', { bill: event.payload.bill, refused: refusal })],
    ...extra,
  }) as unknown as AnyStationEffect;

function toyPrinter(outcomes: Printed[] = []) {
  const printed: { bill: number; key: string }[] = [];
  return {
    printed,
    device: {
      print(bill: number, key: string) {
        const outcome = outcomes.shift() ?? 'printed';
        if (outcome === 'printed' && !printed.some((p) => p.key === key)) printed.push({ bill, key });
        return Promise.resolve(outcome);
      },
    } satisfies ToyPrinter,
  };
}

function toyTerminal() {
  const calls: number[] = [];
  let answer: Promise<'approved' | 'declined'> = Promise.resolve('approved');
  return {
    calls,
    hang: () => {
      answer = new Promise(() => undefined);
    },
    answerWith: (a: 'approved' | 'declined') => {
      answer = Promise.resolve(a);
    },
    device: {
      charge(bill: number) {
        calls.push(bill);
        return answer;
      },
    } as ToyTerminal,
  };
}

const kindsOf = (issued: readonly { kind: string }[]) => issued.map((i) => i.kind);

describe('station effects: at least once (a printer)', () => {
  it("a new effect never acts on history: bills paid before it existed are not printed, the next one is", async () => {
    const paper = toyPrinter();
    const s = station([printReceipt], { printer: paper.device });
    await s.open();
    await s.append('toy paid', { bill: 1 });
    await s.runtime.start();
    await s.runtime.idle();
    expect(paper.printed).toEqual([]);
    await s.append('toy paid', { bill: 2 });
    await s.runtime.idle();
    expect(paper.printed.map((p) => p.bill)).toEqual([2]);
    expect(s.issued.map((i) => i.body)).toEqual([{ bill: 2, afterCrash: false }]);
  });

  it('prints each event of its kinds once, in order, skips other kinds, and settles with a command derived from the event', async () => {
    const paper = toyPrinter();
    const s = station([printReceipt], { printer: paper.device });
    await s.open();
    await s.runtime.start();
    const first = await s.append('toy paid', { bill: 1 });
    await s.append('toy other', {});
    await s.append('toy paid', { bill: 2 });
    await s.runtime.idle();
    expect(paper.printed.map((p) => p.bill)).toEqual([1, 2]);
    expect(s.issued[0]?.commandId).toBe(deriveCommandId('station effect toy print receipt', `${first.eventId} 0`));
    expect(await s.store.effectMarks(u1e1, 'toy print receipt')).toMatchObject({ started: 5, settled: 5 });
  });

  it('settling by key: two events naming the same key call the device each time and settle under one command derived from the key, recorded once', async () => {
    const paper = toyPrinter();
    const byBill = { ...printReceipt, name: 'toy print by bill', settlesBy: 'key', run: async (event: { payload: { bill: number }; eventId: string }, device: ToyPrinter) => {
      await device.print(event.payload.bill, event.eventId);
      return { settled: [{ kind: 'toy record printed', body: { bill: event.payload.bill }, key: `bill ${String(event.payload.bill)}` }] };
    } } as unknown as AnyStationEffect;
    const s = station([byBill], { printer: paper.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy paid', { bill: 7 });
    const second = await s.append('toy paid', { bill: 7 });
    await s.runtime.idle();
    expect(paper.printed.map((p) => p.bill)).toEqual([7, 7]);
    const keyed = deriveCommandId('station effect toy print by bill', 'bill 7 0');
    expect(s.issued.map((i) => i.commandId)).toEqual([keyed, keyed]);
    expect(await s.store.byCommand(keyed)).toHaveLength(1);
    expect((await s.store.effectMarks(u1e1, 'toy print by bill'))?.settled).toBeGreaterThanOrEqual(second.sequence);
  });

  it('paper out holds its queue with backoff and tells staff why; the next bill waits behind it; loading paper prints both in order', async () => {
    const paper = toyPrinter(['paper out', 'paper out']);
    const s = station([printReceipt], { printer: paper.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy paid', { bill: 1 });
    await s.runtime.idle();
    await s.append('toy paid', { bill: 2 });
    await s.runtime.idle();
    expect(paper.printed).toEqual([]);
    expect(s.runtime.status()[0]).toMatchObject({ effect: 'toy print receipt', seam: 'toy printer', held: 'paper out' });
    await s.time.advance(1, s.runtime);
    expect(s.runtime.status()[0]?.waiting).toBe(2);
    await s.time.advance(1_000, s.runtime);
    expect(paper.printed).toEqual([]);
    await s.time.advance(2_000, s.runtime);
    expect(paper.printed.map((p) => p.bill)).toEqual([1, 2]);
    expect(s.runtime.status()[0]).toMatchObject({ held: null, waiting: 0 });
  });

  it('gives up past its time with the last reason it saw, and moves on to the next bill', async () => {
    const outcomes = Array<Printed>(20).fill('offline');
    const paper = toyPrinter(outcomes);
    const s = station([printReceipt], { printer: paper.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy paid', { bill: 1 });
    await s.time.advance(59_000, s.runtime);
    expect(s.issued).toEqual([]);
    await s.time.advance(1_000, s.runtime);
    expect(kindsOf(s.issued)).toEqual(['toy record not printed']);
    expect(s.issued[0]?.body).toEqual({ bill: 1, why: 'offline' });
    outcomes.length = 0;
    await s.append('toy paid', { bill: 2 });
    await s.runtime.idle();
    expect(paper.printed.map((p) => p.bill)).toEqual([2]);
    expect(s.warnings).toEqual([]);
  });

  it('an event it cannot make a call of goes straight to the fallback, and never holds the queue', async () => {
    const paper = toyPrinter();
    const s = station([printReceipt], { printer: paper.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy paid', { bill: -1 });
    await s.append('toy paid', { bill: 2 });
    await s.runtime.idle();
    expect(kindsOf(s.issued)).toEqual(['toy record not printed', 'toy record printed']);
    expect(s.warnings[0]).toMatch(/could not run on 'toy paid'/);
  });

  it('a call that never answers counts as no answer and is tried again, freeing the printer meanwhile', async () => {
    let hang = true;
    const device: ToyPrinter = { print: () => (hang ? new Promise(() => undefined) : Promise.resolve('printed')) };
    const s = station([printReceipt], { printer: device });
    await s.open();
    await s.runtime.start();
    await s.append('toy paid', { bill: 1 });
    await s.time.advance(10_000, s.runtime);
    expect(s.runtime.status()[0]?.held).toBe('the toy printer did not answer');
    hang = false;
    await s.time.advance(1_000, s.runtime);
    expect(kindsOf(s.issued)).toEqual(['toy record printed']);
  });

  it('stopped after the call and before the record: the restart prints again, flagged after a crash', async () => {
    const paper = toyPrinter();
    const first = station([printReceipt], { printer: paper.device });
    await first.open();
    await first.runtime.start();
    const paid = await first.store.append([{ kind: 'toy paid', kindVersion: 1, payload: { bill: 7 }, eventId: '0192a1b2-0000-7000-8000-0000000000f7', streamId: u1e1, commandId: '0192a1b2-0000-7000-8000-0000000000c7', groupId: '0192a1b2-0000-7000-8000-000000000001', actor: { kind: 'device', stationId: u1 }, eventTime: first.time.clock(), stationId: u1, trading: { mode: 'live' } } as unknown as NewEvent], () => undefined);
    // The station stopped after `started` moved and the paper came out, before the record.
    await first.store.markEffect(u1e1, 'toy print receipt', 'started', paid[0]?.sequence ?? 0);
    const again = station([printReceipt], { printer: paper.device }, first.store.state(), first.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    expect(again.issued.map((i) => i.body)).toEqual([{ bill: 7, afterCrash: true }]);
  });

  it('stopped while only waiting for the printer: the restart prints it as a first try, never flagged after a crash', async () => {
    let hang = true;
    const device: ToyPrinter = { print: () => (hang ? new Promise(() => undefined) : Promise.resolve('printed')) };
    const slip = { ...printReceipt, name: 'toy print slip', on: [Other] } as unknown as AnyStationEffect;
    const first = station([printReceipt, slip], { printer: device });
    await first.open();
    await first.runtime.start();
    await first.append('toy other', {});
    await first.append('toy paid', { bill: 1 });
    await first.runtime.idle();
    // The slip hangs on the printer; the receipt waits its turn. The station stops.
    hang = false;
    const again = station([printReceipt, slip], { printer: device }, first.store.state(), first.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    const receipts = again.issued.filter((i) => (i.body as { bill?: number }).bill === 1).map((i) => i.body);
    expect(receipts).toEqual([{ bill: 1, afterCrash: false }]);
  });

  it('a printer out of paper while it recovers a crashed print holds no card charge, and the station goes idle', async () => {
    const first = station([printReceipt, chargeCard()], { printer: toyPrinter().device, terminal: toyTerminal().device });
    await first.open();
    await first.runtime.start();
    const paid = await first.store.append([{ kind: 'toy paid', kindVersion: 1, payload: { bill: 7 }, eventId: '0192a1b2-0000-7000-8000-0000000000f8', streamId: u1e1, commandId: '0192a1b2-0000-7000-8000-0000000000c8', groupId: '0192a1b2-0000-7000-8000-000000000001', actor: { kind: 'device', stationId: u1 }, eventTime: first.time.clock(), stationId: u1, trading: { mode: 'live' } } as unknown as NewEvent], () => undefined);
    // The station stopped mid-print.
    await first.store.markEffect(u1e1, 'toy print receipt', 'started', paid[0]?.sequence ?? 0);
    const card = toyTerminal();
    const again = station([printReceipt, chargeCard()], { printer: toyPrinter(Array<Printed>(20).fill('paper out')).device, terminal: card.device }, first.store.state(), first.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    expect(again.runtime.status()[0]).toMatchObject({ held: 'paper out' });
    await again.append('toy charge asked', { bill: 5 });
    await again.runtime.idle();
    expect(card.calls).toEqual([5]);
    expect(again.issued.map((i) => i.body)).toEqual([{ bill: 5, answer: 'approved' }]);
  });

  it('idle waits for the fallback a thrown run settles with', async () => {
    const s = station([printReceipt], { printer: toyPrinter().device }, undefined, handClock(), true);
    await s.open();
    await s.runtime.start();
    await s.append('toy paid', { bill: -1 });
    await s.runtime.idle();
    expect(kindsOf(s.issued)).toEqual(['toy record not printed']);
  });

  it('stopped mid-retry: the restart starts at once and the other effects run while it tries again, still flagged after a crash', async () => {
    const paper = toyPrinter();
    const first = station([printReceipt], { printer: paper.device });
    await first.open();
    await first.runtime.start();
    const paid = await first.store.append([{ kind: 'toy paid', kindVersion: 1, payload: { bill: 7 }, eventId: '0192a1b2-0000-7000-8000-0000000000f7', streamId: u1e1, commandId: '0192a1b2-0000-7000-8000-0000000000c7', groupId: '0192a1b2-0000-7000-8000-000000000001', actor: { kind: 'device', stationId: u1 }, eventTime: first.time.clock(), stationId: u1, trading: { mode: 'live' } } as unknown as NewEvent], () => undefined);
    await first.store.markEffect(u1e1, 'toy print receipt', 'started', paid[0]?.sequence ?? 0);
    await first.store.markEffect(u1e1, 'toy charge card', 'started', 0);
    await first.store.markEffect(u1e1, 'toy charge card', 'settled', 0);
    // Out of paper after the restart: the print retries on its backoff, for up to a minute.
    const card = toyTerminal();
    const again = station([printReceipt, chargeCard()], { printer: toyPrinter(['paper out', 'paper out', 'paper out']).device, terminal: card.device }, first.store.state(), first.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    expect(again.runtime.status().find((s) => s.effect === 'toy print receipt')?.held).toBe('paper out');
    // A diner pays meanwhile: the charge goes out at once, not after the printer's retries.
    await again.append('toy charge asked', { bill: 8 });
    await again.runtime.idle();
    expect(card.calls).toEqual([8]);
    await again.time.advance(10_000, again.runtime);
    expect(again.issued.map((i) => i.body)).toEqual([{ bill: 8, answer: 'approved' }, { bill: 7, afterCrash: true }]);
  });

  it('stopped after the record and before the settled mark: the restart calls nothing again', async () => {
    const paper = toyPrinter();
    const first = station([printReceipt], { printer: paper.device });
    await first.open();
    await first.runtime.start();
    const paid = await first.append('toy paid', { bill: 1 });
    await first.runtime.idle();
    const marks = await first.store.effectMarks(u1e1, 'toy print receipt');
    const saved = first.store.state();
    // The station stopped after the record was appended and before the settled mark moved:
    // started on the paid bill, settled one behind it.
    const before = { ...saved, effects: { 'toy print receipt': { ...marks, started: paid.sequence, settled: paid.sequence - 1 } } } as unknown as StoreState;
    const calls: number[] = [];
    const again = station([printReceipt], { printer: { print: (bill) => (calls.push(bill), Promise.resolve('printed')) } }, before, first.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    expect(calls).toEqual([]);
    expect(again.issued).toEqual([]);
  });
});

describe('station effects: at most once (a card terminal)', () => {
  it('charges once and settles with the answer', async () => {
    const card = toyTerminal();
    const s = station([chargeCard()], { terminal: card.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.runtime.idle();
    expect(card.calls).toEqual([1]);
    expect(s.issued.map((i) => i.body)).toEqual([{ bill: 1, answer: 'approved' }]);
  });

  it('a refused settle is recorded before the event settles: the effect, the event, the command and the refusal, under a command derived from the event; never charged again', async () => {
    const card = toyTerminal();
    const s = station([chargeCard()], { terminal: card.device }, undefined, handClock(), false, (kind) => (kind === 'toy record answer' ? 'answer for another attempt' : undefined));
    await s.open();
    await s.runtime.start();
    const asked = await s.append('toy charge asked', { bill: 1 });
    await s.runtime.idle();
    expect(kindsOf(s.issued)).toEqual(['toy record answer', 'toy record refusal']);
    expect(s.issued[1]).toMatchObject({
      body: { bill: 1, refused: { effect: 'toy charge card', settling: { eventId: asked.eventId, kind: 'toy charge asked' }, command: 'toy record answer', refusal: 'answer for another attempt' } },
      commandId: deriveCommandId('station effect toy charge card', `${asked.eventId} refused`),
    });
    // The refusal's record is on the stream, and only then is the event settled.
    expect((await s.store.byCommand(deriveCommandId('station effect toy charge card', `${asked.eventId} refused`))).map((event) => event.kind)).toEqual(['toy settled']);
    expect((await s.store.effectMarks(u1e1, 'toy charge card'))?.settled).toBeGreaterThanOrEqual(asked.sequence);
    expect(s.warnings).toEqual([expect.stringContaining("with 'toy record answer', which was refused: answer for another attempt")]);
    // The next charge runs; a restart charges nothing again.
    await s.append('toy charge asked', { bill: 2 });
    await s.runtime.idle();
    expect(card.calls).toEqual([1, 2]);
    const again = station([chargeCard()], { terminal: card.device }, s.store.state(), s.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    expect(card.calls).toEqual([1, 2]);
  });

  it('a refusal nothing could record never settles: the charge stays in doubt, the next append recovers it lost with the terminal held, never charged again', async () => {
    const card = toyTerminal();
    let refusing = true;
    const refuses = (kind: string) => (refusing && (kind === 'toy record answer' || kind === 'toy record refusal') ? 'invalid body' : undefined);
    const s = station([chargeCard()], { terminal: card.device }, undefined, handClock(), false, refuses);
    await s.open();
    await s.runtime.start();
    const asked = await s.append('toy charge asked', { bill: 1 });
    await s.runtime.idle();
    expect(kindsOf(s.issued)).toEqual(['toy record answer', 'toy record refusal']);
    expect(await s.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ started: asked.sequence, settled: asked.sequence - 1 });
    // The next append finds it started and not settled: it is recovered, never sent to the terminal again.
    refusing = false;
    await s.append('toy charge asked', { bill: 2 });
    await s.runtime.idle();
    expect(card.calls).toEqual([1]);
    expect(s.issued[2]?.body).toEqual({ bill: 1, answer: 'unresolved', why: 'no answer' });
    expect(s.runtime.status()[0]?.held).toBe('waiting for the toy terminal to be free');
    // A restart on that store charges nothing again either.
    const again = station([chargeCard()], { terminal: card.device }, s.store.state(), s.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    expect(card.calls).toEqual([1]);
  });

  it("says when its call went out, and keeps saying so until the answer is recorded: a pay screen times its ring from it and never shows 'getting ready' to a diner just charged (G56)", async () => {
    let answer: (a: 'approved') => void = () => undefined;
    const calls: number[] = [];
    const device: ToyTerminal = {
      charge(bill) {
        calls.push(bill);
        return new Promise((done) => (answer = done));
      },
    };
    let record: () => void = () => undefined;
    const s = station([chargeCard()], { terminal: device });
    const execute = s.execute;
    s.setExecute(async (kind, body, actor, commandId) => {
      await new Promise<void>((done) => (record = done));
      return execute(kind, body, actor, commandId);
    });
    await s.open();
    await s.runtime.start();
    expect(s.runtime.status()[0]?.calling).toBeNull();
    const called = s.time.clock();
    await s.append('toy charge asked', { bill: 1 });
    await vi.waitFor(() => { expect(calls).toEqual([1]); });
    expect(s.runtime.status()[0]?.calling).toBe(called);
    answer('approved');
    await new Promise((done) => setTimeout(done, 0));
    // Answered, not yet recorded: still the call under way.
    expect(s.runtime.status()[0]?.calling).toBe(called);
    record();
    await s.runtime.idle();
    expect(s.issued.map((i) => i.body)).toEqual([{ bill: 1, answer: 'approved' }]);
    expect(s.runtime.status()[0]?.calling).toBeNull();
  });

  it('a settling command that throws (a full disk) is never a second call: the charge stays in doubt, staff see it, and it is recorded lost once the disk has room', async () => {
    const card = toyTerminal();
    let full = true;
    const s = station([chargeCard()], { terminal: card.device });
    const execute = s.execute;
    s.setExecute(async (kind, body, actor, commandId) => {
      if (full) throw new Error('station event store: disk full');
      return execute(kind, body, actor, commandId);
    });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.runtime.idle();
    expect(s.warnings).toEqual([expect.stringContaining('which was refused: Error: station event store: disk full')]);
    expect(s.runtime.status()[0]).toMatchObject({ unrecorded: true });
    // The diner taps again; the disk is back.
    full = false;
    await s.append('toy charge asked', { bill: 2 });
    await s.runtime.idle();
    expect(card.calls).toEqual([1]);
    expect(s.issued.map((i) => i.body)).toEqual([{ bill: 1, answer: 'unresolved', why: 'no answer' }]);
    const again = station([chargeCard()], { terminal: card.device }, s.store.state(), s.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    expect(card.calls).toEqual([1]);
  });

  it('a settle recorded whose settled mark throws (a disk filling): the retry finds it recorded, charges nothing again, and staff are no longer told it is unrecorded', async () => {
    const card = toyTerminal();
    const s = station([chargeCard()], { terminal: card.device });
    await s.open();
    await s.runtime.start();
    // The disk fills after start-up: the next settled mark (the charge's) throws once.
    const mark = s.store.markEffect.bind(s.store);
    let full = true;
    s.store.markEffect = (stream, effect, which, to) => {
      if (full && which === 'settled') {
        full = false;
        return Promise.reject(new Error('station event store: disk full'));
      }
      return mark(stream, effect, which, to);
    };
    const asked = await s.append('toy charge asked', { bill: 1 });
    await s.runtime.idle();
    expect(s.issued.map((i) => i.body)).toEqual([{ bill: 1, answer: 'approved' }]);
    expect(s.runtime.status()[0]).toMatchObject({ unrecorded: true });
    await s.time.advance(1_000, s.runtime);
    expect(card.calls).toEqual([1]);
    expect(s.issued).toHaveLength(1);
    expect((await s.store.effectMarks(u1e1, 'toy charge card'))?.settled).toBeGreaterThanOrEqual(asked.sequence);
    expect(s.runtime.status()[0]).toMatchObject({ unrecorded: false, held: null });
  });

  it('no answer in time: the attempt is lost, the terminal is held so the next charge waits, and the hold ends by time', async () => {
    const card = toyTerminal();
    card.hang();
    const s = station([chargeCard()], { terminal: card.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.time.advance(90_000, s.runtime);
    expect(s.issued.map((i) => i.body)).toEqual([{ bill: 1, answer: 'unresolved', why: 'no answer' }]);
    expect(await s.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ heldSince: '2026-11-19T12:01:30.000Z' });
    card.answerWith('approved');
    await s.append('toy charge asked', { bill: 2 });
    await s.time.advance(60_000, s.runtime);
    expect(card.calls).toEqual([1]);
    expect(s.runtime.status()[0]?.held).toBe('waiting for the toy terminal to be free');
    await s.time.advance(31_000, s.runtime);
    expect(card.calls).toEqual([1, 2]);
    expect(await s.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ heldSince: null });
  });

  it('an answer that asks to hold settles with its own why and holds the terminal like no answer, from the call\'s own bound', async () => {
    const card = toyTerminal();
    const unresolved = chargeCard({ run: async (event: { payload: { bill: number } }, device: ToyTerminal) => (event.payload.bill === 1 ? { settled: [issue('toy record answer', { bill: 1, answer: 'unresolved', why: 'bank timeout' })], hold: true } : { settled: [issue('toy record answer', { bill: event.payload.bill, answer: await device.charge(event.payload.bill) })] }) });
    const s = station([unresolved], { terminal: card.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.runtime.idle();
    expect(s.issued.map((i) => i.body)).toEqual([{ bill: 1, answer: 'unresolved', why: 'bank timeout' }]);
    expect(await s.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ heldSince: '2026-11-19T12:01:30.000Z' });
    await s.append('toy charge asked', { bill: 2 });
    await s.time.advance(179_000, s.runtime);
    expect(card.calls).toEqual([]);
    await s.time.advance(2_000, s.runtime);
    expect(card.calls).toEqual([2]);
  });

  it('a device that says its call reached the terminal after the call is over sets nothing: the seam never reads as calling again', async () => {
    let late: () => void = () => undefined;
    const silent = chargeCard({
      run: (_event: unknown, _device: ToyTerminal, at: { sent: () => void }) => {
        late = () => {
          at.sent();
        };
        return new Promise(() => undefined);
      },
    });
    const s = station([silent], { terminal: toyTerminal().device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.time.advance(90_000, s.runtime);
    expect(s.runtime.status()[0]).toMatchObject({ calling: null, reached: null });
    late();
    expect(s.runtime.status()[0]).toMatchObject({ calling: null, reached: null });
  });

  it('a link lost 2 s after the call went out holds the terminal from the call\'s bound, as a restart does, never from the 2 s answer', async () => {
    const card = toyTerminal();
    let drop: () => void = () => undefined;
    const dropped = new Promise<void>((done) => {
      drop = done;
    });
    const lostLink = chargeCard({
      run: async (event: { payload: { bill: number } }, device: ToyTerminal) => {
        if (event.payload.bill !== 1) return { settled: [issue('toy record answer', { bill: event.payload.bill, answer: await device.charge(event.payload.bill) })] };
        await dropped;
        return { settled: [issue('toy record answer', { bill: 1, answer: 'unresolved', why: 'link lost after send' })], hold: true };
      },
    });
    const s = station([lostLink], { terminal: card.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.time.advance(2_000, s.runtime);
    drop();
    await s.runtime.idle();
    expect(s.issued.map((i) => i.body)).toEqual([{ bill: 1, answer: 'unresolved', why: 'link lost after send' }]);
    // The terminal may stay on the sale for the call's whole bound (90 s from 12:00:00), then the hold runs its 90 s.
    expect(await s.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ heldSince: '2026-11-19T12:01:30.000Z' });
    await s.append('toy charge asked', { bill: 2 });
    // Past where a hold from the 2 s answer would have ended (12:01:32): still held.
    await s.time.advance(176_000, s.runtime);
    expect(card.calls).toEqual([]);
    await s.time.advance(30_000, s.runtime);
    expect(card.calls).toEqual([2]);
  });

  it('an unlock event for the held attempt frees the terminal at once; one for another attempt does not', async () => {
    const card = toyTerminal();
    card.hang();
    const s = station([chargeCard()], { terminal: card.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.time.advance(90_000, s.runtime);
    card.answerWith('approved');
    await s.append('toy charge asked', { bill: 2 });
    await s.append('toy terminal free', { bill: 9 });
    await s.runtime.idle();
    expect(card.calls).toEqual([1]);
    await s.append('toy terminal free', { bill: 1 });
    await s.time.advance(1_000, s.runtime);
    expect(card.calls).toEqual([1, 2]);
  });

  it('a terminal that says it is idle frees the hold before its time', async () => {
    const card = toyTerminal();
    card.hang();
    let free = false;
    const s = station([chargeCard({ idle: () => Promise.resolve(free) })], { terminal: card.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.time.advance(90_000, s.runtime);
    card.answerWith('approved');
    await s.append('toy charge asked', { bill: 2 });
    await s.time.advance(2_000, s.runtime);
    expect(card.calls).toEqual([1]);
    free = true;
    await s.time.advance(4_000, s.runtime);
    expect(card.calls).toEqual([1, 2]);
  });

  it('stopped mid-call: the restart never charges again, records it lost and holds the terminal, across a second restart too', async () => {
    const card = toyTerminal();
    const first = station([chargeCard()], { terminal: card.device });
    await first.open();
    await first.runtime.start();
    card.hang();
    await first.append('toy charge asked', { bill: 1 });
    await first.runtime.idle();
    expect(card.calls).toEqual([1]);
    // The kiosk loses power mid-call.
    const again = station([chargeCard()], { terminal: card.device }, first.store.state(), first.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    expect(card.calls).toEqual([1]);
    expect(again.issued.map((i) => i.body)).toEqual([{ bill: 1, answer: 'unresolved', why: 'station restarted' }]);
    // And again before the hold ends: the terminal stays held.
    const third = station([chargeCard()], { terminal: card.device }, again.store.state(), first.time);
    await third.open();
    await third.runtime.start();
    card.answerWith('approved');
    await third.append('toy charge asked', { bill: 2 });
    await third.time.advance(30_000, third.runtime);
    expect(card.calls).toEqual([1]);
    // The hold covers the call's whole bound: 90 s on the terminal from 12:00:00, then 90 s more.
    await third.time.advance(61_000, third.runtime);
    expect(card.calls).toEqual([1]);
    await third.time.advance(90_000, third.runtime);
    expect(card.calls).toEqual([1, 2]);
  });

  it('stopped while a second charge waits behind a hold: the restart never records it lost, and an unlock for the held attempt frees it', async () => {
    const card = toyTerminal();
    card.hang();
    const first = station([chargeCard()], { terminal: card.device });
    await first.open();
    await first.runtime.start();
    await first.append('toy charge asked', { bill: 1 });
    await first.time.advance(90_000, first.runtime);
    await first.append('toy charge asked', { bill: 2 });
    await first.runtime.idle();
    expect(card.calls).toEqual([1]);
    // The kiosk loses power while charge 2 waits for the terminal.
    card.answerWith('approved');
    const again = station([chargeCard()], { terminal: card.device }, first.store.state(), first.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    expect(again.issued).toEqual([]);
    expect(card.calls).toEqual([1]);
    await again.append('toy terminal free', { bill: 1 });
    await again.time.advance(1_000, again.runtime);
    expect(card.calls).toEqual([1, 2]);
    expect(again.issued.map((i) => i.body)).toEqual([{ bill: 2, answer: 'approved' }]);
  });

  it('a charge queued behind one that gets no answer meets the hold, never the terminal', async () => {
    const card = toyTerminal();
    card.hang();
    const voids = { ...chargeCard(), name: 'toy void card', on: [Other], unlockOn: [] } as unknown as AnyStationEffect;
    const s = station([chargeCard(), voids], { terminal: card.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.append('toy other', {});
    await s.runtime.idle();
    card.answerWith('approved');
    await s.time.advance(90_000, s.runtime);
    expect(card.calls).toEqual([1]);
    expect(s.runtime.status()[1]?.held).toBe('waiting for the toy terminal to be free');
  });

  it('an answer a cast slips two commands into issues only the first, the done mark, and says so', async () => {
    const twice = chargeCard({ run: (event: { payload: { bill: number } }) => Promise.resolve({ settled: [issue('toy record answer', { bill: event.payload.bill, answer: 'approved' }), issue('toy record extra', {})] }) });
    const s = station([twice], { terminal: toyTerminal().device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.runtime.idle();
    expect(kindsOf(s.issued)).toEqual(['toy record answer']);
    expect(s.warnings).toEqual([expect.stringMatching(/with 2 commands; only 'toy record answer' is issued/)]);
  });

  it('a hold with no call waiting on the terminal still ends by time: the mark on disk and the staff line clear', async () => {
    const card = toyTerminal();
    card.hang();
    const s = station([chargeCard()], { terminal: card.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.time.advance(90_000, s.runtime);
    expect(s.runtime.status()[0]?.held).toBe('waiting for the toy terminal to be free');
    await s.time.advance(89_000, s.runtime);
    expect(await s.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ heldSince: '2026-11-19T12:01:30.000Z' });
    await s.time.advance(1_000, s.runtime);
    expect(s.runtime.status()[0]).toMatchObject({ held: null, since: null });
    expect(await s.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ heldSince: null });
  });

  it('a hold whose time passed while the station was off is released at boot', async () => {
    const card = toyTerminal();
    card.hang();
    const first = station([chargeCard()], { terminal: card.device });
    await first.open();
    await first.runtime.start();
    await first.append('toy charge asked', { bill: 1 });
    await first.time.advance(90_000, first.runtime);
    const saved = first.store.state();
    // The station is off for 100 s.
    await first.time.advance(100_000, first.runtime);
    const again = station([chargeCard()], { terminal: card.device }, saved, first.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    expect(again.runtime.status()[0]).toMatchObject({ held: null, since: null });
    expect(await again.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ heldSince: null });
  });

  it('an unlocks that throws frees nothing, never fails the append, and says why', async () => {
    const card = toyTerminal();
    card.hang();
    const s = station([chargeCard({ unlocks: () => { throw new Error('no bill on this kind'); } })], { terminal: card.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.time.advance(90_000, s.runtime);
    await expect(s.append('toy terminal free', { bill: 1 })).resolves.toMatchObject({ kind: 'toy terminal free' });
    await s.runtime.idle();
    expect(s.runtime.status()[0]?.held).toBe('waiting for the toy terminal to be free');
    expect(s.warnings).toEqual([expect.stringMatching(/could not tell whether an append frees the toy terminal: Error: no bill on this kind/)]);
  });

  it('a started charge whose event was forgotten is not mistaken for the next one: the terminal is held, then the next charge runs once', async () => {
    const card = toyTerminal();
    const first = station([chargeCard()], { terminal: card.device });
    await first.open();
    await first.runtime.start();
    card.hang();
    await first.append('toy charge asked', { bill: 1 });
    await first.append('toy charge asked', { bill: 2 });
    await first.runtime.idle();
    expect(card.calls).toEqual([1]);
    // The station stops mid-call, and the in-flight test event is forgotten.
    const saved = first.store.state();
    const own = saved.streams[u1e1] ?? [];
    const kept = { ...Object.fromEntries(Object.entries(saved).filter(([key]) => key !== 'local')), streams: { ...saved.streams, [u1e1]: own.filter((event) => event.sequence !== 1) } } as unknown as StoreState;
    // The stopped process is gone: the restart talks to the terminal through a device of its own, so only its calls count.
    const terminalAfter = toyTerminal();
    const again = station([chargeCard()], { terminal: terminalAfter.device }, kept, first.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    expect(terminalAfter.calls).toEqual([]);
    expect(again.issued).toEqual([]);
    expect(again.runtime.status()[0]?.held).toBe('waiting for the toy terminal to be free');
    // The call reached the terminal at 12:00:00 and may run its 90 s: the hold runs 90 s past that bound.
    expect(await again.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ heldSince: '2026-11-19T12:01:30.000Z' });
    await again.time.advance(90_000, again.runtime);
    expect(terminalAfter.calls).toEqual([]);
    await again.time.advance(90_000, again.runtime);
    expect(terminalAfter.calls).toEqual([2]);
    expect(again.issued.map((i) => i.body)).toEqual([{ bill: 2, answer: 'approved' }]);
  });

  it('a terminal that can say what happened settles a lost call from its answer, with no hold', async () => {
    const card = toyTerminal();
    const first = station([chargeCard()], { terminal: card.device });
    await first.open();
    await first.runtime.start();
    card.hang();
    await first.append('toy charge asked', { bill: 1 });
    await first.runtime.idle();
    const inquire = (event: { payload: { bill: number } }) => Promise.resolve({ settled: [issue('toy record answer', { bill: event.payload.bill, answer: 'approved', via: 'inquiry' })] });
    const again = station([chargeCard({ inquire })], { terminal: card.device }, first.store.state(), first.time);
    await again.open();
    await again.runtime.start();
    await again.runtime.idle();
    expect(again.issued.map((i) => i.body)).toEqual([{ bill: 1, answer: 'approved', via: 'inquiry' }]);
    expect(await again.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ heldSince: null });
  });

  it('a throw before the call is the fallback; a throw after the call went out is lost, never the fallback', async () => {
    const card = toyTerminal();
    const before = chargeCard({ run: () => Promise.reject(new Error('cannot build the frame')) });
    const s = station([before], { terminal: card.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.runtime.idle();
    expect(s.issued.map((i) => i.body)).toEqual([{ bill: 1, answer: 'not sent' }]);

    const after = chargeCard({
      run: async (event: { payload: { bill: number } }, device: ToyTerminal) => {
        await device.charge(event.payload.bill);
        throw new Error('the answer could not be read');
      },
    });
    const t = station([after], { terminal: toyTerminal().device });
    await t.open();
    await t.runtime.start();
    await t.append('toy charge asked', { bill: 2 });
    await t.runtime.idle();
    expect(t.issued.map((i) => i.body)).toEqual([{ bill: 2, answer: 'unresolved', why: 'no answer' }]);
    expect(await t.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ heldSince: expect.any(String) as string });
  });
});

describe('station effects: who settles, and a call that runs while the seam is held', () => {
  it("settles as the station's device, or as the system process it names for a command no device may issue", async () => {
    const card = toyTerminal();
    const s = station([chargeCard(), { ...printReceipt, actor: { kind: 'system', process: 'toy printing' } } as unknown as AnyStationEffect], { terminal: card.device, printer: toyPrinter().device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.append('toy paid', { bill: 2 });
    await s.runtime.idle();
    expect(s.issued.map((i) => [i.kind, i.actor])).toEqual([
      ['toy record answer', { kind: 'device', stationId: u1 }],
      ['toy record printed', { kind: 'system', process: 'toy printing' }],
    ]);
  });

  it("a read-only call that runs while held goes past the terminal's hold, one call at a time; the next charge still waits", async () => {
    const card = toyTerminal();
    card.hang();
    const asked: number[] = [];
    const Resolve = defineEvent({ kind: 'toy resolve asked', version: 1, intent: 'x', payload: z.object({ bill: z.number() }), traits: STATION_KIND });
    const resolveCard = {
      name: 'toy resolve card',
      intent: 'x',
      delivery: 'at least once',
      whileHeld: 'runs',
      on: [Resolve],
      seam: terminal,
      issues: [],
      timeoutMs: 10_000,
      giveUpAfterMs: 600_000,
      run: (event: { payload: { bill: number } }) => {
        asked.push(event.payload.bill);
        return Promise.resolve({ settled: [issue('toy record heard', { bill: event.payload.bill })] });
      },
      fallback: () => [],
    } as unknown as AnyStationEffect;
    const s = station([chargeCard(), resolveCard], { terminal: card.device });
    await s.open();
    await s.runtime.start();
    await s.append('toy charge asked', { bill: 1 });
    await s.time.advance(90_000, s.runtime);
    expect(await s.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ heldSince: '2026-11-19T12:01:30.000Z' });
    await s.append('toy resolve asked', { bill: 1 });
    await s.append('toy charge asked', { bill: 2 });
    await s.time.advance(1_000, s.runtime);
    expect(asked).toEqual([1]);
    expect(card.calls).toEqual([1]);
  });
});

describe('station effects: one call at a time per seam', () => {
  it('two effects on one printer never print at once', async () => {
    let busy = 0;
    let most = 0;
    const time = handClock();
    const device: ToyPrinter = {
      async print() {
        busy += 1;
        most = Math.max(most, busy);
        await Promise.resolve();
        busy -= 1;
        return 'printed';
      },
    };
    const slip = { ...printReceipt, name: 'toy print slip', on: [Other] } as unknown as AnyStationEffect;
    const s = station([printReceipt, slip], { printer: device }, undefined, time);
    await s.open();
    await s.runtime.start();
    await s.append('toy paid', { bill: 1 });
    await s.append('toy other', {});
    await s.append('toy paid', { bill: 2 });
    await s.runtime.idle();
    expect(most).toBe(1);
    expect(s.issued).toHaveLength(3);
  });
});

describe('station effects: across a series roll', () => {
  it('a receipt still waiting on the closed stream prints after the roll, before the new stream\'s, each once', async () => {
    const paper = toyPrinter(['offline']);
    const first = station([printReceipt], { printer: paper.device });
    await first.open();
    await first.runtime.start();
    await first.append('toy paid', { bill: 1 });
    await first.runtime.idle();
    expect(paper.printed).toEqual([]);
    const again = station([printReceipt], { printer: paper.device }, first.store.state(), first.time);
    expect(await again.open(2)).toMatchObject({ status: 'rolled' });
    await again.runtime.start();
    await again.append('toy paid', { bill: 2 });
    await again.runtime.idle();
    expect(paper.printed.map((p) => p.bill)).toEqual([1, 2]);
    expect(await again.store.effectMarks(u1e1, 'toy print receipt')).toMatchObject({ started: 1, settled: 1 });
    expect(await again.store.effectMarks(u1e2, 'toy print receipt')).toMatchObject({ settled: (await again.store.ownStreams()).at(-1)?.head });
  });

  it('a charge left started on the closed stream is never sent again: the restart settles it lost and holds the terminal', async () => {
    const card = toyTerminal();
    const first = station([chargeCard()], { terminal: card.device });
    await first.open();
    await first.runtime.start();
    card.hang();
    await first.append('toy charge asked', { bill: 9 });
    await first.runtime.idle();
    expect(card.calls).toEqual([9]);
    const again = station([chargeCard()], { terminal: card.device }, first.store.state(), first.time);
    await again.open(2);
    await again.runtime.start();
    await again.runtime.idle();
    expect(card.calls).toEqual([9]);
    expect(again.issued.map((i) => i.body)).toEqual([{ bill: 9, answer: 'unresolved', why: 'station restarted' }]);
    expect(await again.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ started: 1, settled: 1, heldSince: expect.any(String) as string });
    card.answerWith('approved');
    await again.append('toy charge asked', { bill: 10 });
    await again.runtime.idle();
    expect(card.calls).toEqual([9]);
    await again.append('toy terminal free', { bill: 9 });
    await again.time.advance(1_000, again.runtime);
    expect(card.calls).toEqual([9, 10]);
    expect(await again.store.effectMarks(u1e1, 'toy charge card')).toMatchObject({ heldSince: null });
  });

  it('a new effect after a roll acts on no stream\'s history, closed or current', async () => {
    const paper = toyPrinter();
    const first = station([], {});
    await first.open();
    await first.append('toy paid', { bill: 1 });
    const again = station([printReceipt], { printer: paper.device }, first.store.state(), first.time);
    await again.open(2);
    await again.append('toy paid', { bill: 2 });
    await again.runtime.start();
    await again.runtime.idle();
    expect(paper.printed).toEqual([]);
    await again.append('toy paid', { bill: 3 });
    await again.runtime.idle();
    expect(paper.printed.map((p) => p.bill)).toEqual([3]);
  });
});
