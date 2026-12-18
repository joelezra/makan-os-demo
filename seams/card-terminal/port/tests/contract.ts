import { describe, expect, it } from 'vitest';
import { sen } from '@makan/contracts';
import type { AttemptId, CardTerminalAdapter, ChargeAnswer, ChargeRequest, ResolveRequest, TerminalApproval, VoidRequest } from '../index.ts';

/**
 * The port's contract, for every card terminal adapter: the emulator
 * (emulator/tests/emulator.test.ts) and the GHL adapter on a scripted line run
 * these same cases, so an adapter is right when they hold (payments T2, T6,
 * T7, T11, T17). What a case asks of the terminal is a scenario of the port;
 * the subject scripts it its own way (the emulator arms it, a fake line queues
 * the terminal's recorded answer).
 */
export type ContractScenario =
  | 'approve'
  | 'wallet-approve'
  | 'decline'
  | 'card-not-presented'
  | 'terminal-offline'
  | 'check-digit-rejected'
  | 'timeout'
  | 'late-answer'
  | 'cable-unplugged-before';

export interface TerminalUnderTest {
  readonly terminal: CardTerminalAdapter;
  /** What the terminal does with the requests that follow. */
  arm(scenario: ContractScenario): void;
  /** Staff finish the next void at the terminal (its host menu, then OK). Without it a void ends not finished. */
  staffFinishVoid(): void;
  /** How many requests the adapter has written to the terminal so far. */
  writes(): number;
  /** The same terminal and line after the station app restarts: a fresh adapter, nothing of the old one's memory but what the line and the terminal still hold. */
  restart(): TerminalUnderTest;
}

/** A fresh terminal with an open batch, armed to approve. */
export type MakeTerminal = () => TerminalUnderTest;

const charge = (attempt: string, amount = 1250): ChargeRequest => ({ attemptId: attempt as AttemptId, amount: sen(amount), echoTag: 'A1B2' });
/** The attempt as its persisted `payment attempted` tells `resolve` of it. */
const lost = (attempt: string, amount = 1250): ResolveRequest => ({ attemptId: attempt as AttemptId, amount: sen(amount), echoTag: 'A1B2' });
const voidOf = (approval: TerminalApproval): VoidRequest => ({ attemptId: `void-${approval.terminalInvoice}` as AttemptId, terminalInvoice: approval.terminalInvoice, amount: approval.gross, echoTag: 'V1V2' });
const approvalIn = (answer: ChargeAnswer): TerminalApproval => {
  if (answer.outcome !== 'approved') throw new Error(`expected an approval, got ${answer.outcome}`);
  return answer.approval;
};

