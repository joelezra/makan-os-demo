import { describe, expect, it } from 'vitest';
import { amountsOn, basisPointsOf, cashbackSen, heldTierId, ratePercent, ratesHold, standingOf, tierNameIn, type HeldStanding, type Ladder, type ProgrammeShown, type TierView } from '../values.ts';
import { tierAfterSpend } from '../programme.values.ts';

const tier = (tierId: string, fromSpendSen: number, rateBp: number): TierView => ({ tierId, name: { en: tierId }, fromSpendSen, gives: rateBp === 0 ? [] : [{ kind: 'cashback', rateBp }] });
const tiers = [tier('mini', 0, 50), tier('baby', 10_000, 100), tier('kaki', 50_000, 150), tier('og', 150_000, 200)];
const rules = { rounding: 'up' as const, collectHours: 24, capPerBillSen: null, tiers };
const before = (a: string, b: string) => a < b;

describe('cashback on the money paid, in whole sen', () => {
  it.each([
    [4000, [20, 40, 60, 80]],
    [1540, [8, 16, 24, 31]],
    [3430, [18, 35, 52, 69]],
    [1, [1, 1, 1, 1]],
    [0, [0, 0, 0, 0]],
  ] as const)('a bill of %i sen earns %j at each tier, rounded up', (paidSen, earns) => {
    expect(amountsOn(rules, paidSen).map((amount) => amount.cashbackSen)).toEqual(earns);
  });

  it('follows the rounding the owner set: RM34.30 at 0.5% is 18 up, 17 half up, 17 down; an exact half goes up by half up only', () => {
    expect((['up', 'half up', 'down'] as const).map((rounding) => cashbackSen(3430, 50, rounding))).toEqual([18, 17, 17]);
    expect((['up', 'half up', 'down'] as const).map((rounding) => [99, 100, 101].map((paid) => cashbackSen(paid, 50, rounding)))).toEqual([[1, 1, 1], [0, 1, 1], [0, 0, 0]]);
    expect(cashbackSen(4000, 50, 'up')).toBe(20);
  });

  it('stays whole at the largest bill and rate a programme can hold', () => {
    expect(cashbackSen(100_000_000, 10_000, 'up')).toBe(100_000_000);
    expect(cashbackSen(99_999_999, 1, 'up')).toBe(10_000);
  });

  it('is at most the limit for one bill, at every tier', () => {
    expect(amountsOn({ ...rules, capPerBillSen: 50 }, 4000).map((amount) => amount.cashbackSen)).toEqual([20, 40, 50, 50]);
  });

  it('is none at a tier with no cashback rule, whatever the rounding', () => {
    expect(amountsOn({ ...rules, tiers: [tier('mini', 0, 0), tier('baby', 10_000, 100)] }, 4000).map((amount) => amount.cashbackSen)).toEqual([0, 40]);
  });

  it('holds when no tier pays less than the one below it', () => {
    expect(ratesHold(tiers)).toBe(true);
    expect(ratesHold([tier('a', 0, 100), tier('b', 1, 100)])).toBe(true);
    expect(ratesHold([tier('a', 0, 100), tier('b', 1, 0)])).toBe(false);
  });

  it('reads and writes a rate with no float: 0.5% is 50', () => {
    expect([50, 100, 150, 200, 125, 5, 0, 10_000].map(ratePercent)).toEqual(['0.5', '1', '1.5', '2', '1.25', '0.05', '0', '100']);
    expect(['0.5', '1', '1.50', '2', '1.25', '0.05', '100', '1,5'].map(basisPointsOf)).toEqual([50, 100, 150, 200, 125, 5, 10_000, 150]);
    expect(['', 'abc', '0.555', '-1', '101', '1e2'].map(basisPointsOf)).toEqual([null, null, null, null, null, null]);
  });
});

