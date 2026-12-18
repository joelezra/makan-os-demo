import { z } from 'zod';
import { BillId, defineEvent, EffectRefusal, Instant, type KindTraits, OUTLET_KIND, RecordId, SALE_KIND, MenuItemId, StaffId, StationId } from '@makan/contracts';
import { ItemName, SenAmount } from '../../menu-catalogue/domain/index.ts';
import { CrmRefusal, DiscountNamed, DiscountSource, GiveBackAnswer, Grams, LineCount } from './commands.ts';
import { Adapter, CheckFinding, DeclineReason, EchoTag, FailedPaymentLimit, FrameHash, Payer, Presented, Receipt, ReceiptNumber, ResponseCode, Service, TerminalApprovalFacts, TerminalRef } from './tender-commands.ts';
import { CHECK_NOT_APPLIED, CLOSURES, DEFAULT_FAILED_PAYMENT_LIMIT, HEARD, NOT_SENT_WHYS, PARK_WHYS, RAILS, STUCK, VOID_NOT_DONE, VOID_WHYS } from './tender.values.ts';

const TENDER_KIND = { scope: 'outlet', stationRaised: true, salePath: false, money: true } as const satisfies KindTraits;

/** What a rail was asked for: `collected` the bill's rounded total, cashback spent first, `due` the exact rest (T12). */
const PricedLine = z.object({ lineId: RecordId, menuAmount: SenAmount, discountedValue: SenAmount, taxRateBp: z.number().int().min(0).max(10_000), tax: SenAmount });
const BillTotals = z.object({ menuAmount: SenAmount, discounts: SenAmount, netSales: SenAmount, tax: SenAmount, totalSales: SenAmount, rounding: z.number().int().min(-2).max(2), collected: SenAmount });

/** The bill as the money engine priced the held draft once: the bill it makes copies every figure (T3). */
export const Priced = z.object({ totals: BillTotals, cashback: SenAmount, due: SenAmount, lines: z.array(PricedLine).max(60) });


const PaymentAttemptedV1 = z.object({
  attemptId: RecordId,
  draftId: RecordId,
  rail: z.enum(RAILS),
  bill: Priced,
  service: Service,
  /** The four characters sent in the cashier field, card or QR alike: the answer must echo them (T11). */
  echoTag: EchoTag,
  railTimeoutMs: z.number().int().min(1_000).max(600_000),
  adapter: Adapter,
  /** 1 for the draft's first attempt. */
  attemptOnDraft: z.number().int().min(1).max(99),
});

export const PaymentAttempted = defineEvent({
  kind: 'payment attempted',
  version: 2,
  intent: "A diner started paying the draft on one rail for the whole due amount; written before anything reaches the rail, with the bill as priced at that moment and the outlet's failed payment limit in force.",
  payload: PaymentAttemptedV1.extend({
    /** The outlet's failed payment limit when the attempt started (T4): this attempt's failure ends the order when it is the draft's this many. */
    failedPaymentLimit: FailedPaymentLimit,
  }),
  traits: TENDER_KIND,
  upcast: { 1: (older) => ({ ...PaymentAttemptedV1.parse(older), failedPaymentLimit: DEFAULT_FAILED_PAYMENT_LIMIT }) },
});

export const PaymentConfirmed = defineEvent({
  kind: 'payment confirmed',
  version: 1,
  intent: 'The rail approved the attempt for exactly what was asked; written in the same append as the bill it makes.',
  payload: z.object({
    attemptId: RecordId,
    draftId: RecordId,
    rail: z.enum(RAILS),
    amount: z.object({ requested: SenAmount, captured: SenAmount }),
    /** The terminal's approval: who paid (a card by type and last 4 only, or a wallet by name and reference), its invoice and references. */
    approval: TerminalApprovalFacts,
    heard: z.enum(HEARD),
  }),
  traits: TENDER_KIND,
});

const PaymentDeclinedV1 = z.object({
  attemptId: RecordId,
  draftId: RecordId,
  reason: DeclineReason,
  responseCode: ResponseCode.nullable(),
  /** T10 only: the approval being voided. */
  approval: TerminalApprovalFacts.nullable(),
  /** Nothing presented only: what the diner put to the terminal before it gave up, by card name; null when nobody presented anything. */
  presented: Presented.nullable(),
  whileParked: z.boolean(),
});

