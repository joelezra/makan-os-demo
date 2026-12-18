import { sen, type Sen } from '@makan/contracts/client';
import { allocate, lineAmount, priceBill, type BillLineInput, type DiscountInput } from '../../money-engine/domain/values.ts';
import type { AutomaticBenefit, AutomaticTerms, DiningMode, OfferCombining, OfferDecision, OfferRef, OfferWithheldReason, Weekday } from './commands.ts';

/**
 * The offer engine (design 3.13; CONTEXT "Automatic offer", "Combining rule",
 * "Offer decision"): one pure function over the live automatic offers, a
 * basket and the moment, so the ordering site's lock and its page price a
 * bill the same way. It turns each reward into the money engine's
 * DiscountInput and never changes the money engine: each combining rule is
 * only a different list of DiscountInputs. Bundle-safe (R20).
 */

/** How an order is eaten or handed over (CONTEXT "Dining mode"): an automatic offer's condition names the ones it applies to. Apart from ORDER_TYPES, which a voucher's terms name. */
export const DINING_MODES = ['dine in', 'takeaway', 'pickup', 'delivery'] as const;

/**
 * The combining rule's choices (CONTEXT "Combining rule"): how automatic offers that all apply to one bill combine.
 * The group's one setting, the owner's to choose; the first is the one in force until they do.
 */
export const OFFER_COMBINING = ['best single', 'added', 'compounded'] as const;

/**
 * Why an automatic offer an order qualified for did not apply to it, or to one diner's lines of it (CONTEXT "Withheld"):
 * under best single a better bill won, a limit is spent, the order is in its control group, the discounts on the bill
 * left its lines at nothing, or the cap cut it from the bill that was built.
 */
export const OFFER_WITHHELD_REASONS = ['lost to the best', 'limit spent', 'control group', 'nothing left to discount', 'over the discount limit'] as const;

/** The bounds of an automatic offer's terms, the most discounts the offer engine puts on one bill, and the most diners an order has. */
export const AUTOMATIC_OFFER_BOUNDS = { conditions: 10, steps: 6, stepFrom: 2, stepUntil: 30, priority: 1000, controlPercent: 50, discountsPerBill: 4, diners: 30 } as const;

/** One line of the order: a money-engine line, whose diner it is, the menu item it sells, and whether it is a menu line or the delivery fee, which no offer reaches. */
export interface BasketLine extends BillLineInput {
  readonly dinerId: string;
  readonly itemId: string | null;
  readonly kind: 'menu' | 'delivery fee';
}

export interface Basket {
  readonly lines: readonly BasketLine[];
}

/** The moment, read at the outlet in the market's clock: the date, the weekday and the minutes since midnight. */
interface WallClockAt {
  readonly date: string;
  readonly weekday: Weekday;
  readonly minutes: number;
}

/** What an offer's limits count so far (CONTEXT "Offer use"): the member's uses, the uses in all, and the sen it took off in all. */
export interface OfferUse {
  readonly byMember: number;
  readonly inAll: number;
  readonly sen: number;
}

export interface OfferContext {
  readonly outletId: string;
  readonly diningMode: DiningMode;
  readonly at: WallClockAt;
  /** The outlet's business day at the moment, for control days. */
  readonly businessDay: string;
  /** Diners with lines (CONTEXT "Group step"). */
  readonly groupSize: number;
  /** A group order shows a step nudge; a personal order never does. */
  readonly groupOrder: boolean;
  /** The targeting seam: the member a diner is, if any, and the segments a member matches now. */
  readonly memberOf: (dinerId: string) => string | null;
  readonly segmentsOf: (memberId: string) => readonly string[];
  readonly used: (offerId: string, memberId: string | null) => OfferUse;
  // Later, no redesign: signals for a live condition (CONTEXT "Live condition"), e.g. { kitchenLoad?: number }.
}

/** An automatic offer in the catalogue, at its current revision. */
export interface LiveOffer {
  readonly offer: OfferRef;
  readonly name: string;
  readonly terms: AutomaticTerms;
}

