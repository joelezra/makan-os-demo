import { z } from 'zod';
import { type Actor, BillId, BusinessDay, defineProjection, EffectRefusal, Instant, OutletId, RecordId, StaffId, StationId } from '@makan/contracts';
import { SenAmount } from '../../menu-catalogue/domain/index.ts';
import { CheckFinding, EchoTag, FailedPaymentLimit, Payer, Presented, ReceiptNumber, Service, TerminalRef, UNNAMED } from './tender-commands.ts';
import { BillIssued, FailedPaymentLimitSet, Priced, TaxRegistrationSet, LateRailAnswerRecorded, PaymentAttempted, PaymentConfirmed, PaymentDeclined, PaymentNotSent, TerminalCheckNotApplied, TerminalCheckRecorded, TerminalCheckApplied, TenderAttemptAbandoned, TenderAttemptParked, TenderAttemptVoidNotConfirmed, TenderAttemptVoidSent, TenderAttemptVoided, RailAnswerRefused } from './tender-events.ts';
import { ATTEMPT_STATES, CHECK_FINDINGS, DECLINE_REASONS, DEFAULT_FAILED_PAYMENT_LIMIT, FAILED_PAYMENT_REASONS, PARK_WHYS, RAILS, SEEN_ON, VOID_WHYS } from './tender.values.ts';

import { DraftStarted } from './events.ts';

type PayerFacts = z.infer<typeof Payer>;

/**
 * Whether the sale a void names is the approval the attempt meant: the same
 * gross, and the same card (scheme and last 4) or the same wallet by name (a
 * void's wallet reference is its own, never the sale's). A wallet the
 * terminal named in a way no record holds (`UNKNOWN`) never matches: the
 * manager checks that void.
 */
function sameSale(meant: { readonly payer: PayerFacts | null; readonly approvedGross: number | null }, voided: { readonly payer: PayerFacts | null; readonly gross: number }): boolean {
  const { payer } = meant;
  if (payer === null || voided.payer === null || meant.approvedGross !== voided.gross) return false;
  if (payer.kind === 'card') return voided.payer.kind === 'card' && voided.payer.scheme === payer.scheme && voided.payer.last4 === payer.last4;
  return voided.payer.kind === 'wallet' && payer.walletName !== UNNAMED && voided.payer.walletName === payer.walletName;
}

/** An event for an attempt this station never started is a defect: the decider refuses 'unknown attempt'. */
const neverStarted = (kind: string, attemptId: string): never => {
  throw new Error(`'${kind}' for attempt ${attemptId}, which was never started`);
};

const ATTEMPT_EVENTS = [PaymentAttempted, PaymentConfirmed, PaymentDeclined, PaymentNotSent, TenderAttemptParked, TenderAttemptAbandoned, TenderAttemptVoidSent, TenderAttemptVoided, TenderAttemptVoidNotConfirmed, LateRailAnswerRecorded, TerminalCheckApplied] as const;

/**
 * One row per tender attempt: where it stands, what it asked for, the echo
 * tag an answer must carry, when its park window ends, and the terminal
 * invoice a void would name. The decider's state for every attempt command,
 * and what the station runtime reads at boot to park an attempt that was in
 * flight when the kiosk stopped (11.20).
 */