export const PaymentDeclined = defineEvent({
  kind: 'payment declined',
  version: 2,
  intent: 'The rail said no, the terminal ended the sale with nothing presented, or it approved another amount than asked (then voided): the draft stays open unless it was parked, or this was its last failed payment (`endsOrder`).',
  payload: PaymentDeclinedV1.extend({
    /** The draft's last failed payment (T4): the same append ends the draft, and the manager is alerted. */
    endsOrder: z.boolean(),
    /** The draft's failed payments with this answer (T4): what an order it ended took, which can pass the limit when a manager lowered it mid-order. */
    failedPayments: z.number().int().min(0),
  }),
  traits: TENDER_KIND,
  upcast: { 1: (older) => ({ ...PaymentDeclinedV1.parse(older), endsOrder: false, failedPayments: 0 }) },
});

export const PaymentNotSent = defineEvent({
  kind: 'payment not sent',
  version: 1,
  intent: 'The sale provably never reached the card or QR stage on the terminal: nothing was charged and the draft stays open.',
  payload: z.object({ attemptId: RecordId, draftId: RecordId, why: z.enum(NOT_SENT_WHYS) }),
  traits: TENDER_KIND,
});

export const TenderAttemptParked = defineEvent({
  kind: 'tender attempt parked',
  version: 1,
  intent: 'The rail gave no answer by its timeout and one resolve heard none: the attempt keeps its draft, buzzer and holds while the kiosk serves the next diner.',
  payload: z.object({ attemptId: RecordId, draftId: RecordId, why: z.enum(PARK_WHYS), windowEndsAt: Instant }),
  traits: TENDER_KIND,
});

export const TenderAttemptAbandoned = defineEvent({
  kind: 'tender attempt abandoned',
  version: 1,
  intent: 'The park window ended with the rail still silent: closed by the system, never a person; neither a decline nor a payment.',
  payload: z.object({ attemptId: RecordId, draftId: RecordId, parkedAt: Instant, resolveTries: z.number().int().min(0), closure: z.enum(CLOSURES) }),
  traits: TENDER_KIND,
});

export const TenderAttemptVoidSent = defineEvent({
  kind: 'tender attempt void sent',
  version: 1,
  intent: "A void of an approval the station will not keep went to the terminal, written before it is sent: staff are alerted to finish it there (the terminal's host menu, then OK), naming the kiosk, the amount, the terminal invoice and the buzzer.",
  payload: z.object({ attemptId: RecordId, draftId: RecordId, why: z.enum(VOID_WHYS), terminalInvoice: TerminalRef, amount: SenAmount, echoTag: EchoTag }),
  traits: TENDER_KIND,
});

export const TenderAttemptVoided = defineEvent({
  kind: 'tender attempt voided',
  version: 1,
  intent: 'The terminal confirmed the void of an approval the station would not keep.',
  /** `payer` and `gross` are what the terminal says it voided, kept as heard: the approval meant is on the attempt. */
  payload: z.object({ attemptId: RecordId, draftId: RecordId, why: z.enum(VOID_WHYS), terminalInvoice: TerminalRef, batch: TerminalRef.nullable(), payer: Payer.nullable(), gross: SenAmount, frameHash: FrameHash }),
  traits: TENDER_KIND,
});

export const TenderAttemptVoidNotConfirmed = defineEvent({
  kind: 'tender attempt void not confirmed',
  version: 1,
  intent: 'A void the station owed was refused, never sent, not finished by staff at the terminal, or not answered: still owed, never sent again by itself, and the manager is alerted.',
  payload: z.object({ attemptId: RecordId, draftId: RecordId, why: z.enum(VOID_WHYS), answer: z.enum(VOID_NOT_DONE), responseCode: ResponseCode.nullable() }),
  traits: TENDER_KIND,
});

