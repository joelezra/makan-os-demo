import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given, type FixtureEvent } from '@makan/contracts/testing';
import { BrandSet, MarketSet, OutletSet, StationBound, feature as organisation } from '../../../organisation/domain/index.ts';
import { feature as crm } from '../index.ts';
import { DEFAULT_CRM_SETTINGS } from '../values.ts';
import { groupId, j1, j2, t } from './fixtures.ts';

const programmeId = '0192a1b2-0000-7000-8000-00000000ea00';
const MINI = '0192a1b2-0000-7000-8000-00000000ea01';
const BABY = '0192a1b2-0000-7000-8000-00000000ea02';
const KAKI = '0192a1b2-0000-7000-8000-00000000ea03';
const NEW = '0192a1b2-0000-7000-8000-00000000ea04';
const brand = '0192a1b2-0000-7000-8000-00000000fb01';
const outlet = '0192a1b2-0000-7000-8000-00000000fa01';
const testOutlet = '0192a1b2-0000-7000-8000-00000000fa02';
const abroad = '0192a1b2-0000-7000-8000-00000000fa03';
const billA = '0192a1b2-0000-7000-8000-00000000eb0a';
const trx = { outletId: outlet, businessDay: { date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } };

const tier = (tierId: string, en: string, fromSpendSen: number, rateBp: number) => ({ tierId, name: { en }, fromSpendSen, gives: rateBp === 0 ? [] : [{ kind: 'cashback', rateBp }] });
const three = [tier(MINI, 'Mala Mini', 0, 50), tier(BABY, 'Mala Baby', 10_000, 100), tier(KAKI, 'Mala Kaki', 50_000, 150)];
type Tier = ReturnType<typeof tier>;
const rules = (tiers: readonly Tier[] = three, over: Record<string, unknown> = {}) => ({ rounding: 'up', collectHours: 24, capPerBillSen: null, tiers, ...over });
const revised = (revision: number, at: string, tiers: readonly Tier[] = three, over: Record<string, unknown> = {}, moved: readonly object[] = []): FixtureEvent => ({ kind: 'programme published', payload: { programme: { ...rules(tiers, over), programmeId, revision, currency: 'MYR' }, previous: revision - 1, moved }, at });
const joined = (memberId: string, number: number): FixtureEvent => ({ kind: 'member joined', payload: { memberId, challengeId: memberId, memberNumber: number, source: 'poster-a', nameGiven: true, birthdayGiven: true }, at: t('08:00'), commandId: memberId });
const setUp: readonly FixtureEvent[] = [
  { kind: BrandSet.kind, payload: { brandId: brand, name: 'Kampong Mala' } },
  { kind: OutletSet.kind, payload: { outletId: outlet, brandId: brand, name: 'TRX', reportingHour: 4 } },
  { kind: OutletSet.kind, payload: { outletId: testOutlet, brandId: brand, name: 'Test kitchen', reportingHour: 4, trading: 'test' } },
  { kind: OutletSet.kind, payload: { outletId: abroad, brandId: brand, name: 'Orchard', reportingHour: 4, market: 'SG' } },
  { kind: StationBound.kind, payload: StationBound.upcast[1]?.({ stationId: 'kiosk', outletId: outlet, name: 'Kiosk 1', role: 'unattended', tokenHash: '1'.repeat(64) }) },
  { kind: StationBound.kind, payload: StationBound.upcast[1]?.({ stationId: 'test-kiosk', outletId: testOutlet, name: 'Test kiosk', role: 'unattended', tokenHash: '2'.repeat(64) }) },
  { kind: StationBound.kind, payload: StationBound.upcast[1]?.({ stationId: 'kiosk-abroad', outletId: abroad, name: 'Kiosk 3', role: 'unattended', tokenHash: '3'.repeat(64) }) },
  { kind: StationBound.kind, payload: StationBound.upcast[1]?.({ stationId: 'front', outletId: outlet, name: 'Cashier', role: 'cashier', tokenHash: '4'.repeat(64) }) },
  joined(j1, 100001),
  joined(j2, 100002),
];
const env = (events: readonly FixtureEvent[] = []) => given(crm, groupId, organisation).events([...setUp, ...events]);
const owner = (hhmm = '09:30') => ({ actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-00000000f001', role: 'owner' }, at: t(hhmm) });
const kiosk = (at: string, stationId = 'kiosk') => ({ actor: { kind: 'device', stationId }, at, station: stationId });
const memberAt = (at: string, memberId = j1) => ({ actor: { kind: 'member', memberId }, at });
const publish = (body: Record<string, unknown>) => ({ kind: 'publish programme', body: { expected: 1, programme: rules(), moves: [], ...body } });
const offer = (over: Record<string, unknown> = {}) => ({ kind: 'offer bill rewards', body: { billId: billA, receiptNumber: 'U1-20261019-0001', paidSen: 4000, codes: { keyId: 1, keys: ['a'.repeat(64)] }, ...over } });
const collect = (billId: string | null = billA) => ({ kind: 'collect bill rewards', body: { bill: billId === null ? null : { billId } } });

function after(events: readonly FixtureEvent[], command: { kind: string; body: Record<string, unknown> }, meta: { readonly at: string }): readonly FixtureEvent[] {
  const { decision } = env(events).when(command, meta as never);
  if (decision.outcome !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(decision)}`);
  return [...events, ...decision.events.map((event): FixtureEvent => ({ kind: event.kind, payload: event.payload, at: meta.at, ...(event.kind === 'bill rewards offered' && { outlet: trx }) }))];
}
const live = [revised(1, t('09:00'))];
const offeredAt = (at: string, over: Record<string, unknown> = {}, events: readonly FixtureEvent[] = live) => after(events, offer(over), kiosk(at));

describe('publishing the programme', () => {
  it('makes the next revision, whole, in the currency of the group, with a programme id of its own at the first', () => {
    const { decision } = env().when(publish({ expected: 0 }), owner());
    expect(decision).toMatchObject({ outcome: 'accepted', events: [{ kind: 'programme published', payload: { programme: { ...rules(), revision: 1, currency: 'MYR' }, previous: 0, moved: [] } }] });
    expect(env(live).when(publish({ programme: rules(three, { rounding: 'down' }) }), owner())).toAccept([{ kind: 'programme published', payload: { programme: { ...rules(three, { rounding: 'down' }), programmeId, revision: 2, currency: 'MYR' }, previous: 1, moved: [] } }]);
    const singapore: FixtureEvent = { kind: MarketSet.kind, payload: { market: 'SG' } };
    expect(env([singapore]).when(publish({ expected: 0 }), owner()).decision).toMatchObject({ events: [{ payload: { programme: { currency: 'SGD' } } }] });
  });

  it('is refused from any version but the one in force, with the one in force', () => {
    expect(env(live).when(publish({ expected: 0 }), owner())).toRefuse('newer revision published');
    expect(env(live).when(publish({ expected: 2 }), owner())).toRefuse('newer revision published');
  });

  it('is refused when a higher tier pays less than the one below it', () => {
    expect(env(live).when(publish({ programme: rules([three[0] as Tier, three[1] as Tier, tier(KAKI, 'Mala Kaki', 50_000, 99)]) }), owner())).toRefuse('rate falls at a higher tier');
  });

  it('renames, re-prices, adds and removes tiers by their id; a removed one names where its members go', () => {
    const renamed = [three[0] as Tier, tier(BABY, 'Baby Mala', 12_000, 100), tier(KAKI, 'Mala Kaki', 50_000, 150), tier(NEW, 'Mala OG', 150_000, 200)];
    expect(env(live).when(publish({ programme: rules(renamed) }), owner()).decision).toMatchObject({ outcome: 'accepted', events: [{ payload: { moved: [], programme: { tiers: renamed } } }] });
    const without = rules([three[0] as Tier, three[2] as Tier]);
    expect(env(live).when(publish({ programme: without }), owner())).toRefuse("no tier for the removed tier's members");
    expect(env(live).when(publish({ programme: without, moves: [{ from: BABY, to: BABY }] }), owner())).toRefuse("no tier for the removed tier's members");
    expect(env(live).when(publish({ programme: without, moves: [{ from: BABY, to: NEW }] }), owner())).toRefuse("no tier for the removed tier's members");
    expect(env(live).when(publish({ programme: without, moves: [{ from: BABY, to: KAKI }] }), owner()).decision).toMatchObject({ outcome: 'accepted', events: [{ payload: { moved: [{ from: BABY, to: KAKI }] } }] });
  });

  it("never uses a removed tier's id again: a past member of it would be taken for one of the new tier", () => {
    const removed = [...live, revised(2, t('09:10'), [three[0] as Tier, three[2] as Tier], {}, [{ from: BABY, to: MINI }])];
    expect(env(removed).when(publish({ expected: 2 }), owner())).toRefuse('tier id taken');
  });

  it('takes a rate of 0.5% and refuses a part of a hundredth, a ladder that does not start at 0 or does not rise, and two tiers of one id', () => {
    for (const tiers of [[tier(MINI, 'A', 1, 50)], [tier(MINI, 'A', 0, 50), tier(BABY, 'B', 0, 50)], [tier(MINI, 'A', 0, 50), tier(MINI, 'B', 5, 50)], [tier(MINI, 'A', 0, 0.5)], [tier(MINI, 'A', 0, 10_001)], []]) {
      expect(() => env(live).when(publish({ programme: rules(tiers) }), owner())).toThrow();
    }
    expect(() => env(live).when(publish({ programme: rules(three, { rounding: 'nearest' }) }), owner())).toThrow();
  });

  it("is the owner's alone", () => {
    expect(() => env(live).when(publish({}), kiosk(t('09:30')))).toThrow(/may not be issued/);
    expect(() => env(live).when(publish({}), memberAt(t('09:30')))).toThrow(/may not be issued/);
  });
});

describe('offering the rewards of a paid bill', () => {
  it("freezes every tier's amount with the revision, the rounding and the limit it was worked out by; the kiosk promises the lowest", () => {
    expect(env(live).when(offer(), kiosk(t('12:00'))).decision).toMatchObject({
      outcome: 'accepted',
      events: [{ kind: 'bill rewards offered', outletId: outlet, payload: { paidSen: 4000, currency: 'MYR', programmeId, revision: 1, rounding: 'up', capPerBillSen: null, promisedSen: 20, amounts: [{ tierId: MINI, rateBp: 50, cashbackSen: 20 }, { tierId: BABY, rateBp: 100, cashbackSen: 40 }, { tierId: KAKI, rateBp: 150, cashbackSen: 60 }], collectHours: 24, collectUntil: '2026-10-20T12:00:00.000+08:00', test: false } }],
    });
    expect(env(live).when(offer({ paidSen: 3430 }), kiosk(t('12:00'))).decision).toMatchObject({ events: [{ payload: { promisedSen: 18 } }] });
    expect(env([revised(1, t('09:00'), three, { rounding: 'half up' })]).when(offer({ paidSen: 3430 }), kiosk(t('12:00'))).decision).toMatchObject({ events: [{ payload: { promisedSen: 17 } }] });
    expect(env([revised(1, t('09:00'), three, { capPerBillSen: 30 })]).when(offer(), kiosk(t('12:00'))).decision).toMatchObject({ events: [{ payload: { promisedSen: 20, capPerBillSen: 30, amounts: [{ cashbackSen: 20 }, { cashbackSen: 30 }, { cashbackSen: 30 }] } }] });
  });

  it('is refused with no programme, no rate at any tier or nothing paid; with a rate only higher up it promises 0 and still offers', () => {
    expect(env().when(offer(), kiosk(t('12:00')))).toRefuse('nothing to earn');
    expect(env([revised(1, t('09:00'), [tier(MINI, 'Mala Mini', 0, 0)])]).when(offer(), kiosk(t('12:00')))).toRefuse('nothing to earn');
    expect(env(live).when(offer({ paidSen: 0 }), kiosk(t('12:00')))).toRefuse('nothing to earn');
    expect(env([revised(1, t('09:00'), [tier(MINI, 'Mala Mini', 0, 0), tier(BABY, 'Mala Baby', 10_000, 100)])]).when(offer(), kiosk(t('12:00'))).decision).toMatchObject({ events: [{ payload: { promisedSen: 0, amounts: [{ cashbackSen: 0 }, { cashbackSen: 40 }] } }] });
  });

  it("is refused away from an unattended station, a second time for one bill, without the cloud's code, and at an outlet that trades in another currency", () => {
    expect(env(live).when(offer(), kiosk(t('12:00'), 'front'))).toRefuse('not at an unattended station');
    expect(env(offeredAt(t('12:00'))).when(offer(), kiosk(t('12:01')))).toRefuse('already offered');
    expect(env(live).when(offer({ codes: undefined }), kiosk(t('12:00')))).toRefuse('codes not made');
    expect(env(live).when(offer(), kiosk(t('12:00'), 'kiosk-abroad'))).toRefuse('another currency');
  });

  describe('under the revision a kiosk quotes', () => {
    const two = [...live, revised(2, t('10:00'), [tier(MINI, 'Mala Mini', 0, 100), ...three.slice(1)])];
    const promised = (revision: number | undefined, at: string) => {
      const { decision } = env(two).when(offer(revision === undefined ? {} : { revision }), kiosk(at));
      return decision.outcome === 'accepted' ? (decision.events[0]?.payload as { readonly revision: number; readonly promisedSen: number }) : decision;
    };

    it('is the one quoted when it is in force, and the one in force with none quoted', () => {
      expect(promised(2, t('12:00'))).toMatchObject({ revision: 2, promisedSen: 40 });
      expect(promised(undefined, t('12:00'))).toMatchObject({ revision: 2, promisedSen: 40 });
    });

    it('is a replaced one for its own collect hours from the publish that replaced it, then the one in force', () => {
      expect(promised(1, t('12:00'))).toMatchObject({ revision: 1, promisedSen: 20 });
      expect(promised(1, '2026-10-20T10:00:00+08:00')).toMatchObject({ revision: 1 });
      expect(promised(1, '2026-10-20T10:00:01+08:00')).toMatchObject({ revision: 2, promisedSen: 40 });
    });

    it('is the one in force when the kiosk quotes one that never was', () => {
      expect(promised(9, t('12:00'))).toMatchObject({ revision: 2 });
    });
  });
});

describe('collecting the rewards of a bill', () => {
  const kindsOf = (events: readonly FixtureEvent[]) => events.map((event) => event.kind);

  it("pays the member's own tier, counts the money paid toward the next, and records the tier it reached", () => {
    const first = offeredAt(t('12:00'), { paidSen: 50_000 });
    const collected = after(first, collect(), memberAt(t('12:10')));
    expect(collected.slice(first.length)).toMatchObject([
      { kind: 'bill rewards collected', payload: { billId: billA, memberId: j1, outletId: outlet, brandId: brand, businessDate: '2026-10-19', paidSen: 50_000, newMember: false, test: false, tierId: MINI, tier: { tierId: KAKI, revision: 1 } } },
      { kind: 'cashback earned', payload: { memberId: j1, tierId: MINI, rateBp: 50, rounding: 'up', cashbackSen: 250, paidSen: 50_000, revision: 1 } },
      { kind: 'member tier changed', payload: { memberId: j1, from: null, to: KAKI, reason: 'reached' } },
    ]);
    const billB = '0192a1b2-0000-7000-8000-00000000eb0b';
    const second = after(collected, offer({ billId: billB }), kiosk(t('13:00')));
    expect(after(second, collect(billB), memberAt(t('13:05'))).slice(second.length)).toMatchObject([{ kind: 'bill rewards collected', payload: { tierId: KAKI } }, { kind: 'cashback earned', payload: { tierId: KAKI, rateBp: 150, cashbackSen: 60 } }]);
  });

  it('pays what its QR offered whatever was published since: a lower rate, a removed tier, another rounding', () => {
    const reached = after(offeredAt(t('12:00'), { paidSen: 50_000 }), collect(), memberAt(t('12:10')));
    const billB = '0192a1b2-0000-7000-8000-00000000eb0b';
    const open = after(reached, offer({ billId: billB }), kiosk(t('13:00')));
    const published = [...open, revised(2, t('13:01'), [tier(MINI, 'Mala Mini', 0, 10), tier(BABY, 'Mala Baby', 10_000, 20)], { rounding: 'down' }, [{ from: KAKI, to: BABY }])];
    expect(after(published, collect(billB), memberAt(t('13:05'))).slice(published.length)).toMatchObject([
      { kind: 'bill rewards collected', payload: { tierId: KAKI, tier: { tierId: BABY, revision: 2 } } },
      { kind: 'cashback earned', payload: { tierId: KAKI, rateBp: 150, rounding: 'up', cashbackSen: 60, revision: 1 } },
      { kind: 'member tier changed', payload: { from: KAKI, to: BABY, reason: 'tier removed', revision: 2 } },
    ]);
    const billC = '0192a1b2-0000-7000-8000-00000000eb0c';
    const next = after(published, offer({ billId: billC }), kiosk(t('13:10')));
    expect(after(next, collect(billC), memberAt(t('13:12')))).toMatchObject([...next, { kind: 'bill rewards collected' }, { kind: 'cashback earned', payload: { tierId: BABY, rateBp: 20, cashbackSen: 8 } }, { kind: 'member tier changed' }]);
  });

  it('records a tier a publish moved its spend to as moved by that version', () => {
    const reached = after(offeredAt(t('12:00'), { paidSen: 9_000 }), collect(), memberAt(t('12:10')));
    const published = [...reached, revised(2, t('12:30'), [three[0] as Tier, tier(BABY, 'Mala Baby', 5_000, 100), three[2] as Tier])];
    const billB = '0192a1b2-0000-7000-8000-00000000eb0b';
    const open = after(published, offer({ billId: billB, paidSen: 100 }), kiosk(t('13:00')));
    expect(after(open, collect(billB), memberAt(t('13:05'))).slice(open.length)).toMatchObject([{ kind: 'bill rewards collected', payload: { tierId: BABY } }, { kind: 'cashback earned', payload: { cashbackSen: 1 } }, { kind: 'member tier changed', payload: { from: MINI, to: BABY, reason: 'revision' } }]);
  });

  it('is once: the member who has it is told so with nothing new, another is refused, and no bill, past the window or an erased member is refused', () => {
    const open = offeredAt(t('12:00'));
    const taken = after(open, collect(), memberAt(t('12:10')));
    expect(kindsOf(after(taken, collect(), memberAt(t('12:11')))).slice(taken.length)).toEqual([]);
    expect(env(taken).when(collect(), memberAt(t('12:12'), j2))).toRefuse('already collected');
    expect(env(open).when(collect(null), memberAt(t('12:10')))).toRefuse('unknown reward code');
    expect(env(open).when(collect('0192a1b2-0000-7000-8000-00000000eb0f'), memberAt(t('12:10')))).toRefuse('unknown reward code');
    expect(env(open).when(collect(), memberAt('2026-10-20T12:00:00+08:00')).decision.outcome).toBe('accepted');
    expect(env(open).when(collect(), memberAt('2026-10-20T12:00:01+08:00'))).toRefuse('collect window closed');
    expect(env(open).when(collect(), memberAt(t('12:10'), '0192a1b2-0000-7000-8000-00000000d0ff'))).toRefuse('not a member');
    expect(env([...open, { kind: 'member erased', payload: { memberId: j1 }, at: t('12:05') }]).when(collect(), memberAt(t('12:10')))).toRefuse('member erased');
  });

  it("at a test outlet adds nothing to the member and moves no tier", () => {
    const open = after(live, offer({ paidSen: 50_000 }), kiosk(t('12:00'), 'test-kiosk'));
    expect(after(open, collect(), memberAt(t('12:10'))).slice(open.length)).toMatchObject([{ kind: 'bill rewards collected', payload: { test: true, tier: { tierId: MINI } } }]);
  });

  it('pays no cashback at a tier with none, and still counts the spend', () => {
    const none = [revised(1, t('09:00'), [tier(MINI, 'Mala Mini', 0, 0), tier(BABY, 'Mala Baby', 10_000, 100)])];
    const open = offeredAt(t('12:00'), {}, none);
    expect(kindsOf(after(open, collect(), memberAt(t('12:10'))).slice(open.length))).toEqual(['bill rewards collected']);
  });
});

describe("the member page's pictures", () => {
  const picture = (n: number) => `0192a1b2-0000-7000-8000-00000000b00${String(n)}.png`;
  it('keep what is left out, take off what is null, and start from those of the points rules a group set before', () => {
    const points = { pointsPerUnit: 1, senPerPoint: 1, tiers: [{ name: 'Mala Mini', from: 0 }], mascot: picture(1), storeIcon: picture(2) };
    const settings = { ...DEFAULT_CRM_SETTINGS, points };
    const before: FixtureEvent = { kind: 'crm settings changed', payload: { settings }, at: t('08:30') };
    expect(env([before]).when({ kind: 'set membership pictures', body: { pictures: { mascot: null, infoIcon: picture(3) } } }, owner())).toAccept([{ kind: 'crm settings changed', payload: { settings: { ...settings, pictures: { storeIcon: picture(2), infoIcon: picture(3) } } } }]);
  });
});
