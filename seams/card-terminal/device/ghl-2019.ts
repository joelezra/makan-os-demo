import { sen, type Sen } from '@makan/contracts';
import type { BatchCloseAnswer, CardPayer, CardScheme, ChargeAnswer, Presented, VoidAnswer, WalletPayer } from '../port/index.ts';

/**
 * The GHL ECR v1.0.17 frames (fnb-pos docs/reference/ghl-terminal/protocol.md)
 * as the outlet's X990 speaks them over USB on protocol 4 (15 and 18 Nov,
 * makan-os-chief items/kiosk-payments/test-log.md). Pure: no I/O, no clock.
 *
 *   request, 35 bytes:  STX <command N3> <amount N12, sen> <invoice N6> <cashier ANS4> <check 8> ETX
 *   answer, 106 bytes:  STX <command N3> <code AN2> <card N22: length N2 + number, zero-padded>
 *                       <expiry N4> <card type N2> <approval ANS8> <gross N12> <net N12>
 *                       <trace N6> <invoice N6> <cashier ANS4> <card name AN15> <check 8> ETX
 *
 * The answer ends after the card name: this unit sends no terminal id,
 * merchant id or batch. The document's 135-byte answer, with them, is read
 * too, when the byte where a 106-byte answer would close is not ETX. The check is raw
 * binary: the XOR of the payload's 8-byte blocks after padding it with 1 to 8
 * bytes of 0xFF, a whole block when its length is already a multiple of 8 (the
 * 96-byte answer; protocol.md section 6 leaves that case out). The answer is
 * framed by its length from STX: the check of a request can hold 0x00, and
 * nothing in the document promises a check byte is never 0x02 or 0x03.
 *
 * Card data (T17): the card number field yields only its last 4 digits, or for
 * a wallet (card type 11) its reference, which is not card data. The first six,
 * the masked middle and the expiry are dropped here; `scrubbed` is the frame
 * with the whole card number field, the expiry and the check zeroed, for the
 * adapter to hash. A card answer whose middle digits are not masked is refused
 * whole: masking is a terminal setting we do not control.
 *
 * Meaning: only the codes known to move no money decline. GHL has not sent its
 * host code list (question 14), and ISO 8583 has approvals among 01 to 99 (08,
 * 10, 11, 16), so any other code, or a code that is not 00 on an answer
 * carrying an approval code, stays unresolved: a decline lets the diner pay
 * again, so a wrong one charges twice.
 */

export type GhlCommand = 'sale' | 'void' | 'settlement';

export interface GhlRequest {
  readonly command: GhlCommand;
  readonly amount: Sen;
  /** The terminal invoice of the sale to void; 000000 otherwise. */
  readonly invoice: string;
  /** Four printable characters the terminal echoes back: our echo tag. */
  readonly cashier: string;
}

export interface GhlAnswer {
  readonly command: GhlCommand | 'refund';
  /** `00` approved, `CT` the terminal ended it (nothing charged), `BT` the bank timed out, `CD` our check was wrong, `01` to `99` the host's code. Verbatim. */
  readonly code: string;
  readonly cardType: string;
  /** The terminal's card name, trimmed: the scheme (MASTER), or the wallet (TNGWALLET, DUITNOW QR). */
  readonly cardName: string;
  /** Who presented, when the terminal names one (card type not 00); on a CT it says the diner tried. */
  readonly payer: CardPayer | WalletPayer | undefined;
  /** Undefined when blank: a wallet, or no approval. */
  readonly approvalCode: string | undefined;
  readonly gross: Sen;
  readonly net: Sen;
  readonly trace: string;
  readonly terminalInvoice: string;
  readonly cashier: string;
  /** Only on the document's 135-byte answer; this unit's 106-byte answer has none. */
  readonly terminalId: string | undefined;
  readonly merchantId: string | undefined;
  readonly batch: string | undefined;
  /** The frame with the card number field, expiry and check zeroed. Holds no card data. */
  readonly scrubbed: Uint8Array;
}

