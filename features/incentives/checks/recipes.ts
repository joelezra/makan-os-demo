import { cliName } from '@makan/contracts';
import { onClock, recipe } from '@makan/cli/kit';
import { ainaSteps } from '../../crew/checks/index.ts';
import { BindStation, SetBrand, SetOutlet, feature as organisation } from '../../organisation/domain/index.ts';
import { feature as businessDay } from '../../business-day/domain/index.ts';
import { feature as kitchenDisplay } from '../../kitchen-display/domain/index.ts';
import { ClockedOut, feature as roster } from '../../roster/domain/index.ts';

const OPEN = '2026-12-14T09:00:00+08:00';
const on = (date: string, time: string) => `--at ${date}T${time}+08:00`;

const DUTY = '01b50000-0000-7000-8000-00000000d001';
const ATTENDANCE = '01b50000-0000-7000-8000-00000000a001';
const KITCHEN_RULE = '01b50000-0000-7000-8000-00000000c101';
const OUTLET_RULE = '01b50000-0000-7000-8000-00000000c102';
const REVIEW_RULE = '01b50000-0000-7000-8000-00000000c103';
const REVIEW = '01b50000-0000-7000-8000-00000000e001';
const ORDER_31 = '01b50000-0000-7000-8000-00000000b031';
const SOUP = '0192a1b2-0000-7000-8000-00000000b001';
const SPICE = '0192a1b2-0000-7000-8000-00000000b011';

const liveOutlet = [
  { line: `${organisation.name} ${cliName(SetBrand.kind)} --name KampongMala`, expect: 'accepted' as const, capture: { brandId: 'events.0.payload.brandId' } },
  { line: `${organisation.name} ${cliName(SetOutlet.kind)} --brand-id {brandId} --name "KM Live" --reporting-hour 0`, expect: 'accepted' as const, capture: { outletId: 'events.0.payload.outletId' } },
  ...(['u1', 'kds-1'] as const).map((station) => ({
    line: `${organisation.name} ${cliName(BindStation.kind)} --station-id ${station} --outlet-id {outletId} --name "${station}" --role ${station === 'u1' ? 'unattended --station-code A' : 'kds'} --token incentives-recipe-station-token-${station}`,
    expect: 'accepted' as const,
  })),
] as const;

const rules = (signOff: boolean, capSen = 600) =>
  JSON.stringify({
    rules: [
      { ruleId: KITCHEN_RULE, name: 'Kitchen on time', measure: 'department on time', targetPercent: 90, amountSen: 500, outletIds: [] },
      { ruleId: OUTLET_RULE, name: 'Outlet on time', measure: 'outlet on time', targetPercent: 80, amountSen: 300, outletIds: [] },
      { ruleId: REVIEW_RULE, name: 'No bad review', measure: 'no bad review', targetPercent: null, amountSen: 200, outletIds: [] },
    ],
    monthlyCapSen: capSen,
    badReviewStars: 3,
    payoutSignOff: signOff,
  });

const files = {
  'rules.json': rules(false),
  'rules-sign-off.json': rules(true),
  'rules-raised.json': rules(false, 30_000),
  'rules-twice.json': JSON.stringify({ ...JSON.parse(rules(false)), rules: [{ ruleId: KITCHEN_RULE, name: 'On time', measure: 'department on time', targetPercent: 90, amountSen: 500, outletIds: [] }, { ruleId: OUTLET_RULE, name: 'On time', measure: 'outlet on time', targetPercent: 80, amountSen: 300, outletIds: [] }] }),
  'rules-review-target.json': JSON.stringify({ ...JSON.parse(rules(false)), rules: [{ ruleId: REVIEW_RULE, name: 'No bad review', measure: 'no bad review', targetPercent: 90, amountSen: 200, outletIds: [] }] }),
  'roster-settings.json': JSON.stringify({ roleLabels: [{ label: 'kitchen', department: 'Kitchen' }], correctionReasons: ['forgot to clock out', 'other'] }),
  'no-reading.json': JSON.stringify({ reading: null }),
  'order-31.json': JSON.stringify({ orderId: ORDER_31, callNumber: 31, dining: 'dine in', placedAt: '2026-12-15T12:05:00+08:00', receiptNumber: 91, bowls: [{ position: 1, clip: 51, grams: 400, soup: SOUP, spice: SPICE, addOns: [], remarks: [] }], snacks: [], drinks: [] }),
};

const setRules = (file: string, at: string) => ({ line: `incentives set-incentive-rules --from ${file} --at ${at}`, expect: 'accepted' as const, events: ['incentive rules set'] });

