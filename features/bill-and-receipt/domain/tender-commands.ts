import { z } from 'zod';
import { CalendarDate, EffectRefusal, Instant, OUTLET_ID_GATE, OutletId, ReceiptNumber, RecordId, StaffId, StationId, TokenNumber, defineCommand } from '@makan/contracts';
import { SenAmount } from '../../menu-catalogue/domain/index.ts';
import { MOST_BOWLS } from './bill.values.ts';
import { DECLINE_REASONS, DINING_OPTIONS, FAILED_PAYMENT_LIMITS, NOT_SENT_WHYS, PAID_BY, PARK_WHYS, RAILS, SEEN_ON, VOID_WHYS } from './tender.values.ts';

/**
 * The tender's commands (fnb-pos docs/spec/payments.md section 4): a diner
 * pays the draft by card or QR at the kiosk. All are decided at the station
 * that holds the draft; nobody types an answer, an amount or an outcome
 * (T1, 11.46). A manager records only what the terminal itself shows for a
 * payment the kiosk could not finish (`record terminal check`, T7a), and the
 * kiosk applies it (`apply terminal check`).
 */

/** The four characters sent in the terminal's cashier field and echoed back: an answer binds to its attempt only on it (T11). */
export const EchoTag = z.string().regex(/^[0-9A-Z]{4}$/).brand<'EchoTag'>();

/** What the terminal names itself by: its id, merchant id, batch, invoice and trace numbers, as the answer gave them. Digits and capitals only. */
export const TerminalRef = z.string().regex(/^[0-9A-Z]{1,20}$/).brand<'TerminalRef'>();

/** The bank's approval code, verbatim and trimmed (ANS8, p.12): 1 to 8 printable characters, letters, digits, spaces and symbols. Too short to carry a card number. */
export const ApprovalCode = z.string().regex(/^[\x21-\x7e](?:[\x20-\x7e]{0,6}[\x21-\x7e])?$/).brand<'ApprovalCode'>();

/** The rail's response code verbatim: GHL `00` to `99`, or two capitals (`CT`, `CD`, `BT`). */
export const ResponseCode = z.string().regex(/^[0-9A-Z]{2,4}$/).brand<'ResponseCode'>();

/** The card's last four digits: exactly 4. The first six, the expiry and the full number have no field anywhere (T17, 11.47). */
const Last4 = z.string().regex(/^[0-9]{4}$/).brand<'Last4'>();

/**
 * A name as the terminal gives it, trimmed (AN15): a letter or digit first,
 * then letters, digits, spaces and a little punctuation ("MASTER-DEBIT"). No
 * run of five digits and fewer than six digits in all, so neither a card
 * number nor its first six can ride it, split by separators or not (T17).
 */
const TERMINAL_NAME = /^(?!.*\d{5})(?!(?:\D*\d){6})[A-Za-z0-9][A-Za-z0-9 &'()+,./-]{0,19}$/;

/** The terminal's card name, verbatim and trimmed ("VISA", "DUITNOW QR"). */
export const SchemeName = z.string().regex(TERMINAL_NAME).brand<'SchemeName'>();

/** The card scheme as the adapter maps the terminal's card type (Appendix B). A wallet (card type 11) is a payer of its own, never a scheme. */
const CARD_SCHEMES = ['visa', 'mastercard', 'diners', 'amex', 'mydebit', 'jcb', 'unionpay', 'unknown'] as const;

/** The wallet that paid by the terminal's QR, as the terminal names it ("TNGWALLET", "GrabPay"; AN15): the same characters as a card name. */
export const WalletName = z.string().regex(TERMINAL_NAME).brand<'WalletName'>();

/** What the station records for a terminal name or wallet reference it cannot keep as given (G48). A void never matches a wallet by it. */
export const UNNAMED = 'UNKNOWN';

/** The wallet's own transaction reference ("EPA000980020"), carried in the answer's card-number field. Not card data: kept in full, it is what the wallet's statement shows. */
export const WalletReference = z.string().regex(/^[0-9A-Z]{1,20}$/).brand<'WalletReference'>();

/**
 * Who paid: a card (scheme, card name and last 4 only, T17), or a wallet
 * that scanned the terminal's QR. The diner picks on the terminal, so
 * either can answer a sale whichever tile they tapped at the kiosk.
 */
export const Payer = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('card'), scheme: z.enum(CARD_SCHEMES), schemeName: SchemeName, last4: Last4 }).strict(),
  z.object({ kind: z.literal('wallet'), walletName: WalletName, walletReference: WalletReference }).strict(),
]);

