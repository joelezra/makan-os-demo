import { describe, expect, it } from 'vitest';
import type { ProgrammeShown, TierView } from '../../domain/values.ts';
import { draftOf, draftProblem, earnsOn, emptyTier, formOf, membersByTier, moneyOf, movesOf, publishBody, tierOf, typedMoney, withTier, withoutTier, type Draft } from '../programme-draft.ts';

const tier = (tierId: string, en: string, fromSpendSen: number, rateBp: number): TierView => ({ tierId, name: { en }, fromSpendSen, gives: rateBp === 0 ? [] : [{ kind: 'cashback', rateBp }] });
const tiers = [tier('mini', 'Mala Mini', 0, 50), tier('baby', 'Mala Baby', 10_000, 100), tier('kaki', 'Mala Kaki', 50_000, 150)];
const live = { programmeId: 'p', revision: 3, currency: 'MYR', rounding: 'up' as const, collectHours: 24, capPerBillSen: null, tiers };
const shown: ProgrammeShown = { live, ladders: [{ revision: 1, at: '2026-01-01', tiers, moved: [] }], former: [] };
const ids = () => {
  let n = 0;
  return () => `id-${String((n += 1))}`;
};
const draft = (): Draft => draftOf(shown, ids(), 'Member');
const member = (memberId: string, spendSen: number) => ({ memberId, joinedAt: '2026-02-01', spendSen, cashbackSen: 0, tier: null });

describe('a programme as the owner starts from it', () => {
  it('is the one in force, else the tiers the group had with ids of their own, else one tier with no rate', () => {
    expect(draft()).toEqual({ from: 3, rounding: 'up', collectHours: 24, capPerBillSen: null, tiers, moves: [] });
    expect(draftOf({ live: null, ladders: [], former: tiers }, ids(), 'Member')).toMatchObject({ from: 0, tiers: [{ tierId: 'id-1', name: { en: 'Mala Mini' } }, { tierId: 'id-2' }, { tierId: 'id-3' }] });
    expect(draftOf({ live: null, ladders: [], former: [] }, ids(), 'Member')).toMatchObject({ from: 0, tiers: [{ tierId: 'id-1', name: { en: 'Member' }, fromSpendSen: 0, gives: [] }] });
  });
});

describe('tiers of old points rules with a threshold above the most a programme holds', () => {
  it('start the draft as they were, and the draft says which way to publish', () => {
    const old = draftOf({ live: null, ladders: [], former: [tier('former-0', 'Rookie', 0, 0), tier('former-1', 'Legend', 1_000_000_000, 100)] }, ids(), 'Member');
    expect(draftProblem(old)).toBe('spend too high');
    expect(draftProblem(withTier(old, tier('id-2', 'Legend', 100_000_000, 100)))).toBeNull();
  });
});

describe('a tier as its form makes it', () => {
  it('reads 0.5 as 0.5%, an amount in the currency, and leaves out empty names', () => {
    expect(tierOf({ ...emptyTier, en: ' Mala OG ', zh: '麻辣大佬', spend: '1,500', rate: '0.5' }, 'og', tiers, 2)).toEqual({ tier: { tierId: 'og', name: { en: 'Mala OG', zh: '麻辣大佬' }, fromSpendSen: 150_000, gives: [{ kind: 'cashback', rateBp: 50 }] } });
    expect(tierOf({ ...emptyTier, en: 'Guest', spend: '5' }, 'g', tiers, 2)).toMatchObject({ tier: { gives: [] } });
    expect(formOf(tiers[2] as TierView, 2)).toMatchObject({ en: 'Mala Kaki', spend: '500', rate: '1.5' });
    expect([moneyOf('12.50', 2), moneyOf('0', 2), moneyOf('12.505', 2), moneyOf('RM5', 2)]).toEqual([1250, 0, null, null]);
    expect([typedMoney(1250, 2), typedMoney(1200, 2), typedMoney(1205, 2)]).toEqual(['12.50', '12', '12.05']);
  });

  it('says what is wrong beside each field', () => {
    expect(tierOf({ ...emptyTier, en: 'mala baby', spend: '100', rate: '0.555' }, 'x', tiers, 2)).toEqual({ problems: { en: 'name taken', spend: 'spend taken', rate: 'rate not a percent' } });
    expect(tierOf({ ...emptyTier, ms: 'a'.repeat(21), spend: 'lots' }, 'x', tiers, 2)).toEqual({ problems: { en: 'name needed', ms: 'name too long', spend: 'spend not an amount' } });
  });
});

