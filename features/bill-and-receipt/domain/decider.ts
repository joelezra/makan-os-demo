import { GROUP_ROW, accept, atStation, businessDayAt, deciderFor, marketAt, recordIdOf, refuse, row, sen, type Instant, type MoneyRulesVersion } from '@makan/contracts';
import { MONEY_RULES_VERSION } from '../../money-engine/domain/values.ts';
import { menuItems, optionGroups, soldOutItems } from '../../menu-catalogue/domain/index.ts';
import { isOwnListing, offersSpice } from '../../menu-catalogue/domain/values.ts';
import { market, outlets, type OutletRow } from '../../organisation/domain/index.ts';
import { BasePicked, BowlAdded, BowlRemoved, CardApplied, CardRemoved, DraftEnded, DraftStarted, StationIdleTimesSet, LineAdded, LineQuantityChanged, LineRemoved, MinimumWeightSet, OptionsPicked, OrderReviewed, OrdersWithoutABowlSet, SpicePicked, VoucherApplied, VoucherRemoved, WeightLockLifted } from './events.ts';
import type { declared } from './manifest.ts';
import { tenderDecider } from './tender-decider.ts';
import { receiptDecider } from './receipt-decider.ts';
import { refundDecider } from './refund-decider.ts';
import { settlementDecider } from './settlement-decider.ts';
import { VoucherGivenBack, VoucherRedeemConfirmed, VoucherRedeemRefused } from './tender-events.ts';
import { drafts, stationIdleTimes, minimumWeights, ordersWithoutABowl } from './projections.ts';
import { bowlsToPrice, discountDraftOf, lineMenu, termsOf, type Holding, type LineMenu, type PricedDraft } from './draft-discount.ts';
import { draftPayments } from './tender-projections.ts';
import { PAYMENT_STARTED } from './tender.values.ts';
import { DEFAULT_STATION_IDLE_TIMES, DEFAULT_MINIMUM_GRAMS, DEFAULT_ORDERS_WITHOUT_A_BOWL, MOST_BOWLS, bowlAmount, countAmount, draftDiscount, draftSubtotal, whyNotLocked, type DiscountMoneyValue } from './values.ts';

const { on, define } = deciderFor<typeof declared>();

type Draft = NonNullable<ReturnType<typeof drafts.apply>>;
type Price = NonNullable<NonNullable<ReturnType<typeof menuItems.apply>>['price']>;

/** The money-rules version every draft amount is priced under (ADR 0002 rule 10). */
const priced = { moneyRulesVersion: MONEY_RULES_VERSION as MoneyRulesVersion };

/** Why a draft takes nothing more, or null when it is open to changes. */
function closedFor(draft: Draft | undefined): 'unknown draft' | 'draft ended' | 'weight is locked' | null {
  if (draft === undefined) return 'unknown draft';
  if (draft.status === 'ended') return 'draft ended';
  if (draft.status === 'locked') return 'weight is locked';
  return null;
}

/** The draft's subtotal by the money engine: its bowls as they were weighed and its counted lines. */
const subtotalOf = (draft: PricedDraft) => draftSubtotal({ bowls: bowlsToPrice(draft), lines: draft.lines });

/** What `held` takes off `draft`, from the money engine through draftDiscount, over every bowl of the order. */
function discountOn(held: Holding, draft: PricedDraft, menu: LineMenu): DiscountMoneyValue {
  return draftDiscount(discountDraftOf(draft, menu), termsOf(held));
}

/** The discount a bill-changing event states: re-priced while the draft holds one, left out with none (events.ts Discounted). */
function stated(held: Holding | null, draft: PricedDraft, menu: LineMenu): { readonly discount?: DiscountMoneyValue } {
  return held === null ? {} : { discount: discountOn(held, draft, menu) };
}

/** Why a draft takes no voucher or card: one this station does not hold, or one ended (a locked weight takes one: manifest). */
function goneFor(draft: Draft | undefined): 'unknown draft' | 'draft ended' | null {
  if (draft === undefined) return 'unknown draft';
  return draft.status === 'ended' ? 'draft ended' : null;
}

