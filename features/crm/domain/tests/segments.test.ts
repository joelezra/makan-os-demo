import { describe, expect, it } from 'vitest';
import { Instant, MARKETS, RecordId } from '@makan/contracts';
import { SegmentRule } from '../commands.ts';
import { MemberActivityRow, MemberRow } from '../projections.ts';
import { featuresOf, inHoldout, inSegment } from '../segments.ts';

const memberId = RecordId.parse('0192a1b2-0000-7000-8000-00000000d001');
const outlet = '0192a1b2-0000-7000-8000-00000000a001';
const at = Instant.parse('2026-12-01T12:00:00+08:00');
const member = (over: object = {}) =>
  MemberRow.parse({
    memberId,
    joinedAt: '2026-10-01T10:00:00+08:00',
    source: 'poster-a',
    nameGiven: false,
    birthdayGiven: false,
    consent: { noticeVersion: 'v', recordedAt: '2026-10-01T10:00:00+08:00', channels: { whatsapp: true, sms: false } },
    voucher: null,
    ...over,
  });
const activity = (visitDays: string[], over: object = {}) =>
  MemberActivityRow.parse({
    memberId,
    joinedAt: '2026-10-01T10:00:00+08:00',
    visitDays,
    lastVisitAt: visitDays.length === 0 ? null : `${visitDays.at(-1) ?? ''}T12:30:00+08:00`,
    visitsByOutlet: visitDays.length === 0 ? {} : { [outlet]: visitDays.length },
    visitsByHour: Array.from({ length: 24 }, (_, hour) => (hour === 12 ? visitDays.length : 0)),
    visitsByWeekday: Array.from({ length: 7 }, (_, day) => (day === 0 ? visitDays.length : 0)),
    issued: 0,
    redeemed: 0,
    arms: {},
    erased: false,
    ...over,
  });
const is = (rule: unknown, visits: string[], over: object = {}, memberOver: object = {}) => inSegment(SegmentRule.parse(rule), { member: member(memberOver), activity: activity(visits, over), at, local: MARKETS.MY });

describe('segment rules over member activity', () => {
  it('sleeping: no visit in N days, or none at all since joining more than N days ago', () => {
    expect(is({ kind: 'sleeping', days: 30 }, ['2026-10-20'])).toBe(true);
    expect(is({ kind: 'sleeping', days: 30 }, ['2026-11-20'])).toBe(false);
    expect(is({ kind: 'sleeping', days: 30 }, [])).toBe(true);
    expect(is({ kind: 'sleeping', days: 90 }, [])).toBe(false);
  });

  it('joined within, visited once only, regular and lapsing regular', () => {
    expect(is({ kind: 'joined within', days: 60 }, [])).toBe(false);
    expect(is({ kind: 'joined within', days: 90 }, [])).toBe(true);
    expect(is({ kind: 'visited once only' }, ['2026-10-02'])).toBe(true);
    expect(is({ kind: 'visited once only' }, ['2026-10-02', '2026-10-09'])).toBe(false);
    const weekly = ['2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24'];
    expect(is({ kind: 'regular', visits: 4, withinDays: 30 }, weekly)).toBe(true);
    expect(is({ kind: 'regular', visits: 5, withinDays: 30 }, weekly)).toBe(false);
    const fading = ['2026-10-06', '2026-10-13', '2026-10-20', '2026-10-27', '2026-11-25'];
    expect(is({ kind: 'lapsing regular', visits: 3, withinDays: 30 }, fading)).toBe(true);
    expect(is({ kind: 'lapsing regular', visits: 3, withinDays: 30 }, weekly)).toBe(false);
  });

  it('redeems vouchers, never redeems, visits an outlet, usually visits on weekday lunchtimes, consented', () => {
    expect(is({ kind: 'redeems vouchers', atLeast: 2 }, [], { redeemed: 2 })).toBe(true);
    expect(is({ kind: 'never redeems', afterIssued: 3 }, [], { issued: 3, redeemed: 0 })).toBe(true);
    expect(is({ kind: 'never redeems', afterIssued: 3 }, [], { issued: 3, redeemed: 1 })).toBe(false);
    expect(is({ kind: 'visits outlet', outletId: outlet }, ['2026-11-02'])).toBe(true);
    expect(is({ kind: 'visits outlet', outletId: '0192a1b2-0000-7000-8000-00000000a002' }, ['2026-11-02'])).toBe(false);
    expect(is({ kind: 'usually visits', window: { weekdays: ['mon', 'tue'], hours: { from: '12:00', until: '14:00' } } }, ['2026-11-02'])).toBe(true);
    expect(is({ kind: 'usually visits', window: { weekdays: ['sat'], hours: null } }, ['2026-11-02'])).toBe(false);
    expect(is({ kind: 'consented', channel: 'whatsapp' }, [])).toBe(true);
    expect(is({ kind: 'consented', channel: 'sms' }, [])).toBe(false);
    expect(is({ kind: 'consented', channel: 'whatsapp' }, [], {}, { erasedAt: '2026-11-01T00:00:00+08:00' })).toBe(false);
  });

  it('all of, any of and not compose rules', () => {
    const sleepingConsented = { kind: 'all of', rules: [{ kind: 'sleeping', days: 30 }, { kind: 'consented', channel: 'whatsapp' }] };
    expect(is(sleepingConsented, ['2026-10-20'])).toBe(true);
    expect(is(sleepingConsented, ['2026-10-20'], {}, { consent: null })).toBe(false);
    expect(is({ kind: 'any of', rules: [{ kind: 'visited once only' }, { kind: 'redeems vouchers', atLeast: 1 }] }, [], { redeemed: 1 })).toBe(true);
    expect(is({ kind: 'not', rule: { kind: 'everyone' } }, [])).toBe(false);
  });
});

describe('holdout and personalisation features', () => {
  it('the holdout is a fixed share of members, the same for a member and a campaign every time', () => {
    const campaign = '0192a1b2-0000-7000-8000-00000000e101';
    const ids = Array.from({ length: 2000 }, (_, i) => `0192a1b2-0000-7000-8000-${i.toString(16).padStart(12, '0')}`);
    const held = ids.filter((id) => inHoldout(campaign, id, 10)).length;
    expect(held).toBeGreaterThan(150);
    expect(held).toBeLessThan(250);
    expect(ids.map((id) => inHoldout(campaign, id, 10))).toEqual(ids.map((id) => inHoldout(campaign, id, 10)));
    expect(ids.some((id) => inHoldout(campaign, id, 0))).toBe(false);
  });

  it('features: days since the last visit, visits in 90 days, vouchers issued and redeemed, the usual hour', () => {
    expect(featuresOf(activity(['2026-10-20', '2026-11-01'], { issued: 3, redeemed: 1 }), at, MARKETS.MY)).toEqual({ 'days since last visit': 29, 'visits in 90 days': 2, 'vouchers issued': 3, 'vouchers redeemed': 1, 'usual hour': 12 });
    expect(featuresOf(undefined, at, MARKETS.MY)).toEqual({});
  });
});
