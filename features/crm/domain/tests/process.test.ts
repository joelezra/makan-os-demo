import { afterEach, describe, expect, it, vi } from 'vitest';
import { oneTimeCodeEmulator } from '../../../../seams/one-time-code/emulator/index.ts';
import { memoryRecords, storedEvent } from '@makan/contracts/testing';
import { ONE_TIME_CODE_SCENARIOS } from '../../../../seams/one-time-code/port/index.ts';
import { personaliseEmulator } from '../../../../seams/personalise/emulator/index.ts';
import { PERSONALISE_SCENARIOS } from '../../../../seams/personalise/port/index.ts';
import { hashSignUpCode } from '../decider.ts';
import { CampaignRunStarted, SignUpCodeRequested } from '../events.ts';
import { runCampaign, sendSignUpCode } from '../process.ts';
import { phoneChallenge } from '../records.ts';

/**
 * The process manager template: one test per scenario the seam declares,
 * emulator armed, expected commands asserted. `ONE_TIME_CODE_SCENARIOS` is
 * the single list the drill, the emulator and this test share, so a scenario
 * without an emulator script is caught by `pnpm features check` (F08), not by memory.
 */
const noRows = { get: () => Promise.resolve(undefined), list: () => Promise.resolve([]) };

describe('send-sign-up-code', () => {
  const groupId = '0192a1b2-0000-7000-8000-000000000001';
  const c1 = '0192a1b2-0000-7000-8000-00000000c001';
  const phone = '+60123456789';
  const requested = storedEvent(SignUpCodeRequested, { challengeId: c1, source: 'poster-a', channel: 'sms', card: null }, { groupId, eventId: '0192a1b2-0000-7000-8000-00000000e001' });
  const withChallenge = () =>
    memoryRecords().with(phoneChallenge, groupId, c1, { phone, source: 'poster-a', memberOfPhone: null, memberOfPhoneErased: false, requestedAt: [], codeHash: null, codeSentAt: null, attempts: 0, consumedBy: null });
  const notDelivered = (reason: string) => [{ kind: 'record sign-up code delivery', body: { challengeId: c1, request: requested.commandId, delivery: { status: 'not delivered', channel: 'sms', reason } } }];

  afterEach(() => {
    vi.useRealTimers();
  });

  it('has a test below for every scenario the seam declares', () => {
    expect(ONE_TIME_CODE_SCENARIOS).toEqual(['delivered', 'gateway-down', 'number-rejected', 'delayed']);
  });

  it('delivered: sends to the phone on the challenge and hands back the hash of the code the adapter generated, in the command only', async () => {
    const emulator = oneTimeCodeEmulator();
    emulator.arm('delivered');
    const commands = await sendSignUpCode.react(requested, { adapter: emulator, records: withChallenge(), projections: noRows });
    expect(emulator.observed()).toEqual([{ to: phone, channel: 'sms', idempotencyKey: requested.eventId, code: expect.stringMatching(/^\d{6}$/) as unknown }]);
    const sent = emulator.lastCodeFor(phone as never) ?? '';
    expect(commands).toEqual([{ kind: 'record sign-up code delivery', body: { challengeId: c1, request: requested.commandId, delivery: { status: 'sent', channel: 'sms', codeHash: hashSignUpCode(c1 as never, sent) } } }]);
    expect(JSON.stringify(commands)).not.toContain(sent);
  });

  it('gateway-down: reports not delivered with reason gateway down', async () => {
    const emulator = oneTimeCodeEmulator();
    emulator.arm('gateway-down');
    const commands = await sendSignUpCode.react(requested, { adapter: emulator, records: withChallenge(), projections: noRows });
    expect(commands).toEqual(notDelivered('gateway down'));
  });

  it('number-rejected: reports not delivered with reason number rejected', async () => {
    const emulator = oneTimeCodeEmulator();
    emulator.arm('number-rejected');
    const commands = await sendSignUpCode.react(requested, { adapter: emulator, records: withChallenge(), projections: noRows });
    expect(commands).toEqual(notDelivered('number rejected'));
  });

  it('delayed: still reports sent; the delay is the adapter taking its time, which the process waits out', async () => {
    vi.useFakeTimers();
    const emulator = oneTimeCodeEmulator();
    emulator.arm('delayed');
    let settled = false;
    const reaction = sendSignUpCode.react(requested, { adapter: emulator, records: withChallenge(), projections: noRows }).finally(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const commands = await reaction;
    expect(commands).toEqual([{ kind: 'record sign-up code delivery', body: { challengeId: c1, request: requested.commandId, delivery: { status: 'sent', channel: 'sms', codeHash: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown } } }]);
  });

  it('a repeat after a crash asks for the same send (same event id), and the emulator dedupes it', async () => {
    const emulator = oneTimeCodeEmulator();
    const first = await sendSignUpCode.react(requested, { adapter: emulator, records: withChallenge(), projections: noRows });
    const again = await sendSignUpCode.react(requested, { adapter: emulator, records: withChallenge(), projections: noRows });
    expect(again).toEqual(first);
    expect(emulator.observed()).toHaveLength(1);
  });

  it('no phone on record (challenge swept): reports not delivered without calling the adapter', async () => {
    const emulator = oneTimeCodeEmulator();
    emulator.arm('delivered');
    const commands = await sendSignUpCode.react(requested, { adapter: emulator, records: memoryRecords(), projections: noRows });
    expect(commands).toEqual(notDelivered('no phone on record'));
    expect(emulator.observed()).toEqual([]);
  });

  it('fallback: a throw or a timeout reports not delivered, timed out, so the cursor advances', () => {
    expect(sendSignUpCode.fallback(requested)).toEqual(notDelivered('timed out'));
  });
});

describe('run-campaign', () => {
  const groupId = '0192a1b2-0000-7000-8000-000000000001';
  const runId = '0192a1b2-0000-7000-8000-00000000e501';
  const campaignId = '0192a1b2-0000-7000-8000-00000000e10a';
  const m1 = '0192a1b2-0000-7000-8000-00000000d001';
  const m2 = '0192a1b2-0000-7000-8000-00000000f002';
  const rule = { kind: 'sleeping', days: 30 } as const;
  const terms = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 14 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;
  const started = storedEvent(CampaignRunStarted, { runId, campaignId, segmentId: runId, revision: 1, rule }, { groupId, at: '2026-12-01T10:00:00+08:00' });
  const activity = (memberId: string, lastVisit: string) => ({
    memberId,
    joinedAt: '2026-09-01T10:00:00+08:00',
    visitDays: [lastVisit.slice(0, 10)],
    lastVisitAt: lastVisit,
    visitsByOutlet: {},
    visitsByHour: Array.from({ length: 24 }, () => 0),
    visitsByWeekday: Array.from({ length: 7 }, () => 0),
    issued: 0,
    redeemed: 0,
    arms: {},
    erased: false,
  });
  const memberRow = (memberId: string) => ({ memberId, joinedAt: '2026-09-01T10:00:00+08:00', source: 'poster-a', nameGiven: false, birthdayGiven: false, consent: null, voucher: null, erasedAt: null, entered: [], passIssuedAt: null, referredBy: null, redeemed: 0 });
  const distribution = (personalise: object | null) => ({ kind: 'to audience', segmentId: runId, holdoutPercent: 0, personalise, send: null });
  const reader = (personalise: object | null) => ({
    get: (projection: { name: string }, _group: string, key: string) =>
      Promise.resolve(
        projection.name === 'campaign-runs'
          ? { runId, campaignId, segmentId: runId, revision: 1, rule, startedAt: started.eventTime, after: null, finishedAt: null }
          : projection.name === 'campaign-index'
            ? { open: { [campaignId]: { campaign: { name: 'Wake up', distribution: distribution(personalise), entry: { from: '2026-01-01', until: null, window: null }, rule: 'all', cap: null, budgetSen: null }, offers: [{ offer: { offerId: runId, revision: 1 }, name: 'Wake up', terms }], issued: 0, faceSenIssued: 0 } }, bySource: {}, referral: null }
            : memberRow(key),
      ),
    list: () => Promise.resolve([activity(m1, '2026-10-01T12:00:00+08:00'), activity(m2, '2026-11-28T12:00:00+08:00')]),
  });

  it('proposes each member of the segment, personalised by the policy within the bounds, then moves the run on', async () => {
    const commands = await runCampaign.react(started, { adapter: personaliseEmulator(), records: memoryRecords(), projections: reader({ maxSen: 1000 }) as never });
    expect(commands).toEqual([
      {
        kind: 'issue campaign voucher',
        body: {
          runId,
          memberId: m1,
          choice: {
            benefit: { kind: 'amount off', sen: 500 },
            personalisation: { policy: { name: 'rules', revision: 1 }, features: { 'visits in 90 days': 1, 'vouchers issued': 0, 'vouchers redeemed': 0, 'days since last visit': 60, 'usual hour': 0 }, reasons: ['default offer'] },
          },
        },
      },
      { kind: 'advance campaign run', body: { runId, after: m2, last: true } },
    ]);
  });

  it('policy-down: the member still gets a proposal, with the offer as it is and the reason policy unavailable; no personalisation, no choice', async () => {
    const down = personaliseEmulator();
    down.arm('policy-down');
    const [first] = await runCampaign.react(started, { adapter: down, records: memoryRecords(), projections: reader({ maxSen: 1000 }) as never });
    expect(first).toMatchObject({ body: { memberId: m1, choice: { benefit: terms.benefit, personalisation: { reasons: ['policy unavailable'] } } } });
    const [plain] = await runCampaign.react(started, { adapter: personaliseEmulator(), records: memoryRecords(), projections: reader(null) as never });
    expect(plain).toMatchObject({ body: { memberId: m1, choice: null } });
  });

  it('has a test for every scenario the personalise seam declares', () => {
    expect(PERSONALISE_SCENARIOS).toEqual(['rules', 'policy-down']);
  });
});