export const LateRailAnswerRecorded = defineEvent({
  kind: 'late rail answer recorded',
  version: 1,
  intent: 'A card or wallet answer heard after the attempt was abandoned: recorded so a late approval is voided by its invoice; never a payment, never a bill.',
  payload: z.object({ attemptId: RecordId, draftId: RecordId, answer: z.enum(['approved', 'declined']), approval: TerminalApprovalFacts.nullable(), responseCode: ResponseCode.nullable(), abandonedAt: Instant }),
  traits: TENDER_KIND,
});

export const RailAnswerRefused = defineEvent({
  kind: 'rail answer refused',
  version: 1,
  intent: 'The kiosk could not record what the terminal answered an attempt (a charge, a void or a late answer): the command that records it was refused. The money may have moved; the attempt still owes a bill or a void and the manager is alerted.',
  /** `refused`: which station effect, the event it was settling, the command and the refusal. */
  payload: z.object({ attemptId: RecordId, draftId: RecordId, refused: EffectRefusal }),
  traits: TENDER_KIND,
});

export const TerminalCheckRecorded = defineEvent({
  kind: 'terminal check recorded',
  version: 1,
  intent: "A manager recorded what the card terminal shows for a kiosk's payment (a terminal check); the manager is the actor. Sent down to the outlet's kiosks: the one that holds the payment applies it.",
  payload: z.object({ checkId: RecordId, stationId: StationId, attemptId: RecordId, finding: CheckFinding }),
  traits: OUTLET_KIND,
});

export const TerminalCheckApplied = defineEvent({
  kind: 'terminal check applied',
  version: 1,
  intent: "The kiosk applied a manager's terminal check of a payment it holds: who recorded it and when, where the payment stood (the alert it cleared), what the manager found and where they read it, and what settlement matching needs (the attempt's amount, time and echo tag). A parked sale found approved issues its bill in the same append.",
  /** `amount`: what the attempt asked, or for a void done by hand the amount the terminal approved; never typed. `attemptedAt`: when the attempt started, what a settlement row is matched by with the invoice. */
  payload: z.object({ attemptId: RecordId, draftId: RecordId, checkId: RecordId, manager: StaffId, checkedAt: Instant, was: z.enum(STUCK), finding: CheckFinding, amount: SenAmount, attemptedAt: Instant, echoTag: EchoTag }),
  traits: TENDER_KIND,
});

export const TerminalCheckNotApplied = defineEvent({
  kind: 'terminal check not applied',
  version: 1,
  intent: "The kiosk did not apply a manager's terminal check, and says why: it never started that attempt, the payment is not stuck (paid, declined, in flight, or resolved already), its void is still at the terminal, or the void named another sale's invoice.",
  payload: z.object({ checkId: RecordId, attemptId: RecordId, manager: StaffId, why: z.enum(CHECK_NOT_APPLIED) }),
  traits: TENDER_KIND,
});

/** A priced line of the bill, as the money engine gave it at the attempt (T3). */
const BillLine = PricedLine.extend({
  itemId: MenuItemId,
  name: ItemName,
  quantity: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('weighed'), netGrams: Grams, senPer100g: SenAmount }),
    z.object({ kind: z.literal('count'), count: LineCount, unitPrice: SenAmount }),
  ]),
});

/** A discount on the bill and where it came from (commands.ts DiscountSource). */
const BillDiscountSource = DiscountSource;

const BillDiscount = z.object({ discountId: RecordId, source: BillDiscountSource, amount: SenAmount });

/**
 * When each step of the order happened, station clock: one read of the bill
 * gives every duration. Times only: an event's id is given when it is stored,
 * after the decision, so a bill names its payment by the attempt.
 */

/**
 * The bill, on the sale path (spec rule 8): besides the money-rules version it
 * was priced under, its envelope's `snapshot` holds the tax identity of the
 * legal entity its outlet traded under on its business day, as it stood that
 * day, which its receipt prints from.
 */
