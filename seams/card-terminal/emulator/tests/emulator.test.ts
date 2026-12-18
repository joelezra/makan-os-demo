import { describe, expect, it } from 'vitest';
import { sen } from '@makan/contracts';
import { CARD_TERMINAL_SCENARIOS, type AttemptId, type CardTerminalAdapter, type ChargeRequest } from '../../port/index.ts';
import { terminalContract, type TerminalUnderTest } from '../../port/tests/contract.ts';
import { cardTerminalEmulator, emulator } from '../index.ts';

/**
 * The emulator stands in for the terminal in every automated test and drill,
 * so its script is a contract of its own (fnb-pos docs/spec/payments.md
 * section 5, "Emulator scenarios").
 */
const id = (value: string) => value as AttemptId;
const lost = (value: string, amount = 1250) => ({ attemptId: id(value), echoTag: 'A1B2', amount: sen(amount) });
const charge = (attempt: string, amount = 1250): ChargeRequest => ({ attemptId: id(attempt), amount: sen(amount), echoTag: 'A1B2' });
const voidOf = (terminalInvoice: string, amount = 1250) => ({ attemptId: id(`void-${terminalInvoice}`), terminalInvoice, amount: sen(amount), echoTag: 'V1V2' });
const refundOf = (amount: number) => ({ refundId: 'r1', amount: sen(amount), echoTag: 'R1R2' });

const approvalOf = async (terminal: CardTerminalAdapter, request: ChargeRequest) => {
  const answer = await terminal.charge(request);
  if (answer.outcome !== 'approved') throw new Error(`expected an approval, got ${answer.outcome}`);
  return answer.approval;
};

const underTest = (terminal: ReturnType<typeof cardTerminalEmulator>): TerminalUnderTest => ({
  terminal,
  arm: (scenario) => {
    terminal.arm(scenario);
  },
  staffFinishVoid: () => {
    terminal.confirmVoid();
  },
  writes: () => terminal.observed().length,
  // A restart keeps only what the emulator's state file holds, as the station keeps it.
  restart: () => underTest(emulator.create(JSON.parse(JSON.stringify(emulator.state(terminal))) as ReturnType<typeof terminal.state>)),
});
terminalContract('card terminal emulator', () => underTest(cardTerminalEmulator()));

