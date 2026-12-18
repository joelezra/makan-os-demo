import { describe, expect, it } from 'vitest';
import type { StationContext } from '@makan/contracts';
import { cardTerminalEmulator } from '../../../../seams/card-terminal/emulator/index.ts';
import { cardCharge as declared, railAnswerOf } from '../card-charge.ts';
import { RecordRailAnswer } from '../tender-commands.ts';

if (declared.delivery !== 'at most once') throw new Error('the card charge is at most once');
const cardCharge = declared;

/**
 * The card charge: the station effect that takes a `payment attempted` to the
 * card terminal once, and settles it with the terminal's answer as `record
 * rail answer`. At most once (payments T2, T11): a sale is never sent twice,
 * and a call whose answer was lost settles as unresolved, so the attempt
 * parks (T7). Card and QR alike: the diner pays either on the terminal.
 */
const attemptId = '0192a1b2-0000-7000-8000-00000000a7c1';
const draftId = '0192a1b2-0000-7000-8000-00000000d0a1';
const attempted = (due = 3750) => ({
  eventId: '0192a1b2-0000-7000-8000-0000000e0001',
  kind: 'payment attempted',
  payload: { attemptId, draftId, rail: 'card', bill: { due }, service: { buzzer: 12, clips: [31], dining: 'dine in' }, echoTag: 'A7C1', railTimeoutMs: 90_000, adapter: { brand: 'emulator', mode: 'emulator' }, attemptOnDraft: 1, failedPaymentLimit: 3 },
}) as never;
const at = { context: {} as StationContext, afterCrash: false, sent: () => undefined, rows: () => Promise.reject(new Error('the card charge reads no projection')), give: () => undefined, take: () => Promise.resolve(null), siteOrigin: null };
const answered = (answer: object) => [{ kind: 'record rail answer', body: { attemptId, answer }, key: attemptId }];

