import type { z } from 'zod';
import { accept, addMilliseconds, atStation, BillId, businessDayAt, type CommandId, type Decider, deciderFor, GROUP_ROW, type Instant, isBefore, marketAt, type MoneyRulesVersion, MenuItemId, RecordId, recordIdOf, refuse, row, type StationContext, StationId, stationStream } from '@makan/contracts';
import { ItemName } from '../../menu-catalogue/domain/index.ts';
import { MONEY_RULES_VERSION, type BillMoney } from '../../money-engine/domain/values.ts';
import type { declared } from './manifest.ts';
import { legalEntities, market, outlets, stations } from '../../organisation/domain/index.ts';
import { drafts, openDrafts } from './projections.ts';
import { draftDayClosed } from './reactions.ts';
import { CalendarDate, EchoTag, ReceiptNumber, ResponseCode, type Service } from './tender-commands.ts';
import { BillIssued, FailedPaymentLimitSet, LateRailAnswerRecorded, Priced, TaxRegistrationSet, PaymentAttempted, PaymentConfirmed, PaymentDeclined, PaymentNotSent, TerminalCheckNotApplied, TerminalCheckRecorded, TerminalCheckApplied, TenderAttemptAbandoned, TenderAttemptParked, TenderAttemptVoidNotConfirmed, TenderAttemptVoidSent, TenderAttemptVoided, RailAnswerRefused } from './tender-events.ts';
import { DraftEnded } from './events.ts';
import type { ApplyTerminalCheck, RecordRailAnswer, tenderCommands } from './tender-commands.ts';
import { lineMenu, type LineMenu } from './draft-discount.ts';
import { discountIdOf, heldDiscountOf, priceDraft, taxAt, type HeldDiscount } from './tender-price.ts';
import { draftPayments, failedPaymentLimits, receiptCounters, taxRegistrations, tenderAttempts, voidOwed } from './tender-projections.ts';
import { legalEntityKeyOn, taxIdentityOn } from './tax-identity.ts';
import { DEFAULT_FAILED_PAYMENT_LIMIT, FAILED_PAYMENT_REASONS, TENDER_DEFAULTS } from './tender.values.ts';

const { on } = deciderFor<typeof declared>();

const priced = { moneyRulesVersion: MONEY_RULES_VERSION as MoneyRulesVersion };

/**
 * The four characters the terminal echoes back in its cashier field (T11):
 * the attempt id's last four hex digits, so every attempt sends its own and an
 * answer binds only to the attempt that asked.
 */
/**
 * The attempt's echo tag: four base-36 characters from the last 48 bits of
 * its id, a UUIDv7's tail from the secure random source. About 1.7 million
 * tags, where four hex digits gave 65,536: a late answer the adapter keeps
 * across restarts binds by command and this tag (T7, T11).
 */
export const echoTagOf = (attemptId: string) => {
  const tail = Number.parseInt(attemptId.replaceAll('-', '').slice(-12), 16);
  return EchoTag.parse((tail % 36 ** 4).toString(36).toUpperCase().padStart(4, '0'));
};


/**
 * The tender's decisions (fnb-pos docs/spec/payments.md section 4), decided at
 * the kiosk that holds the draft. Pure: every amount from the money engine.
 */
