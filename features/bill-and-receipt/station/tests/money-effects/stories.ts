import type { StoredEvent } from '@makan/contracts';
import type { CARD_TERMINAL_SCENARIOS } from '../../../../../seams/card-terminal/port/index.ts';
import { PaymentDeclined, TenderAttemptParked, feature } from '../../../domain/index.ts';
import type { Action } from './world.ts';

/**
 * A story fixes what the world outside the station may do (the terminal's
 * script, the bank, staff, the diner) and the stretch of station time, the
 * window, where the search may deviate from the default. The code it runs is
 * always the real code. Outside the window every stop takes the default
 * (answers at once, timers in order), which is how a 10-minute park window
 * costs one path.
 */
export interface Story {
  readonly name: string;
  readonly scenario: (typeof CARD_TERMINAL_SCENARIOS)[number];
  /** As the X990: a void waits on the terminal's host menu until staff finish it. */
  readonly voidsWaitForStaff?: true;
  /** Staff finish the void only after the station stopped waiting (G58): it answers unresolved, and the next `hearVoid` hears it voided. */
  readonly voidLate?: true;
  /** M3's witness: the first charge's approval names another amount than asked, the decider's 'answer for another attempt' (tender-decider.ts answered). */
  readonly fault?: 'approval for another amount';
  /** Each happens at most once, at any stop inside the window, or never. */
  readonly actions: readonly Action[];
  /** Station times, read off the stream as the run reaches them; null until it can be told. */
  readonly window: (stream: readonly StoredEvent[], startedAt: number) => { readonly from: number; readonly to: number } | null;
  readonly horizonMs: number;
}

const effectNamed = (name: string) => {
  const found = (feature.stationEffects ?? []).find((effect) => effect.name === name);
  if (found?.delivery !== 'at most once') throw new Error(`bill-and-receipt has no at-most-once effect '${name}'`);
  return found;
};
/** How long the terminal may still be on a call it gave no answer to, by the effect's own contract (kit/station-effect.ts: every hold ends by time). */
export const cardVoid = effectNamed('card void');
export const cardCharge = effectNamed('card charge');

const first = (stream: readonly StoredEvent[], kind: string) => stream.find((event) => event.kind === kind);
const parkWindowEnd = (stream: readonly StoredEvent[]) => {
  const parked = first(stream, TenderAttemptParked.kind);
  return parked === undefined ? null : Date.parse(TenderAttemptParked.payload.parse(parked.payload).windowEndsAt);
};

/**
 * S1, #266 J5C1ZCYF. A sale the terminal holds unanswered parks; the bank may
 * answer late at any stop; hear a late answer (its rows read, its resolve,
 * its settling command) races abandon parked attempts, which keepDay runs
 * inside that very read or execute (executor.ts rows, execute) and at the
 * 30 s poll. Window: from 30 s before the park window's end to 15 s after,
 * so a try that hangs to its 10 s timeout shifts the next one to straddle it.
 */
export const lateAnswerMeetsAbandon: Story = {
  name: 'S1 a late answer meets the abandon',
  scenario: 'late-answer-after-abandon',
  actions: ['the bank answers late'],
  window: (stream) => {
    const end = parkWindowEnd(stream);
    return end === null ? null : { from: end - 30_000, to: end + 15_000 };
  },
  horizonMs: 12 * 60_000,
};

/**
 * S2, #245 PEGED1Z6 and 3S1WBFVE. An approval for another amount is declined
 * and its void goes to a terminal where nobody finishes it, so the void times
 * out and holds the terminal. The void owed holds its own draft (G56), so the
 * next diner pays on theirs at any stop, and the power may go before any
 * write, from the decline to past the terminal's longest busy bound.
 */
export const voidHoldsTheNextSale: Story = {
  name: 'S2 a void holds the next sale, across a restart',
  scenario: 'amount-differs',
  voidsWaitForStaff: true,
  actions: ['the next diner pays'],
  window: (stream) => {
    const declined = first(stream, PaymentDeclined.kind);
    return declined === undefined ? null : { from: Date.parse(declined.eventTime), to: Date.parse(declined.eventTime) + cardVoid.timeoutMs + cardVoid.holdAfterNoAnswerMs + 30_000 };
  },
  horizonMs: 8 * 60_000,
};

/**
 * S2s, the same void with staff: they may finish it at the terminal at any
 * stop, before or after the station stopped waiting, while the next diner may
 * pay at any stop. No power cut.
 */
export const staffFinishTheVoid: Story = {
  ...voidHoldsTheNextSale,
  name: 'S2s staff finish the void while the next sale waits',
  actions: ['staff finish the void at the terminal', 'the next diner pays'],
};

/**
 * S2t, the same void after the station stopped waiting on it: from the
 * moment the void is recorded unresolved, the terminal is held by time
 * (holdAfterNoAnswerMs). The next diner pays at any stop, and the power may
 * go before any write, until past the hold's end.
 */
export const afterTheVoidTimedOut: Story = {
  ...voidHoldsTheNextSale,
  name: 'S2t the next sale after a void timed out, across a restart',
  window: (stream) => {
    const unresolved = first(stream, 'tender attempt void not confirmed');
    return unresolved === undefined ? null : { from: Date.parse(unresolved.eventTime), to: Date.parse(unresolved.eventTime) + cardVoid.holdAfterNoAnswerMs + 30_000 };
  },
};

/**
 * S2l, G58: staff finish the void only after the station stopped waiting, so
 * it answers unresolved and holds the terminal, and hear a late void asks the
 * terminal again on its backoff until it hears the void done. Its answers may
 * reach the station late, the next diner pays at any stop, and the power may
 * go before any write, from the void's unresolved answer to past the hold.
 */
export const voidFinishedLate: Story = {
  name: 'S2l a void staff finish after the station stopped waiting',
  scenario: 'amount-differs',
  voidLate: true,
  actions: ['the next diner pays'],
  horizonMs: voidHoldsTheNextSale.horizonMs,
  window: (stream) => {
    const unresolved = first(stream, 'tender attempt void not confirmed');
    return unresolved === undefined ? null : { from: Date.parse(unresolved.eventTime), to: Date.parse(unresolved.eventTime) + cardVoid.holdAfterNoAnswerMs + 30_000 };
  },
};

/**
 * S3, a charge across a restart: one terminal script, the power cut before
 * any write from the tap to a minute after it, and one answer delivered late.
 */
export const chargeAcrossRestart = (scenario: 'approve' | 'timeout' | 'decline'): Story => ({
  name: `S3 a charge across a restart, terminal '${scenario}'`,
  scenario,
  actions: [],
  window: (_stream, startedAt) => ({ from: startedAt, to: startedAt + 60_000 }),
  horizonMs: 4 * 60_000,
});

/** S4, M3: the approval names another amount, so the charge's settling command is refused. One run. */
export const refusedSettle: Story = {
  name: 'S4 a refused settling command on a money effect',
  scenario: 'approve',
  fault: 'approval for another amount',
  actions: [],
  window: () => null,
  horizonMs: 2 * 60_000,
};

/**
 * S5, finding F1: the disk may refuse any write from the tap to a minute
 * after it, the power may go after that, and the next diner may tap Start at
 * any stop (the next append, which wakes a stopped effect loop).
 */
export const diskRefusesAWrite: Story = {
  name: 'S5 the disk refuses a write of an approved charge',
  scenario: 'approve',
  actions: ['the next diner taps Start'],
  window: (_stream, startedAt) => ({ from: startedAt, to: startedAt + 60_000 }),
  horizonMs: 4 * 60_000,
};