/** sha256 of the answer frame with the whole card number field, the expiry and the check digit zeroed first (T17), lowercase hex. */
export const FrameHash = z.string().regex(/^[0-9a-f]{64}$/).brand<'FrameHash'>();

/**
 * What the diner put to the terminal before it ended a sale itself (its CT): a
 * card or a wallet, by the terminal's card name only. Says the diner tried, so
 * a wallet payment that completed after the terminal gave up can be matched on
 * the acquirer's file.
 */
export const Presented = z.object({ kind: z.enum(['card', 'wallet']), name: SchemeName }).strict();

/**
 * The facts of a terminal approval, as the card terminal port's
 * `TerminalApproval` holds them (seams/card-terminal/port). Terminal id,
 * merchant id and batch are null when the answer carries none: the
 * outlet's X990 answers in 106 bytes, with none of the three.
 */
export const TerminalApprovalFacts = z.object({
  terminalId: TerminalRef.nullable(),
  merchantId: TerminalRef.nullable(),
  batch: TerminalRef.nullable(),
  terminalInvoice: TerminalRef,
  trace: TerminalRef,
  /** Null for a wallet: its answer leaves the approval code blank, and error 00 alone means paid. */
  approvalCode: ApprovalCode.nullable(),
  payer: Payer,
  requested: SenAmount,
  gross: SenAmount,
  net: SenAmount,
  responseCode: z.literal('00'),
  frameHash: FrameHash,
}).strict();

/** Why the terminal left a request unanswered: the attempt parks (T7). */
const Unanswered = z.enum(PARK_WHYS);

/**
 * A rail's answer to one attempt, as the station runtime heard it from the
 * card terminal adapter (`ChargeAnswer`), for card and QR alike (QR is the
 * terminal's Show QR). The adapter reports facts; the decider applies the rules (T10: an approval
 * for another amount is declined and voided here, not in the adapter).
 */
const RailAnswer = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('approved'), approval: TerminalApprovalFacts }),
  z.object({ outcome: z.literal('declined'), decline: z.discriminatedUnion('kind', [z.object({ kind: z.literal('host'), code: ResponseCode }), z.object({ kind: z.literal('nothing presented'), presented: Presented.nullable() })]) }),
  z.object({ outcome: z.literal('not sent'), why: z.enum(NOT_SENT_WHYS) }),
  z.object({ outcome: z.literal('unresolved'), why: Unanswered }),
]);

export { CalendarDate, ReceiptNumber };

/** The receipt number and the parts it is built from (outlet: the bill's own, on its envelope). */
export const Receipt = z.object({ number: ReceiptNumber, stationId: StationId, businessDate: CalendarDate, counter: z.number().int().min(1).max(999_999) });

/** The adapter that takes the attempt, as it declared itself (T16: a live outlet takes only a live one). */
export const Adapter = z.object({ brand: z.enum(['ghl-ecr-1.0.17', 'emulator']), mode: z.enum(['live', 'test', 'emulator']) });

/** What the station's card terminal declares (its port's `declared`): the longest it takes to answer, and which adapter it is. */
const TerminalDeclared = z.object({ railTimeoutMs: z.number().int().min(1_000).max(600_000), adapter: Adapter });

/** What the diner takes away with the order, frozen on the attempt (T3): the buzzer, one clip per bowl in the order the bowls were added (none on an order with no bowl, where the outlet allows one), and how the diner eats. The draft does not record them itself; starting the attempt or confirming a zero bill refuses clips that are not one distinct clip per bowl. */
export const Service = z.object({ buzzer: TokenNumber, clips: z.array(TokenNumber).max(MOST_BOWLS), dining: z.enum(DINING_OPTIONS) });

const station = { authority: 'station' } as const;
/** A tender already under way finishes on a closed day (section 8): only a new attempt is refused. */
const runsWhenClosed = { authority: 'station', whenClosed: 'runs' } as const;