export function terminalContract(name: string, make: MakeTerminal): void {
  const armed = (scenario: ContractScenario) => {
    const subject = make();
    subject.arm(scenario);
    return subject;
  };

  describe(`${name}: the port's contract`, () => {
    it('declares a rail that answers by itself in a bounded time and never stores and forwards', () => {
      const { declared } = make().terminal;
      expect(declared.railTimeoutMs).toBeGreaterThan(0);
      expect(declared.cardWaitMs).toBeGreaterThan(0);
      expect(['live', 'test', 'emulator']).toContain(declared.mode);
      expect(declared.capabilities.storeAndForward).toBe(false);
    });

    it('approve: approved for the amount asked, a card named by its scheme and exactly 4 last digits', async () => {
      const { terminal } = make();
      const approval = approvalIn(await terminal.charge(charge('a1', 1250)));
      expect(approval).toMatchObject({ requested: 1250, gross: 1250, responseCode: '00', payer: { kind: 'card' } });
      expect(approval.payer.kind === 'card' && /^\d{4}$/.test(approval.payer.last4)).toBe(true);
      expect(approval.terminalInvoice).toMatch(/^\d+$/);
      expect(approval.frameHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('wallet-approve: approved and paid by a wallet, with its name and reference and no approval code', async () => {
      const { terminal } = armed('wallet-approve');
      const approval = approvalIn(await terminal.charge(charge('a1', 800)));
      expect(approval).toMatchObject({ requested: 800, gross: 800, approvalCode: undefined, payer: { kind: 'wallet' } });
      expect(approval.payer.kind === 'wallet' && approval.payer.walletName.length > 0 && approval.payer.walletReference.length > 0).toBe(true);
    });

    it('writes a charge once: a second charge of the same attempt is refused before anything is written (T2)', async () => {
      const subject = make();
      await subject.terminal.charge(charge('a1'));
      const before = subject.writes();
      await expect(subject.terminal.charge(charge('a1'))).rejects.toThrow("attempt 'a1' was already charged");
      expect(subject.writes()).toBe(before);
    });

    it('decline: declined with the host code verbatim', async () => {
      const { terminal } = armed('decline');
      const answer = await terminal.charge(charge('a1'));
      expect(answer.outcome === 'declined' && answer.decline.kind === 'host' && /^\d\d$/.test(answer.decline.code)).toBe(true);
    });

    it('card-not-presented: declined, nothing presented', async () => {
      const { terminal } = armed('card-not-presented');
      expect(await terminal.charge(charge('a1'))).toEqual({ outcome: 'declined', decline: { kind: 'nothing presented', presented: undefined } });
    });

    it('terminal-offline: unresolved on a bank timeout, never declined', async () => {
      const { terminal } = armed('terminal-offline');
      expect(await terminal.charge(charge('a1'))).toEqual({ outcome: 'unresolved', why: 'bank timeout' });
    });

    it('check-digit-rejected: not sent', async () => {
      const { terminal } = armed('check-digit-rejected');
      expect(await terminal.charge(charge('a1'))).toEqual({ outcome: 'not sent', why: 'check digit rejected' });
    });

    it('timeout: unresolved with no answer, and resolving it never writes the sale again (T6, T7)', async () => {
      const subject = armed('timeout');
      expect(await subject.terminal.charge(charge('a1'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
      const written = subject.writes();
      expect(await subject.terminal.resolve(lost('a1'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
      expect(await subject.terminal.resolve(lost('a1'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
      expect(subject.writes()).toBe(written);
    });

    it('late-answer: unresolved, then resolve returns the approval the terminal made, the same each time', async () => {
      const subject = armed('late-answer');
      expect(await subject.terminal.charge(charge('a1', 900))).toEqual({ outcome: 'unresolved', why: 'no answer' });
      const written = subject.writes();
      const late = await subject.terminal.resolve(lost('a1', 900));
      expect(approvalIn(late)).toMatchObject({ requested: 900, gross: 900 });
      expect(await subject.terminal.resolve(lost('a1', 900))).toEqual(late);
      expect(subject.writes()).toBe(written);
    });

    it('late-answer after a restart: the approval the terminal sends binds to the attempt resolve names, and nothing is written again (T7a, T9b)', async () => {
      const before = armed('late-answer');
      expect(await before.terminal.charge(charge('a1', 900))).toEqual({ outcome: 'unresolved', why: 'no answer' });
      const written = before.writes();
      const after = before.restart();
      expect(approvalIn(await after.terminal.resolve(lost('a1', 900)))).toMatchObject({ requested: 900, gross: 900 });
      expect(after.writes()).toBe(written);
    });

    it('calls an attempt it never saw station restarted', async () => {
      const { terminal } = make();
      expect(await terminal.resolve(lost('never'))).toEqual({ outcome: 'unresolved', why: 'station restarted' });
    });

    it('voids by the approval\'s invoice only when staff finish it at the terminal', async () => {
      const subject = make();
      const sale = approvalIn(await subject.terminal.charge(charge('a1')));
      expect(await subject.terminal.void(voidOf(sale))).toEqual({ outcome: 'not finished' });
      subject.staffFinishVoid();
      expect(await subject.terminal.void(voidOf(sale))).toMatchObject({ outcome: 'voided', terminalInvoice: sale.terminalInvoice, gross: sale.gross, payer: { kind: sale.payer.kind } });
    });

    it('cable-unplugged-before: nothing is sent and the probe finds no device', async () => {
      const { terminal } = armed('cable-unplugged-before');
      expect(await terminal.charge(charge('a1'))).toEqual({ outcome: 'not sent', why: 'link down' });
      expect(await terminal.probe()).toMatchObject({ reachable: false });
    });

    it('no answer under any scenario holds a card number or an expiry (T17)', async () => {
      const scenarios: readonly ContractScenario[] = ['approve', 'wallet-approve', 'decline', 'card-not-presented', 'terminal-offline', 'check-digit-rejected', 'timeout', 'late-answer', 'cable-unplugged-before'];
      const answers: unknown[] = [];
      for (const scenario of scenarios) {
        const { terminal } = armed(scenario);
        answers.push(await terminal.charge(charge('a1')), await terminal.resolve(lost('a1')), await terminal.probe());
      }
      const strings: string[] = [];
      const keys: string[] = [];
      const walk = (value: unknown, key: string) => {
        if (typeof value === 'string' && key !== 'frameHash') strings.push(value);
        if (typeof value === 'object' && value !== null) {
          for (const [k, v] of Object.entries(value)) {
            keys.push(k);
            walk(v, k);
          }
        }
      };
      walk(answers, '');
      expect(strings.filter((s) => /\d{13,19}/.test(s))).toEqual([]);
      expect(keys.filter((k) => /expiry|maskedCard|pan|cardNumber|firstSix|bin/i.test(k))).toEqual([]);
    });
  });
}

/** GHL v1.0.17 answer frames as the X990 sends them: the GHL adapter's scripted line, and a feature test that plays a USB line to it. */
export { answer, cardApproved, walletApproved, type AnswerFields } from './ghl-frames.ts';