describe('card terminal emulator', () => {
  it('declares an emulator rail with no status query and the spec timeout', () => {
    expect(cardTerminalEmulator().declared).toEqual({
      railBrand: 'emulator',
      mode: 'emulator',
      railTimeoutMs: 90_000,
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
    });
  });

  it('approve: approves the whole amount on a fixed terminal, merchant and batch', async () => {
    const terminal = cardTerminalEmulator();
    const answer = await terminal.charge(charge('a1', 1250));
    expect(answer).toEqual({
      outcome: 'approved',
      approval: {
        terminalId: 'EMU00001',
        merchantId: 'EMUMERCHANT0001',
        batch: '000001',
        terminalInvoice: '000001',
        trace: '000001',
        approvalCode: 'EMU001',
        payer: { kind: 'card', scheme: 'visa', schemeName: 'VISA', last4: '4242' },
        requested: 1250,
        gross: 1250,
        net: 1250,
        responseCode: '00',
        frameHash: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown,
      },
    });
    expect(await terminal.probe()).toEqual({ reachable: true });
  });

  it('approve: the terminal invoice and trace increment per approval, each with its own frame hash', async () => {
    const terminal = cardTerminalEmulator();
    const first = await approvalOf(terminal, charge('a1'));
    const second = await approvalOf(terminal, charge('a2', 800));
    expect([first.terminalInvoice, first.trace, first.approvalCode]).toEqual(['000001', '000001', 'EMU001']);
    expect([second.terminalInvoice, second.trace, second.approvalCode, second.gross]).toEqual(['000002', '000002', 'EMU002', 800]);
    expect(second.frameHash).not.toBe(first.frameHash);
  });

  it('decline: declined with host code 05', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('decline');
    expect(await terminal.charge(charge('a1'))).toEqual({ outcome: 'declined', decline: { kind: 'host', code: '05' } });
  });

  it('terminal-offline: unresolved on a bank timeout, and resolve stays unresolved', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('terminal-offline');
    expect(await terminal.charge(charge('a1'))).toEqual({ outcome: 'unresolved', why: 'bank timeout' });
    expect(await terminal.resolve(lost('a1'))).toEqual({ outcome: 'unresolved', why: 'bank timeout' });
  });

  it('check-digit-rejected: not sent, so nothing reached the terminal', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('check-digit-rejected');
    expect(await terminal.charge(charge('a1'))).toEqual({ outcome: 'not sent', why: 'check digit rejected' });
    expect(terminal.observed()).toEqual([]);
  });

  it('late-answer: unresolved, then every resolve returns the one approval the terminal made', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('late-answer');
    expect(await terminal.charge(charge('a1', 900))).toEqual({ outcome: 'unresolved', why: 'no answer' });
    const late = await terminal.resolve(lost('a1'));
    expect(late).toMatchObject({ outcome: 'approved', approval: { terminalInvoice: '000001', gross: 900, net: 900, requested: 900 } });
    expect(await terminal.resolve(lost('a1'))).toEqual(late);
    terminal.arm('approve');
    expect((await approvalOf(terminal, charge('a2'))).terminalInvoice).toBe('000002');
  });

  it('wallet-approve: approved in full by a Touch \'n Go wallet, naming it and its reference, with no approval code', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('wallet-approve');
    const first = await approvalOf(terminal, charge('a1', 1250));
    const second = await approvalOf(terminal, charge('a2', 800));
    expect(first).toMatchObject({ approvalCode: undefined, payer: { kind: 'wallet', walletName: 'TNGWALLET', walletReference: 'EPA000000001' }, requested: 1250, gross: 1250, net: 1250 });
    expect(second.payer).toEqual({ kind: 'wallet', walletName: 'TNGWALLET', walletReference: 'EPA000000002' });
  });

  it('amount-differs: approved by card for 15 sen less than asked, both amounts on the approval', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('amount-differs');
    expect(await approvalOf(terminal, charge('a1', 3752))).toMatchObject({ payer: { kind: 'card' }, requested: 3752, gross: 3737, net: 3737 });
  });

  it('late-answer-after-abandon: unresolved and stays so until fed late, then resolve returns the held approval, which can be voided', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('late-answer-after-abandon');
    expect(await terminal.charge(charge('a1', 900))).toEqual({ outcome: 'unresolved', why: 'no answer' });
    expect(await terminal.resolve(lost('a1'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
    expect(await terminal.resolve(lost('a1'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
    terminal.confirmVoid();
    expect(await terminal.void(voidOf('000001', 900))).toEqual({ outcome: 'refused', code: '12' });
    emulator.feed?.give(terminal, 'late');
    const late = await terminal.resolve(lost('a1'));
    expect(late).toMatchObject({ outcome: 'approved', approval: { terminalInvoice: '000001', requested: 900, gross: 900 } });
    expect(await terminal.resolve(lost('a1'))).toEqual(late);
    expect(() => {
      emulator.feed?.give(terminal, 'now');
    }).toThrow("takes 'late', 'void-confirmed' or 'void-late', not 'now'");
  });

  it('late-decline and late-amount-differs hold a decline or a short approval until fed late, as a parked sale heard at last', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('late-decline');
    expect(await terminal.charge(charge('a1', 900))).toEqual({ outcome: 'unresolved', why: 'no answer' });
    terminal.arm('late-amount-differs');
    expect(await terminal.charge(charge('a2', 900))).toEqual({ outcome: 'unresolved', why: 'no answer' });
    expect(await terminal.resolve(lost('a1'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
    emulator.feed?.give(terminal, 'late');
    expect(await terminal.resolve(lost('a1'))).toEqual({ outcome: 'declined', decline: { kind: 'host', code: '05' } });
    expect(await terminal.resolve(lost('a2'))).toMatchObject({ outcome: 'approved', approval: { requested: 900, gross: 885 } });
  });

  it('wallet-shown parks as a wallet presented; late-no-card holds a CT until fed late', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('wallet-shown');
    expect(await terminal.charge(charge('a1', 900))).toEqual({ outcome: 'unresolved', why: 'wallet presented' });
    terminal.arm('late-no-card');
    expect(await terminal.charge(charge('a2', 900))).toEqual({ outcome: 'unresolved', why: 'no answer' });
    expect(await terminal.resolve(lost('a2'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
    emulator.feed?.give(terminal, 'late');
    expect(await terminal.resolve(lost('a2'))).toEqual({ outcome: 'declined', decline: { kind: 'nothing presented', presented: undefined } });
  });

  it('a state kept when a held answer was a bare approval still releases it', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('late-answer-after-abandon');
    await terminal.charge(charge('a1', 900));
    const kept = terminal.state();
    const held = kept.attempts['a1']?.held;
    const old = { ...kept, attempts: { a1: { ...kept.attempts['a1'], held: held?.outcome === 'approved' ? held.approval : undefined } } } as unknown as Parameters<typeof cardTerminalEmulator>[0];
    const restored = cardTerminalEmulator(old);
    restored.releaseLate();
    expect(await restored.resolve(lost('a1'))).toMatchObject({ outcome: 'approved', approval: { requested: 900, gross: 900 } });
  });

  it('cable-unplugged-before: nothing is sent and the probe finds no device until re-armed', async () => {
    const terminal = cardTerminalEmulator();
    const sale = await approvalOf(terminal, charge('a1'));
    terminal.arm('cable-unplugged-before');
    const before = terminal.observed().length;
    expect(await terminal.charge(charge('a2'))).toEqual({ outcome: 'not sent', why: 'link down' });
    expect(await terminal.void(voidOf(sale.terminalInvoice))).toEqual({ outcome: 'not sent', why: 'link down' });
    expect(await terminal.refund(refundOf(500))).toEqual({ outcome: 'not sent', why: 'link down' });
    expect(await terminal.closeBatch()).toEqual({ outcome: 'not sent', why: 'link down' });
    expect(await terminal.probe()).toEqual({ reachable: false, why: 'no device' });
    expect(terminal.observed()).toHaveLength(before);
    terminal.arm('approve');
    expect(await terminal.probe()).toEqual({ reachable: true });
  });

  it('resolve repeats an answer it gave, and calls an attempt it never saw station restarted', async () => {
    const terminal = cardTerminalEmulator();
    const approved = await terminal.charge(charge('a1'));
    terminal.arm('decline');
    const declined = await terminal.charge(charge('a2'));
    expect(await terminal.resolve(lost('a1'))).toEqual(approved);
    expect(await terminal.resolve(lost('a2'))).toEqual(declined);
    expect(await terminal.resolve(lost('never'))).toEqual({ outcome: 'unresolved', why: 'station restarted' });
  });

  it('a void nobody confirms at the terminal ends not finished and voids nothing; a confirmed one voids, and the confirmation is spent', async () => {
    const terminal = cardTerminalEmulator();
    const sale = await approvalOf(terminal, charge('a1'));
    expect(await terminal.void(voidOf(sale.terminalInvoice))).toEqual({ outcome: 'not finished' });
    emulator.feed?.give(terminal, 'void-confirmed');
    expect(await terminal.void(voidOf(sale.terminalInvoice))).toMatchObject({ outcome: 'voided', terminalInvoice: sale.terminalInvoice });
    const next = await approvalOf(terminal, charge('a2'));
    expect(await terminal.void(voidOf(next.terminalInvoice))).toEqual({ outcome: 'not finished' });
  });

  it('for the demo, a void waits on the terminal for staff, who finish it there (host, then OK); one they never finish stays waiting', async () => {
    const terminal = cardTerminalEmulator();
    terminal.voidsWaitForStaff();
    const sale = await approvalOf(terminal, charge('a1'));
    let answer: unknown;
    const waiting = terminal.void(voidOf(sale.terminalInvoice)).then((heard) => (answer = heard));
    await Promise.resolve();
    expect(answer).toBeUndefined();
    expect(terminal.observed().filter((sent) => sent.kind === 'void')).toHaveLength(1);
    terminal.confirmVoid();
    await waiting;
    expect(answer).toMatchObject({ outcome: 'voided', terminalInvoice: sale.terminalInvoice });
    // The confirmation finished that void only.
    const next = await approvalOf(terminal, charge('a2'));
    let later: unknown;
    void terminal.void(voidOf(next.terminalInvoice)).then((heard) => (later = heard));
    await Promise.resolve();
    expect(later).toBeUndefined();
  });

  it('voids a sale of the open batch once, then refuses it, and refuses an invoice it never approved', async () => {
    const terminal = cardTerminalEmulator();
    const sale = await approvalOf(terminal, charge('a1'));
    terminal.arm('decline');
    terminal.confirmVoid();
    expect(await terminal.void(voidOf(sale.terminalInvoice))).toEqual({
      outcome: 'voided',
      terminalInvoice: sale.terminalInvoice,
      batch: sale.batch,
      payer: sale.payer,
      gross: sale.gross,
      frameHash: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown,
    });
    terminal.confirmVoid();
    expect(await terminal.void(voidOf(sale.terminalInvoice))).toEqual({ outcome: 'refused', code: '12' });
    terminal.confirmVoid();
    expect(await terminal.void(voidOf('999999'))).toEqual({ outcome: 'refused', code: '12' });
  });

  it('the void takes a trace of its own, so the next sale skips one trace but no invoice', async () => {
    const terminal = cardTerminalEmulator();
    const sale = await approvalOf(terminal, charge('a1'));
    terminal.confirmVoid();
    await terminal.void(voidOf(sale.terminalInvoice));
    const next = await approvalOf(terminal, charge('a2'));
    expect([next.terminalInvoice, next.trace]).toEqual(['000002', '000003']);
  });

  it('a late approval can be voided by its invoice', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('late-answer');
    await terminal.charge(charge('a1'));
    const late = await terminal.resolve(lost('a1'));
    if (late.outcome !== 'approved') throw new Error('expected the late approval');
    terminal.confirmVoid();
    expect(await terminal.void(voidOf(late.approval.terminalInvoice))).toMatchObject({ outcome: 'voided', terminalInvoice: '000001' });
  });

  it('refunds with an approval of its own invoice', async () => {
    const terminal = cardTerminalEmulator();
    const sale = await approvalOf(terminal, charge('a1'));
    const answer = await terminal.refund(refundOf(500));
    expect(answer).toMatchObject({
      outcome: 'refunded',
      approval: { terminalId: 'EMU00001', terminalInvoice: '000002', payer: { kind: 'card', scheme: 'visa', last4: '4242' }, requested: 500, gross: 500, net: 500, responseCode: '00' },
    });
    if (answer.outcome !== 'refunded') throw new Error('expected a refund');
    expect(answer.approval.frameHash).not.toBe(sale.frameHash);
  });

  it('closes the batch with its terminal and merchant, then the next sale is in the next batch and the old one can no longer be voided', async () => {
    const terminal = cardTerminalEmulator();
    const sale = await approvalOf(terminal, charge('a1'));
    expect(await terminal.closeBatch()).toEqual({ outcome: 'closed', terminalId: 'EMU00001', merchantId: 'EMUMERCHANT0001', batch: '000001' });
    expect((await approvalOf(terminal, charge('a2'))).batch).toBe('000002');
    terminal.confirmVoid();
    expect(await terminal.void(voidOf(sale.terminalInvoice))).toEqual({ outcome: 'refused', code: '12' });
  });

  it('observed lists each request that reached the terminal, holding no card data', async () => {
    const terminal = cardTerminalEmulator();
    const sale = await approvalOf(terminal, charge('a1'));
    terminal.arm('check-digit-rejected');
    await terminal.charge(charge('a2'));
    await terminal.void(voidOf(sale.terminalInvoice));
    await terminal.refund(refundOf(300));
    await terminal.closeBatch();
    await terminal.resolve(lost('a1'));
    await terminal.probe();
    expect(terminal.observed()).toEqual([
      { kind: 'charge', attemptId: 'a1', amount: 1250, echoTag: 'A1B2' },
      { kind: 'void', attemptId: 'void-000001', terminalInvoice: '000001', amount: 1250, echoTag: 'V1V2' },
      { kind: 'refund', refundId: 'r1', amount: 300, echoTag: 'R1R2' },
      { kind: 'close batch' },
    ]);
  });

  it('keeps a void staff finish late across a restart: the void answers unresolved, and only the next hearVoid hears it voided (G58, `pos seam card-terminal feed void-late` then later lines)', async () => {
    const through = (terminal: ReturnType<typeof cardTerminalEmulator>) => emulator.create(JSON.parse(JSON.stringify(emulator.state(terminal))) as ReturnType<typeof terminal.state>);
    const terminal = cardTerminalEmulator();
    const sale = await approvalOf(terminal, charge('a1'));
    terminal.voidLate();
    const fed = through(terminal);
    expect(await fed.void(voidOf(sale.terminalInvoice))).toEqual({ outcome: 'unresolved', why: 'no answer' });
    const voidedLate = through(fed);
    expect(await voidedLate.hearVoid(voidOf(sale.terminalInvoice))).toMatchObject({ outcome: 'voided', terminalInvoice: sale.terminalInvoice, gross: sale.gross });
    expect(await through(voidedLate).hearVoid(voidOf(sale.terminalInvoice))).toEqual({ outcome: 'unresolved', why: 'no answer' });
  });

  it('continues from its state as plain JSON: counters, attempts, voids and the armed scenario', async () => {
    const terminal = cardTerminalEmulator();
    const sale = await approvalOf(terminal, charge('a1'));
    terminal.confirmVoid();
    await terminal.void(voidOf(sale.terminalInvoice));
    terminal.arm('late-answer');
    terminal.confirmVoid();
    await terminal.charge(charge('a2'));
    const restored = emulator.create(JSON.parse(JSON.stringify(emulator.state(terminal))) as ReturnType<typeof terminal.state>);
    expect(await restored.resolve(lost('a1'))).toEqual({ outcome: 'approved', approval: sale });
    expect(await restored.resolve(lost('a2'))).toEqual(await terminal.resolve(lost('a2')));
    expect(await restored.void(voidOf(sale.terminalInvoice))).toEqual({ outcome: 'refused', code: '12' });
    expect(await restored.void(voidOf(sale.terminalInvoice))).toEqual({ outcome: 'not finished' });
    expect(await restored.charge(charge('a3'))).toEqual({ outcome: 'unresolved', why: 'no answer' });
    restored.arm('approve');
    const next = await approvalOf(restored, charge('a4'));
    expect([next.terminalInvoice, next.trace]).toEqual(['000004', '000005']);
    expect(restored.observed()).toEqual([
      ...terminal.observed(),
      { kind: 'void', attemptId: 'void-000001', terminalInvoice: '000001', amount: 1250, echoTag: 'V1V2' },
      { kind: 'void', attemptId: 'void-000001', terminalInvoice: '000001', amount: 1250, echoTag: 'V1V2' },
      { kind: 'charge', attemptId: 'a3', amount: 1250, echoTag: 'A1B2' },
      { kind: 'charge', attemptId: 'a4', amount: 1250, echoTag: 'A1B2' },
    ]);
  });

  it('arms every scenario its port declares, refuses any other, and resets to a fresh approve', async () => {
    const terminal = cardTerminalEmulator();
    for (const scenario of CARD_TERMINAL_SCENARIOS) terminal.arm(scenario);
    expect(() => {
      terminal.arm('void-ok' as never);
    }).toThrow("no script for 'void-ok'");
    await terminal.charge(charge('a1'));
    terminal.reset();
    expect(terminal.observed()).toEqual([]);
    expect(await terminal.resolve(lost('a1'))).toEqual({ outcome: 'unresolved', why: 'station restarted' });
    expect((await approvalOf(terminal, charge('a1'))).terminalInvoice).toBe('000001');
  });
});