export type GhlFrame = { readonly kind: 'answer'; readonly answer: GhlAnswer } | { readonly kind: 'unreadable'; readonly why: string };

export interface GhlAnswers {
  /** The answers the bytes complete, in order; bytes of an answer not yet whole are held for the next chunk. */
  push(chunk: Uint8Array): GhlFrame[];
  /** How many bytes are held waiting for the rest of an answer. */
  held(): number;
}

const STX = 0x02;
const ETX = 0x03;
/** This unit's answer, and the document's with terminal id, merchant id and batch. */
const SHORT = 106;
const LONG = 135;

const REQUEST_COMMAND: Readonly<Record<GhlCommand, string>> = { sale: '020', void: '022', settlement: '050' };
const ANSWER_COMMAND: Readonly<Record<string, GhlAnswer['command']>> = { '021': 'sale', '023': 'void', '051': 'settlement', '027': 'refund' };
const SCHEME: Readonly<Record<string, CardScheme>> = {
  '04': 'visa',
  '05': 'mastercard',
  '06': 'diners',
  '07': 'amex',
  '08': 'mydebit',
  '09': 'jcb',
  '10': 'unionpay',
};
const NO_CARD = '00';
const WALLET = '11';
const MASKED = /^\d{6}X+(\d{4})$/;
/** Host codes known to move no money (ISO 8583 declines). Every other host code reads as unresolved: GHL has not given its full list. */
const DECLINES: ReadonlySet<string> = new Set(['05', '12', '13', '14', '41', '43', '51', '54', '55', '57', '61', '62', '65', '75', '91', '96']);

/** XOR of the 8-byte blocks of the payload padded with 1 to 8 bytes of 0xFF. */
function checkOf(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(8);
  const padded = payload.length + 8 - (payload.length % 8);
  for (let at = 0; at < padded; at += 1) out[at % 8] = (out[at % 8] ?? 0) ^ (at < payload.length ? (payload[at] ?? 0) : 0xff);
  return out;
}

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);
const PRINTABLE = /^[\x20-\x7e]{4}$/;

export function requestFrame(request: GhlRequest): Uint8Array {
  const { amount, invoice, cashier } = request;
  if (!Number.isInteger(amount) || amount < 0 || amount > 999_999_999_999) throw new Error(`amount ${String(amount)} does not fit N12 sen`);
  if (!/^\d{6}$/.test(invoice)) throw new Error(`invoice '${invoice}' is not 6 digits`);
  if (!PRINTABLE.test(cashier)) throw new Error('cashier is not 4 printable characters');
  const payload = ascii(REQUEST_COMMAND[request.command] + String(amount).padStart(12, '0') + invoice + cashier);
  return Uint8Array.from([STX, ...payload, ...checkOf(payload), ETX]);
}

const DIGITS = /^\d+$/;

