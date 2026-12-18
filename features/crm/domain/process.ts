import { GROUP_ROW, WESTMOST_UTC_OFFSET_MINUTES, addDaysToDate, calendarDateAt, defineProcess, marketOf, type BodyOf, type Schedule, Instant, minutesBetween } from '@makan/contracts';
import { market } from '../../organisation/domain/index.ts';
import { oneTimeCode } from '../../../seams/one-time-code/port/index.ts';
import { AdvanceCampaignRun, Benefit, IssueCampaignVoucher, RecordSignUpCodeDelivery } from './commands.ts';
import { hashSignUpCode } from './decider.ts';
import { CampaignRunAdvanced, CampaignRunStarted, SignUpCodeRequested } from './events.ts';
import { phoneChallenge } from './records.ts';
import { campaignIndex, campaignRuns, member, memberActivity } from './projections.ts';
import { featuresOf, inSegment } from './segments.ts';
import { RULES_REVISION, personalise } from '../../../seams/personalise/port/index.ts';

/**
 * send-sign-up-code: `sign-up code requested` -> one-time code adapter ->
 * `record sign-up code delivery`. The one process manager CRM has at the pilot,
 * and the first process manager in the codebase, so its tests are the template:
 * one test per declared scenario of the seam, emulator armed, expected command
 * asserted (tests/process.test.ts).
 *
 * Reads the phone from the challenge record by id; never writes a record.
 * Hashes the code the adapter generated and hands the hash back in the
 * command, so the decider stores it in the record and no event holds it; the
 * plaintext goes nowhere else. The dispatcher bounds `react` with a timeout;
 * past it, or on a throw, `fallback` reports `not delivered`, `timed out`, so
 * the cursor never waits on a gateway.
 */
export const sendSignUpCode = defineProcess({
  name: 'send-sign-up-code',
  intent: 'Send the one-time code to the phone on the challenge record and report the outcome.',
  on: [SignUpCodeRequested],
  seam: oneTimeCode,
  issues: [RecordSignUpCodeDelivery],
  async react(event, { adapter, records }) {
    const { challengeId, channel } = event.payload;
    const report = (delivery: BodyOf<typeof RecordSignUpCodeDelivery>['delivery']) =>
      [{ kind: 'record sign-up code delivery', body: { challengeId, request: event.commandId, delivery } }] as const;
    const challenge = await records.get(phoneChallenge, event.groupId, challengeId);
    if (!challenge) return report({ status: 'not delivered', channel, reason: 'no phone on record' });
    const delivery = await adapter.send({ to: challenge.phone, channel, idempotencyKey: event.eventId });
    return delivery.status === 'sent'
      ? report({ status: 'sent', channel, codeHash: hashSignUpCode(challengeId, delivery.code) })
      : report({ status: 'not delivered', channel, reason: delivery.reason });
  },
  fallback(event) {
    const { challengeId, channel } = event.payload;
    return [{ kind: 'record sign-up code delivery', body: { challengeId, request: event.commandId, delivery: { status: 'not delivered', channel, reason: 'timed out' } } }] as const;
  },
});

/**
 * The schedule knows no group (Schedule.commands(at)), so it names only dates
 * that have ended in every market: "today" at the westmost market's offset.
 * With MY and SG both +480 this is exactly the Malaysian day. A market east of
 * the westmost lapses up to the offset gap late; nothing depends on lapse
 * timing for correctness, since redeem refuses on the expiresAt instant.
 */
export const lapseSchedule: Schedule = {
  name: 'lapse-vouchers',
  intent: 'Every hour, record as lapsed the unused vouchers whose last day was one of the last 7 days, dates that have ended in every market, so a cloud that was down catches up.',
  everyMinutes: 60,
  commands: (at) => {
    const today = calendarDateAt(at, WESTMOST_UTC_OFFSET_MINUTES);
    return [1, 2, 3, 4, 5, 6, 7].map((daysBack) => {
      const date = addDaysToDate(today, -daysBack);
      return { kind: 'lapse vouchers', body: { date }, key: date };
    });
  },
};

const RUN_PAGE = 100;