describe('bill-and-receipt card charge: one sale to the terminal, its answer recorded', () => {
  it('sends the frozen due once, with the echo tag, and records the approval with no gaps filled', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('approve');
    const settled = await cardCharge.run(attempted(), terminal, at);
    expect(terminal.observed()).toEqual([{ kind: 'charge', attemptId, amount: 3750, echoTag: 'A7C1' }]);
    const [issue] = settled.settled;
    expect(issue?.kind).toBe('record rail answer');
    const answer = (issue?.body as { answer: { outcome: string; approval: Record<string, unknown> } }).answer;
    expect(answer.outcome).toBe('approved');
    expect(answer.approval).toMatchObject({ requested: 3750, gross: 3750, responseCode: '00', payer: { kind: 'card' } });
    // The port says undefined for a field the answer lacks; the command says null. Never a value made up.
    expect(Object.values(answer.approval)).not.toContain(undefined);
  });

  it('a wallet paid by the terminal QR is recorded as the wallet, with no approval code', async () => {
    const terminal = cardTerminalEmulator();
    terminal.arm('wallet-approve');
    const answer = ((await cardCharge.run(attempted(), terminal, at)).settled[0]?.body as { answer: { approval: { payer: { kind: string }; approvalCode: unknown } } }).answer;
    expect(answer.approval.payer.kind).toBe('wallet');
    expect(answer.approval.approvalCode).toBeNull();
  });

  it('a decline, nothing presented or a frame never sent is recorded as the terminal said', async () => {
    for (const [scenario, answer] of [
      ['card-not-presented', { outcome: 'declined', decline: { kind: 'nothing presented', presented: null } }],
      ['cable-unplugged-before', { outcome: 'not sent', why: 'link down' }],
      ['check-digit-rejected', { outcome: 'not sent', why: 'check digit rejected' }],
    ] as const) {
      const terminal = cardTerminalEmulator();
      terminal.arm(scenario);
      expect((await cardCharge.run(attempted(), terminal, at)).settled).toEqual(answered(answer));
    }
  });

  it('with no answer it asks the terminal once more and never sends the sale again; still nothing, and the attempt parks', async () => {
    const late = cardTerminalEmulator();
    late.arm('late-answer');
    const heard = (await cardCharge.run(attempted(), late, at)).settled;
    expect((heard[0]?.body as { answer: { outcome: string } }).answer.outcome).toBe('approved');
    expect(late.observed().filter((sent) => sent.kind === 'charge')).toHaveLength(1);

    const silent = cardTerminalEmulator();
    silent.arm('timeout');
    expect((await cardCharge.run(attempted(), silent, at)).settled).toEqual(answered({ outcome: 'unresolved', why: 'no answer' }));
    expect(silent.observed().filter((sent) => sent.kind === 'charge')).toHaveLength(1);
  });

  it('a call whose answer was lost settles as unresolved with why, so the attempt parks and nothing is sent again', () => {
    expect(cardCharge.lost(attempted(), 'station restarted')).toEqual(answered({ outcome: 'unresolved', why: 'station restarted' }));
    expect(cardCharge.lost(attempted(), 'no answer')).toEqual(answered({ outcome: 'unresolved', why: 'no answer' }));
  });

  it('is at most once, and the terminal it holds after no answer is freed only by an answer for that same attempt', () => {
    expect(cardCharge.delivery).toBe('at most once');
    expect(cardCharge.holdAfterNoAnswerMs).toBe(90_000);
    const confirmed = (forAttempt: string) => ({ kind: 'payment confirmed', payload: { attemptId: forAttempt } }) as never;
    expect(cardCharge.unlocks?.(attempted(), confirmed(attemptId))).toBe(true);
    expect(cardCharge.unlocks?.(attempted(), confirmed('0192a1b2-0000-7000-8000-00000000ffff'))).toBe(false);
  });

  it('keeps what the diner presented on a CT by its card name, cleaned to what a record holds, and drops a name nothing of fits (the decline still stands)', () => {
    const ct = (name: string) => railAnswerOf({ outcome: 'declined', decline: { kind: 'nothing presented', presented: { kind: 'card', name } } });
    expect(ct('VISA')).toEqual({ outcome: 'declined', decline: { kind: 'nothing presented', presented: { kind: 'card', name: 'VISA' } } });
    expect(ct('**VISA**')).toEqual({ outcome: 'declined', decline: { kind: 'nothing presented', presented: { kind: 'card', name: 'VISA' } } });
    expect(ct('****')).toEqual({ outcome: 'declined', decline: { kind: 'nothing presented', presented: null } });
  });

  // G48: an approval means money moved, so whatever the terminal spelled, the answer is one `record rail answer` takes.
  it.each([
    ['a mixed-case wallet', { payer: { kind: 'wallet', walletName: 'GrabPay', walletReference: 'EPA000980020' } }, { payer: { kind: 'wallet', walletName: 'GrabPay', walletReference: 'EPA000980020' } }],
    ['a card name with a dash', { payer: { kind: 'card', scheme: 'mastercard', schemeName: 'MASTER-DEBIT', last4: '4242' } }, { payer: { kind: 'card', schemeName: 'MASTER-DEBIT' } }],
    ['an approval code with a space and a symbol', { approvalCode: 'AB 12#' }, { approvalCode: 'AB 12#' }],
    ['a card name carrying digits', { payer: { kind: 'card', scheme: 'visa', schemeName: 'VISA 1234567890', last4: '1111' } }, { payer: { kind: 'card', schemeName: 'VISA' } }],
    ['a card name holding a number split by spaces', { payer: { kind: 'card', scheme: 'visa', schemeName: '1234 5678 9012 3456', last4: '1111' } }, { payer: { kind: 'card', schemeName: 'UNKNOWN' } }],
    ['a card name of symbols only', { payer: { kind: 'card', scheme: 'unknown', schemeName: '***', last4: '1111' } }, { payer: { kind: 'card', schemeName: 'UNKNOWN' } }],
    ['a lowercase wallet reference', { payer: { kind: 'wallet', walletName: 'TNGWALLET', walletReference: 'epa-0009' } }, { payer: { kind: 'wallet', walletReference: 'UNKNOWN' } }],
    ['a wallet reference holding a card number split by spaces', { payer: { kind: 'wallet', walletName: 'TNGWALLET', walletReference: '9111 1111 1111 1110' } }, { payer: { kind: 'wallet', walletReference: 'UNKNOWN' } }],
    ['a wallet reference that is a card number', { payer: { kind: 'wallet', walletName: 'TNGWALLET', walletReference: '9111111111111110' } }, { payer: { kind: 'wallet', walletReference: 'UNKNOWN' } }],
    ['a wallet reference of digits that is no card number', { payer: { kind: 'wallet', walletName: 'TNGWALLET', walletReference: '4111111111111112' } }, { payer: { kind: 'wallet', walletReference: '4111111111111112' } }],
    ['a wallet name no record holds', { payer: { kind: 'wallet', walletName: 'ACME_PAY', walletReference: 'EPA000980020' } }, { payer: { kind: 'wallet', walletName: 'UNKNOWN' } }],
    ['a card name holding the first six and last four of a card number', { payer: { kind: 'card', scheme: 'visa', schemeName: '4111 11XX 1111', last4: '1111' } }, { payer: { kind: 'card', schemeName: 'UNKNOWN' } }],
    ['a blank batch and a spaced terminal id', { batch: '      ', terminalId: 'T 01', merchantId: 'm-77' }, { batch: null, terminalId: 'T01', merchantId: 'M77' }],
    ['an approval code of control characters', { approvalCode: '\u0001\u0002' }, { approvalCode: null }],
  ] as const)('an approval from %s is recorded, cleaned to what the command holds', async (_name, odd, kept) => {
    const terminal = cardTerminalEmulator();
    terminal.arm('approve');
    const unusual = { ...terminal, charge: async (request: Parameters<typeof terminal.charge>[0]) => {
      const answer = await terminal.charge(request);
      return answer.outcome === 'approved' ? { ...answer, approval: { ...answer.approval, ...odd } as typeof answer.approval } : answer;
    } };
    const [issue] = (await cardCharge.run(attempted(), unusual, at)).settled;
    const body = RecordRailAnswer.schema.parse(issue?.body);
    expect(body.answer).toMatchObject({ outcome: 'approved', approval: kept });
  });
});