/** One whole answer (106 or 135 bytes), its STX and ETX already in place: what it says. */
function read(frame: Uint8Array): GhlFrame {
  const checkAt = frame.length - 9;
  const check = checkOf(frame.subarray(1, checkAt));
  if (!check.every((b, at) => b === frame[checkAt + at])) return { kind: 'unreadable', why: 'check digit' };
  const field = (from: number, to: number) => text(frame.subarray(from, to));
  const command = ANSWER_COMMAND[field(1, 4)];
  if (command === undefined) return { kind: 'unreadable', why: 'command' };
  const numbers = { 'card number length': field(6, 8), 'card type': field(32, 34), gross: field(42, 54), net: field(54, 66), trace: field(66, 72), invoice: field(72, 78) };
  for (const [name, value] of Object.entries(numbers)) if (!DIGITS.test(value)) return { kind: 'unreadable', why: name };
  const length = Number(numbers['card number length']);
  if (length > 20) return { kind: 'unreadable', why: 'card number length' };
  const cardType = numbers['card type'];
  const cardName = field(82, 97).trim();
  const payer = payerOf(cardType, cardName, field(8, 8 + length));
  if (payer === 'not masked') return { kind: 'unreadable', why: 'card number not masked' };
  const approval = field(34, 42).trim();
  const long = frame.length === LONG;
  const scrubbed = frame.slice();
  scrubbed.fill(0x30, 6, 32);
  scrubbed.fill(0, checkAt, checkAt + 8);
  return {
    kind: 'answer',
    answer: {
      command,
      code: field(4, 6),
      cardType,
      cardName,
      payer,
      approvalCode: approval === '' ? undefined : approval,
      gross: sen(Number(numbers.gross)),
      net: sen(Number(numbers.net)),
      trace: numbers.trace,
      terminalInvoice: numbers.invoice,
      cashier: field(78, 82),
      terminalId: long ? field(97, 105).trim() : undefined,
      merchantId: long ? field(105, 120).trim() : undefined,
      batch: long ? field(120, 126) : undefined,
      scrubbed,
    },
  };
}

/** The payer from the card number field: a wallet's reference in full, a card's last 4 and nothing more. */
function payerOf(cardType: string, cardName: string, number: string): CardPayer | WalletPayer | 'not masked' | undefined {
  if (cardType === NO_CARD) return undefined;
  if (cardType === WALLET) return number === '' ? undefined : { kind: 'wallet', walletName: cardName, walletReference: number };
  const last4 = MASKED.exec(number)?.[1];
  if (last4 === undefined) return 'not masked';
  return { kind: 'card', scheme: SCHEME[cardType] ?? 'unknown', schemeName: cardName, last4 };
}

const unreadable = { outcome: 'unresolved', why: 'answer unreadable' } as const;

/** What a CT answer says the diner put to the terminal: its card type and card name, never digits (the 15 Nov refused Visa and Show QR). */
function presentedOf(answer: GhlAnswer): Presented | undefined {
  if (answer.cardType === NO_CARD || answer.cardName === '') return undefined;
  return { kind: answer.cardType === WALLET ? 'wallet' : 'card', name: answer.cardName };
}

/** A sale's answer for the port. `requested` is what this attempt asked; `frameHash` the adapter's hash of `scrubbed`. */
export function chargeAnswerOf(answer: GhlAnswer, attempt: { readonly requested: Sen; readonly frameHash: string }): ChargeAnswer {
  if (answer.command !== 'sale') return unreadable;
  const { code } = answer;
  if (code === '00') {
    if (answer.payer === undefined) return unreadable;
    const { terminalId, merchantId, batch, terminalInvoice, trace, approvalCode, payer, gross, net } = answer;
    return { outcome: 'approved', approval: { terminalId, merchantId, batch, terminalInvoice, trace, approvalCode, payer, requested: attempt.requested, gross, net, responseCode: '00', frameHash: attempt.frameHash } };
  }
  if (answer.approvalCode !== undefined) return unreadable;
  if (code === 'CT') {
    const presented = presentedOf(answer);
    // A wallet shown before the terminal gave up may still pay (its app can finish after the terminal's card wait): never a decline the diner pays again after (G55). The card type says so, with or without a name.
    if (answer.cardType === WALLET) return { outcome: 'unresolved', why: 'wallet presented' };
    return { outcome: 'declined', decline: { kind: 'nothing presented', presented } };
  }
  if (code === 'CD') return { outcome: 'not sent', why: 'check digit rejected' };
  if (code === 'BT') return { outcome: 'unresolved', why: 'bank timeout' };
  if (DECLINES.has(code)) return { outcome: 'declined', decline: { kind: 'host', code } };
  return unreadable;
}

