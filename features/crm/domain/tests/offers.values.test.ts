import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { sen } from '@makan/contracts/client';
import { AutomaticTerms, type AutomaticBenefit, type Condition, type OfferCombining } from '../commands.ts';
import { priceBill, type DiscountInput } from '../../../money-engine/domain/values.ts';
import { controlDay, discountOfBenefit, inControlGroup, pickOffers, type Basket, type BasketLine, type LiveOffer, type OfferContext, type OfferUse } from '../offers.values.ts';

const outlet = '0192a1b2-0000-7000-8000-00000000a001';
const otherOutlet = '0192a1b2-0000-7000-8000-00000000a002';
const id = (n: number) => `0192a1b2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const tea = id(0x7ea);
const coffee = id(0xc0f);

const line = (lineId: string, dinerId: string, unitPrice: number, count = 1, itemId: string | null = null, kind: BasketLine['kind'] = 'menu'): BasketLine => ({
  lineId,
  parentLineId: null,
  quantity: { kind: 'count', count, unitPrice: sen(unitPrice) },
  taxClass: { taxClass: 'none', rateBp: 0 },
  serviceCharge: false,
  dinerId,
  itemId,
  kind,
});

/** Design 3.3's worked example: host H, diners A and B, delivery, RM5.00 fee. */
const example: Basket = {
  lines: [line('H bowl', 'H', 2100), line('A bowl', 'A', 1750), line('B bowl', 'B', 1400), line('B tea', 'B', 700, 1, tea), line('fee', 'H', 500, 1, null, 'delivery fee')],
};

const terms = (over: Partial<z.input<typeof AutomaticTerms>>): AutomaticTerms =>
  AutomaticTerms.parse({ conditions: [], reward: { kind: 'flat', benefit: { kind: 'percent off', percent: 10, capSen: null } }, limits: { usesPerMember: null, usesInAll: null, budgetSen: null }, priority: 0, stackable: false, validity: { from: '2026-12-01', until: null }, control: null, ...over });
const percent = (p: number): AutomaticBenefit => ({ kind: 'percent off', percent: p, capSen: null });
const offer = (n: number, name: string, t: AutomaticTerms): LiveOffer => ({ offer: { offerId: id(n) as LiveOffer['offer']['offerId'], revision: 1 }, name, terms: t });

const delivery8 = offer(1, 'Delivery 8%', terms({ conditions: [{ kind: 'dining modes', modes: ['delivery'] }], reward: { kind: 'flat', benefit: percent(8) }, priority: 10 }));
const groupSteps = offer(2, 'Group order', terms({ reward: { kind: 'group steps', steps: [{ atLeast: 3, reward: percent(10) }, { atLeast: 5, reward: percent(15) }, { atLeast: 8, reward: percent(20) }] }, priority: 20 }));
const lunchPickup = offer(3, 'Lunch pickup 12%', terms({ conditions: [{ kind: 'dining modes', modes: ['pickup'] }, { kind: 'window', window: { weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: { from: '11:00', until: '14:00' } } }], reward: { kind: 'flat', benefit: percent(12) } }));

const noUse: OfferUse = { byMember: 0, inAll: 0, sen: 0 };
const context = (over: Partial<OfferContext> = {}): OfferContext => ({
  outletId: outlet,
  diningMode: 'delivery',
  at: { date: '2026-12-08', weekday: 'tue', minutes: 12 * 60 + 10 },
  businessDay: '2026-12-08',
  groupSize: 3,
  groupOrder: true,
  memberOf: () => null,
  segmentsOf: () => [],
  used: () => noUse,
  ...over,
});
const pick = (offers: LiveOffer[], rule: OfferCombining = 'best single', over: Partial<OfferContext> = {}, basket: Basket = example) => pickOffers(offers, basket, context(over), rule);

describe('the combining rule, on design 3.3\'s worked example', () => {
  const offers = [delivery8, groupSteps, lunchPickup];

  it('best single: group 10% (595 sen) beats delivery 8% (476 sen); delivery is withheld as lost to the best; pickup does not match', () => {
    const picked = pick(offers);
    expect(picked.decision.applied).toEqual([{ offer: groupSteps.offer, sen: 595, members: [] }]);
    expect(picked.decision.qualified).toEqual([{ offer: delivery8.offer, sen: 476 }, { offer: groupSteps.offer, sen: 595 }]);
    expect(picked.decision.withheld).toEqual([{ offer: delivery8.offer, reason: 'lost to the best', dinerId: null }]);
    expect(picked.discounts).toEqual([{ discountId: groupSteps.offer.offerId, scope: 'bill', eligibleLineIds: ['H bowl', 'A bowl', 'B bowl', 'B tea'], benefit: { kind: 'percent', rateBp: 1000, cap: null } }]);
  });

  it('added: 18% once off the menu lines, 1,071 sen, split back to the offers by rate', () => {
    const picked = pick(offers, 'added');
    expect(picked.discounts).toHaveLength(1);
    expect(picked.discounts[0]?.benefit).toEqual({ kind: 'percent', rateBp: 1800, cap: null });
    expect(picked.decision.applied.reduce((sum, a) => sum + a.sen, 0)).toBe(1071);
    expect(picked.decision.applied).toEqual([{ offer: groupSteps.offer, sen: 595, members: [] }, { offer: delivery8.offer, sen: 476, members: [] }]);
    expect(picked.decision.withheld).toEqual([]);
  });

  it('compounded: 595 sen, then 8% of the 5,355 left, 428 sen: 1,023 in all', () => {
    const picked = pick(offers, 'compounded');
    expect(picked.decision.applied).toEqual([{ offer: groupSteps.offer, sen: 595, members: [] }, { offer: delivery8.offer, sen: 428, members: [] }]);
  });

  it('nudges "2 more orders unlocks 15%" on a group order before lock', () => {
    expect(pick(offers).nudge).toEqual({ offer: groupSteps.offer, moreOrders: 2, reward: percent(15) });
  });

  it('never nudges a personal order', () => {
    expect(pick(offers, 'best single', { groupOrder: false, groupSize: 1 }).nudge).toBeNull();
  });

  it('under best single, does not nudge to a step that would not beat the best the group has', () => {
    const big = offer(4, 'Delivery 20%', terms({ reward: { kind: 'flat', benefit: percent(20) }, priority: 5 }));
    expect(pick([groupSteps, big]).nudge).toBeNull();
  });
});

describe('crm.combining-rule: two offers that both apply, 10% and 5%', () => {
  const ten = offer(10, 'Ten', terms({ reward: { kind: 'flat', benefit: percent(10) }, priority: 2 }));
  const five = offer(11, 'Five', terms({ reward: { kind: 'flat', benefit: percent(5) }, priority: 1 }));
  const basket: Basket = { lines: [line('bowl', 'H', 10_000)] };

  it('takes 10% under best single, 15% under added, 10% then 5% of what is left under compounded', () => {
    expect(pick([ten, five], 'best single', {}, basket).decision.applied).toEqual([{ offer: ten.offer, sen: 1000, members: [] }]);
    expect(pick([ten, five], 'added', {}, basket).decision.applied).toEqual([{ offer: ten.offer, sen: 1000, members: [] }, { offer: five.offer, sen: 500, members: [] }]);
    expect(pick([ten, five], 'compounded', {}, basket).decision.applied).toEqual([{ offer: ten.offer, sen: 1000, members: [] }, { offer: five.offer, sen: 450, members: [] }]);
  });

  it('applies a stackable offer on top of the best single, on what the best left', () => {
    const stackable = offer(11, 'Five', terms({ reward: { kind: 'flat', benefit: percent(5) }, priority: 1, stackable: true }));
    expect(pick([ten, stackable], 'best single', {}, basket).decision.applied).toEqual([{ offer: ten.offer, sen: 1000, members: [] }, { offer: stackable.offer, sen: 450, members: [] }]);
  });

  it('breaks an equal saving by priority, then the older offer', () => {
    const a = offer(20, 'A', terms({ priority: 1 }));
    const b = offer(21, 'B', terms({ priority: 2 }));
    const c = offer(19, 'C', terms({ priority: 2 }));
    expect(pick([a, b, c], 'best single', {}, basket).decision.applied).toEqual([{ offer: c.offer, sen: 1000, members: [] }]);
  });

  it('under added, turns percent offers over different lines into amounts worked out on the menu lines', () => {
    const tenOnBowl = offer(30, 'Ten', terms({ reward: { kind: 'flat', benefit: percent(10) }, priority: 2 }));
    const membersFive = offer(31, 'Five', terms({ conditions: [{ kind: 'audience', audience: { kind: 'members' } }], reward: { kind: 'flat', benefit: percent(5) }, priority: 1 }));
    const two: Basket = { lines: [line('M bowl', 'M', 10_000), line('G bowl', 'G', 10_000)] };
    const picked = pick([tenOnBowl, membersFive], 'added', { memberOf: (diner) => (diner === 'M' ? id(0xaaa) : null) }, two);
    expect(picked.decision.applied).toEqual([{ offer: tenOnBowl.offer, sen: 2000, members: [{ memberId: id(0xaaa), sen: 1000 }] }, { offer: membersFive.offer, sen: 500, members: [{ memberId: id(0xaaa), sen: 500 }] }]);
    expect(picked.discounts[1]?.benefit).toEqual({ kind: 'amount', amount: 500 });
  });

  it('puts at most four discounts on one bill, the rest withheld as over the discount limit', () => {
    const many = [1, 2, 3, 4, 5].map((n) => offer(40 + n, `S${String(n)}`, terms({ reward: { kind: 'flat', benefit: percent(1) }, priority: n })));
    const picked = pick(many, 'compounded', {}, basket);
    expect(picked.discounts).toHaveLength(4);
    expect(picked.decision.withheld).toEqual([{ offer: many[0]?.offer, reason: 'over the discount limit', dinerId: null }]);
  });

  it('under best single, the best takes the first slot ahead of higher-priority stacked offers: 50% then four 1% offers', () => {
    const ones = [1, 2, 3, 4].map((n) => offer(0x930 + n, `1% ${String(n)}`, terms({ reward: { kind: 'flat', benefit: percent(1) }, stackable: true, priority: 10 })));
    const half = offer(0x935, '50%', terms({ reward: { kind: 'flat', benefit: percent(50) } }));
    const bowl: Basket = { lines: [line('bowl', 'H', 10_000)] };
    const { decision, discounts } = pick([...ones, half], 'best single', {}, bowl);
    expect(discounts[0]?.discountId).toBe(half.offer.offerId);
    expect(decision.applied[0]).toEqual({ offer: half.offer, sen: 5000, members: [] });
    const total = decision.applied.reduce((sum, a) => sum + a.sen, 0);
    const stackedOnly = pick(ones, 'best single', {}, bowl).decision.applied.reduce((sum, a) => sum + a.sen, 0);
    expect(total).toBeGreaterThan(stackedOnly);
    expect(decision.withheld).toEqual([{ offer: ones[3]?.offer, reason: 'over the discount limit', dinerId: null }]);
  });

  it('under best single, the best applies before a higher-priority stacked RM5 off: 10% of RM100, then RM5, RM15 in all', () => {
    const tenth = offer(0x936, '10%', terms({ reward: { kind: 'flat', benefit: percent(10) } }));
    const five = offer(0x937, 'RM5 off', terms({ reward: { kind: 'flat', benefit: { kind: 'amount off', sen: 500 } }, stackable: true, priority: 5 }));
    const { decision } = pick([tenth, five], 'best single', {}, { lines: [line('bill', 'H', 10_000)] });
    expect(decision.applied).toEqual([{ offer: tenth.offer, sen: 1000, members: [] }, { offer: five.offer, sen: 500, members: [] }]);
  });

  it('fills the cap by priority under added too: a low-priority free item is cut, not a higher RM1 off', () => {
    const amounts = [1, 2, 3, 4].map((n) => offer(0x920 + n, `A${String(n)}`, terms({ reward: { kind: 'flat', benefit: { kind: 'amount off', sen: 100 } }, priority: 10 })));
    const free = offer(0x925, 'Free tea', terms({ reward: { kind: 'flat', benefit: { kind: 'free item', itemId: tea } } }));
    const teaAndBowl: Basket = { lines: [line('tea', 'H', 700, 1, tea), line('bowl', 'H', 2000)] };
    const { decision } = pick([free, ...amounts], 'added', {}, teaAndBowl);
    expect(decision.applied.map((a) => a.offer).sort((a, b) => a.offerId.localeCompare(b.offerId))).toEqual(amounts.map((a) => a.offer));
    expect(decision.applied.reduce((sum, a) => sum + a.sen, 0)).toBe(400);
    expect(decision.withheld).toEqual([{ offer: free.offer, reason: 'over the discount limit', dinerId: null }]);
  });

  it('applies the cap before judging what is left: a free item cut by the cap empties no kept offer', () => {
    const member = id(0xbbd);
    const half = offer(46, 'Members 50%', terms({ conditions: [{ kind: 'audience', audience: { kind: 'members' } }], reward: { kind: 'flat', benefit: percent(50) }, priority: 20 }));
    const fives = [1, 2, 3, 4].map((n) => offer(46 + n, `5% ${String(n)}`, terms({ reward: { kind: 'flat', benefit: percent(5) }, priority: 20 - n })));
    const free = offer(51, 'Free tea', terms({ reward: { kind: 'flat', benefit: { kind: 'free item', itemId: tea } } }));
    const twoDiners: Basket = { lines: [line('a tea', 'A', 700, 1, tea), line('g bowl', 'G', 2000)] };
    const picked = pick([half, ...fives, free], 'compounded', { memberOf: (diner) => (diner === 'A' ? member : null) }, twoDiners);
    expect(picked.decision.applied[0]).toEqual({ offer: half.offer, sen: 350, members: [{ memberId: member, sen: 350 }] });
    expect(picked.decision.applied.map((a) => a.offer)).toEqual([half.offer, ...fives.slice(0, 3).map((f) => f.offer)]);
    expect(picked.decision.withheld).toEqual([fives[3]?.offer, free.offer].map((o) => ({ offer: o, reason: 'over the discount limit', dinerId: null })));
  });
});

describe('crm.automatic-offer: an offer for one outlet\'s pickup orders on weekdays 11:00-14:00', () => {
  const lunch = offer(50, 'Lunch', terms({ conditions: [{ kind: 'at outlets', outletIds: [outlet] }, { kind: 'dining modes', modes: ['pickup'] }, { kind: 'window', window: { weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: { from: '11:00', until: '14:00' } } }] as Condition[] }));
  const basket: Basket = { lines: [line('bowl', 'H', 2000)] };
  const at = (minutes: number, weekday: 'tue' | 'sat' = 'tue') => ({ date: '2026-12-08', weekday, minutes });

  it('applies to a pickup order there at 12:00', () => {
    expect(pick([lunch], 'best single', { diningMode: 'pickup', at: at(12 * 60) }, basket).decision.applied).toEqual([{ offer: lunch.offer, sen: 200, members: [] }]);
  });

  it('does not apply at 15:00, for delivery, at another outlet or on a Saturday', () => {
    for (const over of [{ diningMode: 'pickup' as const, at: at(15 * 60) }, { diningMode: 'delivery' as const, at: at(12 * 60) }, { diningMode: 'pickup' as const, at: at(12 * 60), outletId: otherOutlet }, { diningMode: 'pickup' as const, at: at(12 * 60, 'sat') }]) {
      const picked = pick([lunch], 'best single', over, basket);
      expect(picked.decision).toEqual({ rule: 'best single', applied: [], qualified: [], withheld: [] });
      expect(picked.discounts).toEqual([]);
    }
  });

  it('shows "later today" before its hours open, never in the total', () => {
    const picked = pick([lunch], 'best single', { diningMode: 'pickup', at: at(9 * 60) }, basket);
    expect(picked.shown).toEqual([{ offer: lunch.offer, why: 'later today' }]);
    expect(picked.discounts).toEqual([]);
  });

  it('is not live before its first day or after its last', () => {
    const later = offer(51, 'Later', terms({ validity: { from: '2026-12-09', until: null } }));
    const ended = offer(52, 'Ended', terms({ validity: { from: '2026-12-01', until: '2026-12-07' } }));
    expect(pick([later, ended], 'best single', {}, basket).decision.qualified).toEqual([]);
  });

  it('holds a minimum spend on the menu lines it covers, before any offer', () => {
    const min = offer(53, 'Min', terms({ conditions: [{ kind: 'minimum spend', sen: 2001 }] }));
    expect(pick([min], 'best single', {}, basket).decision.qualified).toEqual([]);
    expect(pick([min], 'best single', {}, { lines: [line('bowl', 'H', 2001)] }).decision.qualified).toHaveLength(1);
  });
});

describe('rewards', () => {
  it('never reaches the delivery fee', () => {
    const amount = offer(60, 'RM100 off', terms({ reward: { kind: 'flat', benefit: { kind: 'amount off', sen: 10_000 } } }));
    expect(pick([amount]).decision.applied).toEqual([{ offer: amount.offer, sen: 5950, members: [] }]);
  });

  it('gives a free item as one unit of the cheapest matching line', () => {
    const free = offer(61, 'Free tea', terms({ reward: { kind: 'flat', benefit: { kind: 'free item', itemId: tea } } }));
    const basket: Basket = { lines: [line('t1', 'H', 800, 2, tea), line('t2', 'A', 700, 3, tea), line('c', 'A', 500, 1, coffee)] };
    const picked = pick([free], 'best single', {}, basket);
    expect(picked.discounts).toEqual([{ discountId: free.offer.offerId, scope: 'line', lineId: 't2', benefit: { kind: 'free item' } }]);
    expect(picked.decision.applied).toEqual([{ offer: free.offer, sen: 700, members: [] }]);
    expect(pick([free], 'best single', {}, { lines: [line('c', 'A', 500, 1, coffee)] }).decision.qualified).toEqual([]);
  });

  it('drops a bill offer whose lines the offers before it left at nothing, never refusing the bill', () => {
    const free = offer(62, 'Free tea', terms({ reward: { kind: 'flat', benefit: { kind: 'free item', itemId: tea } }, stackable: true }));
    const tenth = offer(63, '10% off', terms({}));
    const oneTea: Basket = { lines: [line('t', 'H', 700, 1, tea)] };
    for (const rule of ['best single', 'added', 'compounded'] as const) {
      const picked = pick([free, tenth], rule, {}, oneTea);
      expect(picked.decision.applied).toEqual([{ offer: free.offer, sen: 700, members: [] }]);
      expect(picked.decision.withheld).toEqual([{ offer: tenth.offer, reason: 'nothing left to discount', dinerId: null }]);
    }
    const tenOff = offer(64, 'RM10 off', terms({ reward: { kind: 'flat', benefit: { kind: 'amount off', sen: 1000 } }, priority: 5 }));
    const compounded = pick([tenOff, tenth], 'compounded', {}, oneTea).decision;
    expect(compounded.applied).toEqual([{ offer: tenOff.offer, sen: 700, members: [] }]);
    expect(compounded.withheld).toEqual([{ offer: tenth.offer, reason: 'nothing left to discount', dinerId: null }]);
    expect(pick([tenth], 'best single', {}, { lines: [line('z', 'H', 0)] }).decision.qualified).toEqual([]);
  });

  it('under best single, picks the best on what the stacked free items leave, and a best with nothing left never wins', () => {
    const member = id(0xbbc);
    const free = offer(65, 'Free tea', terms({ reward: { kind: 'flat', benefit: { kind: 'free item', itemId: tea } }, stackable: true }));
    const half = offer(66, 'Members 50%', terms({ conditions: [{ kind: 'audience', audience: { kind: 'members' } }], reward: { kind: 'flat', benefit: percent(50) } }));
    const fivePercent = offer(67, 'Anyone 5%', terms({ reward: { kind: 'flat', benefit: percent(5) } }));
    const basket: Basket = { lines: [line('a tea', 'A', 700, 1, tea), line('g bowl', 'G', 2000)] };
    const picked = pick([free, half, fivePercent], 'best single', { memberOf: (diner) => (diner === 'A' ? member : null) }, basket);
    expect(picked.decision.qualified).toEqual([{ offer: free.offer, sen: 700 }, { offer: half.offer, sen: 350 }, { offer: fivePercent.offer, sen: 135 }]);
    expect(picked.decision.applied).toEqual([{ offer: fivePercent.offer, sen: 100, members: [] }, { offer: free.offer, sen: 700, members: [{ memberId: member, sen: 700 }] }]);
    expect(picked.decision.withheld).toEqual([{ offer: half.offer, reason: 'nothing left to discount', dinerId: null }]);
  });

  it('under best single, never keeps a best that a stacked free item let onto the bill leaves nothing: the next contender wins', () => {
    const member = id(0xbbe);
    const stack = (n: number, benefit: Extract<z.input<typeof AutomaticTerms>['reward'], { kind: 'flat' }>['benefit'], priority: number) => offer(n, `S${String(n)}`, terms({ reward: { kind: 'flat', benefit }, stackable: true, priority }));
    const s1 = stack(0x901, { kind: 'free item', itemId: coffee }, 10);
    const s2 = stack(0x902, { kind: 'free item', itemId: coffee }, 9);
    const s3 = stack(0x903, percent(5), 8);
    const s4 = stack(0x904, { kind: 'free item', itemId: tea }, 7);
    const n1 = offer(0x905, 'Members 50%', terms({ conditions: [{ kind: 'audience', audience: { kind: 'members' } }], reward: { kind: 'flat', benefit: percent(50) } }));
    const n2 = offer(0x906, 'RM3 off', terms({ reward: { kind: 'flat', benefit: { kind: 'amount off', sen: 300 } } }));
    const basket: Basket = { lines: [line('a coffee', 'A', 500, 1, coffee), line('a tea', 'A', 700, 1, tea), line('g bowl', 'G', 2000)] };
    const { decision } = pick([s1, s2, s3, s4, n1, n2], 'best single', { memberOf: (diner) => (diner === 'A' ? member : null), groupOrder: false }, basket);
    expect(decision.applied).toEqual(expect.arrayContaining([{ offer: n2.offer, sen: 300, members: [] }, { offer: s1.offer, sen: 500, members: [{ memberId: member, sen: 500 }] }, { offer: s3.offer, sen: 85, members: [] }, { offer: s4.offer, sen: 700, members: [{ memberId: member, sen: 700 }] }]));
    expect(decision.applied).toHaveLength(4);
    expect(decision.withheld).toEqual([{ offer: s2.offer, reason: 'nothing left to discount', dinerId: null }, { offer: n1.offer, reason: 'nothing left to discount', dinerId: null }]);
  });

  it('under best single, keeps the bill that saves the most, even with no best, when a best would push a stacked free item out', () => {
    const member = id(0xbbf);
    const members = { conditions: [{ kind: 'audience' as const, audience: { kind: 'members' as const } }] };
    const p = [1, 2, 3].map((n) => offer(0x910 + n, `P${String(n)}`, terms({ ...members, reward: { kind: 'flat', benefit: percent(5) }, stackable: true, priority: 11 - n })));
    const f = offer(0x914, 'Free coffee', terms({ reward: { kind: 'flat', benefit: { kind: 'free item', itemId: coffee } }, stackable: true, priority: 7 }));
    const b1 = offer(0x915, 'Members 100%', terms({ ...members, reward: { kind: 'flat', benefit: percent(100) } }));
    const b2 = offer(0x916, 'RM1 off', terms({ reward: { kind: 'flat', benefit: { kind: 'amount off', sen: 100 } } }));
    const b3 = offer(0x917, 'Members 50%', terms({ ...members, reward: { kind: 'flat', benefit: percent(50) } }));
    const basket: Basket = { lines: [line('a coffee', 'A', 500, 1, coffee), line('g tea', 'G', 700)] };
    const { decision } = pick([...p, f, b1, b2, b3], 'best single', { memberOf: (diner) => (diner === 'A' ? member : null), groupOrder: false }, basket);
    expect(decision.applied).toEqual([{ offer: f.offer, sen: 500, members: [{ memberId: member, sen: 500 }] }]);
    expect(decision.withheld).toEqual([
      { offer: b2.offer, reason: 'lost to the best', dinerId: null },
      ...[...p, b1, b3].map((o) => ({ offer: o.offer, reason: 'nothing left to discount', dinerId: null })),
    ]);
  });

  it('crm.offer-decision: every qualified offer ends applied or withheld, never both and never neither', () => {
    const free = offer(65, 'Free tea', terms({ reward: { kind: 'flat', benefit: { kind: 'free item', itemId: tea } }, stackable: true }));
    const freeAgain = offer(68, 'Another free tea', terms({ reward: { kind: 'flat', benefit: { kind: 'free item', itemId: tea } }, stackable: true }));
    const tenth = offer(63, '10% off', terms({}));
    const capped = offer(69, '20% off up to RM1', terms({ reward: { kind: 'flat', benefit: { kind: 'percent off', percent: 20, capSen: 100 } } }));
    const tenOff = offer(64, 'RM10 off', terms({ reward: { kind: 'flat', benefit: { kind: 'amount off', sen: 1000 } }, priority: 5 }));
    const baskets: Basket[] = [example, { lines: [line('t', 'H', 700, 1, tea)] }, { lines: [line('t', 'H', 700, 1, tea), line('b', 'H', 300)] }];
    for (const rule of ['best single', 'added', 'compounded'] as const) {
      for (const basket of baskets) {
        const { decision } = pick([free, freeAgain, tenth, capped, tenOff, delivery8, groupSteps], rule, {}, basket);
        const applied = decision.applied.map((a) => a.offer.offerId);
        const withheld = decision.withheld.map((w) => w.offer.offerId);
        expect(decision.applied.every((a) => a.sen > 0)).toBe(true);
        expect(applied.filter((offerId) => withheld.includes(offerId))).toEqual([]);
        expect([...applied, ...withheld].sort()).toEqual(decision.qualified.map((q) => q.offer.offerId).sort());
      }
    }
  });

  it('gives a group-steps offer nothing below its lowest step, and the highest step reached', () => {
    expect(pick([groupSteps], 'best single', { groupSize: 2 }).decision.qualified).toEqual([]);
    expect(pick([groupSteps], 'best single', { groupSize: 9 }).decision.applied).toEqual([{ offer: groupSteps.offer, sen: 1190, members: [] }]);
  });
});

describe('crm.offer-audience and limits', () => {
  const member = id(0xbbb);
  const members = offer(70, 'Members 10%', terms({ conditions: [{ kind: 'audience', audience: { kind: 'members' } }] }));
  const memberOf = (diner: string) => (diner === 'A' ? member : null);

  it("covers a member diner's lines and not a guest diner's in the same group order", () => {
    const picked = pick([members], 'best single', { memberOf });
    expect(picked.discounts[0]).toMatchObject({ scope: 'bill', eligibleLineIds: ['A bowl'] });
    expect(picked.decision.applied).toEqual([{ offer: members.offer, sen: 175, members: [{ memberId: member, sen: 175 }] }]);
  });

  it('shows a members-only offer to guests as "members only"', () => {
    expect(pick([members]).shown).toEqual([{ offer: members.offer, why: 'members only' }]);
  });

  it('crm.offer-limit-per-member: one use per member applies on the first paid order and not on the next', () => {
    const once = offer(71, 'Once', terms({ conditions: [{ kind: 'audience', audience: { kind: 'members' } }], limits: { usesPerMember: 1, usesInAll: null, budgetSen: null } }));
    expect(pick([once], 'best single', { memberOf, groupOrder: false }).decision.applied).toHaveLength(1);
    const next = pick([once], 'best single', { memberOf, groupOrder: false, used: (_offer, m) => (m === member ? { byMember: 1, inAll: 1, sen: 175 } : { byMember: 0, inAll: 1, sen: 175 }) });
    expect(next.decision.applied).toEqual([]);
    expect(next.decision.withheld).toEqual([{ offer: once.offer, reason: 'limit spent', dinerId: 'A' }]);
  });

  it('withholds an offer whose uses in all or budget are spent', () => {
    const capped = offer(72, 'Capped', terms({ limits: { usesPerMember: null, usesInAll: 10, budgetSen: null } }));
    const budget = offer(73, 'Budget', terms({ limits: { usesPerMember: null, usesInAll: null, budgetSen: 5000 } }));
    const picked = pick([capped, budget], 'best single', { used: () => ({ byMember: 0, inAll: 10, sen: 5000 }) });
    expect(picked.decision.withheld).toEqual([{ offer: capped.offer, reason: 'limit spent', dinerId: null }, { offer: budget.offer, reason: 'limit spent', dinerId: null }]);
  });

  it('refuses uses per member, or a control group of members, for an offer open to anyone; control days only for one', () => {
    expect(AutomaticTerms.safeParse({ ...terms({}), limits: { usesPerMember: 1, usesInAll: null, budgetSen: null } }).success).toBe(false);
    expect(AutomaticTerms.safeParse({ ...terms({}), control: { kind: 'members', percent: 10 } }).success).toBe(false);
    expect(AutomaticTerms.safeParse({ ...members.terms, control: { kind: 'days', percent: 10 } }).success).toBe(false);
    expect(AutomaticTerms.safeParse({ ...members.terms, control: { kind: 'members', percent: 10 } }).success).toBe(true);
  });
});

describe('crm.offer-control-group', () => {
  it('a member in the control group gets nothing and is recorded withheld as control; the same member stays in it', () => {
    const offerId = id(80);
    const inControl = Array.from({ length: 400 }, (_, n) => id(0x10000 + n)).find((m) => inControlGroup(offerId, m, 50));
    expect(inControl).toBeDefined();
    const control = offer(80, 'Members 10%', terms({ conditions: [{ kind: 'audience', audience: { kind: 'members' } }], control: { kind: 'members', percent: 50 } }));
    const picked = pick([control], 'best single', { memberOf: (diner) => (diner === 'A' ? (inControl ?? null) : null) });
    expect(picked.decision.applied).toEqual([]);
    expect(picked.decision.withheld).toEqual([{ offer: control.offer, reason: 'control group', dinerId: 'A' }]);
    expect(picked.shown).toEqual([]);
  });

  it('records a control member withheld only on an order that would have qualified', () => {
    const offerId = id(83);
    const inControl = Array.from({ length: 400 }, (_, n) => id(0x30000 + n)).find((m) => inControlGroup(offerId, m, 50)) ?? null;
    const min = offer(83, 'Members 10% from RM50', terms({ conditions: [{ kind: 'audience', audience: { kind: 'members' } }, { kind: 'minimum spend', sen: 5000 }], control: { kind: 'members', percent: 50 } }));
    const memberOf = () => inControl;
    expect(pick([min], 'best single', { memberOf, groupOrder: false }, { lines: [line('a', 'A', 1000)] }).decision.withheld).toEqual([]);
    expect(pick([min], 'best single', { memberOf, groupOrder: false }, { lines: [line('a', 'A', 5000)] }).decision.withheld).toEqual([{ offer: min.offer, reason: 'control group', dinerId: 'A' }]);
  });

  it('places about the percent asked in control, by member and by day', () => {
    const members = Array.from({ length: 2000 }, (_, n) => id(0x20000 + n)).filter((m) => inControlGroup(id(81), m, 20)).length;
    expect(members).toBeGreaterThan(300);
    expect(members).toBeLessThan(500);
    const days = Array.from({ length: 2000 }, (_, n) => `day-${String(n)}`).filter((d) => controlDay(id(81), outlet, d, 20)).length;
    expect(days).toBeGreaterThan(300);
    expect(days).toBeLessThan(500);
  });

  it('on a control day the offer is not live, not shown, and every order that would have qualified records it withheld', () => {
    const offerId = id(82);
    const day = Array.from({ length: 400 }, (_, n) => `2027-01-${String(n)}`).find((d) => controlDay(offerId, outlet, d, 50)) ?? '';
    const open = Array.from({ length: 400 }, (_, n) => `2027-02-${String(n)}`).find((d) => !controlDay(offerId, outlet, d, 50)) ?? '';
    const anyone = offer(82, 'Anyone 10%', terms({ control: { kind: 'days', percent: 50 } }));
    const held = pick([anyone], 'best single', { businessDay: day });
    expect(held.decision).toEqual({ rule: 'best single', applied: [], qualified: [], withheld: [{ offer: anyone.offer, reason: 'control group', dinerId: null }] });
    expect(held.shown).toEqual([]);
    expect(pick([anyone], 'best single', { businessDay: open }).decision.applied).toHaveLength(1);
  });
});

describe('discountOfBenefit: the one place an offer becomes an engine discount', () => {
  it('maps amount off, percent off with its cap, and a free item on its one line', () => {
    expect(discountOfBenefit({ kind: 'amount off', sen: 500 }, ['a', 'b'], 'd')).toEqual({ discountId: 'd', scope: 'bill', eligibleLineIds: ['a', 'b'], benefit: { kind: 'amount', amount: 500 } });
    expect(discountOfBenefit({ kind: 'percent off', percent: 12, capSen: 300 }, ['a'], 'd')).toEqual({ discountId: 'd', scope: 'bill', eligibleLineIds: ['a'], benefit: { kind: 'percent', rateBp: 1200, cap: 300 } });
    expect(discountOfBenefit({ kind: 'free item' }, ['a'], 'd')).toEqual({ discountId: 'd', scope: 'line', lineId: 'a', benefit: { kind: 'free item' } });
    expect(() => discountOfBenefit({ kind: 'free item' }, ['a', 'b'], 'd')).toThrow(/one line/);
  });
});

describe('crm.offer-decision on random offer mixes (seeded)', () => {
  /** mulberry32: a small seeded generator, so every run draws the same mixes. */
  const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const members: Record<string, string> = { A: id(0xa1), B: id(0xb1) };
  const memberOf = (diner: string) => members[diner] ?? null;
  /** What the money engine takes off a basket with these discounts: the oracle the engine's own pricing is checked against. */
  const takenOff = (basket: Basket, discounts: readonly DiscountInput[]) => {
    const money = priceBill({ lines: basket.lines, discounts, serviceCharge: { rateBp: 0, taxBase: 'outside' }, tax: { registered: false, display: 'exclusive' }, rounding: 'nearest 5 sen', cashback: sen(0) });
    if ('refused' in money) throw new Error(money.refused);
    return money;
  };
  /** What an offer would add on top of the bill's discounts, its lines read from its terms. */
  const savingOnTop = (basket: Basket, discounts: readonly DiscountInput[], live: LiveOffer) => {
    const audience = live.terms.conditions.find((c) => c.kind === 'audience')?.audience.kind ?? 'anyone';
    const covered = basket.lines.filter((l) => l.kind === 'menu' && (audience === 'anyone' || memberOf(l.dinerId) !== null));
    const reward = live.terms.reward;
    if (reward.kind !== 'flat') throw new Error('flat rewards only');
    const benefit = reward.benefit;
    let probe: DiscountInput;
    if (benefit.kind === 'free item') {
      const matching = covered.filter((l) => l.itemId === benefit.itemId).sort((a, b) => (a.quantity.kind === 'count' ? a.quantity.unitPrice : 0) - (b.quantity.kind === 'count' ? b.quantity.unitPrice : 0));
      if (matching[0] === undefined) return 0;
      probe = discountOfBenefit(benefit, [matching[0].lineId], 'probe');
    } else probe = discountOfBenefit(benefit, covered.map((l) => l.lineId), 'probe');
    const prior = probe.scope === 'line' ? discounts.filter((d) => d.scope === 'line') : discounts;
    const before = takenOff(basket, prior);
    const eligible: readonly string[] = probe.scope === 'bill' ? probe.eligibleLineIds : [];
    if (probe.scope === 'bill' && !before.lines.some((l) => eligible.includes(l.lineId) && l.discountedValue > 0)) return 0;
    return takenOff(basket, [...prior, probe]).totals.discounts - before.totals.discounts;
  };

  it('every qualified offer is applied or withheld, and each reason holds on the final bill', () => {
    const random = seeded(2026_12_04);
    const draw = <T,>(choices: readonly T[]): T => choices[Math.floor(random() * choices.length)] as T;
    for (let round = 0; round < 300; round += 1) {
      const lines = Array.from({ length: 1 + Math.floor(random() * 4) }, (_, n) => line(`l${String(n)}`, draw(['A', 'B', 'G']), 300 + 50 * Math.floor(random() * 50), 1 + Math.floor(random() * 3), draw([tea, coffee, null])));
      const basket: Basket = { lines };
      const offers = Array.from({ length: 1 + Math.floor(random() * 7) }, (_, n) => {
        const benefit = draw<AutomaticBenefit>([percent(5 + Math.floor(random() * 46)), { kind: 'percent off', percent: 10 + Math.floor(random() * 40), capSen: 100 + 50 * Math.floor(random() * 20) }, { kind: 'amount off', sen: 100 + 50 * Math.floor(random() * 30) }, { kind: 'free item', itemId: draw([tea, coffee]) as Extract<AutomaticBenefit, { kind: 'free item' }>['itemId'] }]);
        const conditions: Condition[] = random() < 0.4 ? [{ kind: 'audience', audience: { kind: 'members' } }] : [];
        return offer(0x500 + n, `R${String(n)}`, terms({ conditions, reward: { kind: 'flat', benefit }, priority: Math.floor(random() * 5), stackable: random() < 0.4 }));
      });
      for (const rule of ['best single', 'added', 'compounded'] as const) {
        const { decision, discounts } = pick(offers, rule, { memberOf, groupOrder: false }, basket);
        const applied = decision.applied.map((a) => a.offer.offerId);
        const withheld = decision.withheld.map((w) => w.offer.offerId);
        expect(discounts.length).toBeLessThanOrEqual(4);
        if (rule === 'best single') {
          const stackedAlone = pick(offers.filter((o) => o.terms.stackable), rule, { memberOf, groupOrder: false }, basket).discounts;
          expect(takenOff(basket, discounts).totals.discounts).toBeGreaterThanOrEqual(takenOff(basket, stackedAlone).totals.discounts);
        }
        expect(decision.applied.every((a) => a.sen > 0)).toBe(true);
        expect(applied.filter((offerId) => withheld.includes(offerId))).toEqual([]);
        expect([...applied, ...withheld].sort()).toEqual(decision.qualified.map((q) => q.offer.offerId).sort());
        for (const w of decision.withheld) {
          if (w.reason === 'lost to the best') {
            expect(rule).toBe('best single');
            const ownBill = pick(offers.filter((o) => o.terms.stackable || o.offer.offerId === w.offer.offerId), rule, { memberOf, groupOrder: false }, basket).discounts;
            expect(takenOff(basket, discounts).totals.discounts).toBeGreaterThanOrEqual(takenOff(basket, ownBill).totals.discounts);
            const live = offers.find((o) => o.offer.offerId === w.offer.offerId);
            if (live === undefined) throw new Error('withheld offer not offered');
            expect(savingOnTop(basket, discounts, live)).toBeGreaterThan(0);
          }
          if (w.reason === 'over the discount limit') {
            expect(decision.qualified.length).toBeGreaterThan(4);
            const priorityOf = (offerId: string) => offers.find((o) => o.offer.offerId === offerId)?.terms.priority ?? -1;
            const ranked = (offerId: string) => rule !== 'best single' || offers.find((o) => o.offer.offerId === offerId)?.terms.stackable === true;
            for (const a of decision.applied.filter((x) => ranked(x.offer.offerId))) expect(priorityOf(a.offer.offerId)).toBeGreaterThanOrEqual(priorityOf(w.offer.offerId));
          }
          if (w.reason === 'nothing left to discount') {
            const live = offers.find((o) => o.offer.offerId === w.offer.offerId);
            if (live === undefined) throw new Error('withheld offer not offered');
            expect(savingOnTop(basket, discounts, live)).toBe(0);
          }
        }
      }
    }
  });
});

describe('review fixes of 6 Dec', () => {
  const ma = id(0xa01);
  const mb = id(0xb01);
  const memberOf = (diner: string) => (diner === 'A' ? ma : diner === 'B' ? mb : null);

  it("records each member diner's part of an applied offer, a guest's part with no one (fix 1)", () => {
    const picked = pick([groupSteps], 'best single', { memberOf });
    expect(picked.decision.applied).toEqual([{ offer: groupSteps.offer, sen: 595, members: [{ memberId: ma, sen: 175 }, { memberId: mb, sen: 210 }] }]);
  });

  it("gives a members-only offer's parts to the members it covered, a free item's to the one diner whose line it is (fix 1)", () => {
    const membersTen = offer(0xf01, 'Members 10%', terms({ conditions: [{ kind: 'audience', audience: { kind: 'members' } }], reward: { kind: 'flat', benefit: percent(10) } }));
    expect(pick([membersTen], 'best single', { memberOf }).decision.applied).toEqual([{ offer: membersTen.offer, sen: 385, members: [{ memberId: ma, sen: 175 }, { memberId: mb, sen: 210 }] }]);
    const freeTea = offer(0xf02, 'Free tea', terms({ reward: { kind: 'flat', benefit: { kind: 'free item', itemId: tea } } }));
    expect(pick([freeTea], 'best single', { memberOf }).decision.applied).toEqual([{ offer: freeTea.offer, sen: 700, members: [{ memberId: mb, sen: 700 }] }]);
  });

  it("splits a merged rate under added back to each offer and each member, every part adding up to its offer's (fix 1)", () => {
    const everyone = (diner: string) => ({ H: id(0xc01), A: ma, B: mb })[diner] ?? null;
    const picked = pick([delivery8, groupSteps], 'added', { memberOf: everyone });
    for (const applied of picked.decision.applied) expect(applied.members.reduce((sum, m) => sum + m.sen, 0)).toBe(applied.sen);
    expect(picked.decision.applied.map((a) => a.members.length)).toEqual([3, 3]);
  });

  it('withholds an offer whose reward would take it past its budget: budget 10000, 9990 used, 50% off RM400 (fix 2)', () => {
    const half = offer(0xf03, 'Half off', terms({ reward: { kind: 'flat', benefit: percent(50) }, limits: { usesPerMember: null, usesInAll: null, budgetSen: 10_000 } }));
    const rm400: Basket = { lines: [line('bowl', 'H', 40_000)] };
    const picked = pick([half], 'best single', { used: () => ({ byMember: 0, inAll: 3, sen: 9990 }) }, rm400);
    expect(picked.decision.applied).toEqual([]);
    expect(picked.decision.withheld).toEqual([{ offer: half.offer, reason: 'limit spent', dinerId: null }]);
    expect(picked.discounts).toEqual([]);
    const roomy = offer(0xf04, 'Half off', terms({ reward: { kind: 'flat', benefit: percent(50) }, limits: { usesPerMember: null, usesInAll: null, budgetSen: 29_990 } }));
    expect(pick([roomy], 'best single', { used: () => ({ byMember: 0, inAll: 3, sen: 9990 }) }, rm400).decision.applied).toEqual([{ offer: roomy.offer, sen: 20_000, members: [] }]);
  });
});