const dutySteps = [
  { line: `${roster.name} set-roster-settings --grace-minutes 5 --leave-kinds annual --most-leave-days 31 --from roster-settings.json`, expect: 'accepted' as const },
  { line: `${roster.name} add-duty --duty-id ${DUTY} --outlet-id {outletId} --crew-member-id {crewMemberId} --business-date 2026-12-15 --starts-at 10:00 --ends-at 18:00 --role-label kitchen`, expect: 'accepted' as const },
  { line: `${roster.name} publish-roster --outlet-id {outletId} --first-date 2026-12-15 --last-date 2026-12-21`, expect: 'accepted' as const },
  { line: `${roster.name} clock-in --attendance-id ${ATTENDANCE} --outlet-id {outletId} --duty-id ${DUTY} --from no-reading.json --as crew:{crewMemberId} ${on('2026-12-15', '10:00:00')}`, expect: 'accepted' as const },
  { line: `${kitchenDisplay.name} send-order-to-kitchen --from order-31.json --station u1 ${on('2026-12-15', '12:05:00')}`, expect: 'accepted' as const },
  { line: `${kitchenDisplay.name} show kds-ticket --station kds-1 ${on('2026-12-15', '12:05:10')}`, expect: 'rows' as const, row: { ticketId: ORDER_31, state: 'open' } },
  { line: `${kitchenDisplay.name} bump-line --ticket-id ${ORDER_31} --part bowl --position 1 --station kds-1 ${on('2026-12-15', '12:10:00')}`, expect: 'accepted' as const },
  { line: `${roster.name} clock-out --attendance-id ${ATTENDANCE} --outlet-id {outletId} --from no-reading.json --as crew:{crewMemberId} ${on('2026-12-15', '18:00:00')}`, expect: 'accepted' as const, events: [ClockedOut.kind] },
] as const;

const closeDay = (date: string) => [
  { line: `${businessDay.name} close-business-day --outlet-id {outletId} --business-day ${date} --reason "Done for the night" ${on(date, '22:00:00')}`, expect: 'accepted' as const },
  { line: `${businessDay.name} show open-business-day --station u1 ${on(date, '22:01:00')}`, expect: 'rows' as const, row: { businessDay: { date }, day: 'closed' } },
];

const incentiveRules = recipe('an owner sets the incentive rules in the command center; a change applies from the next business day and a past duty keeps its result', {
  journey: 'incentives.rules',
  intent:
    "On 14 December KM Live's owner sets three rules: Kitchen on time (a duty's department at 90% on time, RM5), Outlet on time (the outlet at 80%, RM3, for everyone on duty) and No bad review (RM2), a monthly cap of RM6 per crew member, bad reviews below 3 stars and no payout sign-off. They apply from 15 December. Two rules with one name are refused \"rule named twice\", and a target on the review rule \"target does not fit the measure\". On 15 December the owner raises the cap to RM300: it applies from the 16th, and the 15th keeps the first version.",
  files,
  steps: onClock(OPEN, [
    ...liveOutlet,
    setRules('rules.json', OPEN),
    { line: 'incentives show incentive-rules', expect: 'rows', row: { versions: [{ from: '2026-12-15', monthlyCapSen: 600, payoutSignOff: false, rules: [{ name: 'Kitchen on time', measure: 'department on time', targetPercent: 90, amountSen: 500 }, { name: 'Outlet on time' }, { name: 'No bad review', targetPercent: null }] }] } },
    { line: 'incentives set-incentive-rules --from rules-twice.json', expect: { refused: 'rule named twice' } },
    { line: 'incentives set-incentive-rules --from rules-review-target.json', expect: { refused: 'target does not fit the measure' } },
    setRules('rules-raised.json', '2026-12-15T09:00:00+08:00'),
    { line: `incentives show incentive-rules ${on('2026-12-15', '09:01:00')}`, expect: 'rows', row: { versions: [{ from: '2026-12-15', monthlyCapSen: 600 }, { from: '2026-12-16', monthlyCapSen: 30_000 }] } },
  ]),
});