export const tenderDecider: Pick<Decider<typeof declared, never>, (typeof tenderCommands)[number]['kind']> = {
  'set tax registration': on('set tax registration', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), set: row(taxRegistrations, command.body.outletId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const was = state.set?.registered ?? null;
      if (was === command.body.registered) return accept([]);
      const local = marketAt(state.outlet, state.market?.market);
      const where = { outletId: state.outlet.outletId, businessDay: businessDayAt(command.issuedAt, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: state.outlet.reportingHour }) };
      return accept([TaxRegistrationSet.emit({ registered: command.body.registered, was }, where)]);
    },
  }),

  'set failed payment limit': on('set failed payment limit', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), set: row(failedPaymentLimits, command.body.outletId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const was = state.set?.limit ?? DEFAULT_FAILED_PAYMENT_LIMIT;
      if (was === command.body.limit) return accept([]);
      const local = marketAt(state.outlet, state.market?.market);
      const where = { outletId: state.outlet.outletId, businessDay: businessDayAt(command.issuedAt, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: state.outlet.reportingHour }) };
      return accept([FailedPaymentLimitSet.emit({ limit: command.body.limit, was }, where)]);
    },
  }),

  'start tender attempt': on('start tender attempt', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), payments: row(draftPayments, command.body.draftId), tax: row(taxRegistrations, command.stationContext?.outletId ?? ''), limit: row(failedPaymentLimits, command.stationContext?.outletId ?? ''), outlet: row(outlets, command.stationContext?.outletId ?? '') }),
    thenLoad: (state, command) => ({ ...lineMenu(state.draft?.discount == null ? undefined : state.draft), unkept: row(tenderAttempts, state.payments?.unkept ?? ''), legalEntity: row(legalEntities, legalEntityKeyOn(state.outlet, command.stationContext?.businessDay?.date)) }),
    decide(state, command) {
      const { draftId, rail, service, terminal } = command.body;
      if (state.draft === undefined) return refuse('unknown draft');
      if (state.draft.status === 'ended') return refuse('draft ended');
      if (state.payments?.holding != null) return refuse('attempt open');
      if (voidOwed(state.unkept)) return refuse('void owed');
      if (state.draft.status !== 'locked') return refuse('weight not locked');
      if (!clipsFit(state.draft.bowls, service.clips)) return refuse('clips do not match the bowls');
      // A station with no receipt letters can print no receipt, so it never charges a card it could not bill.
      if (kioskCodeOf(command.stationContext) === null) return refuse('no receipt letters');
      // T16: a live outlet charges real money, so only through a live terminal; the station's boot refuses the binding too, this is the backstop.
      if (command.stationContext?.trading.mode === 'live' && terminal.adapter.mode !== 'live') return refuse('terminal not live');
      const tax = taxAt(state.tax, command.stationContext?.trading);
      if (tax === null) return refuse('tax setting missing');
      if (snapshotOf(state, command) === null) return refuse('no legal entity');
      const money = priceDraft(draftId, state.draft, tax, heldOf(state.draft, state));
      if (money.totals.collected > TENDER_DEFAULTS.billCeilingSen) return refuse('over the bill ceiling');
      if (money.tenders.due === 0) return refuse('due is zero');
      const attemptId = recordIdOf(command.commandId);
      return accept([
        PaymentAttempted.emit(
          {
            attemptId,
            draftId,
            rail,
            bill: frozenOf(money),
            service,
            echoTag: echoTagOf(attemptId),
            railTimeoutMs: terminal.railTimeoutMs,
            adapter: terminal.adapter,
            attemptOnDraft: (state.payments?.attempts ?? 0) + 1,
            failedPaymentLimit: state.limit?.limit ?? DEFAULT_FAILED_PAYMENT_LIMIT,
          },
          { ...atStation(command), ...priced },
        ),
      ]);
    },
  }),

  'record rail answer': on('record rail answer', {
    load: (command) => ({ attempt: row(tenderAttempts, command.body.attemptId), counter: row(receiptCounters, counterKeyOf(command.stationContext)), held: row(openDrafts, command.stationContext?.stationId ?? ''), outlet: row(outlets, command.stationContext?.outletId ?? '') }),
    thenLoad: (first, command) => ({ draft: row(drafts, first.attempt?.draftId ?? ''), payments: row(draftPayments, first.attempt?.draftId ?? ''), legalEntity: row(legalEntities, legalEntityKeyOn(first.outlet, command.stationContext?.businessDay?.date)) }),
    decide(state, command) {
      const { attempt } = state;
      if (attempt === undefined) return refuse('unknown attempt');
      const { answer } = command.body;
      // A guard: an answer for an abandoned attempt, or one a manager's terminal check found not charged, is recorded late and an approval owes its void, whichever command carries it.
      if (attempt.state === 'abandoned' || foundNotCharged(attempt)) return heardLate(attempt, command, answer);
      if (attempt.state !== 'in flight') return refuse('attempt closed');
      const ids = { attemptId: attempt.attemptId, draftId: attempt.draftId };
      const where = { ...atStation(command), ...priced };
      switch (answer.outcome) {
        case 'not sent':
          return accept([PaymentNotSent.emit({ ...ids, why: answer.why }, where)]);
        case 'unresolved': {
          // The runner has asked the rail once more at its timeout (T6); an answer still missing parks the attempt, holding its draft and buzzer (T7).
          const offset = command.stationContext?.place.utcOffsetMinutes ?? 0;
          return accept([TenderAttemptParked.emit({ ...ids, why: answer.why, windowEndsAt: addMilliseconds(command.issuedAt, TENDER_DEFAULTS.parkWindowMs, offset) }, where)]);
        }
        case 'declined':
        case 'approved':
          return answered({ ...state, attempt }, command, answer, false);
      }
    },
  }),

  'resolve attempt': on('resolve attempt', {
    load: (command) => ({ attempt: row(tenderAttempts, command.body.attemptId), counter: row(receiptCounters, counterKeyOf(command.stationContext)), outlet: row(outlets, command.stationContext?.outletId ?? '') }),
    thenLoad: (first, command) => ({ draft: row(drafts, first.attempt?.draftId ?? ''), payments: row(draftPayments, first.attempt?.draftId ?? ''), legalEntity: row(legalEntities, legalEntityKeyOn(first.outlet, command.stationContext?.businessDay?.date)) }),
    decide(state, command) {
      const { attempt } = state;
      if (attempt === undefined) return refuse('unknown attempt');
      const { answer } = command.body;
      // The abandon, or a manager's not charged, may land while the station asks the terminal again: what it hears then is recorded late, never lost (T8).
      if (attempt.state === 'abandoned' || foundNotCharged(attempt)) return heardLate(attempt, command, answer);
      if (attempt.state !== 'parked') return refuse('attempt closed');
      // Still nothing heard: the station asks again on its backoff, so there is nothing new to record.
      if (answer.outcome === 'unresolved' || answer.outcome === 'not sent') return accept([]);
      return answered({ ...state, attempt }, command, answer, true);
    },
  }),

  'abandon attempt': on('abandon attempt', {
    load: (command) => ({ attempt: row(tenderAttempts, command.body.attemptId) }),
    decide(state, command) {
      const { attempt } = state;
      if (attempt === undefined) return refuse('unknown attempt');
      if (attempt.state !== 'parked' || attempt.parked === null) return refuse('attempt closed');
      if (isBefore(command.issuedAt, attempt.parked.windowEndsAt)) return refuse('window not ended');
      const where = { ...atStation(command), ...priced };
      return accept([
        // A parked attempt has no terminal invoice, so nothing can void it: the manager closes it from the terminal's own record (11.8).
        TenderAttemptAbandoned.emit({ attemptId: attempt.attemptId, draftId: attempt.draftId, parkedAt: attempt.parked.at, resolveTries: attempt.parked.resolveTries, closure: attempt.terminalInvoice === null ? 'manager' : 'closed by machine' }, where),
        DraftEnded.emit({ draftId: attempt.draftId, reason: 'payment not completed' }, where),
      ]);
    },
  }),

  'send void': on('send void', {
    load: (command) => ({ attempt: row(tenderAttempts, command.body.attemptId) }),
    decide(state, command) {
      const { attempt } = state;
      if (attempt === undefined) return refuse('unknown attempt');
      // Only an approval the station did not keep: a confirmed payment is the bill's, voided only by a manager (T14).
      // Nor one known only from a manager's reading of the terminal (no payer): the kiosk never voids on an invoice a person typed; staff void that one by hand.
      if (attempt.terminalInvoice === null || attempt.approvedGross === null || attempt.payer === null || attempt.state === 'confirmed') return refuse('nothing to void');
      // Sent once and never again by itself: a void not done stays owed with the alert up (8a).
      if (attempt.void !== 'none') return refuse('void already sent');
      return accept([
        TenderAttemptVoidSent.emit(
          { attemptId: attempt.attemptId, draftId: attempt.draftId, why: command.body.why, terminalInvoice: attempt.terminalInvoice, amount: attempt.approvedGross, echoTag: attempt.echoTag },
          { ...atStation(command), ...priced },
        ),
      ]);
    },
  }),

  'record void answer': on('record void answer', {
    load: (command) => ({ attempt: row(tenderAttempts, command.body.attemptId) }),
    decide(state, command) {
      const { attempt } = state;
      if (attempt === undefined) return refuse('unknown attempt');
      const { answer } = command.body;
      // A void recorded not done can still be heard voided once, late (G58): the terminal finished it after the station stopped waiting. Nothing else reopens it.
      const heardLate = attempt.void === 'not done' && answer.outcome === 'voided';
      if ((attempt.void !== 'sent' && !heardLate) || attempt.voidWhy === null) return refuse('no void sent');
      const ids = { attemptId: attempt.attemptId, draftId: attempt.draftId, why: attempt.voidWhy };
      const where = { ...atStation(command), ...priced };
      if (answer.outcome === 'voided') return accept([TenderAttemptVoided.emit({ ...ids, terminalInvoice: answer.terminalInvoice, batch: answer.batch, payer: answer.payer, gross: answer.gross, frameHash: answer.frameHash }, where)]);
      return accept([TenderAttemptVoidNotConfirmed.emit({ ...ids, answer: answer.outcome, responseCode: answer.outcome === 'refused' ? answer.code : null }, where)]);
    },
  }),

  // Never refused for what the attempt is doing: the refusal it records must reach the stream, or the station effect stops.
  'record refused answer': on('record refused answer', {
    load: (command) => ({ attempt: row(tenderAttempts, command.body.attemptId) }),
    decide(state, command) {
      const { attempt } = state;
      if (attempt === undefined) return refuse('unknown attempt');
      return accept([RailAnswerRefused.emit({ attemptId: attempt.attemptId, draftId: attempt.draftId, refused: command.body.refused }, { ...atStation(command), ...priced })]);
    },
  }),

  'record terminal check': on('record terminal check', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), station: row(stations, command.body.stationId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      // Only a kiosk of the outlet the manager names: the terminal check goes down to that outlet's stations alone.
      if (state.station?.outletId !== state.outlet.outletId || state.station.role !== 'unattended') return refuse('unknown station');
      const { finding } = command.body;
      // A card's approval is proven by its approval code on the terminal's record; a wallet's sale answers with none.
      if (finding.outcome === 'approved' && finding.paidBy === 'card' && finding.approvalCode === null) return refuse('approval code required');
      const local = marketAt(state.outlet, state.market?.market);
      const where = { outletId: state.outlet.outletId, businessDay: businessDayAt(command.issuedAt, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: state.outlet.reportingHour }) };
      return accept([TerminalCheckRecorded.emit({ checkId: recordIdOf(command.commandId), stationId: command.body.stationId, attemptId: command.body.attemptId, finding }, where)]);
    },
  }),

  // Never refused for what the payment is doing: a terminal check that does not apply is recorded not applied, with why, so each one is answered once.
  'apply terminal check': on('apply terminal check', {
    load: (command) => ({ attempt: row(tenderAttempts, command.body.attemptId), counter: row(receiptCounters, counterKeyOf(command.stationContext)), outlet: row(outlets, command.stationContext?.outletId ?? '') }),
    thenLoad: (first, command) => ({ draft: row(drafts, first.attempt?.draftId ?? ''), payments: row(draftPayments, first.attempt?.draftId ?? ''), legalEntity: row(legalEntities, legalEntityKeyOn(first.outlet, command.stationContext?.businessDay?.date)) }),
    decide(state, command) {
      const { checkId, attemptId, manager, checkedAt, finding } = command.body;
      const where = { ...atStation(command), ...priced };
      const notApplied = (why: NotApplied) => accept([TerminalCheckNotApplied.emit({ checkId, attemptId, manager, why }, where)]);
      const { attempt } = state;
      if (attempt === undefined) return notApplied('unknown attempt');
      const was = stuckAs(attempt, finding);
      if (typeof was === 'object') return notApplied(was.notApplied);
      // A void done by hand ends only the sale the attempt's approval names: the invoice on the terminal's void receipt.
      if (finding.outcome === 'voided by hand' && finding.terminalInvoice !== attempt.terminalInvoice) return notApplied('another sale');
      const applied = TerminalCheckApplied.emit(
        { attemptId: attempt.attemptId, draftId: attempt.draftId, checkId, manager, checkedAt, was, finding, amount: finding.outcome === 'voided by hand' ? (attempt.approvedGross ?? attempt.bill.due) : attempt.bill.due, attemptedAt: attempt.startedAt, echoTag: attempt.echoTag },
        where,
      );
      if (finding.outcome !== 'approved' || was !== 'parked') return accept([applied]);
      // A parked sale the terminal shows approved: the bill is issued for what the attempt asked, frozen on it (T3), in the same append (T7a).
      const { draft, payments } = state;
      if (draft === undefined || payments === undefined) return notApplied('unknown attempt');
      // A settling command never refuses (M1): with no receipt letters the station prints no receipt, so the check is recorded not applied and the sale stays parked: the terminal's own answer declines it and owes its void, and one never heard is abandoned for the manager to check and void by hand.
      const kioskCode = kioskCodeOf(command.stationContext);
      if (kioskCode === null) return notApplied('no receipt letters');
      return accept([
        applied,
        BillIssued.emit(
          billOf({
            draftId: attempt.draftId,
            draft,
            priced: attempt.bill,
            receipt: nextReceipt(where.businessDay.date, command.stationContext?.stationId ?? '', kioskCode, state.counter),
            service: payments.service ?? notFrozen(attempt.attemptId),
            rail: { attemptId: attempt.attemptId, paidBy: finding.paidBy, amount: attempt.bill.due },
            steps: { startedAt: payments.startedAt, paymentStartedAt: payments.paymentStartedAt, paymentConfirmedAt: command.issuedAt },
          }),
          { ...where, snapshot: snapshotOf(state, command) ?? legalEntityLostSinceTheAttempt(attempt.attemptId) },
        ),
      ]);
    },
  }),

  'confirm zero bill': on('confirm zero bill', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), payments: row(draftPayments, command.body.draftId), counter: row(receiptCounters, counterKeyOf(command.stationContext)), tax: row(taxRegistrations, command.stationContext?.outletId ?? ''), outlet: row(outlets, command.stationContext?.outletId ?? '') }),
    thenLoad: (state, command) => ({ ...lineMenu(state.draft?.discount == null ? undefined : state.draft), legalEntity: row(legalEntities, legalEntityKeyOn(state.outlet, command.stationContext?.businessDay?.date)) }),
    decide(state, command) {
      const { draftId, service } = command.body;
      if (state.draft === undefined || state.payments === undefined) return refuse('unknown draft');
      if (state.draft.status === 'ended') return refuse('draft ended');
      if (state.payments.holding !== null) return refuse('attempt open');
      if (state.draft.status !== 'locked') return refuse('weight not locked');
      if (!clipsFit(state.draft.bowls, service.clips)) return refuse('clips do not match the bowls');
      const tax = taxAt(state.tax, command.stationContext?.trading);
      if (tax === null) return refuse('tax setting missing');
      const money = priceDraft(draftId, state.draft, tax, heldOf(state.draft, state));
      // A bill that costs money is paid by card or QR; only RM 0.00 (a discount covers it all) skips the payment step (fnb-pos #70 Q9).
      if (money.totals.collected !== 0) return refuse('due is not zero');
      const kioskCode = kioskCodeOf(command.stationContext);
      if (kioskCode === null) return refuse('no receipt letters');
      const snapshot = snapshotOf(state, command);
      if (snapshot === null) return refuse('no legal entity');
      const where = { ...atStation(command), ...priced };
      return accept([
        BillIssued.emit(
          billOf({
            draftId,
            draft: state.draft,
            priced: frozenOf(money),
            receipt: nextReceipt(where.businessDay.date, command.stationContext?.stationId ?? '', kioskCode, state.counter),
            service,
            rail: null,
            steps: { startedAt: state.payments.startedAt, paymentStartedAt: null, paymentConfirmedAt: null },
          }),
          { ...where, snapshot },
        ),
      ]);
    },
  }),
};