describe('the tier a member holds', () => {
  const first: Ladder = { revision: 1, at: '2026-01-01', tiers, moved: [] };
  const joined = (spendSen: number, held: HeldStanding['tier'] = null): HeldStanding => ({ joinedAt: '2026-02-01', spendSen, tier: held });
  const at = (ladders: readonly Ladder[], held: HeldStanding, through = ladders.at(-1)?.revision ?? 0) => heldTierId(ladders, held, through, before);

  it('is the first one from joining, and the highest their spend reaches', () => {
    expect([0, 9_999, 10_000, 50_000, 149_999, 150_000].map((spend) => at([first], joined(spend)))).toEqual(['mini', 'mini', 'baby', 'kaki', 'kaki', 'og']);
    expect(heldTierId([], joined(0), 1, before)).toBe(null);
  });

  it('is kept through a rename and a re-priced ladder, and never falls because a threshold moved', () => {
    const dearer: Ladder = { ...first, revision: 2, at: '2026-03-01', tiers: first.tiers.map((each) => ({ ...each, fromSpendSen: each.fromSpendSen * 2 })) };
    expect(at([first, dearer], joined(10_000, { tierId: 'baby', revision: 1 }))).toBe('baby');
    expect(at([first, dearer], joined(10_000))).toBe('baby');
    const cheaper: Ladder = { ...first, revision: 3, at: '2026-04-01', tiers: first.tiers.map((each) => ({ ...each, fromSpendSen: Math.floor(each.fromSpendSen / 10) })) };
    expect(at([first, dearer, cheaper], joined(10_000, { tierId: 'baby', revision: 1 }))).toBe('kaki');
  });

  it('follows a removed tier to where the owner sent its members, through several publishes', () => {
    const noBaby: Ladder = { revision: 2, at: '2026-03-01', tiers: first.tiers.filter((each) => each.tierId !== 'baby'), moved: [{ from: 'baby', to: 'mini' }] };
    expect(at([first, noBaby], joined(10_000, { tierId: 'baby', revision: 1 }))).toBe('mini');
    const noKaki: Ladder = { revision: 3, at: '2026-04-01', tiers: noBaby.tiers.filter((each) => each.tierId !== 'kaki'), moved: [{ from: 'kaki', to: 'og' }] };
    expect(at([first, noBaby, noKaki], joined(60_000, { tierId: 'kaki', revision: 1 }))).toBe('og');
    expect(at([first, noBaby, noKaki], joined(60_000, { tierId: 'kaki', revision: 1 }), 2)).toBe('kaki');
  });

  it('reads the tier under an older revision as it was then', () => {
    const added: Ladder = { revision: 2, at: '2026-03-01', tiers: [...first.tiers, { tierId: 'boss', fromSpendSen: 300_000 }], moved: [] };
    expect(at([first, added], joined(400_000), 1)).toBe('og');
    expect(at([first, added], joined(400_000), 2)).toBe('boss');
  });

  it('a member who joined after a publish starts at the first tier of that one', () => {
    const renamed: Ladder = { revision: 2, at: '2026-01-15', tiers: [{ tierId: 'new-first', fromSpendSen: 0 }, ...first.tiers.slice(1)], moved: [{ from: 'mini', to: 'new-first' }] };
    expect(at([first, renamed], joined(0))).toBe('new-first');
  });

  it('moves up with the spend of a bill, never down', () => {
    expect(tierAfterSpend(first, 'mini', 50_000)).toBe('kaki');
    expect(tierAfterSpend(first, 'og', 0)).toBe('og');
  });
});

describe("a member's standing as a page shows it", () => {
  const live = { ...rules, programmeId: 'p', revision: 1, currency: 'MYR' };
  const row: ProgrammeShown = { live, ladders: [{ revision: 1, at: '2026-01-01', tiers, moved: [] }], former: [] };
  const held = (spendSen: number) => ({ joinedAt: '2026-02-01', spendSen, cashbackSen: 60, tier: null });

  it('gives their tier, the next one with the spend to go, and the cashback they hold', () => {
    expect(standingOf(row, held(9_000), before)).toEqual({ tier: tiers[0], rank: 0, next: { tier: tiers[1], toGoSen: 1_000 }, cashbackSen: 60 });
    expect(standingOf(row, held(200_000), before)).toMatchObject({ rank: 3, next: null });
  });

  it('before the first publish shows the tiers the group had, by the same spend, and with none shows no tier', () => {
    expect(standingOf({ live: null, ladders: [], former: tiers }, held(10_000), before)).toMatchObject({ tier: { tierId: 'baby' }, rank: 1 });
    expect(standingOf({ live: null, ladders: [], former: [] }, held(0), before)).toEqual({ tier: null, rank: 0, next: null, cashbackSen: 60 });
  });

  it("reads a tier's name in the page's language, English where the owner gave none", () => {
    expect([tierNameIn({ en: 'Friend', ms: 'Kawan' }, 'ms'), tierNameIn({ en: 'Friend' }, 'zh')]).toEqual(['Kawan', 'Friend']);
  });
});
