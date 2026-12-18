import { z } from 'zod';
import { RecordId, defineStationEffect, sen, type EffectRefusal, type EventOf, type StoredEvent } from '@makan/contracts';
import { cardTerminal, type AttemptId, type CardPayer, type ChargeAnswer, type Presented, type TerminalApproval, type WalletPayer } from '../../../seams/card-terminal/port/index.ts';
import { ApprovalCode, RecordRailAnswer, RecordRefusedAnswer, SchemeName, TerminalRef, UNNAMED, WalletName, WalletReference } from './tender-commands.ts';
import { LateRailAnswerRecorded, PaymentAttempted, PaymentConfirmed, PaymentDeclined, PaymentNotSent, TerminalCheckApplied } from './tender-events.ts';

/** The kiosk's own process for what no device may do by itself: record what the terminal answered, close a parked attempt, send and record a void (payments T1, 11.46). */
export const TENDER_RUNTIME = { kind: 'system', process: 'tender runtime' } as const;

/** The attempt an appended answer names, read through its own schema: the unlock is handed the event untyped. */
const AttemptOf = z.object({ attemptId: RecordId });

type Attempted = EventOf<typeof PaymentAttempted>;

/**
 * A terminal field as the command's schema takes it: verbatim when it fits,
 * else cleaned down to what fits, else `otherwise`. An approval is never
 * refused for how the terminal spelled a name or a code once money has moved
 * (G48); the raw field stays in the frame hash.
 */
function fitted<T extends string | null>(schema: z.ZodType, raw: string, clean: (raw: string) => string, otherwise: T): string | T {
  if (schema.safeParse(raw).success) return raw;
  const cleaned = clean(raw);
  return schema.safeParse(cleaned).success ? cleaned : otherwise;
}

/** A terminal field kept only as the terminal gave it: verbatim when it fits, else `UNKNOWN`. */
const kept = (schema: z.ZodType, raw: string) => (schema.safeParse(raw).success ? raw : UNNAMED);

const cleanName = (raw: string) =>
  raw
    .replace(/[^A-Za-z0-9 &'()+,./-]/g, '')
    .replace(/\d{5,}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20)
    .trim();
const cleanRef = (raw: string) => raw.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 20);
const cleanCode = (raw: string) => raw.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 8).trim();

/** A run of 13 to 19 digits that passes the Luhn check: a card number, which no record may hold (T17). */
function cardNumberShaped(raw: string): boolean {
  if (!/^\d{13,19}$/.test(raw)) return false;
  let sum = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const digit = Number(raw[raw.length - 1 - i]);
    sum += i % 2 === 1 ? (digit * 2 > 9 ? digit * 2 - 9 : digit * 2) : digit;
  }
  return sum % 10 === 0;
}

/**
 * Who paid, as the command takes it: a card's scheme, a fitted card name and
 * its last 4, or a wallet's name and reference. A wallet's name and reference
 * are kept verbatim or not at all (`UNKNOWN`): the void match reads the name
 * and the wallet's statement the reference, so neither is ever rewritten into
 * what another wallet or sale could also be (G48 review).
 */
export function payerFacts(payer: CardPayer | WalletPayer) {
  if (payer.kind === 'card') return { kind: 'card' as const, scheme: payer.scheme, schemeName: fitted(SchemeName, payer.schemeName, cleanName, UNNAMED), last4: payer.last4 };
  const reference = cardNumberShaped(payer.walletReference) ? UNNAMED : kept(WalletReference, payer.walletReference);
  return { kind: 'wallet' as const, walletName: kept(WalletName, payer.walletName), walletReference: reference };
}

/** A terminal reference the answer may lack: fitted, else null, never filled from anywhere else. */
export const refOrNull = (raw: string | null | undefined) => (raw === undefined || raw === null ? null : fitted(TerminalRef, raw, cleanRef, null));

/** The bank's approval code, fitted; null when the answer has none (a wallet) or nothing of it fits. */
const codeOrNull = (raw: string | null | undefined) => (raw === undefined || raw === null ? null : fitted(ApprovalCode, raw, cleanCode, null));

/** The terminal's approval as the command takes it: a field the answer lacks is null, never filled from anywhere else (T17). */
function approvalFacts(approval: TerminalApproval) {
  return {
    terminalId: refOrNull(approval.terminalId),
    merchantId: refOrNull(approval.merchantId),
    batch: refOrNull(approval.batch),
    terminalInvoice: fitted(TerminalRef, approval.terminalInvoice, cleanRef, approval.terminalInvoice),
    trace: fitted(TerminalRef, approval.trace, cleanRef, approval.trace),
    approvalCode: codeOrNull(approval.approvalCode),
    payer: payerFacts(approval.payer),
    requested: approval.requested,
    gross: approval.gross,
    net: approval.net,
    responseCode: approval.responseCode,
    frameHash: approval.frameHash,
  };
}

