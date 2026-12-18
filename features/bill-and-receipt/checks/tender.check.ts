import type { StaffId, StationId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const kiosk = { kind: 'device', stationId: 'u1' as StationId } as const;
const runtime = { kind: 'system', process: 'tender runtime' } as const;
const manager = { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2' as StaffId, role: 'owner' } as const;
const draft = '0192a1b2-0000-7000-8000-00000000d001';
const attempt = '0192a1b2-0000-7000-8000-00000000e001';
const service = { buzzer: 12, clips: [31], dining: 'dine in' as const };
const terminal = { railTimeoutMs: 90_000, adapter: { brand: 'emulator' as const, mode: 'emulator' as const } };
const noAnswer = { outcome: 'unresolved' as const, why: 'no answer' as const };
const notFinished = { outcome: 'not finished' as const };
const givenBack = { kind: 'given back' as const, discount: { kind: 'voucher' as const, voucherId: '0192a1b2-0000-7000-8000-0000000a0c10' }, answer: { outcome: 'accepted' as const } };
const notCharged = { outcome: 'not charged' as const, seenOn: 'transaction history' as const };
const appliedCheck = { checkId: '0192a1b2-0000-7000-8000-00000000c105', attemptId: attempt, manager: manager.staffId, checkedAt: '2026-11-18T12:10:00+08:00', finding: notCharged };
const refused = { effect: 'card charge', settling: { eventId: '0192a1b2-0000-7000-8000-0000000000e1', kind: 'payment attempted' }, command: 'record rail answer', refusal: 'answer for another attempt' };

/**
 * The tender is decided at the kiosk that holds the draft and talks to the
 * card terminal: the cloud refuses every tender command as decided at the
 * station, so no payment can be made or closed from anywhere else. Nobody
 * types a payment outcome: a manager never answers, resolves, abandons or
 * voids one. A manager resolves one only with a terminal check, what the
 * card terminal itself shows (payments T7a, T9a): they record it in the
 * command center (`record terminal check`: approved with the terminal's
 * invoice and approval code, not charged, or voided by hand at the terminal,
 * never an amount), and the kiosk that holds the attempt applies it as its
 * tender runtime (`apply terminal check`), recording the manager, why and
 * the evidence. The
 * manager's retry from the PIN menu (11.46) is still pending, tracked in
 * issue #298: the kiosk has no staff PIN yet (payments.md T1, T7).
 */
export const tenderChecks = defineChecks(feature, (check) => [
  check("a manager's tax registration for an outlet the group does not have is refused, and the settings show", { writes: true }, async (t) => {
    t.expect(await t.run('set tax registration', { outletId: '0192a1b2-0000-7000-8000-00000000dead', registered: false })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(Array.isArray(await t.show('tax-registrations'))).toBe(true);
  }),

  check("only staff set an outlet's failed payment limit: the kiosk may not, an outlet the group does not have is refused, and the limits show", { writes: true }, async (t) => {
    t.expect((await t.run('set failed payment limit', { outletId: '0192a1b2-0000-7000-8000-00000000dead', limit: 2 }, kiosk)).outcome).toBe('not allowed');
    t.expect(await t.run('set failed payment limit', { outletId: '0192a1b2-0000-7000-8000-00000000dead', limit: 2 })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(Array.isArray(await t.show('failed-payment-limits'))).toBe(true);
  }),

  check('a tender command sent to the cloud is refused there: only the kiosk with the terminal decides a payment', { writes: true }, async (t) => {
    const decidedAtTheStation = { outcome: 'refused', refusal: 'decided at the station' };
    t.expect(await t.run('start tender attempt', { draftId: draft, rail: 'card', service, terminal }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('record rail answer', { attemptId: attempt, answer: noAnswer }, runtime)).toEqual(decidedAtTheStation);
    t.expect(await t.run('resolve attempt', { attemptId: attempt, answer: noAnswer }, runtime)).toEqual(decidedAtTheStation);
    t.expect(await t.run('abandon attempt', { attemptId: attempt }, runtime)).toEqual(decidedAtTheStation);
    t.expect(await t.run('send void', { attemptId: attempt, why: 'abandoned' }, runtime)).toEqual(decidedAtTheStation);
    t.expect(await t.run('record void answer', { attemptId: attempt, answer: notFinished }, runtime)).toEqual(decidedAtTheStation);
    t.expect(await t.run('record refused answer', { attemptId: attempt, refused }, runtime)).toEqual(decidedAtTheStation);
    t.expect(await t.run('record voucher answer', { draftId: draft, told: givenBack }, runtime)).toEqual(decidedAtTheStation);
    t.expect(await t.run('confirm zero bill', { draftId: draft, service }, kiosk)).toEqual(decidedAtTheStation);
    t.expect(await t.run('apply terminal check', appliedCheck, runtime)).toEqual(decidedAtTheStation);
    t.expect(Array.isArray(await t.show('tender-attempts'))).toBe(true);
    t.expect(Array.isArray(await t.show('draft-payments'))).toBe(true);
    t.expect(Array.isArray(await t.show('receipt-counters'))).toBe(true);
    t.expect(Array.isArray(await t.show('payment-follow-ups'))).toBe(true);
  }),

  check("nobody records a payment outcome by hand: a manager cannot answer, resolve, abandon or void a payment, nor say its answer was refused, nor apply a terminal check, which the kiosk's tender runtime applies, and a kiosk cannot abandon or void one", { writes: true }, async (t) => {
    t.expect((await t.run('record rail answer', { attemptId: attempt, answer: noAnswer }, manager)).outcome).toBe('not allowed');
    t.expect((await t.run('resolve attempt', { attemptId: attempt, answer: noAnswer }, manager)).outcome).toBe('not allowed');
    t.expect((await t.run('abandon attempt', { attemptId: attempt }, manager)).outcome).toBe('not allowed');
    t.expect((await t.run('send void', { attemptId: attempt, why: 'abandoned' }, manager)).outcome).toBe('not allowed');
    t.expect((await t.run('record void answer', { attemptId: attempt, answer: notFinished }, manager)).outcome).toBe('not allowed');
    t.expect((await t.run('record refused answer', { attemptId: attempt, refused }, manager)).outcome).toBe('not allowed');
    t.expect((await t.run('record voucher answer', { draftId: draft, told: givenBack }, manager)).outcome).toBe('not allowed');
    t.expect((await t.run('record voucher answer', { draftId: draft, told: givenBack }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('abandon attempt', { attemptId: attempt }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('record void answer', { attemptId: attempt, answer: notFinished }, kiosk)).outcome).toBe('not allowed');
    t.expect((await t.run('start tender attempt', { draftId: draft, rail: 'card', service, terminal }, manager)).outcome).toBe('not allowed');
    t.expect((await t.run('apply terminal check', appliedCheck, manager)).outcome).toBe('not allowed');
    t.expect((await t.run('apply terminal check', appliedCheck, kiosk)).outcome).toBe('not allowed');
  }),

  check("a manager records a terminal check in the command center, for a kiosk of an outlet the group has; the kiosk may not record one, and the terminal checks a kiosk holds show",{ writes: true }, async (t) => {
    t.expect(await t.run('record terminal check', { outletId: '0192a1b2-0000-7000-8000-00000000dead', stationId: 'u1', attemptId: attempt, finding: notCharged })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect((await t.run('record terminal check', { outletId: '0192a1b2-0000-7000-8000-00000000dead', stationId: 'u1', attemptId: attempt, finding: notCharged }, kiosk)).outcome).toBe('not allowed');
    t.expect(Array.isArray(await t.show('terminal-checks'))).toBe(true);
  }),
]);
