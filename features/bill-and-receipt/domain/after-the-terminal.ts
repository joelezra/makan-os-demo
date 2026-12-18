import { z } from 'zod';
import { EffectRefusal, Instant, RecordId, StationId, defineProjection, defineStationEffect, defineStationReaction, isBefore, sen, type EventOf } from '@makan/contracts';
import { cardTerminal, type AttemptId, type ChargeAnswer, type VoidAnswer } from '../../../seams/card-terminal/port/index.ts';
import { AbandonAttempt, ApplyTerminalCheck, RecordRefusedAnswer, RecordVoidAnswer, ResolveAttempt, SendVoid, ResponseCode } from './tender-commands.ts';
import { LateRailAnswerRecorded, PaymentConfirmed, PaymentDeclined, PaymentNotSent, TerminalCheckApplied, TenderAttemptAbandoned, TenderAttemptParked, TenderAttemptVoidNotConfirmed, TenderAttemptVoidSent, TenderAttemptVoided, RailAnswerRefused } from './tender-events.ts';
import { terminalChecks, tenderAttempts } from './tender-projections.ts';
import { TENDER_DEFAULTS, VOID_NOT_DONE, VOID_WHYS } from './tender.values.ts';
import { TENDER_RUNTIME, answerRefused, payerFacts, railAnswerOf, refOrNull } from './card-charge.ts';

/** What the card void's unlock reads of a void's end: its attempt, and a not-confirmed void's answer (none on a voided one). */
const VoidEnd = z.object({ attemptId: RecordId, answer: z.enum(VOID_NOT_DONE).optional() });

/**
 * One row per kiosk: the terminal work it still owes. Parked attempts until
 * they close, with when their window ends; approvals it will not keep (a
 * partial approval, or one heard after the abandon) until their void is sent;
 * terminal answers it could not record (their command was refused), each
 * still owing a bill or a void, until a later answer is recorded. What the
 * kiosk's own reactions read.
 */
export const paymentFollowUps = defineProjection({
  name: 'payment-follow-ups',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each kiosk's parked attempts with when their window ends, the approvals it owes a void, and the terminal answers it could not record.",
  trading: 'all',
  consumes: [TenderAttemptParked, PaymentConfirmed, PaymentDeclined, PaymentNotSent, TenderAttemptAbandoned, LateRailAnswerRecorded, TenderAttemptVoidSent, TenderAttemptVoided, TenderAttemptVoidNotConfirmed, RailAnswerRefused, TerminalCheckApplied],
  row: z.object({
    stationId: StationId,
    parked: z.array(z.object({ attemptId: RecordId, windowEndsAt: Instant })).max(50),
    toVoid: z.array(z.object({ attemptId: RecordId, why: z.enum(VOID_WHYS) })).max(50),
    /** Answers the kiosk could not record: the money may have moved, so each still owes a bill or a void, and the manager is alerted. */
    unrecorded: z.array(z.object({ attemptId: RecordId, refused: EffectRefusal })).max(50),
  }),
  stationField: 'stationId',
  keyOf: (event) => event.stationId,
  apply: (current, event) => {
    const seen = current ?? { stationId: event.stationId, parked: [], toVoid: [], unrecorded: [] };
    if (event.kind === 'rail answer refused') return { ...seen, unrecorded: [...seen.unrecorded.filter((owed) => owed.attemptId !== event.payload.attemptId), { attemptId: event.payload.attemptId, refused: event.payload.refused }] };
    // Every answer recorded after it supersedes a refused one; a void sent is no answer.
    const row = event.kind === 'tender attempt void sent' ? seen : { ...seen, unrecorded: seen.unrecorded.filter((owed) => owed.attemptId !== event.payload.attemptId) };
    const closing = (attemptId: string) => row.parked.filter((parked) => parked.attemptId !== attemptId);
    switch (event.kind) {
      case 'tender attempt parked':
        return { ...row, parked: [...closing(event.payload.attemptId), { attemptId: event.payload.attemptId, windowEndsAt: event.payload.windowEndsAt }] };
      case 'payment confirmed':
      case 'tender attempt abandoned':
      // A parked payment a manager's terminal check resolved is not abandoned; a void done by hand is never sent by the kiosk.
      case 'terminal check applied':
        return { ...row, parked: closing(event.payload.attemptId) };
      case 'payment not sent':
      case 'tender attempt voided':
      case 'tender attempt void not confirmed':
        return row;
      case 'payment declined':
        return { ...row, parked: closing(event.payload.attemptId), toVoid: event.payload.reason === 'partial approval' || event.payload.reason === 'no receipt letters' ? [...row.toVoid, { attemptId: event.payload.attemptId, why: event.payload.reason }] : row.toVoid };
      case 'late rail answer recorded':
        return event.payload.answer === 'approved' ? { ...row, toVoid: [...row.toVoid, { attemptId: event.payload.attemptId, why: 'abandoned' as const }] } : row;
      case 'tender attempt void sent':
        return { ...row, toVoid: row.toVoid.filter((owed) => owed.attemptId !== event.payload.attemptId) };
    }
  },
});