export const StartTenderAttempt = {
  ...defineCommand({
    kind: 'start tender attempt',
    intent: 'The diner tapped Card or QR: price the locked draft once, freeze it, and record the attempt before anything is sent to the rail (write-ahead).',
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, rail: z.enum(RAILS), service: Service, terminal: TerminalDeclared }),
  }),
  ...station,
  /** The station fills what its card terminal declares: nobody types a timeout or an adapter. */
  fromDevice: { terminal: 'card terminal.declared' },
};

export const RecordRailAnswer = {
  ...defineCommand({
    kind: 'record rail answer',
    intent: "Record what the rail answered the attempt: confirmed (and the bill issued), declined, not sent, or parked; heard after the attempt was abandoned, it is recorded and never makes a bill.",
    actorKinds: ['system'],
    schema: z.object({ attemptId: RecordId, answer: RailAnswer }),
  }),
  /** The kiosk's own tender runtime only: its card charge settles with the rail's answer in the body; nobody types one, not even through the kiosk's screens (T1, 11.46). */
  ...runsWhenClosed,
};

export const ResolveAttempt = {
  ...defineCommand({
    kind: 'resolve attempt',
    intent: 'Record what the rail said when asked again about an attempt with no answer: at the rail timeout once, then on the park backoff. A staff retry from the PIN menu asks the station to resolve; it never carries an answer.',
    actorKinds: ['system'],
    schema: z.object({ attemptId: RecordId, answer: RailAnswer }),
  }),
  ...runsWhenClosed,
};

export const AbandonAttempt = {
  ...defineCommand({
    kind: 'abandon attempt',
    intent: 'The park window ended with the rail still silent: the system closes the attempt and ends its draft, releasing the buzzer and the holds. Never a person.',
    actorKinds: ['system'],
    schema: z.object({ attemptId: RecordId }),
  }),
  ...runsWhenClosed,
};

export const SendVoid = {
  ...defineCommand({
    kind: 'send void',
    intent: "Before a void reaches the terminal (write-ahead): an approval the station will not keep (another amount, a second charge, a late approval after abandon) is sent to be voided by its invoice, and staff are alerted to finish it at the terminal (its host menu, then OK).",
    actorKinds: ['system'],
    schema: z.object({ attemptId: RecordId, why: z.enum(VOID_WHYS) }),
  }),
  ...runsWhenClosed,
};

export const RecordVoidAnswer = {
  ...defineCommand({
    kind: 'record void answer',
    intent: "Record what the terminal answered a void: voided, or not (refused, never sent, not finished by staff at the terminal, or no answer); a void not done stays owed and the alert stays up.",
    actorKinds: ['system'],
    schema: z.object({
      attemptId: RecordId,
      answer: z.discriminatedUnion('outcome', [
        /** The sale the terminal voided, as its answer names it: the payer (null when it names none) and the gross, compared with the approval meant (invoices repeat over time). */
        z.object({ outcome: z.literal('voided'), terminalInvoice: TerminalRef, batch: TerminalRef.nullable(), payer: Payer.nullable(), gross: SenAmount, frameHash: FrameHash }),
        z.object({ outcome: z.literal('refused'), code: ResponseCode }),
        z.object({ outcome: z.literal('not sent'), why: z.enum(NOT_SENT_WHYS) }),
        /** The terminal's CT on a void: staff did not pick the host and confirm in time, so nothing was voided. */
        z.object({ outcome: z.literal('not finished') }),
        z.object({ outcome: z.literal('unresolved'), why: Unanswered }),
      ]),
    }),
  }),
  ...runsWhenClosed,
};

export const RecordRefusedAnswer = {
  ...defineCommand({
    kind: 'record refused answer',
    intent: "Record that the kiosk could not record what the terminal answered an attempt (the command that records it was refused): the attempt still owes a bill or a void, stays on the follow-up list, and the manager is alerted.",
    actorKinds: ['system'],
    schema: z.object({ attemptId: RecordId, refused: EffectRefusal }),
  }),
  /** Issued only by the station effects runtime, for the card charge, the void and a late answer alike: nobody types one. */
  ...runsWhenClosed,
};

