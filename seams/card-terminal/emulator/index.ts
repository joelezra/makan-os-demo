import { defineEmulator, sen, type EmulatorControls, type Sen } from '@makan/contracts';
import {
  cardTerminal,
  cardTerminalTraits,
  type CARD_TERMINAL_SCENARIOS,
  type AttemptId,
  type CardTerminalAdapter,
  type CardTerminalDeclaration,
  type ChargeAnswer,
  type NotSent,
  type TerminalApproval,
  type Unresolved,
  type VoidAnswer,
} from '../port/index.ts';

type Scenario = (typeof CARD_TERMINAL_SCENARIOS)[number];

/** A request as it reached the terminal: what the station sent, never card data. */
type SentRequest =
  | { readonly kind: 'charge'; readonly attemptId: AttemptId; readonly amount: Sen; readonly echoTag: string }
  | { readonly kind: 'void'; readonly attemptId: AttemptId; readonly terminalInvoice: string; readonly amount: Sen; readonly echoTag: string }
  | { readonly kind: 'refund'; readonly refundId: string; readonly amount: Sen; readonly echoTag: string }
  | { readonly kind: 'close batch' };

/** What `charge` answered for an attempt, what every later `resolve` of it answers, and an answer the terminal holds back until `feed late`. */
interface Heard {
  readonly answer: ChargeAnswer;
  readonly resolves: ChargeAnswer;
  readonly held?: ChargeAnswer;
}

export interface CardTerminalEmulatorState {
  readonly scenario: Scenario;
  readonly nextInvoice: number;
  readonly nextTrace: number;
  readonly batch: number;
  readonly attempts: Readonly<Record<string, Heard>>;
  readonly voided: readonly string[];
  readonly sent: readonly SentRequest[];
  /** Staff will finish the next void at the terminal (host menu, then OK). */
  readonly voidConfirmed: boolean;
  /** Staff will finish the next void only after the station stopped waiting (`feed void-late`). */
  readonly voidLate?: boolean;
  /** Voids staff finished after the station stopped waiting, by terminal invoice: what the next `hearVoid` of each answers. */
  readonly lateVoids?: Readonly<Record<string, VoidAnswer>>;
}

export interface CardTerminalEmulator extends CardTerminalAdapter, EmulatorControls<Scenario, SentRequest> {
  /** The terminal finally answers: every answer held under `late-answer-after-abandon`, `late-decline`, `late-amount-differs` or `late-no-card` becomes what its next resolve returns. */
  releaseLate(): void;
  /** Staff tap the host menu and OK: the void waiting on the terminal is finished, or else the next one that reaches it; without it a void ends not finished (CT). */
  confirmVoid(): void;
  /** Demo only: a void waits on the terminal until staff finish it (`confirmVoid`), as the X990 waits on its host menu, instead of ending not finished at once. */
  voidsWaitForStaff(): void;
  /** Staff finish the next void only after the station stopped waiting for it: the void answers unresolved, and its next `hearVoid` answers voided (G58). */
  voidLate(): void;
  /** Whether a sale asked now reaches the terminal (its link is up): a test or demo terminal that holds the sale says so before it answers. */
  reaches(): boolean;
  state(): CardTerminalEmulatorState;
}

/** How a script has the terminal approve: another gross than asked, or a wallet paying by its QR. */
interface Approving {
  readonly gross?: Sen;
  readonly by?: 'card' | 'wallet';
}

interface Script {
  /** Down: no request reaches the terminal and the probe finds no device. */
  readonly link: 'up' | 'down';
  /** `approve` mints the terminal's next approval for the amount. */
  charge(amount: Sen, approve: (how?: Approving) => TerminalApproval): Heard;
}

const both = (answer: ChargeAnswer): Heard => ({ answer, resolves: answer });
const notSent = (why: NotSent) => ({ outcome: 'not sent', why }) as const;
const unresolved = (why: Unresolved) => ({ outcome: 'unresolved', why }) as const;

/**
 * Timed scenarios answer at once with what the rail gives at its timeout: an
 * emulator reads no clock (R07), and the product's own timeout is not what
 * these scripts prove.
 */