type AttemptRow = NonNullable<ReturnType<typeof tenderAttempts.apply>>;
/** An answer that closes the attempt: an approval or a decline. */
type Heard = Extract<z.infer<typeof RecordRailAnswer.schema>['answer'], { readonly outcome: 'approved' | 'declined' }>;
type AnswerState = LegalEntityState & { readonly attempt: AttemptRow; readonly draft?: Draft | undefined; readonly payments?: NonNullable<ReturnType<typeof draftPayments.apply>> | undefined; readonly counter?: { readonly businessDate: string; readonly last: number } | undefined; readonly held?: NonNullable<ReturnType<typeof openDrafts.apply>> | undefined };
type LegalEntityState = { readonly outlet?: ReturnType<typeof outlets.apply> | undefined; readonly legalEntity?: ReturnType<typeof legalEntities.apply> | undefined };

const snapshotOf = (state: LegalEntityState, command: Parameters<typeof atStation>[0]) => {
  const { outletId, businessDay } = atStation(command);
  return taxIdentityOn(state.outlet ?? undefined, state.legalEntity ?? undefined, businessDay.date, command.stationContext?.trading, outletId);
};

const legalEntityLostSinceTheAttempt = (attemptId: string): never => {
  throw new Error(`attempt ${attemptId} started where its outlet traded under a legal entity, and its outlet trades under none on a later business day: a version is never removed, so this is a defect`);
};