const dutySummary = recipe("a crew member clocks out and sees each rule's result for the duty and what it added to their wallet, never past the cap; the team's results add when the day and the next one close", {
  journey: 'incentives.duty-summary',
  intent:
    "With the rules of 14 December (cap RM6), Aina works a kitchen duty at KM Live on 15 December. Order 31 is paid at 12:05 and its bowl is done at 12:10, within the 8-minute target. She clocks out at 18:00: Kitchen on time is met at 100% and adds RM5. Scoring the duty again is refused \"duty already scored\". The manager closes the 15th at 22:00: the outlet was 100% on time, so Outlet on time is met, but only RM1 of its RM3 fits under the cap; settling the 15th again adds nothing. On the 16th a manager enters a 2-star Google review for the 15th; a review for a day not yet traded is refused. When the 16th closes, No bad review for the 15th is not met, with one bad review, and adds nothing.",
  files,
  steps: onClock(OPEN, [
    ...liveOutlet,
    ...ainaSteps,
    setRules('rules.json', OPEN),
    ...dutySteps,
    { line: `incentives show incentive-wallets --as crew:{crewMemberId} ${on('2026-12-15', '18:00:05')}`, expect: 'rows', row: { crewMemberId: '{crewMemberId}', month: '2026-12', earnedSen: 500, entries: [{ source: 'duty', businessDate: '2026-12-15', earnedSen: 500, results: [{ name: 'Kitchen on time', ratePercent: 100, met: true, earnedSen: 500 }] }] } },
    { line: `incentives score-duty --attendance-id ${ATTENDANCE} --outlet-id {outletId} --duty-id ${DUTY} --business-date 2026-12-15 --as system:score-duty ${on('2026-12-15', '18:01:00')}`, expect: { refused: 'duty already scored' } },
    ...closeDay('2026-12-15'),
    { line: `incentives show incentive-wallets --as crew:{crewMemberId} ${on('2026-12-15', '22:02:00')}`, expect: 'rows', row: { earnedSen: 600, entries: [{ source: 'duty' }, { source: 'team', results: [{ name: 'Outlet on time', ratePercent: 100, met: true, earnedSen: 100 }] }] } },
    { line: `incentives settle-team-results --outlet-id {outletId} --business-date 2026-12-15 --as system:settle-team-results ${on('2026-12-15', '22:03:00')}`, expect: 'accepted', events: [] },
    { line: `incentives show incentive-wallets --as crew:{crewMemberId} ${on('2026-12-15', '22:04:00')}`, expect: 'rows', row: { earnedSen: 600 } },
    { line: `incentives record-google-review --review-id ${REVIEW} --outlet-id {outletId} --reviewed-on 2026-12-17 --stars 2 ${on('2026-12-16', '10:00:00')}`, expect: { refused: 'day not yet traded' } },
    { line: `incentives record-google-review --review-id ${REVIEW} --outlet-id {outletId} --reviewed-on 2026-12-15 --stars 2 ${on('2026-12-16', '10:00:00')}`, expect: 'accepted', events: ['google review recorded'] },
    ...closeDay('2026-12-16'),
    { line: `incentives show incentive-wallets --as crew:{crewMemberId} ${on('2026-12-16', '22:02:00')}`, expect: 'rows', row: { earnedSen: 600, entries: [{ source: 'duty' }, { source: 'team' }, { source: 'team', businessDate: '2026-12-15', earnedSen: 0, results: [{ name: 'No bad review', badReviews: 1, met: false, earnedSen: 0 }] }] } },
  ]),
});

const monthClose = recipe("at the end of the month each crew member's wallet closes and its total is listed for payroll; with sign-off on, the totals wait for a manager's approval", {
  journey: 'incentives.month-close',
  intent:
    "The rules have payout sign-off on. Aina's duty at KM Live on 15 December earns RM5. On 31 December closing December is refused \"month not over\". On 1 January the owner closes it: Aina's RM5 is listed and the month waits on a sign-off. Closing it again is refused \"incentive month already closed\". The owner signs it off and the month is final; signing it off again is refused \"incentive month already final\". A later month that never closed cannot be signed off.",
  files,
  steps: onClock(OPEN, [
    ...liveOutlet,
    ...ainaSteps,
    setRules('rules-sign-off.json', OPEN),
    ...dutySteps,
    { line: `incentives close-incentive-month --month 2026-12 ${on('2026-12-31', '23:00:00')}`, expect: { refused: 'month not over' } },
    { line: 'incentives close-incentive-month --month 2026-12 --at 2027-01-01T09:00:00+08:00', expect: 'accepted', events: ['incentive month closed'] },
    { line: 'incentives show incentive-months --at 2027-01-01T09:00:01+08:00', expect: 'rows', row: { month: '2026-12', state: 'awaiting sign-off', totals: [{ crewMemberId: '{crewMemberId}', earnedSen: 500 }] } },
    { line: 'incentives close-incentive-month --month 2026-12 --at 2027-01-01T09:01:00+08:00', expect: { refused: 'incentive month already closed' } },
    { line: 'incentives sign-off-incentive-month --month 2026-12 --at 2027-01-01T09:02:00+08:00', expect: 'accepted', events: ['incentive month signed off'] },
    { line: 'incentives show incentive-months --at 2027-01-01T09:02:01+08:00', expect: 'rows', row: { month: '2026-12', state: 'final' } },
    { line: 'incentives sign-off-incentive-month --month 2026-12 --at 2027-01-01T09:03:00+08:00', expect: { refused: 'incentive month already final' } },
    { line: 'incentives sign-off-incentive-month --month 2027-01 --at 2027-01-01T09:03:00+08:00', expect: { refused: 'incentive month not closed' } },
  ]),
});

export const recipes = [incentiveRules, dutySummary, monthClose];