export interface OffersPicked {
  /** In the order the money engine applies them. */
  readonly discounts: readonly DiscountInput[];
  readonly decision: OfferDecision;
  /** What the next group step would change, before lock on a group order only. */
  readonly nudge: { readonly offer: OfferRef; readonly moreOrders: number; readonly reward: AutomaticBenefit } | null;
  /** What the page may say about each offer: it applies, it is for members (said to guests), or it opens later today. */
  readonly shown: readonly { readonly offer: OfferRef; readonly why: 'applies' | 'members only' | 'later today' }[];
}

/** A stable share of 100 for a key: FNV-1a, so the page and the cloud place a member or a day alike, and nothing is stored per person. */
function bucketOf(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193);
  return (hash >>> 0) % 100;
}

/** Whether a member is in an offer's control group of members: by the offer's id, so a new revision keeps its control set. */
export function inControlGroup(offerId: string, memberId: string, percent: number): boolean {
  return bucketOf(`control member:${offerId}:${memberId}`) < percent;
}

/** Whether a business day at an outlet is a control day of an offer (CONTEXT "Control day"): the offer is not live there that day. */
export function controlDay(offerId: string, outletId: string, businessDay: string, percent: number): boolean {
  return bucketOf(`control day:${offerId}:${outletId}:${businessDay}`) < percent;
}

/**
 * An offer's benefit as the money engine's input: an amount or a percent off
 * (rate in basis points, its cap) over the lines it covers, or a free item
 * on its one line. The one place an offer becomes an engine discount, for a
 * voucher at the kiosk and an automatic offer alike.
 */
