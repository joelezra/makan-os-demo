import { defineSeam, type SeamTraits, type Sen } from '@makan/contracts';

/**
 * The card terminal over its ECR link, on the kiosk it is cabled to (fnb-pos
 * docs/spec/payments.md section 5; docs/reference/ghl-terminal). The adapter
 * reports facts and the domain applies the rules: an approval for another
 * amount comes back `approved` with both amounts, and the decider declines and
 * voids it (T10). Its emulator is seams/card-terminal/emulator, the GHL adapter
 * seams/card-terminal/device. [risk]
 */

/** Our tender attempt id, made by the station before anything is sent. Never on the terminal's wire. */
export type AttemptId = string & { readonly __brand: 'AttemptId' };

export type CardScheme = 'visa' | 'mastercard' | 'diners' | 'amex' | 'mydebit' | 'jcb' | 'unionpay' | 'unknown';

/**
 * Which facts of a confirmed tender also sit on the acquirer's settlement
 * file. `approval code, amount and terminal invoice` is what an answer with no
 * terminal id or batch can still give (the outlet's 106-byte answer);
 * undefined leaves tenders unmatchable.
 */
type MatchingKey = 'approval code, amount and terminal invoice' | 'terminal, batch and invoice' | 'trace and batch';

/** What an adapter states about its rail, read by the product instead of branching on a vendor name (payments T6, section 5). */
export interface CardTerminalDeclaration {
  readonly railBrand: string;
  /** `test` on the acquirer's test host; a live outlet refuses a test-mode or emulator terminal (F16, T16). */
  readonly mode: 'live' | 'test' | 'emulator';
  /** The longest the terminal takes to answer by itself: its card wait, its host wait and a margin. The product never waits less (T6). */
  readonly railTimeoutMs: number;
  /** How long the terminal itself waits for a card or a wallet before it gives up (its own countdown, then CT): the kiosk's countdown, which never outlasts it. Silent past it, the terminal has read one and is asking for a PIN or waiting on the bank. */
  readonly cardWaitMs: number;
  readonly capabilities: {
    readonly idempotencyKey: boolean;
    /** True: `resolve` sends a last-transaction inquiry. False: it only reports an answer heard late on the link. */
    readonly statusQuery: boolean;
    readonly probe: 'echo' | 'link only';
    readonly void: 'by reference' | 'by reference, card present' | 'none';
    readonly refund: 'by reference' | 'card present, unreferenced' | 'none';
    readonly batchClose: 'station' | 'terminal schedule' | 'acquirer';
    readonly eWallet: boolean;
    readonly storeAndForward: false;
  };
  readonly matchingKey: MatchingKey | undefined;
}

export interface ChargeRequest {
  readonly attemptId: AttemptId;
  readonly amount: Sen;
  /** Four characters the terminal echoes back, fresh per frame: an answer binds to its attempt on command and echo tag (T11); the decider then compares the amount (T10). */
  readonly echoTag: string;
  /** Told once when the sale reaches the terminal (its frame written whole): the terminal's card wait starts then. Never told for a frame that did not reach the terminal whole. */
  readonly sent?: () => void;
}

/** What `resolve` is told of an attempt whose answer was lost: what its persisted `payment attempted` holds, so an answer read after a restart or a replug can still bind. */
export interface ResolveRequest {
  readonly attemptId: AttemptId;
  readonly echoTag: string;
  readonly amount: Sen;
}

/** A card that paid: its scheme, the terminal's card name verbatim, and exactly 4 last digits. */
export interface CardPayer {
  readonly kind: 'card';
  readonly scheme: CardScheme;
  readonly schemeName: string;
  readonly last4: string;
}

/**
 * A wallet that paid by the terminal's QR (Show QR on its sale screen): the
 * wallet's name as the terminal gives it ("TNGWALLET": it names the payer's
 * wallet, not DuitNow) and the wallet's own transaction reference, which the
 * answer carries in the card-number field. Neither is card data.
 */
export interface WalletPayer {
  readonly kind: 'wallet';
  readonly walletName: string;
  readonly walletReference: string;
}

/**
 * The facts of an approval. The first six digits, the expiry date, the full
 * card number and the cardholder's name have no field here, so nothing past the
 * seam can hold them (T17).
 */
