import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { FIRST_TEST_EPOCH, rebuild, seesTrading } from '@makan/contracts';
import { fixtureStream, given, storedEvent, type FixtureEvent } from '@makan/contracts/testing';
import { BusinessDayClosed } from '../../../business-day/domain/index.ts';
import { KdsTicketReceived, LineBumped, feature as kitchenDisplay } from '../../../kitchen-display/domain/index.ts';
import { SettleTeamResults } from '../commands.ts';
import { feature } from '../index.ts';
import { settleTeamResults } from '../process.ts';
import { departmentBumps } from '../projections.ts';
import { outletDayKey } from '../values.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const outletId = '0192a1b2-0000-7000-8000-0000000000b1';
const crewMemberId = '0192a1b2-0000-7000-8000-0000000000c1';
const attendanceId = '0192a1b2-0000-7000-8000-0000000000d1';
const ruleId = '0192a1b2-0000-7000-8000-0000000000e1';
const noRows = { get: () => Promise.resolve(undefined), list: () => Promise.resolve([]) };
const deps = { records: { get: () => Promise.resolve(undefined) } as never, projections: noRows };

const outletOn = (date: string) => ({ outletId, businessDay: { date, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 } });

const dayClosed = (closedDay: string, options: { stampedOn?: string; station?: string; at?: string } = {}) =>
  storedEvent(
    BusinessDayClosed,
    { businessDay: closedDay, by: 'auto-close', order: null, manager: null, reason: null, orderedAt: null, orderSequence: null, effectiveAt: options.at ?? `${closedDay}T23:30:00+08:00` },
    { groupId, outlet: outletOn(options.stampedOn ?? closedDay), station: options.station ?? 'u1', at: options.at ?? `${closedDay}T23:30:00+08:00` },
  );

describe('settling team results when a business day closes', () => {
  it('settles the team rules of the outlet for the business day its station closed', async () => {
    const commands = await settleTeamResults.react(dayClosed('2026-12-15'), deps);
    expect(commands).toEqual([{ kind: SettleTeamResults.kind, body: { outletId, businessDate: '2026-12-15' } }]);
  });

  it('settles the day the station closed when the auto-close lands after midnight', async () => {
    const commands = await settleTeamResults.react(dayClosed('2026-12-15', { stampedOn: '2026-12-16', at: '2026-12-16T00:30:00+08:00' }), deps);
    expect(commands).toEqual([{ kind: SettleTeamResults.kind, body: { outletId, businessDate: '2026-12-15' } }]);
  });

  it("issues the same settle command for each station of the outlet that closes the day, so the decider's once-only settle holds", async () => {
    const [first, second] = await Promise.all([settleTeamResults.react(dayClosed('2026-12-15', { station: 'u1' }), deps), settleTeamResults.react(dayClosed('2026-12-15', { station: 'kds-1' }), deps)]);
    expect(second).toEqual(first);
  });

  it('issues a command the decider settles: the day before pays its met no-bad-review rule', async () => {
    const [command] = await settleTeamResults.react(dayClosed('2026-12-15'), deps);
    if (command === undefined) throw new Error('the close issued no settle command');
    const rulesSet = { kind: 'incentive rules set', payload: { rules: [{ ruleId, name: 'No bad review', measure: 'no bad review', targetPercent: null, amountSen: 100, outletIds: [] }], monthlyCapSen: 300, badReviewStars: 3, payoutSignOff: false, from: '2026-12-01' } };
    const dutyScored = { kind: 'duty scored', payload: { attendanceId, crewMemberId, outletId, businessDate: '2026-12-14', month: '2026-12', results: [], earnedSen: 0, correctedAt: null, replacesSen: 0 } };
    const d = given(feature, groupId).events([rulesSet, dutyScored]).when(command, { actor: { kind: 'system', process: settleTeamResults.name }, at: '2026-12-15T23:30:00+08:00' });
    expect(d).toAccept([
      {
        kind: 'team results scored',
        payload: { crewMemberId, outletId, businessDate: '2026-12-14', month: '2026-12', results: [{ ruleId, name: 'No bad review', measure: 'no bad review', ratePercent: null, badReviews: 0, met: true, earnedSen: 100 }], earnedSen: 100 },
      },
    ]);
  });

  it("is reached by a live outlet's close and never by a test outlet's, so a rehearsal pays nothing", () => {
    expect(seesTrading(settleTeamResults.trading, { mode: 'live' }, undefined)).toBe(true);
    expect(seesTrading(settleTeamResults.trading, { mode: 'test', epoch: FIRST_TEST_EPOCH }, FIRST_TEST_EPOCH)).toBe(false);
  });
});