/** The park window ended with the rail still silent (T8): the system abandons the attempt, at the kiosk's next tap or its 30 s poll. */
export const abandonParkedAttempts = defineStationReaction({
  name: 'abandon parked attempts',
  intent: 'Abandon each parked attempt whose park window has ended, as the system.',
  reads: paymentFollowUps,
  issues: [AbandonAttempt],
  actor: TENDER_RUNTIME,
  owed: (row, _context, now) => (row?.parked ?? []).filter((parked) => !isBefore(now, parked.windowEndsAt)).map((parked) => ({ kind: AbandonAttempt.kind, body: { attemptId: parked.attemptId }, key: parked.attemptId })),
});

/** An approval the kiosk will not keep is voided by its invoice (T10, 8a): the system writes the void before it is sent, once. */
export const sendOwedVoids = defineStationReaction({
  name: 'send owed voids',
  intent: 'Send the void of each approval the kiosk will not keep, as the system, once.',
  reads: paymentFollowUps,
  issues: [SendVoid],
  actor: TENDER_RUNTIME,
  owed: (row) => (row?.toVoid ?? []).map((owed) => ({ kind: SendVoid.kind, body: { attemptId: owed.attemptId, why: owed.why }, key: owed.attemptId })),
});

/**
 * A manager's terminal check, recorded in the command center from what the
 * terminal shows (T7a, T9a): the kiosk that holds the payment applies each
 * one it holds, first recorded first, as its tender runtime (never its
 * device: no screen may record an outcome, G71). Keyed by the terminal check,
 * so a second sighting is a replay; every one is answered (applied, or not
 * applied with why), so none is owed again.
 */
export const applyTerminalChecks = defineStationReaction({
  name: 'apply terminal checks',
  intent: "Apply each manager's terminal check of a payment this kiosk holds and has not answered, as the system.",
  reads: terminalChecks,
  issues: [ApplyTerminalCheck],
  actor: TENDER_RUNTIME,
  runsOn: ['unattended'],
  settledOnceRun: true,
  owed: (row) => (row?.owed ?? []).map((o) => ({ kind: ApplyTerminalCheck.kind, body: { checkId: o.checkId, attemptId: o.attemptId, manager: o.manager, checkedAt: o.checkedAt, finding: o.finding }, key: o.checkId })),
});

type VoidSent = EventOf<typeof TenderAttemptVoidSent>;

