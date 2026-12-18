import { describe, expect, it } from 'vitest';
import { tenderAttempts } from '../index.ts';
import { Payer } from '../tender-commands.ts';

type Row = NonNullable<ReturnType<typeof tenderAttempts.apply>>;
type Event = Parameters<typeof tenderAttempts.apply>[1];

/**
 * A void names the sale the terminal voided, by its payer and gross. Terminal
 * invoices repeat over time (000004 on 15 and on 18 Nov at the outlet), so a
 * void keyed by invoice alone could hit another sale: the attempt counts as
 * voided only when what the terminal voided is what it approved (review
 * finding 5).
 */
const card = (scheme: string, schemeName: string, last4: string) => Payer.parse({ kind: 'card', scheme, schemeName, last4 });
const visa = card('visa', 'VISA', '4242');
const wallet = (reference: string, walletName = 'TNGWALLET') => Payer.parse({ kind: 'wallet', walletName, walletReference: reference });

const sent = (payer: Row['payer'], approvedGross: number): Row =>
  ({ attemptId: 'a1', void: 'sent', voidWhy: 'partial approval', payer, approvedGross, terminalInvoice: '000004' }) as unknown as Row;
const voided = (payer: Row['payer'], gross: number): Event =>
  ({ kind: 'tender attempt voided', payload: { attemptId: 'a1', draftId: 'd1', why: 'partial approval', terminalInvoice: '000004', batch: null, payer, gross, frameHash: 'b'.repeat(64) } }) as unknown as Event;
const after = (row: Row, event: Event) => tenderAttempts.apply(row, event).void;

describe('bill-and-receipt a void is checked against the approval it meant', () => {
  it('the same card and the same gross: voided', () => {
    expect(after(sent(visa, 3735), voided(visa, 3735))).toBe('voided');
  });

  it('a wallet is matched by its name and gross: the void carries a reference of its own', () => {
    expect(after(sent(wallet('EPA000980020'), 10), voided(wallet('EPA000980021'), 10))).toBe('voided');
  });

  it('another gross, another card, another kind of payer, or none named: voided, but not matching, for the manager to check', () => {
    expect(after(sent(visa, 3735), voided(visa, 3750))).toBe('voided unmatched');
    expect(after(sent(visa, 3735), voided(card('visa', 'VISA', '1111'), 3735))).toBe('voided unmatched');
    expect(after(sent(visa, 3735), voided(card('mastercard', 'MASTER', '4242'), 3735))).toBe('voided unmatched');
    expect(after(sent(visa, 3735), voided(wallet('EPA000000001'), 3735))).toBe('voided unmatched');
    expect(after(sent(visa, 3735), voided(null, 3735))).toBe('voided unmatched');
  });

  it('a wallet the terminal named in a way no record holds (kept as UNKNOWN) never matches: the manager checks the void', () => {
    expect(after(sent(wallet('EPA000980020', 'UNKNOWN'), 10), voided(wallet('EPA000980021', 'UNKNOWN'), 10))).toBe('voided unmatched');
  });
});