const priceOf = <S extends Price['section']>(price: Price | null | undefined, section: S): Extract<Price, { section: S }> | undefined =>
  price?.section === section ? (price as Extract<Price, { section: S }>) : undefined;

const groupRows = (picks: readonly { readonly optionGroupId: string }[]) =>
  Object.fromEntries([...new Set(picks.map((pick) => pick.optionGroupId))].map((id) => [`group ${id}`, row(optionGroups, id)])) as Record<`group ${string}`, ReturnType<typeof row<typeof optionGroups>>>;

type GroupRow = NonNullable<ReturnType<typeof optionGroups.apply>>;
type MenuRow = NonNullable<ReturnType<typeof menuItems.apply>>;
type Pick = { readonly optionGroupId: string; readonly optionId: string; readonly count: number };

const offeredGroups = (soup: MenuRow | undefined) => soup?.listings.find((listing) => isOwnListing(listing, soup.itemId))?.optionGroups ?? [];

function needsOf(soup: MenuRow | undefined, groups: Readonly<Record<`group ${string}`, GroupRow | undefined>>) {
  return offeredGroups(soup).flatMap((optionGroupId) => {
    const group = groups[`group ${optionGroupId}`];
    return group !== undefined && group.min > 0 && group.onlyWith === null ? [{ optionGroupId, least: group.min }] : [];
  });
}

const shortOfPicks = (needs: readonly { readonly optionGroupId: string; readonly least: number }[], choices: readonly { readonly optionGroupId: string; readonly count: number }[]) =>
  needs.some((need) => choices.filter((choice) => choice.optionGroupId === need.optionGroupId).reduce((sum, choice) => sum + choice.count, 0) < need.least);

function pricedPicks(picks: readonly Pick[], soup: MenuRow | undefined, groups: Readonly<Record<`group ${string}`, GroupRow | undefined>>) {
  const offered = offeredGroups(soup);
  const ofOne = new Map<string, number>();
  const inGroup = new Map<string, number>();
  const choices = [];
  for (const pick of picks) {
    const group = groups[`group ${pick.optionGroupId}`];
    const option = group?.options.find((held) => held.optionId === pick.optionId);
    if (group === undefined || option === undefined || !offered.includes(group.optionGroupId)) return null;
    const one = (ofOne.get(pick.optionId) ?? 0) + pick.count;
    const all = (inGroup.get(group.optionGroupId) ?? 0) + pick.count;
    if (one > group.mostOfOne || all > group.max) return null;
    ofOne.set(pick.optionId, one);
    inGroup.set(group.optionGroupId, all);
    choices.push({ optionGroupId: group.optionGroupId, optionId: option.optionId, name: option.name, price: option.price, count: pick.count });
  }
  return choices;
}

/** The station's outlet's sold-out row (fnb-pos mvp.md Menu rule 16), loaded beside the draft and the item. */
const soldOutHere = (command: { readonly stationContext?: { readonly outletId: string } }) => row(soldOutItems, command.stationContext?.outletId ?? '');
const isSoldOut = (soldOut: { readonly items: readonly { readonly itemId: string }[] } | undefined, itemId: string) => soldOut?.items.some((item) => item.itemId === itemId) === true;

function atOutlet(outlet: OutletRow, at: Instant, groupMarket: Parameters<typeof marketAt>[1]) {
  const local = marketAt(outlet, groupMarket);
  return { outletId: outlet.outletId, businessDay: businessDayAt(at, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: outlet.reportingHour }) };
}

/**
 * Pure: state in through `load`, a decision out. Every draft command is
 * decided at a station (`atStation` stamps its outlet and day); every amount
 * comes from the money engine's `lineAmount` and `subtotal`, never from here.
 */
