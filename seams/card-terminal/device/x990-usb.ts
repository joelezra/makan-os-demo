import { sen } from '@makan/contracts';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { AttemptId, CardTerminalAdapter, CardTerminalDeclaration, NotSent, Unresolved } from '../port/index.ts';
import { batchCloseAnswerOf, chargeAnswerOf, ghlAnswers, requestFrame, voidAnswerOf, type GhlAnswer, type GhlCommand } from './ghl-2019.ts';

/**
 * The GHL ECR adapter for the outlet's X990 on its USB line (fnb-pos
 * docs/spec/payments.md T2, T6, T7, T7a, T11, T16, T17;
 * docs/reference/ghl-terminal). It owns the exchange: one request at a time,
 * written once, an answer bound on its command and echo tag (and a void's on
 * its invoice too), and each command's own timeout. After a request that got
 * no answer the terminal may still be working on it, so every write is
 * refused as busy until that request's answer is heard or the rail timeout
 * passes again. Every well-formed answer heard outside the exchange is kept
 * (for an hour), from the moment the line opens and across replugs. A sale's own
 * answer is kept apart, by its attempt, in case the station could not record
 * it: `resolve` hands an attempt its own final answer first, whatever its
 * gross, and otherwise binds a kept one only when its echo tag is the
 * attempt's and it arrived after the attempt was written and before any later
 * sale this process wrote on that echo tag, whatever amount it names (the
 * decider compares that, G54). `void` and
 * `closeBatch` report a kept answer to
 * their last request before writing again. It never drains the line. v1.0.17
 * has no inquiry, echo or cancel, so `resolve` only listens and `probe`
 * checks the link only (it never answers `no answer to echo`), and a write
 * the line has not finished for 10 s (`write stuck`). It declares
 * `live`: there is no adapter for GHL's test host (T16). The frames
 * themselves are ghl-2019.ts.
 */

/** How opening the line went (UsbSerialModule.kt). */
export type LineOpen = 'open' | 'absent' | 'no-permission' | 'failed';

/** The X990's USB line. */
export interface TerminalLine {
  open(): Promise<LineOpen>;
  /** One bulk write: resolves with how many bytes the terminal took, rejects when the write failed. */
  write(bytes: Uint8Array): Promise<number>;
  onBytes(listener: (chunk: Uint8Array) => void): () => void;
  onClosed(listener: () => void): () => void;
}

/** How long each command waits for its answer. */
export interface X990Timeouts {
  /** The rail timeout (T6): the card wait (about 62 s measured on 18 Nov), the bank wait and a margin. Also how long the terminal is held busy after a request it never answered. */
  readonly sale: number;
  /** The terminal waits on its host menu and Confirm screen for staff; its own wait is not measured yet (hand checklist). */
  readonly void: number;
  /** A settlement answered only after more than 120 s on 18 Nov. */
  readonly settlement: number;
}

export const X990_TIMEOUTS: X990Timeouts = { sale: 90_000, void: 180_000, settlement: 300_000 };
/** The terminal's own card wait: its Present Card countdown runs 60 s, and its CT came 62 s after the write (18 Nov, sale1). */
const CARD_WAIT_MS = 60_000;
/** How often a closed line is opened again, so a replugged terminal's late answer is heard. */
const REOPEN_MS = 2_000;
/**
 * How long a call waits for the line to open: a healthy open takes well under
 * a second, and a hung one must end inside its effect's deadline, which allows
 * 10 s past the command's own wait (G65).
 */
const OPEN_MS = 5_000;
/**
 * How long a USB write may stay unfinished before `probe` calls the terminal
 * unreachable: a healthy bulk write ends in milliseconds, and one still
 * running holds every request busy (G65), so the kiosk stops offering card
 * and QR until it ends. No manager alert is raised for it yet.
 */