export interface TerminalApproval {
  /** Terminal id, merchant id and batch as the answer gave them; undefined when the answer has none (the outlet's 106-byte answer). Never filled from anywhere else. */
  readonly terminalId: string | undefined;
  readonly merchantId: string | undefined;
  readonly batch: string | undefined;
  /** The terminal's own counter: the void key. Never our receipt number. */
  readonly terminalInvoice: string;
  readonly trace: string;
  /** The bank's approval code; undefined for a wallet paid by QR, whose answer leaves it blank (the outlet's X990, 18 Nov). */
  readonly approvalCode: string | undefined;
  /** Who paid: a card, or a wallet that scanned the terminal's QR (card type 11). The diner picks on the terminal, so either can answer any sale. */
  readonly payer: CardPayer | WalletPayer;
  readonly requested: Sen;
  readonly gross: Sen;
  readonly net: Sen;
  readonly responseCode: '00';
  /** sha256 of the answer frame with the whole card number field, the expiry and the check digit zeroed first (T17). The frame itself is never kept. */
  readonly frameHash: string;
}

/** What the diner put to the terminal before it ended a sale itself: a card or a wallet, by the terminal's card name only ("VISA", "DUITNOW QR"). No digits. */
export interface Presented {
  readonly kind: 'card' | 'wallet';
  readonly name: string;
}

type Decline =
  /** The host's code, verbatim: only one the adapter knows moves no money. */
  | { readonly kind: 'host'; readonly code: string }
  /**
   * The terminal ended the sale itself (its CT): no card or QR within its ~60 s
   * card wait, or it refused the card. Nothing reached the host, nothing
   * charged. `presented` says the diner tried, and with what: a card only,
   * since a wallet presented makes the sale unresolved (`wallet presented`);
   * undefined when nobody presented anything.
   */
  | { readonly kind: 'nothing presented'; readonly presented: Presented | undefined };

/** Provably never reached the card stage, so a new attempt is safe. */
export type NotSent = 'link down' | 'check digit rejected' | 'terminal busy';

/** The rail may have moved money and has not said. Never a failure: the tender process resolves it or parks it (T7). `wallet presented`: the terminal ended the sale after the diner showed a wallet, whose payment may still complete. */
export type Unresolved = 'no answer' | 'link lost after send' | 'bank timeout' | 'answer unreadable' | 'station restarted' | 'wallet presented';

export type ChargeAnswer =
  | { readonly outcome: 'approved'; readonly approval: TerminalApproval }
  | { readonly outcome: 'declined'; readonly decline: Decline }
  | { readonly outcome: 'not sent'; readonly why: NotSent }
  | { readonly outcome: 'unresolved'; readonly why: Unresolved };

export interface VoidRequest {
  readonly attemptId: AttemptId;
  /** The terminal invoice of the sale to void, from its approval. */
  readonly terminalInvoice: string;
  readonly amount: Sen;
  readonly echoTag: string;
}

export type VoidAnswer =
  /**
   * The sale the terminal voided, as its answer names it: the payer (a wallet's
   * reference is the void's own, not the sale's) and the gross. Terminal
   * invoices repeat over time, so the domain compares both with the approval
   * it meant to void.
   */
  | { readonly outcome: 'voided'; readonly terminalInvoice: string; readonly batch: string | undefined; readonly payer: CardPayer | WalletPayer | undefined; readonly gross: Sen; readonly frameHash: string }
  /** Not in the batch, already settled, or the host refused: the code verbatim. */
  | { readonly outcome: 'refused'; readonly code: string }
  | { readonly outcome: 'not sent'; readonly why: NotSent }
  /** The terminal's CT on a void: it waits on its host menu and Confirm screen for staff, and nobody finished them in time. Nothing voided. */
  | { readonly outcome: 'not finished' }
  | { readonly outcome: 'unresolved'; readonly why: Unresolved };

interface RefundRequest {
  readonly refundId: string;
  readonly amount: Sen;
  readonly echoTag: string;
}