function answered(state: AnswerState, command: Parameters<typeof atStation>[0] & { readonly issuedAt: Instant; readonly stationContext?: StationContext | undefined }, answer: Heard, whileParked: boolean) {
  const { attempt, draft, payments } = state;
  if (draft === undefined || payments === undefined) return refuse('unknown attempt');
  const where = { ...atStation(command), ...priced };
  const ids = { attemptId: attempt.attemptId, draftId: attempt.draftId };
  const ends = whileParked ? [DraftEnded.emit({ draftId: attempt.draftId, reason: 'payment not completed' }, where)] : [];
  if (answer.outcome === 'declined') {
    const reason = answer.decline.kind === 'host' ? 'declined' : 'nothing presented';
    // A failed payment heard in flight counts toward the limit (T4); one heard while parked does not: the diner has gone.
    const counts = !whileParked && FAILED_PAYMENT_REASONS.includes(reason);
    const draftDay = state.held?.drafts.find((held) => held.draftId === attempt.draftId)?.businessDay;
    const dayClosed = draftDay !== undefined && command.stationContext !== undefined && draftDayClosed(draftDay, command.stationContext);
    const endsOrder = counts && !dayClosed && payments.failedPayments + 1 >= attempt.failedPaymentLimit;
    return accept([
      PaymentDeclined.emit({ ...ids, reason, responseCode: answer.decline.kind === 'host' ? answer.decline.code : null, approval: null, presented: answer.decline.kind === 'host' ? null : answer.decline.presented, whileParked, endsOrder, failedPayments: payments.failedPayments + (counts ? 1 : 0) }, where),
      // Nothing presented while parked: no money moved and the diner may still be at the kiosk, so the draft stays open for another try (T8).
      ...(endsOrder ? [DraftEnded.emit({ draftId: attempt.draftId, reason: 'payment not completed' }, where)] : reason === 'nothing presented' ? [] : ends),
    ]);
  }
  const { approval } = answer;
  // The adapter binds an answer by command and echo tag (T11); one that names another amount than this attempt asked is not its answer.
  if (approval.requested !== attempt.bill.due) return refuse('answer for another attempt');
  // An approval for another amount than asked is no payment: declined, and the station sends its void (T10). Net is not compared: the X990 answers net 0.
  if (approval.gross !== approval.requested) return accept([PaymentDeclined.emit({ ...ids, reason: 'partial approval', responseCode: ResponseCode.parse(approval.responseCode), approval, presented: null, whileParked, endsOrder: false, failedPayments: payments.failedPayments }, where), ...ends]);
  // A settling command never refuses (M1): an approval the station cannot bill, its receipt letters gone since the sale started, is declined and voided, never a receipt without letters.
  const kioskCode = kioskCodeOf(command.stationContext);
  if (kioskCode === null) return accept([PaymentDeclined.emit({ ...ids, reason: 'no receipt letters', responseCode: ResponseCode.parse(approval.responseCode), approval, presented: null, whileParked, endsOrder: false, failedPayments: payments.failedPayments }, where), ...ends]);
  return accept([
    PaymentConfirmed.emit({ attemptId: attempt.attemptId, draftId: attempt.draftId, rail: attempt.rail, amount: { requested: approval.requested, captured: approval.gross }, approval, heard: whileParked ? 'late' : 'in time' }, where),
    BillIssued.emit(
      billOf({
        draftId: attempt.draftId,
        draft,
        priced: attempt.bill,
        receipt: nextReceipt(where.businessDay.date, command.stationContext?.stationId ?? '', kioskCode, state.counter),
        service: payments.service ?? notFrozen(attempt.attemptId),
        rail: { attemptId: attempt.attemptId, paidBy: approval.payer.kind, amount: approval.gross },
        steps: { startedAt: payments.startedAt, paymentStartedAt: payments.paymentStartedAt, paymentConfirmedAt: command.issuedAt },
      }),
      { ...where, snapshot: snapshotOf(state, command) ?? legalEntityLostSinceTheAttempt(attempt.attemptId) },
    ),
  ]);
}

