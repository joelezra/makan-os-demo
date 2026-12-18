import { describe, expect, it, vi } from 'vitest';
import '@makan/contracts/testing/vitest';
import { GROUP_ROW, rebuild, rowKeyOf, type MarketFacts } from '@makan/contracts';
import { fixtureStream, given, type FixtureEvent } from '@makan/contracts/testing';
import { feature as crm } from '../index.ts';
import { MarketSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { hashSignUpCode } from '../decider.ts';
import { lapseCalendar, memberActivity, memberCount } from '../projections.ts';
import { phoneChallenge } from '../records.ts';
import { DEFAULT_CRM_SETTINGS } from '../values.ts';

/**
 * MY and SG are both +480, so no recipe can show a date moving with the
 * offset. This file adds a market at +420 (code `ID`, Asia/Jakarta) to the
 * table, here only, and proves that the voucher's last day, member-count's
 * dates, the lapse calendar's keys and member-activity's hours follow the
 * group's market rather than Malaysia's clock.
 */
vi.mock('@makan/contracts', async (importOriginal) => {
  const real = await importOriginal<typeof import('@makan/contracts')>();
  const { z } = await import('zod');
  const jakarta = { ...real.MARKETS.MY, market: 'ID', name: 'Test +420', utcOffsetMinutes: 420, timezone: 'Asia/Jakarta' };
  const markets: Readonly<Record<string, MarketFacts>> = { ...real.MARKETS, ID: jakarta as unknown as MarketFacts };
  const codes = [...real.MARKET_CODES, 'ID'] as const;
  return {
    ...real,
    MARKETS: markets,
    MARKET_CODES: codes,
    MarketCode: z.enum(codes),
    marketOf: (code: string | undefined) => markets[code ?? real.DEFAULT_MARKET],
    marketOfTimezone: (timezone: string) => Object.values(markets).find((m) => m.timezone === timezone) ?? real.MARKETS.MY,
  };
});

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const c1 = '0192a1b2-0000-7000-8000-00000000c001';
const j1 = '0192a1b2-0000-7000-8000-00000000d001';
const m1 = '0192a1b2-0000-7000-8000-00000000f0a1';
const v1 = '0192a1b2-0000-7000-8000-00000000e201';
const i1 = '0192a1b2-0000-7000-8000-00000000e301';
const outletId = '0192a1b2-0000-7000-8000-00000000a001';
const code = '123456';
/** 16:30 UTC: 00:30 on the 20th in Malaysia, 23:30 on the 19th at +420. */
const lateUtc = '2026-10-19T16:30:00.000Z';
const marketSet = (market: string): FixtureEvent => ({ kind: MarketSet.kind, payload: { market }, at: '2026-10-01T08:00:00+08:00' });
const threeDays = { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 3 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
const onJoin: FixtureEvent = {
  kind: 'campaign set',
  payload: {
    campaignId: '01920000-0000-7000-8000-000000000001',
    revision: 1,
    campaign: { name: 'Welcome', distribution: { kind: 'on join' }, rule: 'all', limitPerMember: 1, onePerMember: false, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null },
    offers: [{ offer: { offerId: '01920000-0000-7000-8000-000000000002', revision: 1 }, name: 'Welcome', terms: threeDays }],
  },
  at: '2026-10-01T08:00:00+08:00',
};
const armed = {
  record: phoneChallenge,
  id: c1,
  data: { phone: '+60123456789', source: 'poster-a', memberOfPhone: null, memberOfPhoneErased: false, requestedAt: [lateUtc], codeHash: hashSignUpCode(c1 as never, code), codeSentAt: lateUtc, attempts: 0, consumedBy: null },
};
const join = { kind: 'join', body: { challengeId: c1, code, name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, consent: { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: false, sms: false } }, language: 'en' }, commandId: j1 };

function expiresAtOf(market: string): unknown {
  const d = given(crm, groupId, organisation).records([armed]).events([marketSet(market), onJoin]).when(join, { actor: { kind: 'customer' }, at: lateUtc });
  const issued = d.decision.outcome === 'accepted' ? d.decision.events.find((event) => event.kind === 'voucher issued') : undefined;
  return (issued?.payload as { expiresAt?: unknown } | undefined)?.expiresAt;
}

describe('dates move with the market (a +420 market added in this test only)', () => {
  it("a voucher good for 3 days ends on the 3rd day of the group's own calendar, written at its offset", () => {
    expect(expiresAtOf('MY')).toBe('2026-10-22T23:59:59.999+08:00');
    expect(expiresAtOf('ID')).toBe('2026-10-21T23:59:59.999+07:00');
  });

  it('the lapse calendar keys a voucher by the date its last day is written in', () => {
    const issued = (expiresAt: string) =>
      fixtureStream(crm, groupId, [
        {
          kind: 'voucher issued',
          payload: { voucherId: v1, memberId: m1, campaignId: '01920000-0000-7000-8000-000000000001', campaignName: 'Welcome', offer: { offerId: '01920000-0000-7000-8000-000000000002', revision: 1 }, terms: threeDays, validFrom: null, expiresAt, why: { kind: 'joined' }, personalisation: null, send: null, drawId: null, card: null },
          at: lateUtc,
        },
      ]);
    const [atPlus7] = issued('2026-10-21T23:59:59.999+07:00');
    const [atPlus8] = issued('2026-10-22T23:59:59.999+08:00');
    expect(atPlus7 && rowKeyOf(lapseCalendar, atPlus7)).toBe('2026-10-21');
    expect(atPlus8 && rowKeyOf(lapseCalendar, atPlus8)).toBe('2026-10-22');
  });

  it("member-count counts a join on the group's own date once its market is set; joins before keep their date", () => {
    const joinedAt = (memberId: string, at: string): FixtureEvent => ({ kind: 'member joined', payload: { memberId, challengeId: c1, source: 'poster-a', nameGiven: false, birthdayGiven: false }, at });
    const count = (events: FixtureEvent[]) => rebuild(memberCount, fixtureStream(crm, groupId, events, organisation)).get(GROUP_ROW);
    expect(count([joinedAt(m1, lateUtc)])).toMatchObject({ market: 'MY', byDate: { '2026-10-20': 1 } });
    expect(count([marketSet('ID'), joinedAt(m1, lateUtc)])).toMatchObject({ market: 'ID', byDate: { '2026-10-19': 1 } });
    expect(count([joinedAt(j1, lateUtc), marketSet('ID'), joinedAt(m1, lateUtc)])?.byDate).toEqual({ '2026-10-20': 1, '2026-10-19': 1 });
  });

  it('member-activity counts a visit in the hour of the zone its business day was stamped in', () => {
    const visit = (timezone: string) =>
      rebuild(
        memberActivity,
        fixtureStream(crm, groupId, [
          { kind: 'member joined', payload: { memberId: m1, challengeId: c1, source: 'poster-a', nameGiven: false, birthdayGiven: false }, at: '2026-10-01T10:00:00+08:00' },
          { kind: 'member identified', payload: { identificationId: i1, memberId: m1, memberNumber: null, stationId: 'trx-front', draftId: null }, at: lateUtc, outlet: { outletId, businessDay: { date: '2026-10-19', timezone, reportingHour: 4 } } },
        ]),
      ).get(m1);
    expect(visit('Asia/Kuala_Lumpur')?.visitsByHour[0]).toBe(1);
    expect(visit('Asia/Jakarta')?.visitsByHour[23]).toBe(1);
    expect(visit('Asia/Kuala_Lumpur')?.visitsByWeekday[1]).toBe(1);
    expect(visit('Asia/Jakarta')?.visitsByWeekday[0]).toBe(1);
  });
});