export const ConfirmZeroBill = {
  ...defineCommand({
    kind: 'confirm zero bill',
    intent: 'A bill whose total is RM 0.00 after its discount is issued with no payment step: the diner taps Confirm order (fnb-pos #70 Q9).',
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, service: Service }),
  }),
  ...station,
};

export const SetTaxRegistration = defineCommand({
  kind: 'set tax registration',
  intent: "Set whether an outlet is registered for SST: the kiosk prices every bill under it, and a live outlet takes no payment until it is set. Only not registered is declared (Kampong Mala, Joel 19 Nov: under the RM1 million threshold).",
  actorKinds: ['staff'],
  schema: z.object({ outletId: OutletId, registered: z.literal(false) }),
});

/** How many failed payments an outlet's orders take: the last of them ends the order (T4). */
export const FailedPaymentLimit = z.number().int().min(FAILED_PAYMENT_LIMITS.least).max(FAILED_PAYMENT_LIMITS.most);

export const SetFailedPaymentLimit = defineCommand({
  kind: 'set failed payment limit',
  intent: "Set how many failed payments (a decline, or nothing presented at the terminal) an outlet's orders take, 1 to 10: the last of them ends the order with no bill and alerts the manager. An outlet that never set one takes 3.",
  actorKinds: ['staff'],
  // The owner, or the outlet's own manager (staff-roles.md): another outlet's is refused outside your outlets.
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, limit: FailedPaymentLimit }),
});

/**
 * What a manager's terminal check found on the card terminal for a payment
 * the kiosk could not finish, and where they read it (T7a, T9a; Joel
 * 2026-12-03): the evidence a terminal check carries, never an amount.
 * Approved names the terminal's invoice and its approval code (a wallet's sale
 * has none); a void done by hand names the invoice of the sale it voided.
 */
export const CheckFinding = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('approved'), paidBy: z.enum(PAID_BY), terminalInvoice: TerminalRef, approvalCode: ApprovalCode.nullable(), seenOn: z.enum(SEEN_ON) }).strict(),
  z.object({ outcome: z.literal('not charged'), seenOn: z.enum(SEEN_ON) }).strict(),
  z.object({ outcome: z.literal('voided by hand'), terminalInvoice: TerminalRef, seenOn: z.enum(SEEN_ON) }).strict(),
]);

export const RecordTerminalCheck = defineCommand({
  kind: 'record terminal check',
  intent: "A manager records what the card terminal shows (its receipt, transaction history or batch report) for a kiosk's card or QR payment that is unresolved, abandoned or owes a void: approved, with the terminal's invoice and approval code; not charged; or voided by hand at the terminal. Never an amount. The terminal check goes down to the kiosk that holds the payment, which applies it.",
  actorKinds: ['staff'],
  // The owner, or the outlet's own manager (staff-roles.md): another outlet's is refused outside your outlets.
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, stationId: StationId, attemptId: RecordId, finding: CheckFinding }),
});

export const ApplyTerminalCheck = {
  ...defineCommand({
    kind: 'apply terminal check',
    intent: "The kiosk applies a manager's terminal check of a payment it holds, the first time it sees it: a parked sale approved issues its bill for the amount asked, not charged releases its draft; an abandoned one is resolved, or owed to the diner when charged; a void done by hand ends the void owed. A terminal check of a payment it does not fit is recorded as not applied, with why. The kiosk's tender runtime issues it with the terminal check's id, so a second sighting is a replay.",
    actorKinds: ['system'],
    schema: z.object({ checkId: RecordId, attemptId: RecordId, manager: StaffId, checkedAt: Instant, finding: CheckFinding }),
  }),
  /** The kiosk's own tender runtime only, from the manager's terminal check the cloud sent down: nobody types one at the kiosk, not even through its screens (T1). */
  ...runsWhenClosed,
};

export const tenderCommands = [SetTaxRegistration, SetFailedPaymentLimit, StartTenderAttempt, RecordRailAnswer, ResolveAttempt, AbandonAttempt, SendVoid, RecordVoidAnswer, RecordRefusedAnswer, ConfirmZeroBill, RecordTerminalCheck, ApplyTerminalCheck] as const;

/** Why a decline: the reasons the decider records (T10's among them). */
export const DeclineReason = z.enum(DECLINE_REASONS);