type Finding = z.infer<typeof ApplyTerminalCheck.schema>['finding'];
type Stuck = z.infer<typeof TerminalCheckApplied.payload>['was'];
type NotApplied = z.infer<typeof TerminalCheckNotApplied.payload>['why'];

/**
 * Where a payment stands for a manager's terminal check (T7a, T9a), or why
 * the check does not apply. Approved or not charged resolves a parked sale,
 * or an abandoned one with nothing to void that no terminal check resolved
 * yet (check the terminal). A void done by hand ends an approval the kiosk did not keep
 * whose void nobody finished, or that voided another sale, or one a manager
 * found charged after its abandon; a void the kiosk sent and still waits on,
 * or will send, is under way.
 */
function stuckAs(attempt: AttemptRow, finding: Finding): Stuck | { readonly notApplied: NotApplied } {
  if (finding.outcome !== 'voided by hand') {
    if (attempt.state === 'parked') return 'parked';
    if (attempt.state === 'abandoned' && attempt.terminalInvoice === null && attempt.terminalCheck === null) return 'check the terminal';
    return { notApplied: 'not stuck' };
  }
  if (attempt.terminalInvoice === null || attempt.state === 'confirmed') return { notApplied: 'not stuck' };
  switch (attempt.void) {
    case 'not done':
      return 'void not done';
    case 'voided unmatched':
      return 'check the void';
    case 'sent':
      return { notApplied: 'void under way' };
    case 'voided':
    case 'voided by hand':
      return { notApplied: 'not stuck' };
    case 'none':
      return attempt.state === 'abandoned' && attempt.terminalCheck?.finding === 'approved' ? 'charged, no order' : { notApplied: 'void under way' };
  }
}