/** The port's void answer as `record void answer` takes it. */
function voidAnswerOf(answer: VoidAnswer) {
  switch (answer.outcome) {
    case 'voided':
      return { outcome: 'voided' as const, terminalInvoice: refOrNull(answer.terminalInvoice) ?? answer.terminalInvoice, batch: refOrNull(answer.batch), payer: answer.payer === undefined ? null : payerFacts(answer.payer), gross: answer.gross, frameHash: answer.frameHash };
    case 'refused':
      return { outcome: 'refused' as const, code: ResponseCode.parse(answer.code) };
    case 'not sent':
      return { outcome: 'not sent' as const, why: answer.why };
    case 'not finished':
      return { outcome: 'not finished' as const };
    case 'unresolved':
      return { outcome: 'unresolved' as const, why: answer.why };
  }
}

const settleVoid = (event: VoidSent, answer: ReturnType<typeof voidAnswerOf>) => [{ kind: RecordVoidAnswer.kind, body: { attemptId: event.payload.attemptId, answer }, key: event.payload.attemptId }] as const;

/**
 * The void (T10, 8a): a `tender attempt void sent` goes to the terminal once,
 * by the approval's invoice for the amount approved. The X990 then waits on
 * its host menu and Confirm screen for staff; nobody finishing it answers
 * not finished, and the void stays owed with the manager alerted. At most
 * once: a void is never sent again by itself.
 */
export const cardVoid = defineStationEffect({
  name: 'card void',
  intent: 'Send a void of an approval the kiosk will not keep to the card terminal once, and record what it answered.',
  on: [TenderAttemptVoidSent],
  seam: cardTerminal,
  kinds: ['unattended'],
  issues: [RecordVoidAnswer, RecordRefusedAnswer],
  actor: TENDER_RUNTIME,
  delivery: 'at most once',
  // The X990 adapter waits 180 s for staff at the terminal's host menu and Confirm screen (its own CT wait is on the hand checklist); 10 s past that.
  timeoutMs: 190_000,
  async run(event, terminal) {
    const { attemptId, terminalInvoice, amount, echoTag } = event.payload;
    const answer = await terminal.void({ attemptId: attemptId as string as AttemptId, terminalInvoice, amount: sen(amount), echoTag });
    // Unresolved: the terminal may still sit on its Confirm screen, so it stays held as after a sale with no answer.
    return answer.outcome === 'unresolved' ? { settled: settleVoid(event, voidAnswerOf(answer)), hold: true } : { settled: settleVoid(event, voidAnswerOf(answer)) };
  },
  lost: (event, why) => settleVoid(event, { outcome: 'unresolved', why }),
  fallback: (event) => settleVoid(event, { outcome: 'not sent', why: 'link down' }),
  refused: (event, refusal) => answerRefused(event.payload.attemptId, refusal),
  holdAfterNoAnswerMs: 90_000,
  unlockOn: [TenderAttemptVoided, TenderAttemptVoidNotConfirmed],
  // A void recorded unresolved is the one that holds the terminal (no answer, a restart): only a known end frees it.
  unlocks: (locked, appended) => {
    // The appended event comes untyped: read the fields it needs through their own schemas.
    const read = VoidEnd.safeParse(appended.payload).data;
    if (read?.attemptId !== locked.payload.attemptId) return false;
    return appended.kind === TenderAttemptVoided.kind || (appended.kind === TenderAttemptVoidNotConfirmed.kind && read.answer !== 'unresolved');
  },
});

type Parked = EventOf<typeof TenderAttemptParked>;

/** How long after it parks the kiosk keeps asking the terminal about an attempt: its window, then as long again for an approval heard after the abandon. */
const LISTEN_MS = TENDER_DEFAULTS.parkWindowMs * 2;

/**
 * Asking a parked attempt again (T7): the terminal may still answer the sale
 * (v1.0.17 has no inquiry; `resolve` reads an answer that came late on the
 * link). Nothing heard tries again on the backoff, past the terminal's hold
 * (a read moves no money). What it hears settles through `resolve attempt`:
 * while parked it confirms or declines the attempt; after the abandon it
 * records the answer late, never a bill, and an approval is voided.
 */