const day = '2026-12-15';
const outlet = outletOn(day);
const ticketA = '0192a1b2-0000-7000-8000-00000000a001';
const ticketB = '0192a1b2-0000-7000-8000-00000000a002';
const soup = '0192a1b2-0000-7000-8000-00000000b041';
const at = (hms: string) => `${day}T${hms}+08:00`;

const order = (orderId: string, callNumber: number) => ({
  orderId,
  callNumber,
  dining: 'dine in',
  placedAt: at('12:00:00'),
  receiptNumber: callNumber,
  bowls: [{ position: 1, clip: callNumber, grams: 400, soup, spice: null, addOns: [], remarks: [] }],
  snacks: [],
  drinks: [],
});

const received = (ticketId: string, callNumber: number, deadline: string, station = 'kds-1'): FixtureEvent => ({
  kind: KdsTicketReceived.kind,
  payload: { ticketId, kiosk: 'u1', receivedAt: at('12:00:05'), restored: false, deadline, units: [{ unit: { part: 'bowl', position: 1 }, department: 'soup', cookSeconds: 240, startBy: at('12:10:00') }], priority: null, order: order(ticketId, callNumber) },
  at: at('12:00:05'),
  outlet,
  station,
});

const bumped = (ticketId: string, bumpedAt: string, options: { station?: string; notComing?: boolean } = {}): FixtureEvent => ({
  kind: LineBumped.kind,
  payload: { ticketId, unit: { part: 'bowl', position: 1 }, department: 'soup', cookNowSince: null, bumpedOn: 'kds-1', bumpedAt, notComing: options.notComing === true ? { reason: 'out of stock', note: null } : null },
  at: bumpedAt,
  outlet,
  station: options.station ?? 'kds-1',
});

const kitchenDay = (events: readonly FixtureEvent[]) => rebuild(departmentBumps, fixtureStream(feature, groupId, events, kitchenDisplay)).get(outletDayKey(outletId, day));

const soupBump = (bumpedAt: string) => ({ part: 'bowl', position: 1, department: 'soup', bumpedAt });

describe("the kitchen's tickets and bumps a duty's department on-time rate is scored on", () => {
  it('keeps a received ticket with its deadline and no bumps yet', () => {
    expect(kitchenDay([received(ticketA, 1, at('12:20:00'))])).toEqual({ outletId, day, tickets: [{ ticketId: ticketA, deadline: at('12:20:00'), bumps: [] }] });
  });

  it('keeps an on-time bump and a late bump beside their deadlines, with the department and when each was done', () => {
    const row = kitchenDay([received(ticketA, 1, at('12:20:00')), received(ticketB, 2, at('12:20:00')), bumped(ticketA, at('12:15:00')), bumped(ticketB, at('12:30:00'))]);
    expect(row).toEqual({
      outletId,
      day,
      tickets: [
        { ticketId: ticketA, deadline: at('12:20:00'), bumps: [soupBump(at('12:15:00'))] },
        { ticketId: ticketB, deadline: at('12:20:00'), bumps: [soupBump(at('12:30:00'))] },
      ],
    });
  });

  it('keeps a ticket and a bump once when every KDS of the outlet takes them', () => {
    const row = kitchenDay([received(ticketA, 1, at('12:20:00'), 'kds-1'), received(ticketA, 1, at('12:20:00'), 'kds-2'), bumped(ticketA, at('12:15:00'), { station: 'kds-1' }), bumped(ticketA, at('12:15:00'), { station: 'kds-2' })]);
    expect(row?.tickets).toEqual([{ ticketId: ticketA, deadline: at('12:20:00'), bumps: [soupBump(at('12:15:00'))] }]);
  });

  it("leaves out an item marked Can't make it, so it counts neither on time nor late", () => {
    const row = kitchenDay([received(ticketA, 1, at('12:20:00')), bumped(ticketA, at('12:15:00'), { notComing: true })]);
    expect(row?.tickets).toEqual([{ ticketId: ticketA, deadline: at('12:20:00'), bumps: [] }]);
  });

  it('keeps a bump that arrives before its ticket and gives it the deadline once the ticket comes', () => {
    const early = kitchenDay([bumped(ticketA, at('12:15:00'))]);
    expect(early?.tickets).toEqual([{ ticketId: ticketA, deadline: null, bumps: [soupBump(at('12:15:00'))] }]);
    const late = kitchenDay([bumped(ticketA, at('12:15:00')), received(ticketA, 1, at('12:20:00'))]);
    expect(late?.tickets).toEqual([{ ticketId: ticketA, deadline: at('12:20:00'), bumps: [soupBump(at('12:15:00'))] }]);
  });
});