export const runCampaign = defineProcess({
  name: 'run-campaign',
  intent: "Page through the members, propose each one in the run's segment, personalised when the campaign says so, then move the run on.",
  on: [CampaignRunStarted, CampaignRunAdvanced],
  seam: personalise,
  issues: [IssueCampaignVoucher, AdvanceCampaignRun],
  async react(event, { adapter, projections }) {
    const { runId } = event.payload;
    const after = event.kind === 'campaign run advanced' ? event.payload.after : undefined;
    const run = await projections.get(campaignRuns, event.groupId, runId);
    const open = run === undefined ? undefined : (await projections.get(campaignIndex, event.groupId, GROUP_ROW))?.open[run.campaignId];
    const base = open?.offers[0];
    if (run === undefined || open === undefined || base === undefined || open.campaign.distribution.kind !== 'to audience') {
      return [{ kind: 'advance campaign run', body: { runId, after: null, last: true } }] as const;
    }
    const { personalise: bounds } = open.campaign.distribution;
    const local = marketOf((await projections.get(market, event.groupId, GROUP_ROW))?.market);
    const page = await projections.list(memberActivity, event.groupId, { ...(after !== undefined && { after }), limit: RUN_PAGE });
    const proposals: BodyOf<typeof IssueCampaignVoucher>[] = [];
    for (const activity of page) {
      const candidate = await projections.get(member, event.groupId, activity.memberId);
      if (activity.erased || candidate === undefined || candidate.entered.includes(run.campaignId) || activity.arms[run.campaignId] !== undefined) continue;
      if (!inSegment(run.rule, { member: candidate, activity, at: event.eventTime, local })) continue;
      const features = featuresOf(activity, event.eventTime, local);
      const choice =
        bounds === null
          ? null
          : await adapter.choose({ benefit: base.terms.benefit, maxSen: bounds.maxSen, features }).then(
              (chosen) => ({ benefit: Benefit.parse(chosen.benefit), personalisation: { policy: chosen.policy, features, reasons: [...chosen.reasons] } }),
              () => ({ benefit: base.terms.benefit, personalisation: { policy: { name: 'rules' as const, revision: RULES_REVISION }, features, reasons: ['policy unavailable' as const] } }),
            );
      proposals.push({ runId, memberId: activity.memberId, choice });
    }
    const lastSeen = page.at(-1)?.memberId ?? null;
    return [
      ...proposals.map((body) => ({ kind: 'issue campaign voucher' as const, body })),
      { kind: 'advance campaign run' as const, body: { runId, after: lastSeen, last: page.length < RUN_PAGE } },
    ];
  },
  fallback(event) {
    const after = event.kind === 'campaign run advanced' ? event.payload.after : null;
    return [{ kind: 'advance campaign run', body: { runId: event.payload.runId, after, last: after === null } }] as const;
  },
});

export const processes = [sendSignUpCode, runCampaign] as const;

/** Where the hold sweeps' slots of the clock are counted from. */
const EPOCH = Instant.parse('1970-01-01T00:00:00Z');

/** How often the cloud looks for holds past their time, on cash voucher cards and on members' vouchers alike. */
const HOLD_SWEEP_MINUTES = 5;

/** A hold sweep's idempotency key: its own slot of the clock, so a repeat inside one slot is a replay. */
const holdSweepSlot = (at: Instant): string => String(Math.floor(minutesBetween(EPOCH, at) / HOLD_SWEEP_MINUTES));

/**
 * The backstop for a hold whose station never said what became of it.
 * Nothing depends on it for correctness: a hold past its time gives way to
 * the next scan of the card by itself.
 */
export const cardHoldSchedule: Schedule = {
  name: 'lapse-card-holds',
  intent: 'Every 5 minutes, record as lapsed the holds on cash voucher cards that have stood longer than a hold lasts, so a card a dead station held can be used again.',
  everyMinutes: HOLD_SWEEP_MINUTES,
  commands: (at) => [{ kind: 'lapse card holds', body: {}, key: holdSweepSlot(at) }],
};

/**
 * The backstop for a kiosk that died mid-order and never said what became of
 * the voucher its draft held. Nothing depends on it for correctness: a hold
 * past its window gives way to the next hold of the voucher by itself.
 */
export const voucherHoldSchedule: Schedule = {
  name: 'lapse-voucher-holds',
  intent: "Every 5 minutes, record as lapsed the holds on members' vouchers whose kiosk has been quiet longer than the hold's window since it was taken or last kept, and the holds, pinned or not, whose business day has ended, so a voucher a dead kiosk held can be used again.",
  everyMinutes: HOLD_SWEEP_MINUTES,
  commands: (at) => [{ kind: 'lapse voucher holds', body: {}, key: holdSweepSlot(at) }],
};

const TIGHTEN_CODE_LIMITS_KEY = 'joel-2026-11-27';

/**
 * Once per group, the stored one-time code settings are brought no looser
 * than the defaults (Joel, 2026-11-27): a group that saved its settings before
 * the limits tightened keeps the old ones (5 codes in 10 minutes) until this
 * runs. Code life is capped at the default 10 minutes, never lowered below
 * it: the SMS says the code expires in 10 minutes (Joel, 2026-11-27). The key never changes, so the cloud derives the
 * same command id on every tick and the runtime replays the first answer:
 * an owner who loosens a limit after it ran keeps that choice.
 */
export const tightenSignUpCodeLimitsSchedule: Schedule = {
  name: 'tighten-sign-up-code-limits',
  intent: "Once per group, bring the stored one-time code limits no looser than the defaults; every later tick replays that first answer, so an owner's later choice stands.",
  everyMinutes: 24 * 60,
  commands: () => [{ kind: 'tighten sign-up code limits', body: {}, key: TIGHTEN_CODE_LIMITS_KEY }],
};