/** A parked sale a manager found not charged on the terminal (T7a): an answer the terminal sends after is heard late, never a bill. */
const foundNotCharged = (attempt: AttemptRow) => attempt.state === 'declined' && attempt.terminalCheck?.finding === 'not charged';

/** Heard after the system abandoned the attempt (T8), or after a manager's terminal check found it not charged: recorded so a late approval is voided by its invoice, never a payment and never a bill. */
function heardLate(attempt: AttemptRow, command: Parameters<typeof atStation>[0], answer: z.infer<typeof RecordRailAnswer.schema>['answer']) {
  if (answer.outcome !== 'approved' && answer.outcome !== 'declined') return refuse('attempt closed');
  if (answer.outcome === 'approved' && answer.approval.requested !== attempt.bill.due) return refuse('answer for another attempt');
  const approved = answer.outcome === 'approved' ? answer.approval : null;
  return accept([
    LateRailAnswerRecorded.emit(
      {
        attemptId: attempt.attemptId,
        draftId: attempt.draftId,
        answer: answer.outcome,
        approval: approved,
        responseCode: approved !== null ? ResponseCode.parse(approved.responseCode) : answer.outcome === 'declined' && answer.decline.kind === 'host' ? answer.decline.code : null,
        abandonedAt: attempt.abandonedAt ?? attempt.terminalCheck?.at ?? notAbandoned(attempt.attemptId),
      },
      { ...atStation(command), ...priced },
    ),
  ]);
}