const SCRIPTS: Readonly<Record<Scenario, Script>> = {
  approve: { link: 'up', charge: (_amount, approve) => both({ outcome: 'approved', approval: approve() }) },
  decline: { link: 'up', charge: () => both({ outcome: 'declined', decline: { kind: 'host', code: '05' } }) },
  'card-not-presented': { link: 'up', charge: () => both({ outcome: 'declined', decline: { kind: 'nothing presented', presented: undefined } }) },
  'terminal-offline': { link: 'up', charge: () => both(unresolved('bank timeout')) },
  'check-digit-rejected': { link: 'up', charge: () => both(notSent('check digit rejected')) },
  timeout: { link: 'up', charge: () => both(unresolved('no answer')) },
  'late-answer': { link: 'up', charge: (_amount, approve) => ({ answer: unresolved('no answer'), resolves: { outcome: 'approved', approval: approve() } }) },
  'cable-unplugged-before': { link: 'down', charge: () => both(notSent('link down')) },
  'wallet-approve': { link: 'up', charge: (_amount, approve) => both({ outcome: 'approved', approval: approve({ by: 'wallet' }) }) },
  'amount-differs': { link: 'up', charge: (amount, approve) => both({ outcome: 'approved', approval: approve({ gross: sen(amount - 15) }) }) },
  'late-answer-after-abandon': { link: 'up', charge: (_amount, approve) => ({ ...both(unresolved('no answer')), held: { outcome: 'approved', approval: approve() } }) },
  'late-decline': { link: 'up', charge: () => ({ ...both(unresolved('no answer')), held: { outcome: 'declined', decline: { kind: 'host', code: '05' } } }) },
  'wallet-shown': { link: 'up', charge: () => both(unresolved('wallet presented')) },
  'late-no-card': { link: 'up', charge: () => ({ ...both(unresolved('no answer')), held: { outcome: 'declined', decline: { kind: 'nothing presented', presented: undefined } } }) },
  'late-amount-differs': { link: 'up', charge: (amount, approve) => ({ ...both(unresolved('no answer')), held: { outcome: 'approved', approval: approve({ gross: sen(amount - 15) }) } }) },
};

const DECLARED: CardTerminalDeclaration = {
  railBrand: 'emulator',
  mode: 'emulator',
  // Payments C1's value for tests; a real adapter's comes from the bench.
  railTimeoutMs: 90_000,
  // The X990's own card wait.
  cardWaitMs: 60_000,
  capabilities: {
    idempotencyKey: false,
    statusQuery: false,
    probe: 'link only',
    void: 'by reference',
    refund: 'card present, unreferenced',
    batchClose: 'station',
    eWallet: true,
    storeAndForward: false,
  },
  matchingKey: 'terminal, batch and invoice',
};

const TERMINAL_ID = 'EMU00001';
const MERCHANT_ID = 'EMUMERCHANT0001';
/** The host's code for a void of a sale it cannot find: never approved, already voided, or in a closed batch. */
const INVALID_TRANSACTION = '12';

const six = (n: number) => String(n).padStart(6, '0');

/**
 * Not a sha256: an emulator imports no crypto (R07) and has no frame to hash.
 * The hex of what the answer was, repeated to a hash's length, is unique per
 * answer, which is all a test can tell apart.
 */
const frameHash = (seed: string) => {
  const hex = Array.from({ length: seed.length }, (_, i) => seed.charCodeAt(i).toString(16).padStart(2, '0')).join('');
  return hex.repeat(Math.ceil(64 / hex.length)).slice(0, 64);
};

/**
 * The card terminal of a kiosk with no hardware, scripted per scenario
 * (payments.md section 5, "Emulator scenarios"), deterministic, restorable.
 *
 * A charge is written once: a second charge of one attempt throws. `resolve`
 * sends nothing (no status query): it repeats what the attempt was answered,
 * or the late approval of `late-answer` (of `late-answer-after-abandon` once
 * `feed late` releases it), and calls an attempt it never heard
 * `station restarted`. A void waits for staff at the terminal, as the X990
 * does: it ends `not finished` unless `feed void-confirmed` came first, which
 * finishes the next void only; in the demo (`voidsWaitForStaff`) it waits
 * until staff finish it. Refund and batch close answer by the link alone.
 * `observed()` lists every request that reached the terminal; a `not sent`
 * one did not.
 */