export const hearLateAnswer = defineStationEffect({
  name: 'hear a late answer',
  intent: 'Ask the card terminal again about a parked attempt until it answers, and record what it heard.',
  on: [TenderAttemptParked],
  seam: cardTerminal,
  kinds: ['unattended'],
  issues: [ResolveAttempt, RecordRefusedAnswer],
  actor: TENDER_RUNTIME,
  reads: [tenderAttempts],
  delivery: 'at least once',
  whileHeld: 'runs',
  timeoutMs: 10_000,
  giveUpAfterMs: LISTEN_MS,
  async run(event: Parked, terminal, at) {
    const { attemptId } = event.payload;
    const attempt = (await at.rows(tenderAttempts)).get(attemptId);
    // Closed some other way (a later sale cannot close it; a manager's terminal check can): nothing left to hear. A manager's not charged is the terminal's record as read by a person, so an approval it sends after is still heard, and voided.
    const stillOpen = attempt !== undefined && (attempt.state === 'parked' || attempt.state === 'abandoned' || (attempt.terminalCheck?.finding === 'not charged' && attempt.state === 'declined'));
    if (attempt === undefined || !stillOpen) return { settled: [] };
    const heard: ChargeAnswer = await terminal.resolve({ attemptId: attemptId as string as AttemptId, echoTag: attempt.echoTag, amount: sen(attempt.bill.due) });
    if (heard.outcome === 'unresolved' || heard.outcome === 'not sent') return { retry: 'no answer from the terminal yet' };
    return { settled: [{ kind: ResolveAttempt.kind, body: { attemptId, answer: railAnswerOf(heard) }, key: attemptId }] };
  },
  // Nothing heard in all that time: the abandon already closed it; nothing more to record.
  fallback: () => [],
  refused: (event, refusal) => answerRefused(event.payload.attemptId, refusal),
});

type VoidNotDone = EventOf<typeof TenderAttemptVoidNotConfirmed>;

/**
 * Listening for a void whose answer was lost (G58): the terminal may still
 * finish it on its Confirm screen after the station stopped waiting.
 * `hearVoid` only reads an answer that came late on the link, never sends the
 * void again. Heard voided, it settles through `record void answer` once;
 * nothing heard tries again on the backoff, for as long as a parked attempt is
 * listened to, and the void stays owed with the manager alerted.
 */
export const hearLateVoid = defineStationEffect({
  name: 'hear a late void',
  intent: 'Ask the card terminal again about a void it never answered, until it answers, and record a void it finished late.',
  on: [TenderAttemptVoidNotConfirmed],
  seam: cardTerminal,
  kinds: ['unattended'],
  issues: [RecordVoidAnswer, RecordRefusedAnswer],
  actor: TENDER_RUNTIME,
  reads: [tenderAttempts],
  delivery: 'at least once',
  whileHeld: 'runs',
  timeoutMs: 10_000,
  giveUpAfterMs: LISTEN_MS,
  async run(event: VoidNotDone, terminal, at) {
    const { attemptId, answer } = event.payload;
    // Only an unanswered void can still turn out done: a refusal, a frame never sent or the terminal's CT voided nothing.
    if (answer !== 'unresolved') return { settled: [] };
    const attempt = (await at.rows(tenderAttempts)).get(attemptId);
    if (attempt?.void !== 'not done' || attempt.terminalInvoice === null || attempt.approvedGross === null) return { settled: [] };
    const heard = await terminal.hearVoid({ attemptId: attemptId as string as AttemptId, terminalInvoice: attempt.terminalInvoice, amount: sen(attempt.approvedGross), echoTag: attempt.echoTag });
    if (heard.outcome !== 'voided') return { retry: 'no late void answer from the terminal yet' };
    return { settled: [{ kind: RecordVoidAnswer.kind, body: { attemptId, answer: voidAnswerOf(heard) }, key: attemptId }] };
  },
  fallback: () => [],
  refused: (event, refusal) => answerRefused(event.payload.attemptId, refusal),
});