export function discountOfBenefit(
  benefit: { readonly kind: 'amount off'; readonly sen: number } | { readonly kind: 'percent off'; readonly percent: number; readonly capSen: number | null } | { readonly kind: 'free item' },
  lineIds: readonly string[],
  discountId: string,
): DiscountInput {
  switch (benefit.kind) {
    case 'amount off':
      return { discountId, scope: 'bill', eligibleLineIds: lineIds, benefit: { kind: 'amount', amount: sen(benefit.sen) } };
    case 'percent off':
      return { discountId, scope: 'bill', eligibleLineIds: lineIds, benefit: { kind: 'percent', rateBp: benefit.percent * 100, cap: benefit.capSen === null ? null : sen(benefit.capSen) } };
    case 'free item': {
      const [lineId] = lineIds;
      if (lineId === undefined || lineIds.length > 1) throw new RangeError('a free item is on one line');
      return { discountId, scope: 'line', lineId, benefit: { kind: 'free item' } };
    }
  }
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

type Withheld = OfferDecision['withheld'][number];

interface Candidate {
  readonly live: LiveOffer;
  readonly benefit: AutomaticBenefit;
  readonly covered: readonly BasketLine[];
  readonly discount: DiscountInput;
  /** What it alone takes off this basket. */
  readonly sen: Sen;
}

type Looked =
  | { readonly kind: 'not live' }
  | { readonly kind: 'later today' }
  | { readonly kind: 'no step' }
  | { readonly kind: 'members only' }
  | { readonly kind: 'not qualified' }
  | { readonly kind: 'withheld'; readonly withheld: readonly Withheld[] }
  | { readonly kind: 'candidate'; readonly candidate: Candidate; readonly withheld: readonly Withheld[] };

/** Prices lines with no tax and no charge: what discounts take off, which neither changes. */
function discountsOf(lines: readonly BillLineInput[], discounts: readonly DiscountInput[]) {
  const money = priceBill({
    lines: lines.map((line) => ({ ...line, taxClass: { taxClass: 'none', rateBp: 0 }, serviceCharge: false })),
    discounts,
    serviceCharge: { rateBp: 0, taxBase: 'outside' },
    tax: { registered: false, display: 'exclusive' },
    rounding: 'nearest 5 sen',
    cashback: sen(0),
  });
  if ('refused' in money) throw new Error(`the money engine refused the offers: ${money.refused}`);
  return money;
}

function menuAmountOf(line: BillLineInput): Sen {
  const amount = lineAmount(line);
  if ('refused' in amount) throw new Error(`the money engine refused line ${amount.lineId}: ${amount.refused}`);
  return amount.menuAmount;
}

/** One unit of a line: a counted line's unit price, a weighed line whole. */
const unitOf = (line: BillLineInput): number => (line.quantity.kind === 'count' ? line.quantity.unitPrice : menuAmountOf(line));

function look(live: LiveOffer, basket: Basket, context: OfferContext, groupSize: number): Looked {
  const { terms, offer } = live;
  const { at } = context;
  if (at.date < terms.validity.from || (terms.validity.until !== null && at.date > terms.validity.until)) return { kind: 'not live' };
  let laterToday = false;
  for (const condition of terms.conditions) {
    switch (condition.kind) {
      case 'at outlets':
        if (!condition.outletIds.includes(context.outletId as (typeof condition.outletIds)[number])) return { kind: 'not live' };
        break;
      case 'dining modes':
        if (!condition.modes.includes(context.diningMode)) return { kind: 'not live' };
        break;
      case 'window': {
        const { weekdays, hours } = condition.window;
        if (!weekdays.includes(at.weekday)) return { kind: 'not live' };
        if (hours !== null && (at.minutes < minutesOf(hours.from) || at.minutes >= minutesOf(hours.until))) {
          if (at.minutes >= minutesOf(hours.from)) return { kind: 'not live' };
          laterToday = true;
        }
        break;
      }
      case 'audience':
      case 'minimum spend':
        break;
    }
  }
  if (terms.control?.kind === 'days' && controlDay(offer.offerId, context.outletId, context.businessDay, terms.control.percent) && laterToday) return { kind: 'not live' };
  if (laterToday) return { kind: 'later today' };
  const benefit = terms.reward.kind === 'flat' ? terms.reward.benefit : terms.reward.steps.filter((step) => step.atLeast <= groupSize).at(-1)?.reward;
  if (benefit === undefined) return { kind: 'no step' };

  const audience = terms.conditions.find((c) => c.kind === 'audience')?.audience ?? { kind: 'anyone' as const };
  const menu = basket.lines.filter((line) => line.kind === 'menu');
  const diners = [...new Set(menu.map((line) => line.dinerId))];
  const withheld: Withheld[] = [];
  const reached = new Set<string>();
  const included = new Set<string>();
  let guestLeftOut = false;
  for (const dinerId of diners) {
    const memberId = context.memberOf(dinerId);
    if (audience.kind !== 'anyone') {
      if (memberId === null) {
        guestLeftOut = true;
        continue;
      }
      if (audience.kind === 'segment' && !context.segmentsOf(memberId).includes(audience.segmentId)) continue;
      reached.add(dinerId);
      if (terms.control?.kind === 'members' && inControlGroup(offer.offerId, memberId, terms.control.percent)) {
        withheld.push({ offer, reason: 'control group', dinerId: dinerId as Withheld['dinerId'] });
        continue;
      }
      if (terms.limits.usesPerMember !== null && context.used(offer.offerId, memberId).byMember >= terms.limits.usesPerMember) {
        withheld.push({ offer, reason: 'limit spent', dinerId: dinerId as Withheld['dinerId'] });
        continue;
      }
    }
    reached.add(dinerId);
    included.add(dinerId);
  }
  const reach = menu.filter((line) => reached.has(line.dinerId));
  if (reach.length === 0) return guestLeftOut ? { kind: 'members only' } : { kind: 'not qualified' };

  const minimum = terms.conditions.find((c) => c.kind === 'minimum spend');
  const qualifies = (lines: readonly BasketLine[]) => {
    const spend = lines.reduce((sum, line) => sum + menuAmountOf(line), 0);
    if (minimum !== undefined && spend < minimum.sen) return false;
    return benefit.kind === 'free item' ? lines.some((line) => line.itemId === benefit.itemId) : spend > 0;
  };
  if (!qualifies(reach)) return { kind: 'not qualified' };

  const all = context.used(offer.offerId, null);
  const spent = (terms.limits.usesInAll !== null && all.inAll >= terms.limits.usesInAll) || (terms.limits.budgetSen !== null && all.sen >= terms.limits.budgetSen);
  if (spent) return { kind: 'withheld', withheld: [...withheld, { offer, reason: 'limit spent', dinerId: null }] };
  if (terms.control?.kind === 'days' && controlDay(offer.offerId, context.outletId, context.businessDay, terms.control.percent)) return { kind: 'withheld', withheld: [...withheld, { offer, reason: 'control group', dinerId: null }] };
  const covered = reach.filter((line) => included.has(line.dinerId));
  if (!qualifies(covered)) return { kind: 'withheld', withheld };

  let discount: DiscountInput;
  if (benefit.kind === 'free item') {
    const cheapest = covered.filter((line) => line.itemId === benefit.itemId).reduce<BasketLine | undefined>((best, line) => (best === undefined || unitOf(line) < unitOf(best) ? line : best), undefined);
    if (cheapest === undefined) return { kind: 'withheld', withheld };
    discount = discountOfBenefit(benefit, [cheapest.lineId], offer.offerId);
  } else {
    discount = discountOfBenefit(benefit, covered.map((line) => line.lineId), offer.offerId);
  }

  const alone = discountsOf(basket.lines, [discount]).totals.discounts;
  // The budget is a cap: an offer whose reward would take it past its budget is withheld whole, never given in part.
  if (terms.limits.budgetSen !== null && all.sen + alone > terms.limits.budgetSen) return { kind: 'withheld', withheld: [...withheld, { offer, reason: 'limit spent', dinerId: null }] };
  return { kind: 'candidate', candidate: { live, benefit, covered, discount, sen: alone }, withheld };
}

/** Higher priority first, then the older offer (its id is time-ordered). */
const byPriority = (a: Candidate, b: Candidate) => b.live.terms.priority - a.live.terms.priority || (a.live.offer.offerId < b.live.offer.offerId ? -1 : a.live.offer.offerId > b.live.offer.offerId ? 1 : 0);

/** One input the money engine applies, and the offers whose shares of it are split by weight (one offer, or several merged under added). */
interface Combined {
  readonly discount: DiscountInput;
  readonly offers: readonly Candidate[];
  readonly weights: readonly number[];
}

function single(candidate: Candidate): Combined {
  return { discount: candidate.discount, offers: [candidate], weights: [1] };
}

/**
 * Added: the rates add and apply once, to the menu lines before any bill-level offer. Percent offers with no cap over
 * the same lines merge into one percent, one rounding; the first such group (by priority) stays a percent and goes
 * first, and every other bill-level reward becomes an amount worked out on the lines as the line discounts left them,
 * so no rate sees another's reduction. Line discounts (a free item) come first, as always.
 */
function added(candidates: readonly Candidate[], basket: Basket): Combined[] {
  const lineLevel = candidates.filter((c) => c.discount.scope === 'line');
  const billLevel = candidates.filter((c) => c.discount.scope === 'bill');
  const left = discountsOf(basket.lines, lineLevel.map((c) => c.discount));
  const leftOf = new Map(left.lines.map((line) => [line.lineId, line.discountedValue as number]));
  const keyOf = (c: Candidate) => (c.discount.scope === 'bill' ? [...c.discount.eligibleLineIds].sort().join(' ') : '');
  const groups: Candidate[][] = [];
  for (const candidate of billLevel) {
    const mergeable = candidate.benefit.kind === 'percent off' && candidate.benefit.capSen === null;
    const group = mergeable ? groups.find((g) => g[0]?.benefit.kind === 'percent off' && g[0].benefit.capSen === null && keyOf(g[0]) === keyOf(candidate)) : undefined;
    if (group === undefined) groups.push([candidate]);
    else group.push(candidate);
  }
  const rateOf = (c: Candidate) => (c.benefit.kind === 'percent off' ? c.benefit.percent * 100 : 0);
  const combined: Combined[] = lineLevel.map(single);
  groups.forEach((group, index) => {
    const [first] = group;
    if (first === undefined || first.discount.scope !== 'bill') return;
    const lineIds = first.discount.eligibleLineIds;
    const discountId = group.map((c) => c.live.offer.offerId).join('+');
    const rateBp = group.reduce((sum, c) => sum + rateOf(c), 0);
    if (index === 0 && first.benefit.kind === 'percent off' && first.benefit.capSen === null) {
      combined.push({ discount: { discountId, scope: 'bill', eligibleLineIds: lineIds, benefit: { kind: 'percent', rateBp: Math.min(rateBp, 10_000), cap: null } }, offers: group, weights: group.map(rateOf) });
      return;
    }
    const base = lineIds.reduce((sum, lineId) => sum + (leftOf.get(lineId) ?? 0), 0);
    let amount = 0;
    if (first.benefit.kind === 'amount off') amount = first.benefit.sen;
    else if (first.benefit.kind === 'percent off') {
      const face = Math.floor((2 * base * Math.min(rateBp, 10_000) + 10_000) / 20_000);
      amount = first.benefit.capSen === null ? face : Math.min(face, first.benefit.capSen);
    }
    combined.push({ discount: { discountId, scope: 'bill', eligibleLineIds: lineIds, benefit: { kind: 'amount', amount: sen(amount) } }, offers: group, weights: group.map((c) => rateOf(c) || 1) });
  });
  return combined;
}

/**
 * The inputs a combining rule puts on the bill, at most four (`fit`), the offers cut by the cap and the ones that gave
 * nothing; and the best single's contenders whose own bills lost to the bill that was built.
 */
interface Picked {
  readonly kept: readonly Combined[];
  readonly rest: readonly Candidate[];
  readonly empty: readonly Candidate[];
  readonly lost: readonly Candidate[];
}

/**
 * What a discount takes off on top of the ones before it, as the money engine applies them: a line discount after the
 * line discounts only (it goes before every bill discount), a bill discount after them all; nothing, never a refusal,
 * when a bill-level one's lines are left at nothing.
 */
function savingAfter(before: readonly DiscountInput[], discount: DiscountInput, basket: Basket): number {
  const prior = discount.scope === 'line' ? before.filter((d) => d.scope === 'line') : before;
  const left = discountsOf(basket.lines, prior);
  if (discount.scope === 'bill') {
    const eligible = new Set(discount.eligibleLineIds);
    if (!left.lines.some((line) => eligible.has(line.lineId) && line.discountedValue > 0)) return 0;
  }
  return discountsOf(basket.lines, [...prior, discount]).totals.discounts - left.totals.discounts;
}

/** The inputs that would give nothing, applied in the money engine's order (line discounts first, then bill discounts) on what the ones before them leave. */
function givingNothing(combined: readonly Combined[], basket: Basket): Set<Combined> {
  const applied: DiscountInput[] = [];
  const empty = new Set<Combined>();
  for (const c of [...combined.filter((c) => c.discount.scope === 'line'), ...combined.filter((c) => c.discount.scope === 'bill')]) {
    if (savingAfter(applied, c.discount, basket) > 0) applied.push(c.discount);
    else empty.add(c);
  }
  return empty;
}

const singles = (candidates: readonly Candidate[]): Combined[] => candidates.map(single);

/**
 * The cap, the one step every combining rule fills it by: the offers go on in priority order (then the older offer),
 * as long as the inputs the rule builds from them (`build`, on the kept offers only) stay within four; an offer whose
 * input gives nothing on what the kept ones leave makes room for the next. The offers after are cut by the cap. A
 * `lead` (the best single) takes the first slot and goes on first, ahead of any priority.
 */
function fit(candidates: readonly Candidate[], basket: Basket, build: (kept: readonly Candidate[]) => Combined[], lead: readonly Candidate[] = []) {
  let pool = [...lead, ...[...candidates].sort(byPriority)];
  const empty: Candidate[] = [];
  for (;;) {
    let n = 0;
    while (n < pool.length && build(pool.slice(0, n + 1)).length <= AUTOMATIC_OFFER_BOUNDS.discountsPerBill) n += 1;
    const kept = build(pool.slice(0, n));
    const nothing = givingNothing(kept, basket);
    if (nothing.size === 0) return { kept, rest: pool.slice(n), empty };
    const gone = kept.filter((c) => nothing.has(c)).flatMap((c) => c.offers);
    empty.push(...gone);
    pool = pool.filter((c) => !gone.includes(c));
  }
}

/**
 * Best single: the diner gets whichever single offer saves the most, plus any stackable offers. Each contender makes
 * its bill in the first slot, applied first, with the stacked offers after it by priority under the cap (`fit`), and
 * the stacked offers alone make the bill with no best; the bill
 * that saves the most in all is kept, a best on it winning a tie (by priority, then the older offer, as ordered). A
 * contender is a best only when it gives something on its own bill. A contender not on the kept bill lost to the best
 * when it would still take something off it (its own bill saved no more, the bill with no best included), and had
 * nothing left to discount when it would not.
 */
function bestSingle(ordered: readonly Candidate[], basket: Basket): Picked {
  const stacked = ordered.filter((c) => c.live.terms.stackable);
  const totalOf = (kept: readonly Combined[]) => discountsOf(basket.lines, kept.map((c) => c.discount)).totals.discounts as number;
  const contenders = ordered.filter((c) => !c.live.terms.stackable);
  const bests = contenders.flatMap((candidate) => {
    const fitted = fit(stacked, basket, singles, [candidate]);
    return fitted.kept.some((c) => c.offers.includes(candidate)) ? [{ candidate, fitted, total: totalOf(fitted.kept) }] : [];
  });
  const alone = fit(stacked, basket, singles);
  const best = bests.reduce<(typeof bests)[number] | undefined>((top, b) => (b.total >= totalOf(alone.kept) && (top === undefined || b.total > top.total) ? b : top), undefined);
  const chosen = best?.fitted ?? alone;
  const onTheBill = chosen.kept.map((c) => c.discount);
  const others = contenders.filter((c) => c !== best?.candidate);
  const lost = others.filter((c) => savingAfter(onTheBill, c.discount, basket) > 0);
  return { ...chosen, empty: [...chosen.empty, ...others.filter((c) => !lost.includes(c))], lost };
}

function combine(candidates: readonly Candidate[], basket: Basket, rule: OfferCombining): Picked {
  const ordered = [...candidates].sort(byPriority);
  switch (rule) {
    case 'best single':
      return bestSingle(ordered, basket);
    case 'added':
      return { ...fit(ordered, basket, (kept) => added(kept, basket)), lost: [] };
    case 'compounded':
      return { ...fit(ordered, basket, singles), lost: [] };
  }
}

/**
 * Gives every qualified offer that is not applied its one reason, read from the final bill: lost to the best (best
 * single), over the discount limit (cut by the cap), or nothing left to discount (the kept discounts left its lines
 * nothing, or its share of a merged rate rounds to nothing).
 */
function settle(picked: Picked, basket: Basket, context: OfferContext) {
  const { kept, rest, empty } = picked;
  const discounts = kept.map((c) => c.discount);
  const money = discountsOf(basket.lines, discounts);
  const given = new Map(money.discounts.map((d) => [d.discountId, d.amount]));
  const dinerOf = new Map(basket.lines.map((line) => [line.lineId, line.dinerId]));
  const shares = kept.flatMap((c) => {
    const split = allocate(given.get(c.discount.discountId) ?? sen(0), c.weights.map((w) => sen(w)));
    // Each diner's part of this input, from the lines it reached, in the order the diners' lines come.
    const byDiner = new Map<string, number>();
    for (const line of money.lines) {
      const part = line.discountShares.filter((share) => share.discountId === c.discount.discountId).reduce((sum, share) => sum + share.amount, 0);
      const dinerId = dinerOf.get(line.lineId);
      if (part > 0 && dinerId !== undefined) byDiner.set(dinerId, (byDiner.get(dinerId) ?? 0) + part);
    }
    return c.offers.map((offer, k) => {
      const offerSen = split[k] ?? sen(0);
      const parts = offerSen === 0 ? [] : allocate(offerSen, [...byDiner.values()].map((part) => sen(part)));
      return { offer: offer.live.offer, sen: offerSen, members: membersOf([...byDiner.keys()], parts, context) };
    });
  });
  const reasoned = (reason: OfferWithheldReason) => (offer: OfferRef): Withheld => ({ offer, reason, dinerId: null });
  const withheld = [
    ...picked.lost.map((c) => c.live.offer).map(reasoned('lost to the best')),
    ...rest.map((c) => c.live.offer).map(reasoned('over the discount limit')),
    ...empty.map((c) => c.live.offer).map(reasoned('nothing left to discount')),
    ...shares.filter((a) => a.sen === 0).map((a) => a.offer).map(reasoned('nothing left to discount')),
  ];
  return { discounts, total: money.totals.discounts as number, applied: shares.filter((a) => a.sen > 0), withheld };
}

type Applied = OfferDecision['applied'][number];

/** Each member diner's part of an offer, a member once (one member may be two diners); a guest's part is no one's. */
function membersOf(diners: readonly string[], parts: readonly number[], context: OfferContext): Applied['members'] {
  const byMember = new Map<string, number>();
  diners.forEach((dinerId, i) => {
    const memberId = context.memberOf(dinerId);
    const part = parts[i] ?? 0;
    if (memberId !== null && part > 0) byMember.set(memberId, (byMember.get(memberId) ?? 0) + part);
  });
  return [...byMember].map(([memberId, part]) => ({ memberId: memberId as Applied['members'][number]['memberId'], sen: part }));
}

function decide(offers: readonly LiveOffer[], basket: Basket, context: OfferContext, rule: OfferCombining, groupSize: number) {
  const looked = offers.map((live) => ({ live, looked: look(live, basket, context, groupSize) }));
  const candidates = looked.flatMap(({ looked: l }) => (l.kind === 'candidate' ? [l.candidate] : []));
  const { discounts, total, applied, withheld: offerWithheld } = settle(combine(candidates, basket, rule), basket, context);
  const withheld = [...looked.flatMap(({ looked: l }) => (l.kind === 'candidate' || l.kind === 'withheld' ? l.withheld : [])), ...offerWithheld];
  const qualified = candidates.map((c) => ({ offer: c.live.offer, sen: c.sen }));
  return { looked, discounts, total, decision: { rule, applied, qualified, withheld } satisfies OfferDecision };
}

/**
 * Which automatic offers apply to a basket and how they combine (design 3.13 rules 1-9). An offer is eligible when
 * it is valid that day, every condition holds, its limits are not spent and the order is not in its control group; a
 * group-steps offer gives the highest step the diners with lines reach. Members-only offers cover only member diners'
 * lines; no offer reaches the delivery fee; a free item is one unit of the cheapest matching line. The decision
 * records what was applied, everything qualified with its own saving, and what was withheld and why.
 */
export function pickOffers(offers: readonly LiveOffer[], basket: Basket, context: OfferContext, rule: OfferCombining): OffersPicked {
  const now = decide(offers, basket, context, rule, context.groupSize);
  const appliedIds = new Set(now.decision.applied.map((a) => a.offer.offerId));
  const shown = now.looked.flatMap(({ live, looked: l }): OffersPicked['shown'][number][] => {
    if (appliedIds.has(live.offer.offerId)) return [{ offer: live.offer, why: 'applies' }];
    if (l.kind === 'members only') return [{ offer: live.offer, why: 'members only' }];
    if (l.kind === 'later today') return [{ offer: live.offer, why: 'later today' }];
    return [];
  });
  let nudge: OffersPicked['nudge'] = null;
  if (context.groupOrder) {
    for (const live of offers) {
      if (live.terms.reward.kind !== 'group steps') continue;
      const next = live.terms.reward.steps.find((step) => step.atLeast > context.groupSize);
      if (next === undefined || (nudge !== null && next.atLeast - context.groupSize >= nudge.moreOrders)) continue;
      const then = decide(offers, basket, { ...context, groupSize: next.atLeast }, rule, next.atLeast);
      if (then.total > now.total && then.decision.applied.some((a) => a.offer.offerId === live.offer.offerId)) nudge = { offer: live.offer, moreOrders: next.atLeast - context.groupSize, reward: next.reward };
    }
  }
  return { discounts: now.discounts, decision: now.decision, nudge, shown };
}
