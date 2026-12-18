import { onClock, recipe } from '@makan/cli/kit';
import { abandonedAt, draftEndedStep, noSettlementWhileParked, parkedBeforeTheClose, settleAgain, settledOnce, settlementFiles, startDraftStep } from '../../bill-and-receipt/checks/index.ts';
import { closingsStep, demoShopSteps, groupClosingStep, operationsManagerStep, orchardAtSteps, outletClosingStep, outletManagerStep } from '../../organisation/checks/index.ts';

/**
 * Both recipes run at KM Test, the demo shop's test outlet
 * (packages/station/src/demo-shop.ts): the outlet is set here with
 * auto-close 00:00 and no trading hours saved yet, and the demo shop's
 * stations are bound to it, so every close needs a reason (business-day-close.md B14, Q6).
 * A line with `--station` is decided on that station, which first runs its
 * day steps (section 3): it opens its day, ends it at the auto-close time and
 * applies the manager's orders it has not seen. The emulator target holds one
 * station's store per state folder, so these drive u1; the runtime tests
 * (packages/station) hold two stations to the same rules. 12 Nov 2026 is a
 * Thursday.
 */
const at = (instant: string) => `--at ${instant}`;
const day12 = (time: string) => at(`2026-11-12T${time}+08:00`);
const day13 = (time: string) => at(`2026-11-13T${time}+08:00`);
const day14 = (time: string) => at(`2026-11-14T${time}+08:00`);
const day15 = (time: string) => at(`2026-11-15T${time}+08:00`);

const demoOutlet = demoShopSteps(`2026-11-12T08:00:00+08:00`);

export const manualClose = recipe('a manager closes the day with a reason, the stations stop selling, a reopen sells again, and midnight opens the next day', {
  intent:
    'KM Test has no trading hours saved, so a close without a reason is refused. Closed at 22:00 with "Ran out of soup base", the kiosk stops selling and the order a diner had open since 21:00 ends; a reopen needs a reason too, and after "Base delivered" the kiosk sells on 12 Nov again. Closed again at 23:00, the next sale at 00:01 belongs to 13 Nov.',
  steps: [
    ...demoOutlet,
    { line: `business-day show open-business-day --station u1 ${day12('09:00:00')}`, expect: 'rows', row: { businessDay: { date: '2026-11-12' }, day: 'open', previous: null } },
    startDraftStep(`2026-11-12T21:00:00+08:00`),
    { line: `business-day close-business-day --outlet-id {outletId} --business-day 2026-11-12 ${day12('22:00:00')}`, expect: { refused: 'reason required' } },
    {
      line: `business-day close-business-day --outlet-id {outletId} --business-day 2026-11-12 --reason "Ran out of soup base" ${day12('22:00:00')}`,
      expect: 'accepted',
      events: ['business day close ordered'],
    },
    { line: `business-day show open-business-day --station u1 ${day12('22:01:00')}`, expect: 'rows', row: { businessDay: { date: '2026-11-12' }, day: 'closed', closedBy: 'manager', reason: 'Ran out of soup base' } },
    // The 21:00 draft was still open at the close: it ended with it (B6).
    draftEndedStep(`2026-11-12T22:01:00+08:00`, 'day closed'),
    startDraftStep(`2026-11-12T22:05:00+08:00`, 'business day closed'),
    { line: `business-day close-business-day --outlet-id {outletId} --business-day 2026-11-12 --reason "Again" ${day12('22:10:00')}`, expect: { refused: 'already closed' } },
    { line: `business-day reopen-business-day --outlet-id {outletId} --business-day 2026-11-12 --reason "   " ${day12('22:30:00')}`, expect: { refused: 'reason required' } },
    { line: `business-day reopen-business-day --outlet-id {outletId} --business-day 2026-11-12 --reason "Base delivered" ${day12('22:30:00')}`, expect: 'accepted', events: ['business day reopen ordered'] },
    startDraftStep(`2026-11-12T22:31:00+08:00`),
    { line: `business-day close-business-day --outlet-id {outletId} --business-day 2026-11-12 --reason "Done for the night" ${day12('23:00:00')}`, expect: 'accepted', events: ['business day close ordered'] },
    // The station's 30 s order poll sees the close before midnight; here a look at the station stands in for it.
    { line: `business-day show open-business-day --station u1 ${day12('23:01:00')}`, expect: 'rows', row: { day: 'closed', reason: 'Done for the night' } },
    startDraftStep(`2026-11-13T00:01:00+08:00`),
    { line: `business-day show open-business-day --station u1 ${day13('00:02:00')}`, expect: 'rows', row: { businessDay: { date: '2026-11-13' }, day: 'open', previous: { businessDay: '2026-11-12' } } },
    {
      line: `business-day show business-day-answers --station u1 ${day13('00:02:00')}`,
      expect: 'rows',
      row: { businessDay: '2026-11-12', answers: [{ answer: 'closed', by: 'manager', reason: 'Ran out of soup base' }, { answer: 'reopened', reason: 'Base delivered' }, { answer: 'closed', by: 'manager', reason: 'Done for the night' }] },
    },
    {
      line: `business-day show business-day-orders ${day13('00:02:00')}`,
      expect: 'rows',
      row: { businessDay: '2026-11-12', latest: 'close', orders: [{ kind: 'close', reason: 'Ran out of soup base', early: true }, { kind: 'reopen', reason: 'Base delivered' }, { kind: 'close', reason: 'Done for the night', early: true }] },
    },
  ],
});