const STUCK_WRITE_MS = 10_000;
/** The answers kept for `resolve`; the oldest goes first. */
const KEPT = 32;
/** Sale answer codes that end the exchange without a final answer: the terminal gave up waiting (CT) or the bank did (BT). */
const UNFINISHED: ReadonlySet<string> = new Set(['CT', 'BT']);
/** A settlement carries no attempt, so its echo tag is fixed. */
const SETTLEMENT_TAG = 'STLM';
/**
 * A settlement's tag names no day, so a late answer is reported only this
 * long after the close it answers was written (one settlement wait and the
 * hold after it); an older one is left, and the next close writes again.
 */
const LATE_SETTLEMENT_MS = 10 * 60_000;
/**
 * How long the adapter remembers a write and an answer: well past the longest
 * the kiosk asks about one again (a parked sale and an unanswered void are
 * listened to for 20 minutes, a settlement for 10), so an always-on kiosk
 * remembers an hour of sales, not every sale since it started (G66).
 */
const REMEMBER_MS = 60 * 60_000;
/**
 * How long a sale's write and its own answer are remembered after the station
 * last asked about it: a station that could not record the answer (a disk
 * full for hours) asks again on its backoff and still hears it (G53), and one
 * sale a day is a few hundred bytes. Past this the station checks the
 * terminal by hand.
 */
const REMEMBER_ATTEMPT_MS = 24 * 60 * 60_000;
/** The invoice a terminal-ended answer carries when it names none (a sale's CT, 15 Nov). */
const NO_INVOICE = '000000';
/** The hold is timed on a monotonic clock: the kiosk's clock may be set backward or forward. */
const now = () => performance.now();

/** What one request asks the terminal, and so which answer is its own. */
interface Asked {
  readonly command: GhlCommand;
  readonly echoTag: string;
  /** A void's invoice: its answer must name it too. */
  readonly invoice?: string;
}

interface Heard {
  readonly answer: GhlAnswer;
  readonly frameHash: string;
  /** When it arrived, on the adapter's own count of frames and writes. */
  readonly at: number;
  /** When it arrived, on the monotonic clock: what forgetting it reads. */
  readonly heardAt: number;
}

/** When something was written or reported: on the adapter's own count, for what was heard after it, and on the monotonic clock, for forgetting it. */
interface Stamp {
  readonly at: number;
  readonly time: number;
}

type Exchanged = { readonly kind: 'heard'; readonly heard: Heard } | { readonly kind: 'not sent'; readonly why: NotSent } | { readonly kind: 'unresolved'; readonly why: Unresolved };
type Unheard = Exclude<Exchanged, { readonly kind: 'heard' }>;

interface Exchange {
  readonly asked: Asked;
  /** An unreadable frame arrived while it waited: if no answer of its own follows, it ends answer unreadable. */
  unreadable: boolean;
  settle(result: Exchanged): void;
}

const unheard = (result: Unheard) => (result.kind === 'not sent' ? { outcome: 'not sent' as const, why: result.why } : { outcome: 'unresolved' as const, why: result.why });
/**
 * Whether an answer is this request's: its command and echo tag, and for a
 * void its invoice. Which invoice a void's CT carries is not captured yet (hand
 * checklist), so a void answer that voided nothing (not 00) also binds when it
 * names none; one that says voided must name the sale.
 */
const answers = (asked: Asked, answer: GhlAnswer) =>
  answer.command === asked.command &&
  answer.cashier === asked.echoTag &&
  (asked.invoice === undefined || answer.terminalInvoice === asked.invoice || (answer.code !== '00' && answer.terminalInvoice === NO_INVOICE));
/** The same answer heard twice (T11): same command, echo tag, invoice and trace. */
/** The same answer heard twice: its code too, since a BT and the approval the bank sends after it can share the invoice and trace (G55). */
const sameAnswer = (a: GhlAnswer, b: GhlAnswer) => a.command === b.command && a.code === b.code && a.cashier === b.cashier && a.terminalInvoice === b.terminalInvoice && a.trace === b.trace;
const keyOf = (asked: Asked) => `${asked.command} ${asked.echoTag} ${asked.invoice ?? ''}`;