/** What the diner presented, when the terminal's card name is one a record can hold; else nothing (the decline itself still stands). */
function presentedOf(presented: Presented | undefined) {
  if (presented === undefined) return null;
  const name = fitted(SchemeName, presented.name, cleanName, null);
  return name === null ? null : { kind: presented.kind, name };
}

/** The port's answer as `record rail answer` takes it. The decider applies the rules (T10); this only carries the facts. */
export function railAnswerOf(answer: ChargeAnswer) {
  switch (answer.outcome) {
    case 'approved':
      return { outcome: 'approved' as const, approval: approvalFacts(answer.approval) };
    case 'declined':
      return { outcome: 'declined' as const, decline: answer.decline.kind === 'host' ? answer.decline : { kind: answer.decline.kind, presented: presentedOf(answer.decline.presented) } };
    case 'not sent':
      return { outcome: 'not sent' as const, why: answer.why };
    case 'unresolved':
      return { outcome: 'unresolved' as const, why: answer.why };
  }
}

/** A tender effect's settle the station refused: recorded on the attempt, which still owes a bill or a void (the card charge, the void and a late answer alike). */
export const answerRefused = (attemptId: RecordId, refused: EffectRefusal) => [{ kind: RecordRefusedAnswer.kind, body: { attemptId, refused }, key: attemptId }] as const;

const settle = (event: Attempted, answer: ReturnType<typeof railAnswerOf>) => [{ kind: RecordRailAnswer.kind, body: { attemptId: event.payload.attemptId, answer }, key: event.payload.attemptId }] as const;

/**
 * The card charge (payments T2, T6, T7, T11): a `payment attempted` goes to
 * the card terminal once, for the due frozen on it, with its echo tag. Card
 * and QR alike: the diner pays either on the terminal (Show QR). With no
 * answer it asks the terminal once more (`resolve` sends no sale: v1.0.17 has
 * no inquiry, so it hears only an answer that arrived late on the link), and
 * still nothing settles it as unresolved, so the attempt parks and the
 * terminal stays held (`hold: true`) for `holdAfterNoAnswerMs`. At most once:
 * a call whose answer was lost is never sent again; it settles as unresolved
 * and the terminal stays held, so the next diner never taps a card on the
 * last diner's amount.
 */
export const cardCharge = defineStationEffect({
  name: 'card charge',
  intent: 'Take a payment attempt to the card terminal once, for the due frozen on it, and record what the terminal answered.',
  on: [PaymentAttempted],
  seam: cardTerminal,
  kinds: ['unattended'],
  issues: [RecordRailAnswer, RecordRefusedAnswer],
  actor: TENDER_RUNTIME,
  delivery: 'at most once',
  // The whole run: the sale (the adapter answers by itself within its rail timeout, 90 s) and the one resolve after it (v1.0.17: it only reads an answer already heard, at once). 10 s past the rail timeout, so a terminal that never answers parks at about 100 s, as payments 11.6 parks at 90 s.
  timeoutMs: 100_000,
  async run(event, terminal, at) {
    const attemptId = event.payload.attemptId as string as AttemptId;
    // The pay screen counts the terminal's card wait from when the frame reached it.
    const sent = () => {
      at.sent();
    };
    const first = await terminal.charge({ attemptId, amount: sen(event.payload.bill.due), echoTag: event.payload.echoTag, sent });
    const heard = first.outcome === 'unresolved' ? await terminal.resolve({ attemptId, echoTag: event.payload.echoTag, amount: sen(event.payload.bill.due) }) : first;
    // Still unresolved: the terminal may yet be on this sale, so it stays held as with no answer, and the attempt parks with the terminal's own why.
    return heard.outcome === 'unresolved' ? { settled: settle(event, railAnswerOf(heard)), hold: true } : { settled: settle(event, railAnswerOf(heard)) };
  },
  lost: (event, why) => settle(event, { outcome: 'unresolved', why }),
  fallback: (event) => settle(event, { outcome: 'not sent', why: 'link down' }),
  refused: (event, refusal) => answerRefused(event.payload.attemptId, refusal),
  // 90 s after the 90 s rail timeout: 3 minutes from the sale in all (sketch section 13). The card wait measured 62 s; raise it if the bench finds a longer bank wait.
  holdAfterNoAnswerMs: 90_000,
  // A manager's terminal check ends the hold too (T7a): the terminal is not on that sale any more.
  unlockOn: [PaymentConfirmed, PaymentDeclined, PaymentNotSent, LateRailAnswerRecorded, TerminalCheckApplied],
  unlocks: (locked, appended: StoredEvent) => AttemptOf.safeParse(appended.payload).data?.attemptId === locked.payload.attemptId,
});