export const autoClose = recipe('a day nobody closed closes itself at midnight on every station, and the next sale is the next day', {
  journey: 'business-day.auto-close',
  intent:
    'Nobody closes 12 Nov at KM Test. At 00:00 the station closes the day itself by its own clock, with no order from the cloud, and opens 13 Nov: a draft started at 00:00:01 is the new day\'s, and its 12 Nov reads closed by auto-close, effective at midnight.',
  steps: [
    ...demoOutlet,
    startDraftStep(`2026-11-12T23:30:00+08:00`),
    startDraftStep(`2026-11-13T00:00:01+08:00`),
    { line: `business-day show open-business-day --station u1 ${day13('00:00:02')}`, expect: 'rows', row: { businessDay: { date: '2026-11-13' }, day: 'open', previous: { businessDay: '2026-11-12' } } },
    {
      line: `business-day show business-day-answers --station u1 ${day13('00:00:02')}`,
      expect: 'rows',
      row: { businessDay: '2026-11-12', answers: [{ answer: 'closed', by: 'auto-close', effectiveAt: '2026-11-13T00:00:00.000+08:00' }] },
    },
  ],
});

/** KM Test's outlet manager, who closes its days but sets no close style (B15). */
const KM_MANAGER = '01a20000-0000-7000-8000-00000000b015';
const asKmManager = `--as staff:${KM_MANAGER}`;
const OPS_MANAGER = '01a20000-0000-7000-8000-00000000b086';
/** Orchard, the brand's second outlet, which keeps following the group while KM Test names its own close style. */
const ORCHARD = '01a20000-0000-7000-8000-000000000233';

