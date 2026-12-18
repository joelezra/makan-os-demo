import { describe, expect, it } from 'vitest';
import { PaymentAttempted, cardCharge, feature, tenderAttempts } from '../../domain/index.ts';
import { managerAlerts } from '../../domain/values.ts';
import { explore } from './money-effects/explore.ts';
import { verdictOf } from './money-effects/oracles.ts';
import { diskRefusesAWrite, refusedSettle, voidHoldsTheNextSale } from './money-effects/stories.ts';
import { runOnce, type RunResult, type Subject } from './money-effects/world.ts';

const today: Subject = { label: 'today' };
const plain = { picks: [], cutBeforeWrite: null, failWrite: null } as const;
const SEARCH = { timeout: 120_000 };
const followUps = feature.projections.find((projection) => projection.name === 'payment-follow-ups');
const recordRailAnswer = cardCharge.issues[0]?.kind ?? '';

async function charged(run: RunResult) {
  if (followUps === undefined) throw new Error('bill-and-receipt registers no payment follow-ups projection');
  const attempted = run.stream.find((event) => event.kind === PaymentAttempted.kind);
  if (attempted === undefined) throw new Error('the run made no payment attempt');
  const { attemptId } = PaymentAttempted.payload.parse(attempted.payload);
  const attempts = new Map([...(await run.station.executor.rows(tenderAttempts))].map(([key, row]) => [key, tenderAttempts.row.parse(row)]));
  const owing = [...(await run.station.executor.rows(followUps)).values()].some((row) => JSON.stringify(row).includes(attemptId));
  const chargeUnrecorded = run.station.effects().find((one) => one.effect === cardCharge.name)?.unrecorded === true;
  const now = Date.parse(run.station.clock());
  const alerted = managerAlerts(attempts, { chargeUnrecorded, ago: (instant) => now - Date.parse(instant) }).some((alert) => alert.attemptId === attemptId);
  return { attempted, attemptId, attempt: attempts.get(attemptId), owing, alerted };
}

describe('M3 (#303): a refused settling command on a money effect', () => {
  it('the refusal is recorded on the station stream, the charge still owes a bill or a void, and the manager is alerted', async () => {
    const run = await runOnce(refusedSettle, today, plain);
    const { attempted, owing, alerted } = await charged(run);
    const names = [cardCharge.name, attempted.eventId, recordRailAnswer, 'answer for another attempt'];
    const recorded = run.stream.some((event) => event.sequence > attempted.sequence && names.every((name) => JSON.stringify(event.payload).includes(name)));
    expect({ recorded, owing, alerted }).toEqual({ recorded: true, owing: true, alerted: true });
  });
});

describe('F1: the disk refuses the settling append of an approved charge', () => {
  const refusedConfirm = async (nextTap: boolean) => {
    const first = await runOnce(diskRefusesAWrite, today, plain);
    const at = first.writes.find((write) => write.method === 'append' && write.kinds.includes('payment confirmed'));
    if (at === undefined) throw new Error('the approved charge never appended payment confirmed');
    const refused = { cutBeforeWrite: null, failWrite: at.index };
    const idle = await runOnce(diskRefusesAWrite, today, { picks: [], ...refused });
    if (!nextTap) return idle;
    const after = idle.stops.findIndex((stop) => stop.steps.every((step) => step.kind !== 'answer'));
    const tap = idle.stops[after]?.steps.findIndex((step) => step.kind === 'act') ?? -1;
    if (after === -1 || tap === -1) throw new Error('harness: no stop after the refusal offers the next tap');
    return runOnce(diskRefusesAWrite, today, { picks: [...Array.from({ length: after }, () => 0), tap], ...refused });
  };

  it('no sale reaches the terminal twice, whatever write the disk refuses and whenever the next diner taps Start', SEARCH, async () => {
    const result = await explore(diskRefusesAWrite, today, { delays: 0, failures: 1, invariants: ['M2 once', 'M2 one at a time'] });
    expect(result.counterexample?.steps.join('\n')).toBeUndefined();
    expect(result).toMatchObject({ complete: true });
  });

  it('with a power cut before any later write, no sale reaches the terminal twice either', SEARCH, async () => {
    const result = await explore(diskRefusesAWrite, today, { delays: 0, failures: 1, cuts: 1, invariants: ['M2 once', 'M2 one at a time', 'restart parks only a sent sale'], maxRuns: 20_000 });
    expect(result.counterexample?.steps.join('\n')).toBeUndefined();
    expect(result).toMatchObject({ complete: true });
  });

  it('the runtime calls charge once for one payment attempted, whatever the disk refuses', async () => {
    const run = await refusedConfirm(true);
    const { attemptId } = await charged(run);
    expect(run.calls.filter((call) => call.method === 'charge' && call.attemptId === attemptId)).toHaveLength(1);
  });

  it('with no later append, the approved charge still ends in a bill or a void', async () => {
    const run = await refusedConfirm(false);
    expect(await verdictOf(run)).toBeNull();
  });
});

describe('F2: a restart while a void waits on the terminal', () => {
  it('no sale reaches the terminal while it may still be on the void, across a restart', SEARCH, async () => {
    const result = await explore(voidHoldsTheNextSale, today, { delays: 0, cuts: 1, maxRuns: 3_900 });
    expect(result.counterexample?.steps.join('\n')).toBeUndefined();
    expect(result).toMatchObject({ complete: true });
  });
});