export function x990Terminal(line: TerminalLine, timeouts: X990Timeouts = X990_TIMEOUTS): CardTerminalAdapter {
  const declared: CardTerminalDeclaration = {
    railBrand: 'ghl-ecr-1.0.17',
    mode: 'live',
    railTimeoutMs: timeouts.sale,
    cardWaitMs: CARD_WAIT_MS,
    capabilities: {
      idempotencyKey: false,
      statusQuery: false,
      probe: 'link only',
      void: 'by reference',
      refund: 'none',
      batchClose: 'station',
      eWallet: true,
      storeAndForward: false,
    },
    // A wallet's answer has no approval code; its wallet reference stands in.
    matchingKey: 'approval code, amount and terminal invoice',
  };
  const waits: Readonly<Record<GhlCommand, number>> = { sale: timeouts.sale, void: timeouts.void, settlement: timeouts.settlement };

  let reader = ghlAnswers();
  let isOpen = false;
  let closes = 0;
  let opening: Promise<LineOpen> | undefined;
  let reopening: ReturnType<typeof setTimeout> | undefined;
  let staleHeld: ReturnType<typeof setTimeout> | undefined;
  let count = 0;
  let exchange: Exchange | undefined;
  /** A request the terminal never answered, and until when it is held busy for it. */
  let held: { readonly asked: Asked; readonly until: number } | undefined;
  const kept: Heard[] = [];
  /** A sale's own answer, by its attempt: what `resolve` hands that attempt again when the station could not record it (G53). Never another attempt's, and never pushed out by other answers. */
  const own = new Map<AttemptId, Heard>();
  /** The attempts this process wrote, and when. */
  const charged = new Map<AttemptId, Stamp & { readonly echoTag: string }>();
  /** For a void or a close: when its request was last written, or its kept answer last reported. */
  const since = new Map<string, Stamp>();
  /** For a void or a close: when its request was last written, on the monotonic clock. */
  const writtenAt = new Map<string, number>();

  const open = (): Promise<LineOpen> => {
    const closesBefore = closes;
    opening ??= line
      .open()
      .catch((): LineOpen => 'failed')
      .then((how) => {
        // A line that closed while it was opening is not open.
        isOpen = how === 'open' && closes === closesBefore;
        // No permission is asked again only by a call: a dialog every 2 s would sit over the diner's screen.
        if (!isOpen && how !== 'no-permission') reopenLater();
        return isOpen ? 'open' : how === 'open' ? 'failed' : how;
      })
      .finally(() => {
        opening = undefined;
      });
    return opening;
  };
  /** The open a call waits on: a hung one answers as one that failed, and the call never writes once its open completes late. */
  const openForCall = (): Promise<LineOpen> =>
    new Promise((done) => {
      const timer = setTimeout(() => {
        done('failed');
      }, OPEN_MS);
      void open().then((how) => {
        clearTimeout(timer);
        done(how);
      });
    });
  const reopenLater = () => {
    reopening ??= setTimeout(() => {
      reopening = undefined;
      if (!isOpen) void open();
    }, REOPEN_MS);
  };

  const keep = (heard: Heard) => {
    if (kept.some((k) => sameAnswer(k.answer, heard.answer))) return;
    kept.push(heard);
    if (kept.length > KEPT) kept.shift();
  };
  /** Drops what was written or heard longer ago than anything still asks about it. */
  const forget = () => {
    const before = now() - REMEMBER_MS;
    const attemptBefore = now() - REMEMBER_ATTEMPT_MS;
    for (const [attemptId, stamp] of charged)
      if (stamp.time < attemptBefore) {
        charged.delete(attemptId);
        own.delete(attemptId);
      }
    for (const [key, stamp] of since) if (stamp.time < before) since.delete(key);
    for (const [key, time] of writtenAt) if (time < before) writtenAt.delete(key);
    while (kept[0] !== undefined && kept[0].heardAt < before) kept.shift();
  };
  const stamp = (): Stamp => ({ at: count, time: now() });
  /** When the write the USB line has not finished began: a frame still in its stack may yet reach the terminal, so nothing else is written meanwhile (G65). */
  let writingSince: number | undefined;
  const busy = () => exchange !== undefined || writingSince !== undefined || (held !== undefined && now() < held.until);

  line.onBytes((chunk) => {
    const frames = reader.push(chunk);
    clearTimeout(staleHeld);
    // Bytes of an answer that never completes are dropped after the rail timeout, so a fragment from long ago never meets a new answer.
    if (reader.held() > 0)
      staleHeld = setTimeout(() => {
        reader = ghlAnswers();
      }, timeouts.sale);
    const heard = frames.flatMap((frame) => (frame.kind === 'answer' ? [{ answer: frame.answer, frameHash: bytesToHex(sha256(frame.answer.scrubbed)), at: (count += 1), heardAt: now() }] : []));
    if (held !== undefined && heard.some((h) => held !== undefined && answers(held.asked, h.answer))) held = undefined;
    const waiting = exchange;
    const mine = waiting && heard.find((h) => answers(waiting.asked, h.answer));
    for (const h of heard) if (h !== mine) keep(h);
    if (waiting === undefined) return;
    if (mine !== undefined) waiting.settle({ kind: 'heard', heard: mine });
    else if (frames.some((frame) => frame.kind === 'unreadable')) waiting.unreadable = true;
  });
  line.onClosed(() => {
    closes += 1;
    isOpen = false;
    exchange?.settle({ kind: 'unresolved', why: 'link lost after send' });
    reopenLater();
  });
  void open();

  /** One request, written once, and its answer or why there is none. `written` runs just before the write, `reached` once the line took the whole frame. */
  async function exchangeOf(asked: Asked, frame: Uint8Array, written?: () => void, reached?: () => void): Promise<Exchanged> {
    if (!isOpen && (await openForCall()) !== 'open') return { kind: 'not sent', why: 'link down' };
    if (busy()) return { kind: 'not sent', why: 'terminal busy' };
    count += 1;
    written?.();
    return new Promise((done) => {
      const current: Exchange = {
        asked,
        unreadable: false,
        settle(result) {
          if (exchange !== current) return;
          clearTimeout(timer);
          exchange = undefined;
          if (result.kind === 'unresolved') held = { asked, until: now() + timeouts.sale };
          done(result);
        },
      };
      // A write still running at the wait may have reached the terminal: unresolved, never not sent.
      let sent = false;
      const timer = setTimeout(() => {
        current.settle({ kind: 'unresolved', why: !sent ? 'link lost after send' : current.unreadable ? 'answer unreadable' : 'no answer' });
      }, waits[asked.command]);
      exchange = current;
      writingSince = now();
      line.write(frame).then(
        (taken) => {
          sent = true;
          writingSince = undefined;
          if (taken !== frame.length) current.settle({ kind: 'unresolved', why: 'link lost after send' });
          // Reached only while the station still waits on this sale: a write the USB stack finishes after the wait ended (or the line closed) tells nobody.
          else if (exchange === current) reached?.();
        },
        () => {
          writingSince = undefined;
          current.settle({ kind: 'unresolved', why: 'link lost after send' });
        },
      );
    });
  }

  /** A void's or a close's request: the answer the terminal sent to its last one after the station stopped waiting, reported once, or else the answer to a new one. */
  async function lateOrAsk(asked: Asked, frame: Uint8Array): Promise<Exchanged> {
    forget();
    const key = keyOf(asked);
    const late = kept.filter((h) => answers(asked, h.answer) && h.at > (since.get(key)?.at ?? 0)).at(-1);
    const fresh = asked.command !== 'settlement' || now() - (writtenAt.get(key) ?? -Infinity) <= LATE_SETTLEMENT_MS;
    if (late !== undefined && fresh) {
      since.set(key, stamp());
      return { kind: 'heard', heard: late };
    }
    return exchangeOf(asked, frame, () => {
      since.set(key, stamp());
      writtenAt.set(key, now());
    });
  }

  return {
    declared,
    async charge({ attemptId, amount, echoTag, sent }) {
      forget();
      if (charged.has(attemptId)) throw new Error(`attempt '${attemptId}' was already charged: a sale is written once (T2)`);
      const frame = requestFrame({ command: 'sale', amount, invoice: '000000', cashier: echoTag });
      const result = await exchangeOf({ command: 'sale', echoTag }, frame, () => charged.set(attemptId, { ...stamp(), echoTag }), sent);
      if (result.kind === 'heard') own.set(attemptId, result.heard);
      return result.kind === 'heard' ? chargeAnswerOf(result.heard.answer, { requested: amount, frameHash: result.heard.frameHash }) : unheard(result);
    },
    async resolve({ attemptId, echoTag, amount }) {
      forget();
      if (!isOpen) await openForCall();
      // Asked about again: remembered a day from now (a station that cannot record it keeps asking).
      const asked = charged.get(attemptId);
      if (asked !== undefined) charged.set(attemptId, { ...asked, time: now() });
      // Its own final answer first; its own CT or BT only when nothing final came after it (G55).
      const answered = own.get(attemptId);
      if (answered !== undefined && !UNFINISHED.has(answered.answer.code)) return chargeAnswerOf(answered.answer, { requested: amount, frameHash: answered.frameHash });
      // An attempt written before this process started, or forgotten, was written before anything it heard.
      const writtenAt = charged.get(attemptId)?.at ?? 0;
      // A later sale this process wrote on the same echo tag owns what came after it: an answer is never bound to two attempts.
      const nextOnTag = Math.min(...[...charged].flatMap(([id, written]) => (id !== attemptId && written.echoTag === echoTag && written.at > writtenAt ? [written.at] : [])));
      // Bound on command, echo tag and time only: an approval for another amount is still this sale's, and the decider declines and voids it (T10, G54).
      const bound = kept.filter((h) => answers({ command: 'sale', echoTag }, h.answer) && h.at > writtenAt && h.at < nextOnTag);
      // A CT or BT is no final answer: the approval a wallet or the bank sends after it is (G55). Alone, the latest one still says why.
      const finals = bound.filter((h) => !UNFINISHED.has(h.answer.code));
      const [only] = finals;
      const heard = finals.length === 1 ? only : finals.length === 0 ? (bound.at(-1) ?? answered) : undefined;
      if (heard !== undefined) return chargeAnswerOf(heard.answer, { requested: amount, frameHash: heard.frameHash });
      return { outcome: 'unresolved', why: charged.has(attemptId) ? 'no answer' : 'station restarted' };
    },
    async void({ terminalInvoice, amount, echoTag }) {
      const asked: Asked = { command: 'void', echoTag, invoice: terminalInvoice };
      const result = await lateOrAsk(asked, requestFrame({ command: 'void', amount, invoice: terminalInvoice, cashier: echoTag }));
      return result.kind === 'heard' ? voidAnswerOf(result.heard.answer, result.heard.frameHash) : unheard(result);
    },
    hearVoid({ terminalInvoice, echoTag }) {
      forget();
      const asked: Asked = { command: 'void', echoTag, invoice: terminalInvoice };
      const key = keyOf(asked);
      // Not used up: a record that failed hears it again, and the decider takes a late void once.
      const late = kept.filter((h) => answers(asked, h.answer) && h.at > (since.get(key)?.at ?? 0)).at(-1);
      if (late === undefined) return Promise.resolve({ outcome: 'unresolved', why: 'no answer' });
      return Promise.resolve(voidAnswerOf(late.answer, late.frameHash));
    },
    refund: () => Promise.reject(new Error('the X990 has no refund over ECR: after its settlement a refund goes through GHL\'s merchant portal or UOB, and staff record it in the POS')),
    async closeBatch() {
      const asked: Asked = { command: 'settlement', echoTag: SETTLEMENT_TAG };
      const result = await lateOrAsk(asked, requestFrame({ command: 'settlement', amount: sen(0), invoice: '000000', cashier: SETTLEMENT_TAG }));
      return result.kind === 'heard' ? batchCloseAnswerOf(result.heard.answer) : unheard(result);
    },
    async probe() {
      if (writingSince !== undefined && now() - writingSince > STUCK_WRITE_MS) return { reachable: false, why: 'write stuck' };
      const how = isOpen ? 'open' : await openForCall();
      if (how === 'open') return { reachable: true };
      return { reachable: false, why: how === 'absent' ? 'no device' : 'port will not open' };
    },
  };
}