type RefundAnswer =
  /** Carries the card's scheme and last 4, which the domain compares with the sale's (payments section 9 item 5b). */
  | { readonly outcome: 'refunded'; readonly approval: TerminalApproval }
  | { readonly outcome: 'declined'; readonly decline: Decline }
  | { readonly outcome: 'not sent'; readonly why: NotSent }
  | { readonly outcome: 'unresolved'; readonly why: Unresolved };

export type BatchCloseAnswer =
  | { readonly outcome: 'closed'; readonly terminalId: string | undefined; readonly merchantId: string | undefined; readonly batch: string | undefined }
  | { readonly outcome: 'failed'; readonly code: string }
  | { readonly outcome: 'not sent'; readonly why: NotSent }
  | { readonly outcome: 'unresolved'; readonly why: Unresolved };

type ProbeAnswer = { readonly reachable: true } | { readonly reachable: false; readonly why: 'no device' | 'port will not open' | 'no answer to echo' | 'write stuck' };

export interface CardTerminalAdapter {
  readonly declared: CardTerminalDeclaration;
  /** One request to the terminal for the whole amount, written once: nothing at any layer sends it again (T2, T11). */
  charge(request: ChargeRequest): Promise<ChargeAnswer>;
  /** What became of an attempt whose answer was lost. Without a status query it reports only an answer heard late on the link, bound by command and echo tag, else it stays unresolved (T6). Never writes the sale again. */
  resolve(request: ResolveRequest): Promise<ChargeAnswer>;
  /** Written once, like a sale; a lost answer is unresolved (payments section 9 item 5a). */
  void(request: VoidRequest): Promise<VoidAnswer>;
  /** What became of a void whose answer was lost: only an answer the terminal sent for it after the station stopped waiting, bound like the void's own; else unresolved. Never writes the void again (G58). */
  hearVoid(request: VoidRequest): Promise<VoidAnswer>;
  refund(request: RefundRequest): Promise<RefundAnswer>;
  /** The terminal closing its own batch. Not the acquirer's settlement file. */
  closeBatch(): Promise<BatchCloseAnswer>;
  probe(): Promise<ProbeAnswer>;
}

/**
 * The scenarios this slice scripts, by the names of payments.md section 5
 * ("Emulator scenarios"); the rest of that table arrives with the tender
 * feature that drills them.
 *
 *  approve                    approved, gross = net = requested
 *  decline                    declined, host code 05
 *  card-not-presented         declined after the terminal's card wait (CT)
 *  terminal-offline           unresolved, bank timeout (BT)
 *  check-digit-rejected       not sent, the terminal refused the frame (CD)
 *  timeout                    unresolved, no answer, at the rail timeout; resolve stays unresolved
 *  late-answer                unresolved, no answer; resolve then returns the approval
 *  cable-unplugged-before     not sent, link down; probe unreachable
 *  wallet-approve             approved, gross = net = requested, paid by a wallet
 *                             (TNGWALLET, reference EPA + 9 digits), no approval code
 *  amount-differs             approved, gross = net = 15 sen below requested, by card
 *  late-answer-after-abandon  unresolved, no answer, and resolve stays unresolved
 *                             until `feed late` releases the approval the terminal
 *                             held; the next resolve returns it
 *  late-decline               as late-answer-after-abandon, the held answer a host decline 05
 *  late-amount-differs        as late-answer-after-abandon, the held answer an approval
 *                             15 sen below requested (T10)
 *  wallet-shown               unresolved, wallet presented: the terminal gave up (CT)
 *                             after a QR was shown, and the wallet may still pay (G55)
 *  late-no-card               as late-answer-after-abandon, the held answer nothing
 *                             presented: a CT heard after the station stopped waiting
 */
export const CARD_TERMINAL_SCENARIOS = [
  'approve',
  'decline',
  'card-not-presented',
  'terminal-offline',
  'check-digit-rejected',
  'timeout',
  'late-answer',
  'cable-unplugged-before',
  'wallet-approve',
  'amount-differs',
  'late-answer-after-abandon',
  'late-decline',
  'late-amount-differs',
  'wallet-shown',
  'late-no-card',
] as const;
export const cardTerminal = defineSeam<CardTerminalAdapter>()('card terminal', CARD_TERMINAL_SCENARIOS);
export const cardTerminalTraits = { pays: true, runsOn: 'device' } as const satisfies SeamTraits;
