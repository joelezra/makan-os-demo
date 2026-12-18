import type { AnyProjection } from '@makan/contracts';
import { BillIssued, TenderAttemptParked, feature, tenderAttempts } from '../../../domain/index.ts';
import { cardCharge, cardVoid } from './stories.ts';
import { short, type Call, type RunResult } from './world.ts';

export type InvariantId = 'M1' | 'M2 once' | 'M2 one at a time' | 'restart parks only a sent sale';

const INVARIANTS: Readonly<Record<InvariantId, string>> = {
  M1: 'every approval the terminal made ends in a bill issued or a void sent or owed; the station never leaves an attempt in flight',
  'M2 once': 'no sale and no void for one attempt reaches the terminal twice',
  'M2 one at a time': 'no sale or void reaches the terminal while it may still be on another',
  'restart parks only a sent sale': 'a restart parks a sale as station restarted only if that sale reached the terminal',
};

export type Verdict = { readonly broke: InvariantId; readonly why: string } | null;

/**
 * The ghost ledger: what the terminal really did, which no station code can
 * see. Read off the harness's log of calls and the emulator's own state, never
 * off the station's rows.
 */
export interface Ghost {
  /** Per attempt, each sale that reached the terminal. The once-only guard of a sale is the adapter's memory (x990-usb.ts `charged`, the emulator's `attempts`), which a restart of the X990's process forgets: a charge the emulator refused as a repeat counts as a sale when an earlier incarnation sent the first. */
  readonly sales: ReadonlyMap<string, readonly Call[]>;
  readonly voids: ReadonlyMap<string, readonly Call[]>;
  /** Per attempt, the approval that moved money on the terminal (its invoice), and whether the terminal later voided it. */
  readonly moved: ReadonlyMap<string, { readonly invoice: string; readonly voided: boolean }>;
  /** Attempts whose approval the station was handed by a call of a living incarnation. */
  readonly heard: ReadonlySet<string>;
}

export function ghostOf(run: RunResult): Ghost {
  const sales = new Map<string, Call[]>();
  const voids = new Map<string, Call[]>();
  const add = (into: Map<string, Call[]>, call: Call) => into.set(call.attemptId, [...(into.get(call.attemptId) ?? []), call]);
  for (const call of run.calls) {
    if (call.method === 'void' && call.reached) add(voids, call);
    if (call.method !== 'charge') continue;
    const forgotten = !call.reached && run.calls.some((earlier) => earlier.id < call.id && earlier.method === 'charge' && earlier.attemptId === call.attemptId && earlier.reached && earlier.incarnation !== call.incarnation);
    if (call.reached || forgotten) add(sales, call);
  }
  const state = run.terminal.state();
  const moved = new Map<string, { invoice: string; voided: boolean }>();
  for (const [attemptId, heard] of Object.entries(state.attempts)) {
    const approved = [heard.answer, heard.resolves].find((answer) => answer.outcome === 'approved');
    if (approved?.outcome === 'approved') moved.set(attemptId, { invoice: approved.approval.terminalInvoice, voided: state.voided.includes(approved.approval.terminalInvoice) });
  }
  const heard = new Set(run.calls.filter((call) => (call.method === 'charge' || call.method === 'resolve') && call.deliveredAt !== undefined && call.answer !== undefined && 'ok' in call.answer && call.answer.ok.outcome === 'approved').map((call) => call.attemptId));
  return { sales, voids, moved, heard };
}

const contractOf = (call: Call) => (call.method === 'void' ? cardVoid : cardCharge);

function busyUntil(call: Call, run: RunResult): number {
  const { timeoutMs, holdAfterNoAnswerMs } = contractOf(call);
  const bound = call.at + timeoutMs + holdAfterNoAnswerMs;
  const answer = call.answer;
  if (answer === undefined || call.answeredAt === undefined) return bound;
  if ('ok' in answer && answer.ok.outcome === 'unresolved') {
    const held = call.answeredAt + holdAfterNoAnswerMs;
    const freed = call.method === 'void' ? lateVoidHeard(call, run.calls) : run.releasedAt !== null && run.releasedAt >= call.at ? run.releasedAt : undefined;
    return freed === undefined ? held : Math.min(held, freed);
  }
  return Math.min(call.answeredAt, bound);
}

const lateVoidHeard = (call: Call, calls: readonly Call[]): number | undefined =>
  calls.find((later) => later.method === 'hearVoid' && later.attemptId === call.attemptId && later.at >= call.at && later.answer !== undefined && 'ok' in later.answer && later.answer.ok.outcome === 'voided')?.answeredAt;

const rowsOf = async (run: RunResult, projection: AnyProjection) => run.station.executor.rows(projection);
const followUps = feature.projections.find((projection) => projection.name === 'payment-follow-ups');

async function outcomeOf(run: RunResult) {
  if (followUps === undefined) throw new Error('bill-and-receipt registers no payment follow-ups projection');
  const stream = run.stream;
  const attempts = new Map([...(await rowsOf(run, tenderAttempts))].map(([key, row]) => [key, tenderAttempts.row.parse(row)]));
  const owed = [...(await rowsOf(run, followUps)).values()].flatMap((row) => (row as { readonly toVoid: readonly { readonly attemptId: string }[] }).toVoid.map((one) => one.attemptId));
  return { stream, attempts, owed };
}

