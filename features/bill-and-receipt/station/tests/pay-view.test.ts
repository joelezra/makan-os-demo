import { describe, expect, it } from 'vitest';
import { payView, type AttemptSeen, type PaymentsSeen } from '../pay-view.ts';

/**
 * What the pay screen shows, read from the draft's payment rows the station
 * holds (the tender runner records the terminal's answers): never from a
 * timer or a local guess, so a restart or a second screen shows the same.
 */
const none: PaymentsSeen = { holding: null, failedPayments: 0, attempts: 0, bill: null, voidNotDone: false };
const attempt = (state: AttemptSeen['state'], rail: 'card' | 'qr' = 'card', more: Partial<AttemptSeen> = {}): AttemptSeen => ({ attemptId: 'a1', rail, state, declined: null, parked: null, presented: null, endedAfter: null, limit: 3, ...more });

describe('the kiosk pay screen, read from the payment rows', () => {
  it('with no attempt it offers card and QR', () => {
    expect(payView(undefined, undefined)).toEqual({ at: 'choosing' });
    expect(payView(none, undefined)).toEqual({ at: 'choosing' });
  });

  it('while an attempt is in flight it waits on that rail; a parked one shows the parked screen', () => {
    expect(payView({ ...none, holding: { attemptId: 'a1', state: 'in flight' }, attempts: 1 }, attempt('in flight'))).toEqual({ at: 'waiting', rail: 'card' });
    expect(payView({ ...none, holding: { attemptId: 'a1', state: 'in flight' }, attempts: 1 }, attempt('in flight', 'qr'))).toEqual({ at: 'waiting', rail: 'qr' });
    expect(payView({ ...none, holding: { attemptId: 'a1', state: 'parked' }, attempts: 1 }, attempt('parked', 'card', { parked: 'no answer' }))).toEqual({ at: 'parked', about: 'unknown' });
  });

  it('a parked attempt says what the terminal said: a QR shown (the wallet may still pay), the bank not answering (BT), or nothing the kiosk could read', () => {
    const parked = (why: NonNullable<AttemptSeen['parked']>) => payView({ ...none, holding: { attemptId: 'a1', state: 'parked' }, attempts: 1 }, attempt('parked', 'card', { parked: why }));
    expect(parked('wallet presented')).toEqual({ at: 'parked', about: 'wallet' });
    expect(parked('bank timeout')).toEqual({ at: 'parked', about: 'bank' });
    for (const why of ['no answer', 'link lost after send', 'answer unreadable', 'station restarted'] as const) expect(parked(why)).toEqual({ at: 'parked', about: 'unknown' });
  });

  it('a terminal that gave up after refusing a card says the card was refused, not that none was read', () => {
    expect(payView({ ...none, attempts: 1, failedPayments: 1 }, attempt('declined', 'card', { declined: 'nothing presented', presented: 'card' }))).toMatchObject({ at: 'not paid', why: 'card refused' });
    expect(payView({ ...none, attempts: 1, failedPayments: 1 }, attempt('declined', 'card', { declined: 'nothing presented' }))).toMatchObject({ at: 'not paid', why: 'nothing presented' });
  });

  it('an approval it did not keep whose void was not done offers no other payment: the diner waits for the manager', () => {
    expect(payView({ ...none, attempts: 1, voidNotDone: true }, attempt('declined', 'card', { declined: 'partial approval' }))).toEqual({ at: 'void not done' });
  });

  it('a bill means paid, with its receipt number', () => {
    expect(payView({ ...none, attempts: 1, bill: { receiptNumber: 'U1-20261118-0001' } }, attempt('confirmed'))).toEqual({ at: 'paid', receiptNumber: 'U1-20261118-0001' });
  });

  it('after a decline or a frame never sent it says so, on which rail, and how many failed payments the order has left', () => {
    expect(payView({ ...none, attempts: 1, failedPayments: 1 }, attempt('declined', 'card', { declined: 'declined' }))).toEqual({ at: 'not paid', attemptId: 'a1', why: 'declined', rail: 'card', left: 2, max: 3 });
    expect(payView({ ...none, attempts: 2, failedPayments: 2 }, attempt('declined', 'qr', { declined: 'nothing presented' }))).toEqual({ at: 'not paid', attemptId: 'a1', why: 'nothing presented', rail: 'qr', left: 1, max: 3 });
    expect(payView({ ...none, attempts: 1 }, attempt('not sent'))).toEqual({ at: 'not paid', attemptId: 'a1', why: 'not sent', rail: 'card', left: 3, max: 3 });
  });

  it('the decline that ended the order ends the screen: nothing more to pay (T4)', () => {
    expect(payView({ ...none, attempts: 3, failedPayments: 3 }, attempt('declined', 'card', { declined: 'declined', endedAfter: 3 }))).toEqual({ at: 'order ended', tries: 3 });
  });

  it("counts the tries left from the limit the last attempt carried: at 5, one failure leaves 4 of 5", () => {
    expect(payView({ ...none, attempts: 1, failedPayments: 1 }, attempt('declined', 'card', { declined: 'declined', limit: 5 }))).toEqual({ at: 'not paid', attemptId: 'a1', why: 'declined', rail: 'card', left: 4, max: 5 });
  });

  it('a count at the limit with no decline that ended the order leaves one try: the next failure ends it', () => {
    expect(payView({ ...none, attempts: 3, failedPayments: 3 }, attempt('declined', 'card', { declined: 'declined' }))).toEqual({ at: 'not paid', attemptId: 'a1', why: 'declined', rail: 'card', left: 1, max: 3 });
  });
});