describe('the draft as the owner changes it', () => {
  it('keeps tiers in the order of the spend that reaches them, whatever order they are added or re-priced in', () => {
    const added = withTier(draft(), tier('silver', 'Mala Silver', 20_000, 120));
    expect(added.tiers.map((each) => each.tierId)).toEqual(['mini', 'baby', 'silver', 'kaki']);
    expect(withTier(added, tier('baby', 'Mala Baby', 60_000, 160)).tiers.map((each) => each.tierId)).toEqual(['mini', 'silver', 'kaki', 'baby']);
  });

  it("sends a removed tier's members where the owner says, and those sent to a tier removed after it on with them", () => {
    const one = withoutTier(draft(), 'baby', 'kaki', live);
    expect(one).toMatchObject({ tiers: [{ tierId: 'mini' }, { tierId: 'kaki' }], moves: [{ from: 'baby', to: 'kaki' }] });
    expect(withoutTier(one, 'kaki', 'mini', live).moves).toEqual([{ from: 'baby', to: 'mini' }, { from: 'kaki', to: 'mini' }]);
    expect(withoutTier(withTier(draft(), tier('silver', 'Mala Silver', 20_000, 120)), 'silver', 'mini', live).moves).toEqual([]);
  });

  it('cannot be published with no tier at 0, or a rate that falls', () => {
    expect(draftProblem(draft())).toBe(null);
    expect(draftProblem(withoutTier(draft(), 'mini', 'baby', live))).toBe('no tier at 0');
    expect(draftProblem(withTier(draft(), tier('og', 'Mala OG', 150_000, 149)))).toBe('rate falls');
  });

  it('previews RM40 at a tier by the rounding and the limit it would be published with', () => {
    const kaki = tiers[2] as TierView;
    expect(earnsOn(4000, kaki, draft())).toBe(60);
    expect(earnsOn(4000, kaki, { ...draft(), capPerBillSen: 50 })).toBe(50);
    expect([earnsOn(3430, tiers[0] as TierView, { ...draft(), rounding: 'up' }), earnsOn(3430, tiers[0] as TierView, { ...draft(), rounding: 'half up' })]).toEqual([18, 17]);
  });

  it('says who moves from which tier to which, and how many hold each now', () => {
    const members = [member('a', 0), member('b', 12_000), member('c', 15_000), member('d', 60_000)];
    expect(Object.fromEntries(membersByTier(shown, members))).toEqual({ mini: 1, baby: 2, kaki: 1 });
    expect(movesOf(shown, withoutTier(draft(), 'baby', 'mini', live), members, '2026-03-01')).toMatchObject([{ from: { tierId: 'baby' }, to: { tierId: 'mini' }, members: 2 }]);
    expect(movesOf(shown, withTier(draft(), tier('kaki', 'Mala Kaki', 14_000, 150)), members, '2026-03-01')).toMatchObject([{ from: { tierId: 'baby' }, to: { tierId: 'kaki' }, members: 1 }]);
    expect(movesOf(shown, withTier(draft(), tier('baby', 'Renamed', 10_000, 100)), members, '2026-03-01')).toEqual([]);
  });

  it('is sent with the version it was written from', () => {
    expect(publishBody(withoutTier(draft(), 'kaki', 'baby', live))).toEqual({ expected: 3, programme: { rounding: 'up', collectHours: 24, capPerBillSen: null, tiers: tiers.slice(0, 2) }, moves: [{ from: 'kaki', to: 'baby' }] });
  });
});