export const ALL: readonly InvariantId[] = ['M1', 'M2 once', 'M2 one at a time', 'restart parks only a sent sale'];

export async function verdictOf(run: RunResult, checked: readonly InvariantId[] = ALL, ghost: Ghost = ghostOf(run)): Promise<Verdict> {
  const checks = (id: InvariantId) => checked.includes(id);
  if (checks('M2 once')) for (const [attemptId, sent] of ghost.sales) if (sent.length > 1) return { broke: 'M2 once', why: `${String(sent.length)} sales of ${short(attemptId)} reached the terminal` };
  if (checks('M2 once')) for (const [attemptId, sent] of ghost.voids) if (sent.length > 1) return { broke: 'M2 once', why: `${String(sent.length)} voids of ${short(attemptId)} reached the terminal` };
  const reached = [...[...ghost.sales.values()].flat(), ...[...ghost.voids.values()].flat()].sort((a, b) => a.id - b.id);
  if (checks('M2 one at a time'))
    for (const [index, call] of reached.entries())
      for (const earlier of reached.slice(0, index)) {
        const until = busyUntil(earlier, run);
        if (call.at < until) return { broke: 'M2 one at a time', why: `the ${call.method} of ${short(call.attemptId)} reached the terminal at ${clockOf(call.at)}, while it may still be on the ${earlier.method} of ${short(earlier.attemptId)} until ${clockOf(until)}` };
      }

  const { stream, attempts, owed } = await outcomeOf(run);
  const of = (kind: string, attemptId: string) => stream.some((event) => event.kind === kind && JSON.stringify(event.payload).includes(attemptId));
  const restartParked = stream.filter((event) => event.kind === TenderAttemptParked.kind).map((event) => TenderAttemptParked.payload.parse(event.payload)).filter((parked) => parked.why === 'station restarted');
  if (checks('restart parks only a sent sale'))
    for (const parked of restartParked) {
      const before = (ghost.sales.get(parked.attemptId) ?? []).some((sale) => run.cutAt === null || sale.at <= run.cutAt);
      if (!before) return { broke: 'restart parks only a sent sale', why: `the restart parked ${short(parked.attemptId)} as station restarted, but its sale never reached the terminal` };
    }
  if (!checks('M1')) return null;
  for (const row of attempts.values()) if (row.state === 'in flight') return { broke: 'M1', why: `${short(row.attemptId)} is still in flight with the station quiet: no bill, no void, no park` };
  for (const [attemptId, money] of ghost.moved) {
    if (money.voided) continue;
    const billed = stream.some((event) => event.kind === BillIssued.kind && BillIssued.payload.parse(event.payload).tenders.rail?.attemptId === attemptId);
    if (billed || of('tender attempt void sent', attemptId) || owed.includes(attemptId)) continue;
    const row = attempts.get(attemptId);
    if (ghost.heard.has(attemptId)) return { broke: 'M1', why: `the station heard approval ${money.invoice} for ${short(attemptId)} and it ended ${row?.state ?? 'unknown'} with neither a bill nor a void` };
    if (row?.state !== 'abandoned' && row?.state !== 'parked') return { broke: 'M1', why: `approval ${money.invoice} for ${short(attemptId)} moved money and the attempt ended ${row?.state ?? 'unknown'} with neither a bill nor a void` };
  }
  return null;
}

const clockOf = (ms: number) => new Date(ms + 8 * 3_600_000).toISOString().slice(11, 19);

/** A counterexample as numbered lines in the code's words, a run of repeated lines (the 15 s resolve tries) told once, then what broke. */
export function told(run: RunResult, verdict: NonNullable<Verdict>): readonly string[] {
  const lines = run.trace.slice(Math.max(0, run.trace.findIndex((one) => one.what.startsWith('the diner taps Pay'))));
  const said: string[] = [];
  const line = (at: number) => {
    const one = lines[at];
    return one === undefined ? '' : `${clockOf(one.at)} #${String(one.incarnation)} ${one.what}`;
  };
  const same = (a: number, b: number, size: number) => lines.slice(a, a + size).map((one) => one.what).join('\n') === lines.slice(b, b + size).map((one) => one.what).join('\n');
  for (let at = 0; at < lines.length; ) {
    const size = [1, 2].find((n) => at + 3 * n <= lines.length && same(at, at + n, n) && same(at, at + 2 * n, n));
    if (size === undefined) {
      said.push(line(at));
      at += 1;
      continue;
    }
    let times = 1;
    while (at + (times + 1) * size <= lines.length && same(at, at + times * size, size)) times += 1;
    for (let k = 0; k < size; k += 1) said.push(line(at + k));
    said.push(`         the same ${size === 1 ? 'line' : 'two lines'} ${String(times - 1)} more times, the last at ${clockOf(lines[at + times * size - 1]?.at ?? 0)}`);
    at += times * size;
  }
  return [`${verdict.broke} broken: ${INVARIANTS[verdict.broke]}.`, ...said.map((text, index) => `${String(index + 1).padStart(3)}. ${text}`), `End: ${verdict.why}.`];
}