export const decider = define({
  'start draft': on('start draft', {
    load: () => ({}),
    decide: (_state, command) => accept([DraftStarted.emit({ draftId: recordIdOf(command.commandId), subtotal: sen(0) }, { ...atStation(command), ...priced })]),
  }),

  'pick base': on('pick base', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), item: row(menuItems, command.body.itemId), soldOut: soldOutHere(command) }),
    thenLoad: (state) => ({ ...lineMenu(state.draft?.discount == null ? undefined : state.draft), ...groupRows(offeredGroups(state.item).map((optionGroupId) => ({ optionGroupId }))) }),
    decide(state, command) {
      const closed = closedFor(state.draft);
      if (closed !== null || state.draft === undefined) return refuse(closed ?? 'unknown draft');
      const base = state.item?.active === true ? priceOf(state.item.price, 'base') : undefined;
      if (base === undefined || state.item === undefined) return refuse('not a base on the menu');
      const { draftId, itemId } = command.body;
      if (isSoldOut(state.soldOut, itemId)) return refuse('sold out');
      const needs = needsOf(state.item, state);
      const picked = { itemId, name: state.item.name, senPer100g: base.senPer100g, fixedAmount: base.fixedAmount, offersSpice: offersSpice(base), ...(needs.length > 0 ? { needs } : {}) };
      const after = { ...state.draft, base: { ...picked, needs } };
      return accept([BasePicked.emit({ draftId, ...picked, subtotal: subtotalOf(after), ...stated(state.draft.discount, after, state) }, { ...atStation(command), ...priced })]);
    },
  }),

  'pick spice': on('pick spice', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), item: row(menuItems, command.body.itemId) }),
    thenLoad: (state) => lineMenu(state.draft?.discount == null ? undefined : state.draft),
    decide(state, command) {
      const closed = closedFor(state.draft);
      if (closed !== null || state.draft === undefined) return refuse(closed ?? 'unknown draft');
      if (state.item?.active !== true || priceOf(state.item.price, 'spice') === undefined) return refuse('not a spice on the menu');
      // The kiosk never asks on such a base, and a level sent anyway must not reach its bill.
      if (state.draft.base?.offersSpice === false) return refuse('base offers no spice');
      const { draftId, itemId } = command.body;
      return accept([SpicePicked.emit({ draftId, itemId, name: state.item.name, subtotal: subtotalOf(state.draft), ...stated(state.draft.discount, state.draft, state) }, { ...atStation(command), ...priced })]);
    },
  }),

  'pick options': on('pick options', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), ...groupRows(command.body.choices) }),
    thenLoad: (state) => ({ soup: row(menuItems, state.draft?.base?.itemId ?? ''), ...lineMenu(state.draft?.discount == null ? undefined : state.draft) }),
    decide(state, command) {
      const closed = closedFor(state.draft);
      if (closed !== null || state.draft === undefined) return refuse(closed ?? 'unknown draft');
      if (state.draft.base === null) return refuse('no base picked');
      const choices = pricedPicks(command.body.choices, state.soup, state);
      if (choices === null) return refuse('choice not allowed');
      const { draftId } = command.body;
      return accept([OptionsPicked.emit({ draftId, choices, subtotal: subtotalOf(state.draft), ...stated(state.draft.discount, state.draft, state) }, { ...atStation(command), ...priced })]);
    },
  }),

  'set item count': on('set item count', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), item: row(menuItems, command.body.itemId), soldOut: soldOutHere(command) }),
    thenLoad: (state, command) => lineMenu(state.draft?.discount == null ? undefined : state.draft, [command.body.itemId]),
    decide(state, command) {
      const closed = closedFor(state.draft);
      if (closed !== null || state.draft === undefined) return refuse(closed ?? 'unknown draft');
      const counted = state.item?.active === true ? (priceOf(state.item.price, 'add-on') ?? priceOf(state.item.price, 'drink')) : undefined;
      if (counted === undefined || state.item === undefined) return refuse('not an add-on or drink on the menu');
      const { draftId, itemId, count } = command.body;
      const held = state.draft.lines.find((line) => line.itemId === itemId);
      const others = state.draft.lines.filter((line) => line.itemId !== itemId);
      // The draft keeps what it already holds of a sold-out item and may take some off; it may not add more.
      if (isSoldOut(state.soldOut, itemId) && count > (held?.count ?? 0)) return refuse('sold out');
      const scope = { ...atStation(command), ...priced };
      const discount = state.draft.discount;
      if (count === 0) {
        if (held === undefined) return accept([]);
        const after = { ...state.draft, lines: others };
        return accept([LineRemoved.emit({ draftId, itemId, subtotal: subtotalOf(after), ...stated(discount, after, state) }, scope)]);
      }
      if (held?.count === count) return accept([]);
      const line = { itemId, name: state.item.name, count, unitPrice: counted.unitPrice, menuAmount: countAmount(count, counted.unitPrice) };
      const after = { ...state.draft, lines: [...others, line] };
      const payload = { draftId, ...line, subtotal: subtotalOf(after), ...stated(discount, after, state) };
      return accept([held === undefined ? LineAdded.emit(payload, scope) : LineQuantityChanged.emit(payload, scope)]);
    },
  }),

  'weigh bowl': on('weigh bowl', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), minimum: row(minimumWeights, atStation(command).outletId), soldOut: soldOutHere(command) }),
    thenLoad: (state) => lineMenu(state.draft?.discount == null ? undefined : state.draft),
    decide(state, command) {
      const closed = closedFor(state.draft);
      if (closed !== null || state.draft === undefined) return refuse(closed ?? 'unknown draft');
      if (state.draft.bowls.length >= MOST_BOWLS) return refuse('order holds the most bowls');
      // A soup picked before it sold out is not in a bowl yet, so it is not kept: bowls already added are.
      if (state.draft.base !== null && isSoldOut(state.soldOut, state.draft.base.itemId)) return refuse('sold out');
      const { reading, draftId } = command.body;
      const minimumGrams = state.minimum?.grams ?? DEFAULT_MINIMUM_GRAMS;
      const why = whyNotLocked(reading, minimumGrams, state.draft);
      if (why === 'bowl under minimum weight') return refuse(why, { minimumGrams, missingGrams: minimumGrams - reading.netGrams });
      if (why !== null) return refuse(why);
      if (state.draft.base === null) return refuse('no base picked');
      if (shortOfPicks(state.draft.base.needs, state.draft.choices)) return refuse('choice not allowed');
      const { itemId, name, senPer100g, fixedAmount } = state.draft.base;
      const bowl = {
        bowlId: recordIdOf(command.commandId),
        base: { itemId, name, senPer100g, fixedAmount },
        // A soup that offers no spice level takes none, whatever was picked before it.
        spice: state.draft.base.offersSpice ? state.draft.spice : null,
        choices: state.draft.choices,
        netGrams: reading.netGrams,
        minimumGrams,
        menuAmount: bowlAmount(reading.netGrams, senPer100g),
      };
      const after = { ...state.draft, bowls: [...state.draft.bowls, bowl] };
      return accept([BowlAdded.emit({ draftId, ...bowl, subtotal: subtotalOf(after), ...stated(state.draft.discount, after, state) }, { ...atStation(command), ...priced })]);
    },
  }),

  'remove bowl': on('remove bowl', {
    load: (command) => ({ draft: row(drafts, command.body.draftId) }),
    thenLoad: (state) => lineMenu(state.draft?.discount == null ? undefined : state.draft),
    decide(state, command) {
      const closed = closedFor(state.draft);
      if (closed !== null || state.draft === undefined) return refuse(closed ?? 'unknown draft');
      const { draftId, bowlId } = command.body;
      if (!state.draft.bowls.some((bowl) => bowl.bowlId === bowlId)) return refuse('unknown bowl');
      // A voucher whose minimum the order no longer reaches stays on and takes nothing off (kiosk-vouchers section 3).
      const after = { ...state.draft, bowls: state.draft.bowls.filter((bowl) => bowl.bowlId !== bowlId) };
      return accept([BowlRemoved.emit({ draftId, bowlId, subtotal: subtotalOf(after), ...stated(state.draft.discount, after, state) }, { ...atStation(command), ...priced })]);
    },
  }),

  'review order': on('review order', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), withoutABowl: row(ordersWithoutABowl, atStation(command).outletId) }),
    thenLoad: (state) => lineMenu(state.draft?.discount == null ? undefined : state.draft),
    decide(state, command) {
      const closed = closedFor(state.draft);
      if (closed !== null || state.draft === undefined) return refuse(closed ?? 'unknown draft');
      if (state.draft.bowls.length === 0) {
        if (!(state.withoutABowl?.allowed ?? DEFAULT_ORDERS_WITHOUT_A_BOWL)) return refuse('no bowl on the order');
        if (state.draft.lines.length === 0) return refuse('nothing on the order');
      }
      return accept([OrderReviewed.emit({ draftId: command.body.draftId, subtotal: subtotalOf(state.draft), ...stated(state.draft.discount, state.draft, state) }, { ...atStation(command), ...priced })]);
    },
  }),

  'lift weight lock': on('lift weight lock', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), payments: row(draftPayments, command.body.draftId) }),
    thenLoad: (state) => lineMenu(state.draft?.discount == null ? undefined : state.draft),
    decide(state, command) {
      if (state.draft === undefined) return refuse('unknown draft');
      if (state.draft.status === 'ended') return refuse('draft ended');
      if (state.draft.status !== 'locked') return refuse('weight not locked');
      if (state.payments?.holding != null) return refuse(PAYMENT_STARTED);
      const { draftId } = command.body;
      // The one bowl of an order from before several bowls (named by the draft) goes with its lock, as it did then.
      const after = { ...state.draft, bowls: state.draft.bowls.filter((bowl) => bowl.bowlId !== draftId) };
      return accept([WeightLockLifted.emit({ draftId, subtotal: subtotalOf(after), ...stated(state.draft.discount, after, state) }, { ...atStation(command), ...priced })]);
    },
  }),

  'end draft': on('end draft', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), payments: row(draftPayments, command.body.draftId) }),
    decide(state, command) {
      if (state.draft === undefined) return refuse('unknown draft');
      if (state.draft.status === 'ended') return refuse('draft ended');
      if (state.payments?.holding != null) return refuse(PAYMENT_STARTED);
      return accept([DraftEnded.emit({ draftId: command.body.draftId, reason: command.body.reason }, { ...atStation(command), ...priced })]);
    },
  }),

  // A voucher or card goes on or off a weighed draft too (manifest). `apply
  // voucher` replaces a voucher already on; the same voucher again (its id at
  // the same offer revision) and the same card again are resends, accepted
  // with no event, as is a remove with nothing of its kind on. Every applied
  // event states what it takes off from the money engine (draftDiscount).
  'apply voucher': on('apply voucher', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), payments: row(draftPayments, command.body.draftId) }),
    thenLoad: (state) => lineMenu(state.draft),
    decide(state, command) {
      const gone = goneFor(state.draft);
      if (gone !== null || state.draft === undefined) return refuse(gone ?? 'unknown draft');
      if (state.payments?.holding != null) return refuse(PAYMENT_STARTED);
      const { draftId, voucher } = command.body;
      const holding = state.draft.discount;
      if (holding?.kind === 'card') return refuse('not with a voucher card');
      if (holding?.kind === 'voucher' && holding.voucher.voucherId === voucher.voucherId && holding.voucher.offer.offerId === voucher.offer.offerId && holding.voucher.offer.revision === voucher.offer.revision) return accept([]);
      const discount = discountOn({ kind: 'voucher', voucher }, state.draft, state);
      return accept([VoucherApplied.emit({ draftId, voucher, subtotal: subtotalOf(state.draft), discount }, { ...atStation(command), ...priced })]);
    },
  }),

  'remove voucher': on('remove voucher', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), payments: row(draftPayments, command.body.draftId) }),
    decide(state, command) {
      const gone = goneFor(state.draft);
      if (gone !== null || state.draft === undefined) return refuse(gone ?? 'unknown draft');
      if (state.payments?.holding != null) return refuse(PAYMENT_STARTED);
      const holding = state.draft.discount;
      if (holding?.kind !== 'voucher') return accept([]);
      const { draftId, reason } = command.body;
      return accept([VoucherRemoved.emit({ draftId, voucherId: holding.voucher.voucherId, reason, subtotal: subtotalOf(state.draft) }, { ...atStation(command), ...priced })]);
    },
  }),

  'apply card': on('apply card', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), payments: row(draftPayments, command.body.draftId) }),
    thenLoad: (state) => lineMenu(state.draft),
    decide(state, command) {
      const gone = goneFor(state.draft);
      if (gone !== null || state.draft === undefined) return refuse(gone ?? 'unknown draft');
      if (state.payments?.holding != null) return refuse(PAYMENT_STARTED);
      const { draftId, card } = command.body;
      const holding = state.draft.discount;
      if (holding?.kind === 'voucher') return refuse('not with a voucher');
      if (holding?.kind === 'card') return holding.card.printRunId === card.printRunId && holding.card.serial === card.serial ? accept([]) : refuse('second card');
      const discount = discountOn({ kind: 'card', card }, state.draft, state);
      return accept([CardApplied.emit({ draftId, card, subtotal: subtotalOf(state.draft), discount }, { ...atStation(command), ...priced })]);
    },
  }),

  'remove card': on('remove card', {
    load: (command) => ({ draft: row(drafts, command.body.draftId), payments: row(draftPayments, command.body.draftId) }),
    decide(state, command) {
      const gone = goneFor(state.draft);
      if (gone !== null || state.draft === undefined) return refuse(gone ?? 'unknown draft');
      if (state.payments?.holding != null) return refuse(PAYMENT_STARTED);
      const holding = state.draft.discount;
      if (holding?.kind !== 'card') return accept([]);
      const { draftId, reason } = command.body;
      return accept([CardRemoved.emit({ draftId, printRunId: holding.card.printRunId, serial: holding.card.serial, reason, subtotal: subtotalOf(state.draft) }, { ...atStation(command), ...priced })]);
    },
  }),

  'set minimum weight': on('set minimum weight', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), minimum: row(minimumWeights, command.body.outletId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const was = state.minimum?.grams ?? DEFAULT_MINIMUM_GRAMS;
      if (was === command.body.grams) return accept([]);
      return accept([MinimumWeightSet.emit({ grams: command.body.grams, was }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),

  'set orders without a bowl': on('set orders without a bowl', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), set: row(ordersWithoutABowl, command.body.outletId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const was = state.set?.allowed ?? DEFAULT_ORDERS_WITHOUT_A_BOWL;
      if (was === command.body.allowed) return accept([]);
      return accept([OrdersWithoutABowlSet.emit({ allowed: command.body.allowed, was }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),

  'set station idle times': on('set station idle times', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), set: row(stationIdleTimes, command.body.outletId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const was = { askAfterSeconds: state.set?.askAfterSeconds ?? DEFAULT_STATION_IDLE_TIMES.askAfterSeconds, countdownSeconds: state.set?.countdownSeconds ?? DEFAULT_STATION_IDLE_TIMES.countdownSeconds };
      const { askAfterSeconds, countdownSeconds } = command.body;
      if (was.askAfterSeconds === askAfterSeconds && was.countdownSeconds === countdownSeconds) return accept([]);
      return accept([StationIdleTimesSet.emit({ askAfterSeconds, countdownSeconds, was }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),

  // The tender (fnb-pos docs/spec/payments.md), decided in tender-decider.ts. The cloud refuses it as decided at the station.
  // Never refused: CRM's answer is a fact the kiosk heard, recorded as heard. A redeem CRM refused is kept for the manager.
  'record voucher answer': on('record voucher answer', {
    load: () => ({}),
    decide(_state, command) {
      const { draftId, told } = command.body;
      const where = { ...atStation(command), ...priced };
      if (told.kind === 'given back') return accept([VoucherGivenBack.emit({ draftId, discount: told.discount, answer: told.answer }, where)]);
      const { discount: source, receiptNumber, answer } = told;
      const discountSen = sen(told.discountSen);
      if (answer.outcome === 'accepted') return accept([VoucherRedeemConfirmed.emit({ draftId, receiptNumber, source, discountSen }, where)]);
      return accept([VoucherRedeemRefused.emit({ draftId, receiptNumber, source, discountSen, refusal: answer.refusal }, where)]);
    },
  }),

  ...tenderDecider,
  ...receiptDecider,
  ...refundDecider,
  ...settlementDecider,
});