export const closeStyle = recipe('an owner or an operations manager sets the close style, an outlet manager none, flexible by default; at an outlet on fixed close nobody, owner or manager, closes or reopens by hand; an outlet may override the group either way; a change applies from the next business day', {
  journey: 'business-day.close-style',
  intent:
    "An owner or an operations manager sets a close style, an outlet manager none: KM Test's outlet manager setting the group's or KM Test's own is not allowed (B15, D-086). With none set, KM Test follows the group's default, flexible close. The owner sets the group to fixed close at 08:05 on 12 Nov, yet the manager still closes 12 Nov by hand, since a change applies from the next business day. On 13 Nov a close and a reopen are both refused, the owner's and the manager's alike: the day closes itself at midnight, ending the order a diner left open. KM Test then names flexible close for itself, and from 14 Nov its manager closes by hand again. The other way round: the owner opens Orchard, the operations manager turns the group back to flexible close while KM Test names fixed close for itself, so on 15 Nov KM Test's manager is refused a hand close while Orchard, following the group, still closes by hand.",
  steps: onClock(`2026-11-12T08:00:00+08:00`, [
    ...demoOutlet,
    outletManagerStep(KM_MANAGER),
    operationsManagerStep(OPS_MANAGER),
    { line: `${groupClosingStep(`2026-11-12T08:01:00+08:00`, 'fixed').line} ${asKmManager}`, expect: 'not allowed' },
    { line: `${outletClosingStep(`2026-11-12T08:01:00+08:00`, 'fixed').line} ${asKmManager}`, expect: 'not allowed' },
    groupClosingStep(`2026-11-12T08:05:00+08:00`, 'fixed'),
    { line: `business-day close-business-day --outlet-id {outletId} --business-day 2026-11-12 --reason "Quiet night" ${day12('22:00:00')} ${asKmManager}`, expect: 'accepted', events: ['business day close ordered'] },
    startDraftStep(`2026-11-13T21:00:00+08:00`),
    { line: `business-day close-business-day --outlet-id {outletId} --business-day 2026-11-13 --reason "Quiet night" ${day13('22:00:00')}`, expect: { refused: 'close style fixed' } },
    { line: `business-day close-business-day --outlet-id {outletId} --business-day 2026-11-13 --reason "Quiet night" ${day13('22:05:00')} ${asKmManager}`, expect: { refused: 'close style fixed' } },
    { line: `business-day reopen-business-day --outlet-id {outletId} --business-day 2026-11-13 --reason "Busy after all" ${day13('22:30:00')}`, expect: { refused: 'close style fixed' } },
    { line: `business-day reopen-business-day --outlet-id {outletId} --business-day 2026-11-13 --reason "Busy after all" ${day13('22:35:00')} ${asKmManager}`, expect: { refused: 'close style fixed' } },
    outletClosingStep(`2026-11-13T23:00:00+08:00`, 'flexible'),
    startDraftStep(`2026-11-14T00:00:01+08:00`),
    {
      line: `business-day show business-day-answers --station u1 ${day14('00:00:02')}`,
      expect: 'rows',
      row: { businessDay: '2026-11-13', answers: [{ answer: 'closed', by: 'auto-close', effectiveAt: '2026-11-14T00:00:00.000+08:00' }] },
    },
    // The draft a diner left open on 13 Nov ended with the day.
    draftEndedStep(`2026-11-14T00:00:02+08:00`, 'day closed'),
    { line: `business-day close-business-day --outlet-id {outletId} --business-day 2026-11-14 --reason "Quiet night" ${day14('22:00:00')} ${asKmManager}`, expect: 'accepted', events: ['business day close ordered'] },
    closingsStep(`2026-11-14T22:01:00+08:00`, { group: [{ closeStyle: 'fixed' }], outlets: [{ outletId: '{outletId}', changes: [{ closeStyle: 'flexible' }] }] }),
    ...orchardAtSteps(ORCHARD),
    { ...groupClosingStep(`2026-11-14T22:30:00+08:00`, 'flexible'), line: `${groupClosingStep(`2026-11-14T22:30:00+08:00`, 'flexible').line} --as staff:${OPS_MANAGER}` },
    outletClosingStep(`2026-11-14T22:30:00+08:00`, 'fixed'),
    { line: `business-day close-business-day --outlet-id {outletId} --business-day 2026-11-15 --reason "Quiet night" ${day15('22:00:00')} ${asKmManager}`, expect: { refused: 'close style fixed' } },
    { line: `business-day close-business-day --outlet-id ${ORCHARD} --business-day 2026-11-15 --reason "Quiet night" ${day15('22:00:00')}`, expect: 'accepted', events: ['business day close ordered'] },
  ]),
});

const day18 = (time: string) => at(`2026-11-18T${time}+08:00`);

export const settledAtClose = recipe('a payment open at the close finishes first, then the kiosk settles its card terminal once for the day', {
  intent:
    "Bill A on u1, paid by card at 21:55: the terminal never answers, so the payment parks until 22:05. The manager closes 18 Nov at 22:00; while the payment is open on the terminal the kiosk does not settle. At 22:06 the payment is abandoned and its draft ends; then the kiosk sends its terminal's settlement once, the terminal closes its batch and the kiosk records it as settled. A second settlement of the same day is refused.",
  journey: 'business-day.terminal-settled-at-close',
  files: settlementFiles,
  steps: onClock(`2026-11-18T21:50:00+08:00`, [
    ...parkedBeforeTheClose,
    { line: `business-day close-business-day --outlet-id {outletId} --business-day 2026-11-18 --reason "Done for the night" ${day18('22:00:00')}`, expect: 'accepted', events: ['business day close ordered'] },
    noSettlementWhileParked('22:01:00'),
    ...abandonedAt('22:06:00'),
    settledOnce('22:06:00'),
    settleAgain('22:07:00'),
  ]),
});