export const BillIssued = defineEvent({
  kind: 'bill issued',
  version: 1,
  intent: "The draft became a bill: a rail confirmed it (same append as `payment confirmed`) or its total was RM 0.00. It allocates the receipt number and holds every figure as priced, the buzzer, the clips and how the diner eats; its envelope holds the name, SSM number, TIN and SST number of the legal entity its outlet traded under on its business day, as they stood that day.",
  payload: z.object({
    billId: BillId,
    draftId: RecordId,
    /** The receipt number, allocated here from the station's counter on the bill's business day and never changed: what every reader keys the bill by. */
    receipt: Receipt,
    service: Service,
    lines: z.array(BillLine).max(60),
    discounts: z.array(BillDiscount).max(1),
    totals: BillTotals,
    /** cashback + rail = collected (T12). Both null on a zero bill. */
    tenders: z.object({
      cashback: z.object({ amount: SenAmount, holdId: RecordId }).nullable(),
      rail: z.object({ attemptId: RecordId, paidBy: z.enum(['card', 'wallet']), amount: SenAmount }).nullable(),
    }),
    steps: z.object({ startedAt: Instant, paymentStartedAt: Instant.nullable(), paymentConfirmedAt: Instant.nullable() }),
  }),
  traits: SALE_KIND,
});

export const VoucherRedeemRefused = defineEvent({
  kind: 'voucher redeem refused',
  version: 1,
  intent: "CRM refused to redeem the discount an issued bill used: the bill stands; the nightly voucher check and the manager see it (kiosk-vouchers.md section 4).",
  payload: z.object({ draftId: RecordId, receiptNumber: ReceiptNumber, source: BillDiscountSource, discountSen: SenAmount, refusal: CrmRefusal }),
  traits: TENDER_KIND,
});

export const VoucherRedeemConfirmed = defineEvent({
  kind: 'voucher redeem confirmed',
  version: 1,
  intent: "CRM confirmed it used up the voucher or card an issued bill took its discount from, naming the receipt and what the discount took off: it can never be used again (kiosk-vouchers.md section 1 step 9). The kiosk's record of CRM's answer; redemptions are counted from CRM's own events.",
  payload: z.object({ draftId: RecordId, receiptNumber: ReceiptNumber, source: BillDiscountSource, discountSen: SenAmount }),
  traits: TENDER_KIND,
});

export const VoucherGivenBack = defineEvent({
  kind: 'voucher given back',
  version: 1,
  intent: "The kiosk gave CRM back the voucher or card a draft held, when the draft ended unpaid or the discount came off it, and what CRM answered: accepted, it is usable again at any kiosk; with no answer, its hold lapses after the group's hold window (kiosk-vouchers.md section 5).",
  payload: z.object({ draftId: RecordId, discount: DiscountNamed, answer: GiveBackAnswer }),
  traits: TENDER_KIND,
});

export const TaxRegistrationSet = defineEvent({
  kind: 'tax registration set',
  version: 1,
  intent: "An outlet's SST registration from now on, and what it replaced (null the first time); the outlet is the event's own (outlet-scoped).",
  payload: z.object({ registered: z.literal(false), was: z.literal(false).nullable() }),
  traits: OUTLET_KIND,
});

export const FailedPaymentLimitSet = defineEvent({
  kind: 'failed payment limit set',
  version: 1,
  intent: "How many failed payments an outlet's orders take from now on, and the limit it replaced; the outlet is the event's own (outlet-scoped).",
  payload: z.object({ limit: FailedPaymentLimit, was: FailedPaymentLimit }),
  traits: OUTLET_KIND,
});

/**
 * The tender's events (fnb-pos docs/spec/payments.md section 4) and the bill
 * they make, raised by the kiosk about its outlet: each that carries money
 * holds the money-rules version it was priced under. No first six digits,
 * expiry, full card number or cardholder name has a field in any of them
 * (T17, 11.47).
 */
export const tenderEvents = [TaxRegistrationSet, FailedPaymentLimitSet, PaymentAttempted, PaymentConfirmed, PaymentDeclined, PaymentNotSent, TenderAttemptParked, TenderAttemptAbandoned, TenderAttemptVoidSent, TenderAttemptVoided, TenderAttemptVoidNotConfirmed, LateRailAnswerRecorded, RailAnswerRefused, TerminalCheckRecorded, TerminalCheckApplied, TerminalCheckNotApplied, BillIssued, VoucherRedeemRefused, VoucherRedeemConfirmed, VoucherGivenBack] as const;
