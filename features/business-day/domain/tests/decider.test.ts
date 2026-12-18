import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { FIRST_TEST_EPOCH, OutletId, Series, StationId, type StationContext } from '@makan/contracts';
import { given } from '@makan/contracts/testing';
import { GroupClosingSet, OutletClosingSet, OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';

/**
 * Given events, when a command, then the decision: the manager's orders in
 * the cloud, the day steps at the station (business-day-close.md section 7).
 * KM Test, auto-close 00:00, Asia/Kuala_Lumpur, no trading hours saved yet.
 */
const groupId = '0192a1b2-0000-7000-8000-00000000e001';
const outletId = '0192a1b2-0000-7000-8000-0000000de301';
const brandId = '0192a1b2-0000-7000-8000-0000000b0001';
const staffId = '0192a1b2-0000-7000-8000-0000000ca5e2';
const closeOrder = '0192a1b2-0000-7000-8000-0000000000c1';
const reopenOrder = '0192a1b2-0000-7000-8000-0000000000c2';
const lateClose = '0192a1b2-0000-7000-8000-0000000000c3';
const place = { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };
const day12 = { date: '2026-11-12', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };
const ends12 = '2026-11-13T00:00:00.000+08:00';

const outletSet = { kind: OutletSet.kind, payload: { outletId, brandId, name: 'KM Test', reportingHour: 0, trading: 'test' } };
/** The outlet's manager: closing and reopening its day is theirs (staff roles R5). */
const outletManager = (at: string) => ({ actor: { kind: 'staff', staffId, role: 'outlet-manager' }, access: { role: 'outlet-manager', outletIds: [outletId] } as const, at });
const cloud = (events: readonly object[], command: { kind: string; body: unknown; commandId?: string }, at: string) =>
  given(feature, groupId, organisation).events(events as never).when(command, outletManager(at));
const closeAt = (reason?: string) => ({ kind: 'close business day', body: { outletId, businessDay: '2026-11-12', ...(reason !== undefined && { reason }) } });
const reopenWith = (reason: string) => ({ kind: 'reopen business day', body: { outletId, businessDay: '2026-11-12', reason } });
const ordered = { kind: 'business day close ordered', payload: { orderId: closeOrder, businessDay: '2026-11-12', reason: 'Ran out of soup base', closingTime: null, early: true }, outlet: { outletId, businessDay: day12 } };

const context = (businessDay: StationContext['businessDay'], day: StationContext['day'] = 'open'): StationContext => ({
  stationId: StationId.parse('u1'),
  kind: 'unattended',
  outletId: OutletId.parse(outletId),
  trading: { mode: 'test', epoch: FIRST_TEST_EPOCH },
  place,
  series: Series.parse(1),
  stationCode: null,
  businessDay,
  day,
  endsAt: null,
});
const kiosk = (at: string, businessDay: StationContext['businessDay'] = day12, day: StationContext['day'] = 'open') => ({ actor: { kind: 'device', stationId: 'u1' }, at, stationContext: context(businessDay, day) });
const where = { outlet: { outletId, businessDay: day12 }, station: 'u1' };
const opened12 = { kind: 'business day opened', payload: { businessDay: '2026-11-12', reportingHour: 0, endsAt: ends12, hours: null, previous: null }, ...where };
const order = { manager: staffId, orderedAt: '2026-11-12T22:00:00+08:00', seenOn: 'cloud', outletId };
const applyClose = (orderSequence: number, businessDay = '2026-11-12', id = closeOrder) => ({ kind: 'apply business day order', body: { order: id, kind: 'close', businessDay, reason: 'Ran out of soup base', orderSequence, ...order } });
const applyReopen = (orderSequence: number) => ({ kind: 'apply business day order', body: { order: reopenOrder, kind: 'reopen', businessDay: '2026-11-12', reason: 'Base delivered', orderSequence, ...order } });
const closedBy = (orderSequence: number, id = closeOrder) => ({ kind: 'business day closed', payload: { businessDay: '2026-11-12', by: 'manager', order: id, manager: staffId, reason: 'Ran out of soup base', orderedAt: order.orderedAt, orderSequence, effectiveAt: '2026-11-12T22:00:30+08:00' }, ...where });
const ignoredClose = (orderSequence: number, id: string) => ({ kind: 'business day order ignored', payload: { businessDay: '2026-11-12', kind: 'close', order: id, manager: staffId, orderedAt: order.orderedAt, orderSequence, orderReason: 'Ran out of soup base', reason: 'already closed' }, ...where });
const station = (events: readonly object[], command: { kind: string; body: unknown }, issued: object) => given(feature, groupId).events(events as never).when(command, issued as never);

describe('business-day: an outlet manager closes and reopens in the cloud', () => {
  it('7.19 refuses a close before the closing time with no reason, or a blank one; with no hours saved every close is early (Q6)', () => {
    expect(cloud([outletSet], closeAt(), '2026-11-12T22:00:00+08:00')).toRefuse('reason required');
    expect(cloud([outletSet], closeAt('   '), '2026-11-12T22:00:00+08:00')).toRefuse('reason required');
    expect(cloud([outletSet], closeAt(), '2026-11-12T23:30:00+08:00')).toRefuse('reason required');
  });

  it('7.27 accepts a close with a reason, trimmed, early and with no closing time while no hours are saved', () => {
    expect(cloud([outletSet], { ...closeAt('  No hours yet '), commandId: closeOrder }, '2026-11-12T23:30:00+08:00')).toAccept([
      { kind: 'business day close ordered', payload: { orderId: closeOrder, businessDay: '2026-11-12', reason: 'No hours yet', closingTime: null, early: true } },
    ]);
  });

  it('7.22 refuses a reason over 200 characters after trimming, and takes one of exactly 200', () => {
    expect(cloud([outletSet], closeAt('x'.repeat(201)), '2026-11-12T22:00:00+08:00')).toRefuse('reason too long');
    expect(cloud([outletSet], closeAt(` ${'x'.repeat(200)} `), '2026-11-12T22:00:00+08:00').decision.outcome).toBe('accepted');
  });

  it("7.18 refuses a close twice, a reopen of an open day and a close of yesterday or of an outlet the group does not have", () => {
    expect(cloud([outletSet, ordered], closeAt('Again'), '2026-11-12T22:10:00+08:00')).toRefuse('already closed');
    expect(cloud([outletSet], reopenWith('Base delivered'), '2026-11-12T22:30:00+08:00')).toRefuse('not closed');
    expect(cloud([outletSet], closeAt('Late'), '2026-11-13T00:00:00+08:00')).toRefuse('not the current day');
    expect(cloud([], closeAt('Somewhere'), '2026-11-12T22:00:00+08:00')).toRefuse('unknown outlet');
  });

  it('7.21 refuses a reopen with a blank reason, and takes one with its reason before the auto-close time only', () => {
    expect(cloud([outletSet, ordered], reopenWith(' '), '2026-11-12T22:30:00+08:00')).toRefuse('reason required');
    expect(cloud([outletSet, ordered], { ...reopenWith('Base delivered'), commandId: reopenOrder }, '2026-11-12T22:30:00+08:00')).toAccept([
      { kind: 'business day reopen ordered', payload: { orderId: reopenOrder, businessDay: '2026-11-12', reason: 'Base delivered' } },
    ]);
    // The day ended at its auto-close time: it can no longer be reopened.
    expect(cloud([outletSet, ordered], reopenWith('Base delivered'), '2026-11-13T00:00:00+08:00')).toRefuse('not the current day');
  });
});

describe('business-day: the reporting hour in force for each day (B3)', () => {
  const moved = { kind: OutletSet.kind, payload: { ...outletSet.payload, reportingHour: 4 }, at: '2026-11-12T23:59:50+08:00' };
  it('H3 an edit from 00:00 to 04:00 at 23:59:50 on 12 Nov takes effect from 13 Nov: 12 Nov still ends at midnight, 13 Nov ends at 04:00 on 14 Nov', () => {
    expect(cloud([outletSet, moved], closeAt('Late'), '2026-11-12T23:59:55+08:00').decision.outcome).toBe('accepted');
    expect(cloud([outletSet, moved], closeAt('Late'), '2026-11-13T00:30:00+08:00')).toRefuse('not the current day');
    const close13 = { kind: 'close business day', body: { outletId, businessDay: '2026-11-13', reason: 'Storm' } };
    expect(cloud([outletSet, moved], close13, '2026-11-13T00:30:00+08:00').decision.outcome).toBe('accepted');
    expect(cloud([outletSet, moved], close13, '2026-11-14T03:00:00+08:00').decision.outcome).toBe('accepted');
    expect(cloud([outletSet, moved], close13, '2026-11-14T04:00:00+08:00')).toRefuse('not the current day');
  });
});

describe('business-day: close style in force for the outlet and day (B15)', () => {
  const secondOutlet = '0192a1b2-0000-7000-8000-0000000de302';
  const secondSet = { kind: OutletSet.kind, payload: { ...outletSet.payload, outletId: secondOutlet, name: 'KM Two' } };
  const groupStyle = (closeStyle: string, at: string) => ({ kind: GroupClosingSet.kind, payload: { closeStyle }, at });
  const outletStyle = (closeStyle: string, at: string, id = outletId) => ({ kind: OutletClosingSet.kind, payload: { outletId: id, closeStyle }, at });
  const fixedSince11 = groupStyle('fixed', '2026-11-11T12:00:00+08:00');

  it('7.36 at an outlet on fixed close nobody closes or reopens by hand, with or without a reason', () => {
    expect(cloud([outletSet, fixedSince11], closeAt('Quiet night'), '2026-11-12T22:00:00+08:00')).toRefuse('close style fixed');
    expect(cloud([outletSet, fixedSince11, ordered], reopenWith('Base delivered'), '2026-11-12T22:30:00+08:00')).toRefuse('close style fixed');
  });

  it('7.37 an outlet set to flexible overrides a fixed group; an outlet following the group is fixed', () => {
    expect(cloud([outletSet, secondSet, fixedSince11, outletStyle('flexible', '2026-11-11T12:00:00+08:00')], closeAt('Quiet night'), '2026-11-12T22:00:00+08:00').decision.outcome).toBe('accepted');
    const second = { kind: 'close business day', body: { outletId: secondOutlet, businessDay: '2026-11-12', reason: 'Quiet night' } };
    expect(cloud([outletSet, secondSet, fixedSince11, outletStyle('flexible', '2026-11-11T12:00:00+08:00')], second, '2026-11-12T22:00:00+08:00')).toRefuse('close style fixed');
  });

  it('7.37 a change applies from the next business day: the group moved to flexible at 15:00 on 12 Nov keeps 12 Nov fixed and frees 13 Nov', () => {
    const moved = [outletSet, fixedSince11, groupStyle('flexible', '2026-11-12T15:00:00+08:00')];
    expect(cloud(moved, closeAt('Quiet night'), '2026-11-12T22:00:00+08:00')).toRefuse('close style fixed');
    const close13 = { kind: 'close business day', body: { outletId, businessDay: '2026-11-13', reason: 'Quiet night' } };
    expect(cloud(moved, close13, '2026-11-13T22:00:00+08:00').decision.outcome).toBe('accepted');
    // An outlet back to following the group follows it from its next day, too.
    const back = [outletSet, fixedSince11, outletStyle('flexible', '2026-11-11T12:00:00+08:00'), outletStyle('group', '2026-11-12T15:00:00+08:00')];
    expect(cloud(back, closeAt('Quiet night'), '2026-11-12T22:00:00+08:00').decision.outcome).toBe('accepted');
    expect(cloud(back, close13, '2026-11-13T22:00:00+08:00')).toRefuse('close style fixed');
  });

  it('with no style set the outlet is on flexible close, the default', () => {
    expect(cloud([outletSet], closeAt('Quiet night'), '2026-11-12T22:00:00+08:00').decision.outcome).toBe('accepted');
  });
});

describe('business-day: the station keeps its day', () => {
  it("L8 an order naming another outlet is ignored, never applied", () => {
    const elsewhere = { ...applyClose(4), body: { ...applyClose(4).body, outletId: '0192a1b2-0000-7000-8000-0000000de399' } };
    expect(station([opened12], elsewhere, kiosk('2026-11-12T22:00:30+08:00'))).toAccept([{ kind: 'business day order ignored', payload: expect.objectContaining({ order: closeOrder, reason: 'another outlet' }) }]);
  });

  it("L8 an order the station cannot take that names another outlet is recorded as another outlet's, not as unreadable", () => {
    const stray = { kind: 'ignore business day order', body: { order: closeOrder, outletId: '0192a1b2-0000-7000-8000-0000000de399', orderedAt: order.orderedAt, orderSequence: 4, why: 'unreadable', seenOn: 'cloud' } };
    expect(station([opened12], stray, kiosk('2026-11-12T22:00:30+08:00'))).toAccept([{ kind: 'business day order ignored', payload: expect.objectContaining({ order: closeOrder, reason: 'another outlet' }) }]);
    const own = { ...stray, body: { ...stray.body, outletId } };
    expect(station([opened12], own, kiosk('2026-11-12T22:00:30+08:00'))).toAccept([{ kind: 'business day order ignored', payload: expect.objectContaining({ order: closeOrder, reason: 'unreadable' }) }]);
  });

  it('7.1 opens its first day by the clock: the day, its end at the next midnight, no day before', () => {
    expect(station([], { kind: 'open business day', body: { lastSequence: null } }, kiosk('2026-11-12T09:00:00+08:00', null))).toAccept([
      { kind: 'business day opened', payload: { businessDay: '2026-11-12', reportingHour: 0, endsAt: ends12, hours: null, previous: null } },
    ]);
  });

  it('refuses to open a day while the open one runs, and opens the next at its end with the last sequence of the one before', () => {
    expect(station([opened12], { kind: 'open business day', body: { lastSequence: 7 } }, kiosk('2026-11-12T23:59:59+08:00'))).toRefuse('day still running');
    expect(station([opened12], { kind: 'open business day', body: { lastSequence: 7 } }, kiosk('2026-11-13T00:00:00+08:00'))).toAccept([
      { kind: 'business day opened', payload: expect.objectContaining({ businessDay: '2026-11-13', endsAt: '2026-11-14T00:00:00.000+08:00', previous: { businessDay: '2026-11-12', lastSequence: 7 } }) },
    ]);
  });

  it('7.12 a station off for days opens the day of the clock, naming the last day it traded', () => {
    expect(station([opened12], { kind: 'open business day', body: { lastSequence: 9 } }, kiosk('2026-11-15T10:00:00+08:00'))).toAccept([
      { kind: 'business day opened', payload: expect.objectContaining({ businessDay: '2026-11-15', endsAt: '2026-11-16T00:00:00.000+08:00', previous: { businessDay: '2026-11-12', lastSequence: 9 } }) },
    ]);
  });

  it('7.16 a clock set back never reopens an earlier day: the next day follows the last', () => {
    expect(station([opened12], { kind: 'open business day', body: { lastSequence: 3 } }, kiosk('2026-11-11T20:00:00+08:00'))).toRefuse('day still running');
  });

  it('7.9 closes the open day itself at the auto-close time, effective at its end even when it runs later; nothing on a day a manager closed', () => {
    const auto = { kind: 'close at reporting hour', body: { businessDay: '2026-11-12' } };
    expect(station([opened12], auto, kiosk('2026-11-12T23:59:00+08:00'))).toRefuse('day still running');
    expect(station([opened12], auto, kiosk('2026-11-13T09:00:00+08:00'))).toAccept([
      { kind: 'business day closed', payload: { businessDay: '2026-11-12', by: 'auto-close', order: null, manager: null, reason: null, orderedAt: null, orderSequence: null, effectiveAt: ends12 } },
    ]);
    expect(station([opened12, closedBy(1)], auto, kiosk('2026-11-13T00:00:00+08:00', day12, 'closed'))).toAccept([]);
  });

  it("7.2 applies a manager's close, copying the order's manager, reason, time and sequence", () => {
    expect(station([opened12], applyClose(4), kiosk('2026-11-12T22:00:30+08:00'))).toAccept([
      { kind: 'business day closed', payload: { businessDay: '2026-11-12', by: 'manager', order: closeOrder, manager: staffId, reason: 'Ran out of soup base', orderedAt: order.orderedAt, orderSequence: 4, effectiveAt: '2026-11-12T22:00:30+08:00' } },
    ]);
  });

  it('7.13 records a close for a day it no longer holds as ignored, another day; a second close as already closed', () => {
    const opened13 = { ...opened12, payload: { ...opened12.payload, businessDay: '2026-11-13', endsAt: '2026-11-14T00:00:00.000+08:00' }, outlet: { outletId, businessDay: { ...day12, date: '2026-11-13' } } };
    expect(station([opened12, opened13], applyClose(4), kiosk('2026-11-13T00:30:00+08:00'))).toAccept([{ kind: 'business day order ignored', payload: expect.objectContaining({ kind: 'close', businessDay: '2026-11-12', order: closeOrder, orderSequence: 4, reason: 'another day' }) }]);
    expect(station([opened12, closedBy(4)], applyClose(6, '2026-11-12', lateClose), kiosk('2026-11-12T23:00:00+08:00', day12, 'closed'))).toAccept([{ kind: 'business day order ignored', payload: expect.objectContaining({ kind: 'close', order: lateClose, reason: 'already closed' }) }]);
  });

  it('7.7 applies a reopen of the closed day; a reopen of an open day is ignored, not closed', () => {
    expect(station([opened12, closedBy(4)], applyReopen(5), kiosk('2026-11-12T22:30:00+08:00', day12, 'closed'))).toAccept([
      { kind: 'business day reopened', payload: { businessDay: '2026-11-12', order: reopenOrder, manager: staffId, reason: 'Base delivered', orderedAt: order.orderedAt, orderSequence: 5 } },
    ]);
    expect(station([opened12], applyReopen(5), kiosk('2026-11-12T22:30:00+08:00'))).toAccept([{ kind: 'business day order ignored', payload: expect.objectContaining({ kind: 'reopen', reason: 'not closed', orderReason: 'Base delivered' }) }]);
  });

  it('7.8 and 7.38 (ii) ignore a late reopen as superseded once a later order was seen, applied or ignored (reached by orders read from peers; the cloud-only read never hands over an order below the cursor)', () => {
    // Close 1 applied, the reopen (2) missed, close 3 ignored as already closed: the reopen arriving last is superseded, so the day stays closed.
    expect(station([opened12, closedBy(1), ignoredClose(3, lateClose)], applyReopen(2), kiosk('2026-11-12T23:10:00+08:00', day12, 'closed'))).toAccept([
      { kind: 'business day order ignored', payload: expect.objectContaining({ kind: 'reopen', order: reopenOrder, orderSequence: 2, reason: 'superseded' }) },
    ]);
  });
});