/** An abandoned attempt always has its time: a row without it is a defect. */
const notAbandoned = (attemptId: string): never => {
  throw new Error(`attempt ${attemptId} is abandoned with no time`);
};

/** The bill as priced, every figure the bill it makes copies: frozen on `payment attempted` (T3), or priced at a zero bill's confirmation. */
function frozenOf(money: BillMoney): z.infer<typeof Priced> {
  const { totals, tenders } = money;
  return {
    totals: { menuAmount: totals.menuAmount, discounts: totals.discounts, netSales: totals.netSales, tax: totals.tax, totalSales: totals.totalSales, rounding: totals.rounding, collected: totals.collected },
    cashback: tenders.cashback,
    due: tenders.due,
    lines: money.lines.map((line) => ({ lineId: RecordId.parse(line.lineId), menuAmount: line.menuAmount, discountedValue: line.discountedValue, taxRateBp: line.taxRateBp, tax: line.tax })),
  };
}

/** A bill as issued: one per draft (its id derived from the draft), every figure copied from the bill as priced, the lines named from the held draft. Cashback joins with CRM's hold. */
function billOf(bill: {
  readonly draftId: string;
  readonly draft: Draft;
  readonly priced: z.infer<typeof Priced>;
  readonly receipt: ReturnType<typeof nextReceipt>;
  readonly service: z.infer<typeof Service>;
  readonly rail: { readonly attemptId: RecordId; readonly paidBy: 'card' | 'wallet'; readonly amount: number } | null;
  readonly steps: { readonly startedAt: Instant; readonly paymentStartedAt: Instant | null; readonly paymentConfirmedAt: Instant | null };
}) {
  return {
    billId: BillId.parse(recordIdOf(bill.draftId as CommandId, 1)),
    draftId: RecordId.parse(bill.draftId),
    receipt: bill.receipt,
    service: bill.service,
    lines: billLinesOf(bill.priced.lines, bill.draft),
    discounts: billDiscountsOf(bill.draftId, bill.draft, bill.priced.totals.discounts),
    totals: bill.priced.totals,
    tenders: { cashback: null, rail: bill.rail },
    steps: bill.steps,
  };
}