/** A void's answer for the port. CT is the terminal waiting on staff (host menu, then OK) until it gave up. */
export function voidAnswerOf(answer: GhlAnswer, frameHash: string): VoidAnswer {
  if (answer.command !== 'void') return unreadable;
  const { code } = answer;
  if (code === '00') return { outcome: 'voided', terminalInvoice: answer.terminalInvoice, batch: answer.batch, payer: answer.payer, gross: answer.gross, frameHash };
  if (answer.approvalCode !== undefined) return unreadable;
  if (code === 'CT') return { outcome: 'not finished' };
  if (code === 'CD') return { outcome: 'not sent', why: 'check digit rejected' };
  if (code === 'BT') return { outcome: 'unresolved', why: 'bank timeout' };
  if (DECLINES.has(code)) return { outcome: 'refused', code };
  return unreadable;
}

/** A settlement's answer for the port. It moves no diner's money, so any other code is a failure to close. */
export function batchCloseAnswerOf(answer: GhlAnswer): BatchCloseAnswer {
  if (answer.command !== 'settlement') return unreadable;
  const { code } = answer;
  if (code === '00') return { outcome: 'closed', terminalId: answer.terminalId, merchantId: answer.merchantId, batch: answer.batch };
  if (code === 'CD') return { outcome: 'not sent', why: 'check digit rejected' };
  if (code === 'BT') return { outcome: 'unresolved', why: 'bank timeout' };
  return { outcome: 'failed', code };
}

/** Whether the bytes from `at` hold a whole answer of `length`: STX, ETX in place and a check that passes. */
function closes(bytes: Uint8Array, at: number, length: number): boolean {
  if (bytes[at] !== STX || at + length > bytes.length || bytes[at + length - 1] !== ETX) return false;
  const checkAt = at + length - 9;
  return checkOf(bytes.subarray(at + 1, checkAt)).every((b, i) => b === bytes[checkAt + i]);
}

/** The length of the whole answer that starts at `at`, if one does: this unit's 106 bytes, else the document's 135. */
const answerAt = (bytes: Uint8Array, at: number): number | undefined => [SHORT, LONG].find((length) => closes(bytes, at, length));

/**
 * A reader over the terminal's byte stream. It commits to an answer only once
 * its STX, its ETX and its check all hold, at 106 bytes and else at 135. Bytes
 * that start no such answer are skipped as soon as a later answer closes, so a
 * fragment that begins with STX (half a frame left from a replug or a restart
 * mid-read) never holds a real answer back. A 106-byte run that closed with ETX
 * but failed its check is reported unreadable once the next answer shows it
 * ended there; alone it is held, since it could still be the start of a
 * 135-byte answer. Bytes between answers, a run cut short and a chunk boundary
 * anywhere are skipped or carried over.
 */
export function ghlAnswers(): GhlAnswers {
  let held = new Uint8Array(0);
  return {
    push(chunk) {
      const bytes = new Uint8Array(held.length + chunk.length);
      bytes.set(held);
      bytes.set(chunk, held.length);
      const frames: GhlFrame[] = [];
      let at = 0;
      while (at < bytes.length) {
        if (bytes[at] !== STX) {
          at += 1;
          continue;
        }
        const length = answerAt(bytes, at);
        if (length !== undefined) {
          frames.push(read(bytes.subarray(at, at + length)));
          at += length;
          continue;
        }
        let next = at + 1;
        while (next < bytes.length && answerAt(bytes, next) === undefined) next += 1;
        if (next < bytes.length) {
          if (next >= at + SHORT && bytes[at + SHORT - 1] === ETX) frames.push({ kind: 'unreadable', why: 'check digit' });
          at = next;
          continue;
        }
        // Nothing closes yet: wait for more bytes, unless both lengths are already here and neither closed.
        if (bytes.length - at >= LONG) {
          at += 1;
          continue;
        }
        break;
      }
      held = bytes.slice(at);
      return frames;
    },
    held: () => held.length,
  };
}