export function cardTerminalEmulator(restored?: CardTerminalEmulatorState): CardTerminalEmulator {
  let scenario: Scenario = restored?.scenario ?? 'approve';
  let nextInvoice = restored?.nextInvoice ?? 1;
  // A void takes a trace but no invoice, as a terminal's host message counter does, so the two part ways.
  let nextTrace = restored?.nextTrace ?? 1;
  let batch = restored?.batch ?? 1;
  // A state kept before a held answer could be a decline holds the bare approval.
  let attempts = new Map<string, Heard>(Object.entries(restored?.attempts ?? {}).map(([attemptId, heard]): [string, Heard] => [attemptId, heard.held !== undefined && !('outcome' in heard.held) ? { ...heard, held: { outcome: 'approved', approval: heard.held } } : heard]));
  let voided = new Set<string>(restored?.voided);
  let sent: SentRequest[] = [...(restored?.sent ?? [])];
  let voidConfirmed = restored?.voidConfirmed ?? false;
  /** Demo only: voids wait for staff, and the one waiting now (nothing of it is kept in the state: a restart drops it, as a terminal's own wait ends). */
  let waitForStaff = false;
  let waitingVoid: (() => void) | undefined;
  /** The next void is finished by staff only after the station stopped waiting: it answers unresolved, and `hearVoid` then hears it voided. */
  let voidAnswersLate = restored?.voidLate ?? false;
  const lateVoids = new Map<string, VoidAnswer>(Object.entries(restored?.lateVoids ?? {}));

  const linkDown = () => SCRIPTS[scenario].link === 'down';
  const approve = (amount: Sen, seed: string, { gross = amount, by = 'card' }: Approving = {}): TerminalApproval => {
    const invoice = nextInvoice++;
    const terminalInvoice = six(invoice);
    const trace = six(nextTrace++);
    return {
      terminalId: TERMINAL_ID,
      merchantId: MERCHANT_ID,
      batch: six(batch),
      terminalInvoice,
      trace,
      approvalCode: by === 'wallet' ? undefined : `EMU${terminalInvoice.slice(-3)}`,
      payer: by === 'wallet' ? { kind: 'wallet', walletName: 'TNGWALLET', walletReference: `EPA${String(invoice).padStart(9, '0')}` } : { kind: 'card', scheme: 'visa', schemeName: 'VISA', last4: '4242' },
      requested: amount,
      gross,
      net: gross,
      responseCode: '00',
      frameHash: frameHash(`${seed} ${terminalInvoice} ${trace}`),
    };
  };
  /** The open batch's approval with this invoice, not voided yet. */
  const openSale = (terminalInvoice: string): TerminalApproval | undefined => {
    if (voided.has(terminalInvoice)) return undefined;
    for (const { answer, resolves } of attempts.values()) {
      for (const heard of [answer, resolves]) if (heard.outcome === 'approved' && heard.approval.terminalInvoice === terminalInvoice && heard.approval.batch === six(batch)) return heard.approval;
    }
    return undefined;
  };

  return {
    declared: DECLARED,
    charge({ attemptId, amount, echoTag, sent: reached }) {
      if (attempts.has(attemptId)) return Promise.reject(new Error(`attempt '${attemptId}' was already charged: a sale is written once (T2)`));
      const heard = SCRIPTS[scenario].charge(amount, (how) => approve(amount, `sale ${attemptId}`, how));
      attempts.set(attemptId, heard);
      if (heard.answer.outcome !== 'not sent') sent.push({ kind: 'charge', attemptId, amount, echoTag });
      if (SCRIPTS[scenario].link === 'up') reached?.();
      return Promise.resolve(heard.answer);
    },
    resolve: ({ attemptId }) => Promise.resolve(attempts.get(attemptId)?.resolves ?? unresolved('station restarted')),
    void({ attemptId, terminalInvoice, amount, echoTag }) {
      if (linkDown()) return Promise.resolve(notSent('link down'));
      sent.push({ kind: 'void', attemptId, terminalInvoice, amount, echoTag });
      const finish = (): VoidAnswer => {
        const sale = openSale(terminalInvoice);
        if (sale === undefined) return { outcome: 'refused', code: INVALID_TRANSACTION };
        voided.add(terminalInvoice);
        const trace = six(nextTrace++);
        return { outcome: 'voided', terminalInvoice, batch: six(batch), payer: sale.payer, gross: sale.gross, frameHash: frameHash(`void ${terminalInvoice} ${trace}`) };
      };
      if (voidAnswersLate) {
        voidAnswersLate = false;
        lateVoids.set(terminalInvoice, finish());
        return Promise.resolve(unresolved('no answer'));
      }
      if (voidConfirmed) {
        voidConfirmed = false;
        return Promise.resolve(finish());
      }
      if (!waitForStaff) return Promise.resolve({ outcome: 'not finished' });
      return new Promise<VoidAnswer>((answer) => {
        waitingVoid = () => {
          answer(finish());
        };
      });
    },
    hearVoid: ({ terminalInvoice }) => {
      const late = lateVoids.get(terminalInvoice);
      lateVoids.delete(terminalInvoice);
      return Promise.resolve(late ?? unresolved('no answer'));
    },
    refund({ refundId, amount, echoTag }) {
      if (linkDown()) return Promise.resolve(notSent('link down'));
      sent.push({ kind: 'refund', refundId, amount, echoTag });
      return Promise.resolve({ outcome: 'refunded', approval: approve(amount, `refund ${refundId}`) });
    },
    closeBatch() {
      if (linkDown()) return Promise.resolve(notSent('link down'));
      sent.push({ kind: 'close batch' });
      return Promise.resolve({ outcome: 'closed', terminalId: TERMINAL_ID, merchantId: MERCHANT_ID, batch: six(batch++) });
    },
    probe: () => Promise.resolve(linkDown() ? { reachable: false, why: 'no device' } : { reachable: true }),
    reaches() {
      return SCRIPTS[scenario].link === 'up';
    },
    releaseLate() {
      for (const [attemptId, { answer, held }] of attempts) if (held !== undefined) attempts.set(attemptId, { answer, resolves: held });
    },
    confirmVoid() {
      const waiting = waitingVoid;
      waitingVoid = undefined;
      if (waiting !== undefined) waiting();
      else voidConfirmed = true;
    },
    voidsWaitForStaff() {
      waitForStaff = true;
    },
    voidLate() {
      voidAnswersLate = true;
    },
    arm(armed) {
      if (!Object.hasOwn(SCRIPTS, armed)) throw new Error(`the card terminal emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => [...sent],
    state: () => ({ scenario, nextInvoice, nextTrace, batch, attempts: Object.fromEntries(attempts), voided: [...voided], sent: [...sent], voidConfirmed, voidLate: voidAnswersLate, lateVoids: Object.fromEntries(lateVoids) }),
    reset() {
      scenario = 'approve';
      nextInvoice = 1;
      nextTrace = 1;
      batch = 1;
      attempts = new Map();
      voided = new Set();
      sent = [];
      voidConfirmed = false;
      voidAnswersLate = false;
      lateVoids.clear();
    },
  };
}

export const emulator = defineEmulator({
  seam: cardTerminal,
  traits: cardTerminalTraits,
  create: (restored?: CardTerminalEmulatorState) => cardTerminalEmulator(restored),
  state: (emulator: CardTerminalEmulator) => emulator.state(),
  feed: {
    value: "'late': the terminal answers the sales it held under late-answer-after-abandon, late-decline, late-amount-differs or late-no-card; 'void-confirmed': staff finish the next void at the terminal; 'void-late': staff finish the next void after the station stopped waiting",
    give: (emulator: CardTerminalEmulator, value: string) => {
      if (value === 'late') emulator.releaseLate();
      else if (value === 'void-confirmed') emulator.confirmVoid();
      else if (value === 'void-late') emulator.voidLate();
      else throw new Error(`the card terminal emulator takes 'late', 'void-confirmed' or 'void-late', not '${value}'`);
    },
  },
});