export const tenderAttempts = defineProjection({
  name: 'tender-attempts',
  intent: 'Each payment attempt: its outlet and kiosk, its draft, rail, amount, where it stands, its echo tag, its park window, and the terminal invoice and payer of any approval.',
  trading: 'all',
  // An outlet manager reads their own outlets' attempts only: Payment alerts, an abandoned payment is resolved at that outlet's terminal.
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  consumes: [...ATTEMPT_EVENTS, RailAnswerRefused],
  row: z.object({
    attemptId: RecordId,
    draftId: RecordId,
    outletId: OutletId,
    stationId: StationId,
    rail: z.enum(RAILS),
    /** The bill as priced when the attempt started: what it asks for (`due`) and what its bill copies. */
    bill: Priced,
    state: z.enum(ATTEMPT_STATES),
    echoTag: EchoTag,
    railTimeoutMs: z.number().int(),
    /** The outlet's failed payment limit when it started (T4). Defaulted, so a row kept before it reads as the default. */
    failedPaymentLimit: FailedPaymentLimit.default(DEFAULT_FAILED_PAYMENT_LIMIT),
    startedAt: Instant,
    /** The buzzer the diner holds for it: what a manager alert names. */
    buzzer: Service.shape.buzzer,
    parked: z.object({ at: Instant, why: z.enum(PARK_WHYS), windowEndsAt: Instant, resolveTries: z.number().int().min(0) }).nullable(),
    /** The approval's terminal invoice, kept or voided: what a void and a second confirmation are told apart by (T11). */
    terminalInvoice: TerminalRef.nullable(),
    /** Who paid, as the approval named them: a card's type, card name and last 4, or a wallet's name and reference. Null until an approval is heard. */
    payer: Payer.nullable(),
    /**
     * A void the attempt owes: none; sent and waiting for staff at the terminal;
     * voided; voided unmatched (the terminal voided a sale whose payer or gross
     * is not this approval's: invoices repeat, so the manager checks it); not
     * done (still owed, the alert stays up); or voided by hand (staff voided it
     * at the terminal and the manager recorded it on the same invoice).
     */
    void: z.enum(['none', 'sent', 'voided', 'voided unmatched', 'not done', 'voided by hand']),
    /** Why the rail declined it, when it did: what the pay screen tells the diner. */
    declined: z.enum(DECLINE_REASONS).nullable(),
    /** Nothing presented only: what the diner put to the terminal before it gave up (a card it refused), by card name; null when nothing was. Defaulted, so a row kept before it reads as none. */
    presented: Presented.nullable().default(null),
    /** What the terminal approved, kept or not: the amount a void of it names (T10). Null until an approval is heard. */
    approvedGross: SenAmount.nullable(),
    /** When the system abandoned it: what an answer heard after that records. */
    abandonedAt: Instant.nullable(),
    /** Why its void was sent: what the void's answer records. */
    voidWhy: z.enum(VOID_WHYS).nullable(),
    /**
     * A terminal answer the kiosk could not record (its command was refused):
     * the money may have moved, so it still owes a bill or a void and the
     * manager is alerted. Null again once a later answer is recorded.
     */
    answerRefused: z.object({ refused: EffectRefusal, at: Instant }).nullable(),
    /** When its decline was the draft's last failed payment and ended the order (T4): the manager is alerted from then. Defaulted, so a row kept before it reads as none. */
    orderEndedAt: Instant.nullable().default(null),
    /** The order it ended: how many failed payments it took (T4), the manager's alert says so. Null when it ended none. */
    orderEndedAfter: z.number().int().min(1).nullable().default(null),
    /** The latest manager's terminal check the kiosk applied to it (T7a, T9a): which one, who, what they found and where they read it, and when the kiosk applied it. Defaulted, so a row kept before it reads as none. */
    terminalCheck: z.object({ checkId: RecordId, manager: StaffId, finding: z.enum(CHECK_FINDINGS), seenOn: z.enum(SEEN_ON), at: Instant }).nullable().default(null),
  }),
  query: z.object({ limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  keyOf: (event) => event.payload.attemptId,
  apply: (current, event) => {
    // An attempt is the outlet's and kiosk's that started it: an event under its id from any other (a kiosk reusing the id) is left out of this
    // fold, so it neither moves the row nor carries it to another outlet's manager. It stays in the log. A station folds only its own stream.
    if (current !== undefined && (event.outletId !== current.outletId || event.stationId !== current.stationId)) return current;
    if (event.kind === 'payment attempted') {
      const { attemptId, draftId, rail, bill, echoTag, railTimeoutMs, failedPaymentLimit, service } = event.payload;
      return { attemptId, draftId, outletId: event.outletId, stationId: event.stationId, rail, bill, state: 'in flight' as const, echoTag, railTimeoutMs, failedPaymentLimit, startedAt: event.eventTime, buzzer: service.buzzer, parked: null, terminalInvoice: null, payer: null, void: 'none' as const, declined: null, presented: null, approvedGross: null, abandonedAt: null, voidWhy: null, answerRefused: null, orderEndedAt: null, orderEndedAfter: null, terminalCheck: null };
    }
    const found = current ?? neverStarted(event.kind, event.payload.attemptId);
    if (event.kind === 'rail answer refused') return { ...found, answerRefused: { refused: event.payload.refused, at: event.eventTime } };
    // Every answer recorded after it supersedes a refused one; a void sent is no answer.
    const row = event.kind === 'tender attempt void sent' ? found : { ...found, answerRefused: null };
    switch (event.kind) {
      case 'payment confirmed':
        return { ...row, state: 'confirmed' as const, terminalInvoice: event.payload.approval.terminalInvoice, payer: event.payload.approval.payer, approvedGross: event.payload.approval.gross };
      case 'payment declined': {
        const approval = event.payload.approval;
        return { ...row, state: 'declined' as const, declined: event.payload.reason, orderEndedAt: event.payload.endsOrder ? event.eventTime : null, orderEndedAfter: event.payload.endsOrder ? event.payload.failedPayments : null, presented: event.payload.presented, ...(approval !== null && { terminalInvoice: approval.terminalInvoice, payer: approval.payer, approvedGross: approval.gross }) };
      }
      case 'payment not sent':
        return { ...row, state: 'not sent' as const };
      case 'tender attempt parked':
        return { ...row, state: 'parked' as const, parked: { at: event.eventTime, why: event.payload.why, windowEndsAt: event.payload.windowEndsAt, resolveTries: 1 } };
      case 'tender attempt abandoned':
        return { ...row, state: 'abandoned' as const, abandonedAt: event.eventTime };
      case 'late rail answer recorded': {
        const approval = event.payload.approval;
        return approval === null ? row : { ...row, terminalInvoice: approval.terminalInvoice, payer: approval.payer, approvedGross: approval.gross };
      }
      case 'tender attempt void sent':
        return { ...row, void: 'sent' as const, voidWhy: event.payload.why };
      case 'tender attempt voided':
        return { ...row, void: sameSale(row, event.payload) ? ('voided' as const) : ('voided unmatched' as const) };
      case 'tender attempt void not confirmed':
        return { ...row, void: 'not done' as const };
      // A manager's terminal check, what the terminal shows (T7a, T9a). Parked and found approved, it is confirmed with the invoice they read and the
      // amount asked (no payer: nobody records the receipt's card by hand); not charged, it is declined, nothing presented, as the terminal's own
      // CT would be (T7a), and its draft pays again. Abandoned and found approved, the diner is owed the amount asked under that invoice. A void
      // done by hand ends the void owed.
      case 'terminal check applied': {
        const { checkId, manager, finding } = event.payload;
        const terminalCheck = { checkId, manager, finding: finding.outcome, seenOn: finding.seenOn, at: event.eventTime };
        switch (finding.outcome) {
          case 'approved':
            return { ...row, terminalCheck, ...(row.state === 'parked' && { state: 'confirmed' as const }), terminalInvoice: finding.terminalInvoice, approvedGross: row.bill.due };
          case 'not charged':
            return { ...row, terminalCheck, ...(row.state === 'parked' && { state: 'declined' as const, declined: 'nothing presented' as const }) };
          case 'voided by hand':
            return { ...row, terminalCheck, void: 'voided by hand' as const };
        }
      }
    }
  },
});

type AttemptRow = NonNullable<ReturnType<typeof tenderAttempts.apply>>;

/** An approval the draft did not keep owes its void until it is recorded voided as that same sale, by the terminal's answer or by a manager who saw it voided by hand: until then the draft takes no other payment, so two charges never stand. */
export const voidOwed = (unkept: { readonly void: AttemptRow['void'] } | undefined): boolean => unkept !== undefined && unkept.void !== 'voided' && unkept.void !== 'voided by hand';

/**
 * One row per draft that has met the pay step: its open attempt (in flight
 * or parked), its failed payments so far (T4), the
 * attempts so far, and its bill once issued. What the kiosk's pay screen
 * reads, and what the draft's other commands read to refuse `payment
 * started` while an attempt holds the draft.
 */
export const draftPayments = defineProjection({
  name: 'draft-payments',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each draft at the pay step: the attempt holding it, its failed payments, how many attempts and the last, and its bill once issued.",
  trading: 'all',
  consumes: [DraftStarted, ...ATTEMPT_EVENTS, BillIssued],
  row: z.object({
    draftId: RecordId,
    /** When the draft was started, station clock: the bill's first step. */
    startedAt: Instant,
    holding: z.object({ attemptId: RecordId, state: z.enum(['in flight', 'parked']), rail: z.enum(RAILS) }).nullable(),
    /** Declines of FAILED_PAYMENT_REASONS heard in flight, either rail (T4): the draft ends at the limit its last attempt carries. Defaulted, so a row kept before it reads as none. */
    failedPayments: z.number().int().min(0).default(0),
    attempts: z.number().int().min(0),
    /** The draft's last attempt, in the order the station took them. Defaulted, so a row kept before it reads as none. */
    latest: RecordId.nullable().default(null),
    service: Service.nullable(),
    bill: z.object({ billId: BillId, receiptNumber: ReceiptNumber, collected: SenAmount }).nullable(),
    /** When the draft's first payment attempt started: the bill's payment step. */
    paymentStartedAt: Instant.nullable(),
    /** The draft's last attempt whose approval the kiosk did not keep (a partial approval): until its void is recorded done, the draft takes no other payment. */
    unkept: RecordId.nullable(),
  }),
  keyOf: (event) => event.payload.draftId,
  apply: (current, event) => {
    if (event.kind === 'draft started') return { draftId: event.payload.draftId, startedAt: event.eventTime, holding: null, failedPayments: 0, attempts: 0, latest: null, service: null, bill: null, paymentStartedAt: null, unkept: null };
    // A draft that was never started takes no payment: the decider refuses 'unknown draft'.
    if (current === undefined) throw new Error(`'${event.kind}' for draft ${event.payload.draftId}, which was never started`);
    switch (event.kind) {
      case 'payment attempted':
        return { ...current, holding: { attemptId: event.payload.attemptId, state: 'in flight' as const, rail: event.payload.rail }, attempts: current.attempts + 1, latest: event.payload.attemptId, service: event.payload.service, paymentStartedAt: current.paymentStartedAt ?? event.eventTime };
      case 'tender attempt parked':
        return current.holding === null ? current : { ...current, holding: { ...current.holding, state: 'parked' as const } };
      case 'payment declined':
        return { ...current, holding: null, failedPayments: current.failedPayments + (!event.payload.whileParked && FAILED_PAYMENT_REASONS.includes(event.payload.reason) ? 1 : 0), unkept: event.payload.approval === null ? current.unkept : event.payload.attemptId };
      case 'payment confirmed':
      case 'payment not sent':
      case 'tender attempt abandoned':
        return { ...current, holding: null };
      // A parked payment a terminal check resolved lets go of its draft: paid (its bill follows in the same append), or not charged and free to pay again.
      case 'terminal check applied':
        return current.holding?.attemptId === event.payload.attemptId ? { ...current, holding: null } : current;
      case 'bill issued':
        return { ...current, holding: null, bill: { billId: event.payload.billId, receiptNumber: event.payload.receipt.number, collected: event.payload.totals.collected } };
      case 'late rail answer recorded':
        return event.payload.approval === null ? current : { ...current, unkept: event.payload.attemptId };
      case 'tender attempt void sent':
      case 'tender attempt voided':
      case 'tender attempt void not confirmed':
        return current;
    }
  },
});

const OwedCheck = z.object({ checkId: RecordId, attemptId: RecordId, manager: StaffId, checkedAt: Instant, finding: CheckFinding });

/** The staff member who recorded a terminal check; one no staff recorded is no manager's, and the kiosk holds none. */
const staffOf = (actor: Actor): StaffId | null => (actor.kind === 'staff' ? actor.staffId : null);

/**
 * One row per kiosk: the managers' terminal checks the cloud sent down for
 * its payments that it has not answered yet, first recorded first. Folded on
 * the kiosk only, from the cloud's terminal checks and its own answers
 * (applied, or not applied with why), so the reaction that applies them is
 * due from state, never from an event seen once.
 */
export const terminalChecks = defineProjection({
  name: 'terminal-checks',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: "Each kiosk with the managers' terminal checks of payments it holds that it has not applied yet.",
  consumes: [TerminalCheckRecorded, TerminalCheckApplied, TerminalCheckNotApplied],
  row: z.object({ stationId: StationId, owed: z.array(OwedCheck).max(50) }),
  keyOf: (event, at) => {
    if (at?.kind !== 'unattended') return null;
    if (event.kind === 'terminal check recorded') return event.payload.stationId === at.station && staffOf(event.actor) !== null ? at.station : null;
    return event.stationId === at.station ? at.station : null;
  },
  apply: (row, event, at) => {
    const stationId = StationId.parse(at?.station);
    const owed = row?.owed ?? [];
    switch (event.kind) {
      case 'terminal check recorded': {
        const manager = staffOf(event.actor);
        if (manager === null || owed.some((o) => o.checkId === event.payload.checkId)) return { stationId, owed };
        return { stationId, owed: [...owed, { checkId: event.payload.checkId, attemptId: event.payload.attemptId, manager, checkedAt: event.eventTime, finding: event.payload.finding }] };
      }
      case 'terminal check applied':
      case 'terminal check not applied':
        return { stationId, owed: owed.filter((o) => o.checkId !== event.payload.checkId) };
    }
  },
});

/**
 * One row per station stream (`u1@2`): its receipt counter for the open
 * business day, the last receipt number it gave. A bill takes the next; the
 * counter starts at 1 each business day (bill design section 8) and in each
 * new series (fnb-pos station-stream-epoch.md 4.2).
 */
export const receiptCounters = defineProjection({
  name: 'receipt-counters',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each station's last receipt number on its open business day, per series.",
  trading: 'all',
  consumes: [BillIssued],
  row: z.object({ stationId: StationId, businessDate: BusinessDay.shape.date, last: z.number().int().min(0) }),
  stationField: 'stationId',
  keyOf: (event) => event.streamId,
  apply: (_current, event) => ({ stationId: event.stationId, businessDate: event.payload.receipt.businessDate, last: event.payload.receipt.counter }),
});

/** One row per outlet that set its SST registration; an outlet with none has no tax setting (a live outlet takes no payment). */
export const taxRegistrations = defineProjection({
  name: 'tax-registrations',
  staffReads: { 'operations-manager': 'all' },
  // An outlet setting applies at a test outlet too; rows are per outlet, so no test setting reaches a live outlet.
  trading: 'all',
  intent: "Each outlet's SST registration, where a manager set it.",
  consumes: [TaxRegistrationSet],
  row: z.object({ registered: z.literal(false) }),
  keyOf: (event) => event.outletId,
  apply: (_row, event) => ({ registered: event.payload.registered }),
});

/** One row per outlet that set its own failed payment limit; an outlet with none takes DEFAULT_FAILED_PAYMENT_LIMIT. */
export const failedPaymentLimits = defineProjection({
  name: 'failed-payment-limits',
  // An outlet setting applies at a test outlet too; rows are per outlet, so no test setting reaches a live outlet.
  trading: 'all',
  // An outlet manager reads their own outlets' rows only.
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  intent: "Each outlet's failed payment limit, where a manager set one.",
  consumes: [FailedPaymentLimitSet],
  row: z.object({ outletId: OutletId, limit: FailedPaymentLimit }),
  keyOf: (event) => event.outletId,
  apply: (_row, event) => ({ outletId: event.outletId, limit: event.payload.limit }),
});

export const tenderProjections = [tenderAttempts, draftPayments, receiptCounters, taxRegistrations, failedPaymentLimits, terminalChecks] as const;