/** One distinct clip on each bowl of the order, and none on an order with no bowl: the kitchen ticket names each bowl by its clip. */
const clipsFit = (bowls: Draft['bowls'], clips: readonly number[]) => clips.length === bowls.length && new Set(clips).size === clips.length;

/** The voucher or card the draft holds, as the bill prices it; none without one. */
function heldOf(draft: Draft, menu: LineMenu): HeldDiscount | null {
  return heldDiscountOf(draft, (itemId) => menu[`menu ${itemId}`]?.price?.section === 'drink');
}

/**
 * The bill's discount: the voucher or card the draft held (the draft is held
 * from the attempt to the bill, so it is the one priced), with the amount
 * frozen on the attempt. A voucher whose minimum the order did not reach took
 * nothing off, so the bill names none. A card by print run and serial, never
 * its code.
 */
function billDiscountsOf(draftId: string, draft: Draft, amount: number) {
  const held = draft.discount;
  if (held == null || amount === 0) return [];
  const source =
    held.kind === 'voucher'
      ? { kind: 'voucher' as const, voucherId: held.voucher.voucherId, offer: held.voucher.offer }
      : { kind: 'card' as const, printRunId: held.card.printRunId, serial: held.card.serial, serialText: held.card.serialText };
  return [{ discountId: discountIdOf(draftId), source, amount }];
}

/** A payment attempted always freezes the service; a row without it is a defect. */
const notFrozen = (attemptId: string): never => {
  throw new Error(`attempt ${attemptId} has no service frozen on its draft`);
};

/**
 * The kiosk code a station's receipt numbers carry: its receipt letters, with
 * its series after them from series 2 on (`A`, `A2`, fnb-pos
 * station-stream-epoch.md 4.2). Null for a station with no letters, which
 * never prints a receipt.
 */
function kioskCodeOf(station: StationContext | undefined): string | null {
  if (station?.stationCode == null) return null;
  return `${station.stationCode}${station.series > 1 ? String(station.series) : ''}`;
}

/** The receipt counter a station's next bill reads: the one of the stream it writes, so a new series counts from 1. */
const counterKeyOf = (station: StationContext | undefined): string => (station === undefined ? '' : stationStream(station.stationId, station.series));

/**
 * The station's next receipt number on the bill's business day: its counter
 * that day plus one, from 1 on a new day, as printed: `A-20261118-0001`.
 */
function nextReceipt(businessDate: string, stationId: string, kioskCode: string, counter: { readonly businessDate: string; readonly last: number } | undefined) {
  const next = counter?.businessDate === businessDate ? counter.last + 1 : 1;
  const number = `${kioskCode}-${businessDate.replaceAll('-', '')}-${String(next).padStart(4, '0')}`;
  return { number: ReceiptNumber.parse(number), stationId: StationId.parse(stationId), businessDate: CalendarDate.parse(businessDate), counter: next };
}

type Draft = NonNullable<ReturnType<typeof drafts.apply>>;

function billLinesOf(priced: z.infer<typeof Priced>['lines'], draft: Draft) {
  const named = [
    ...draft.bowls.flatMap(({ base, choices, netGrams }) => [
      { itemId: MenuItemId.parse(base.itemId), name: base.name, quantity: { kind: 'weighed' as const, netGrams, senPer100g: base.senPer100g } },
      ...(base.fixedAmount > 0 ? [{ itemId: MenuItemId.parse(base.itemId), name: base.name, quantity: { kind: 'count' as const, count: 1, unitPrice: base.fixedAmount } }] : []),
      ...choices.filter((choice) => choice.price > 0).map((choice) => ({ itemId: MenuItemId.parse(base.itemId), name: ItemName.parse(choice.name), quantity: { kind: 'count' as const, count: choice.count, unitPrice: choice.price } })),
    ]),
    ...draft.lines.map((line) => ({ itemId: MenuItemId.parse(line.itemId), name: line.name, quantity: { kind: 'count' as const, count: line.count, unitPrice: line.unitPrice } })),
  ];
  return priced.map((line, index) => {
    const source = named[index] ?? notFrozen(line.lineId);
    return { ...line, ...source };
  });
}
