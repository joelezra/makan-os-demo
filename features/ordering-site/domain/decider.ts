import { GROUP_ROW, accept, businessDayAt, deciderFor, marketAt, minutesBetween, recordIdOf, refuse, row, startOfDateAt, wallClockAt, write, type CommandId, type Instant, type MoneyRulesVersion, type RecordId } from '@makan/contracts';
import { minimumWeights } from '../../bill-and-receipt/domain/index.ts';
import { DEFAULT_MINIMUM_GRAMS } from '../../bill-and-receipt/domain/values.ts';
import { combiningRule, offerUse, offerUseByMember } from '../../crm/domain/index.ts';
import { OFFER_COMBINING, WEEKDAYS, type LiveOffer, type OfferContext } from '../../crm/domain/values.ts';
import type { OfferDecision } from '../../crm/domain/index.ts';
import { orderingSiteMenu } from '../../menu-catalogue/domain/index.ts';
import { MONEY_RULES_VERSION } from '../../money-engine/domain/values.ts';
import { market, outlets, type OutletRow } from '../../organisation/domain/index.ts';
import { DeliveryTargetSet, DinerLinesSet, OnlineDraftEnded, OnlineDraftLocked, OnlineDraftStarted, OrderCollected, OrderingSiteMoneySettingsSet, OrderingSiteSettingsSet, SharePaymentStarted, SoldOutMenuItemTapped } from './events.ts';
import type { declared } from './manifest.ts';
import type { OrderingSiteMoneySettings, OrderingSiteSettings, PickupSlots, When } from './commands.ts';
import { bowlUnderMinimum, isLinesProblem, priceOrder, readLines, saleLinesOf, type PricedOrder, type ReadLines, type SiteMenu } from './lines.values.ts';
import { automaticOfferTerms } from './automatic-offer-terms.ts';
import { dinerView, onlineOrders, orderingSiteSettings, pickupSlots, type DinerViewRow } from './projections.ts';
import { paymentDecider } from './payment-decider.ts';
import { dinerDetails } from './records.ts';

const { on, define } = deciderFor<typeof declared, typeof dinerDetails>();

function atOutlet(outlet: OutletRow, at: Instant, groupMarket: Parameters<typeof marketAt>[1]) {
  const local = marketAt(outlet, groupMarket);
  return { outletId: outlet.outletId, businessDay: businessDayAt(at, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: outlet.reportingHour }) };
}

function deliverySetUp(money: OrderingSiteMoneySettings | null | undefined): boolean {
  return money !== null && money !== undefined && money.deliveryArea.length > 0 && money.deliveryFee !== null && money.deliveryMinimum !== null;
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  const left = Object.entries(a).filter(([, value]) => value !== undefined);
  const right = new Map(Object.entries(b).filter(([, value]) => value !== undefined));
  return left.length === right.size && left.every(([key, value]) => right.has(key) && same(value, right.get(key)));
}

function sameSettings(a: OrderingSiteSettings | OrderingSiteMoneySettings | null | undefined, b: OrderingSiteSettings | OrderingSiteMoneySettings): boolean {
  return a !== null && a !== undefined && same(a, b);
}


const NO_ROW = '-';

const EMPTY_MENU: SiteMenu = { menuItems: [], categories: [], optionGroups: [], soldOut: [] };

const PRICED = { moneyRulesVersion: MONEY_RULES_VERSION as MoneyRulesVersion };

const ACTIVE_PAYMENTS = new Set<string>(['started', 'opened']);

const TAKEN_PAYMENTS = new Set<string>(['held', 'captured']);

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

const slotKeyOf = (outletId: string, when: When) => (when.kind === 'slot' ? `${outletId}:${when.slotStart}` : NO_ROW);

function slotOffered(slots: PickupSlots | null, slotStart: Instant, now: Instant, utcOffsetMinutes: number): boolean {
  if (slots === null) return false;
  const at = wallClockAt(slotStart, utcOffsetMinutes);
  if (at.date !== wallClockAt(now, utcOffsetMinutes).date || !Number.isInteger(minutesBetween(startOfDateAt(at.date, utcOffsetMinutes), slotStart))) return false;
  const from = minutesOf(slots.from);
  if (at.minutes < from || at.minutes >= minutesOf(slots.until) || (at.minutes - from) % slots.slotMinutes !== 0) return false;
  return minutesBetween(now, slotStart) >= slots.leadMinutes;
}

const slotFull = (slots: PickupSlots | null | undefined, when: When, held: { readonly orders: number } | undefined) =>
  when.kind === 'slot' && slots?.ordersPerSlot != null && (held?.orders ?? 0) >= slots.ordersPerSlot;

function dinerOf(diner: { readonly draftId: string; readonly dinerId: string } | null | undefined, view: DinerViewRow | undefined): DinerViewRow | null {
  return diner == null || view?.draftId !== diner.draftId ? null : view;
}

const viewOf = (diner: { readonly dinerId: string } | null | undefined) => row(dinerView, diner?.dinerId ?? NO_ROW);

const outletOf = (view: DinerViewRow | undefined) => ({ outlet: row(outlets, view?.outletId ?? NO_ROW), market: row(market, GROUP_ROW) });

function usesOf(offers: readonly { readonly offer: { readonly offerId: string } }[], memberId: string | null) {
  const inAll = Object.fromEntries(offers.map(({ offer }) => [`use ${offer.offerId}`, row(offerUse, offer.offerId)])) as Record<`use ${string}`, ReturnType<typeof row<typeof offerUse>>>;
  const byMember = memberId === null ? {} : (Object.fromEntries(offers.map(({ offer }) => [`member ${offer.offerId}`, row(offerUseByMember, `${offer.offerId} ${memberId}`)])) as Record<`member ${string}`, ReturnType<typeof row<typeof offerUseByMember>>>);
  return { ...inAll, ...byMember };
}

type Pricing = {
  readonly offers?: { readonly offers: readonly LiveOffer[] } | undefined;
  readonly rule?: { readonly rule: OfferDecision['rule'] } | undefined;
  readonly market?: { readonly market: Parameters<typeof marketAt>[1] } | undefined;
};

type PricingCommand = { readonly issuedAt: Instant; readonly commandId: CommandId; readonly actor: { readonly kind: string; readonly memberId?: string } };

function priceDraft(state: Pricing, outlet: OutletRow, view: DinerViewRow, read: ReadLines, command: PricingCommand): PricedOrder {
  const memberId = command.actor.kind === 'member' ? (command.actor.memberId ?? null) : null;
  const local = marketAt(outlet, state.market?.market);
  const clock = wallClockAt(command.issuedAt, local.utcOffsetMinutes);
  const weekday = WEEKDAYS[clock.weekday - 1];
  if (weekday === undefined) throw new Error(`no weekday ${String(clock.weekday)}`);
  const at = atOutlet(outlet, command.issuedAt, state.market?.market);
  const uses = state as unknown as Record<string, { readonly uses: number; readonly sen?: number } | undefined>;
  const context: OfferContext = {
    outletId: view.outletId,
    diningMode: view.fulfilment,
    at: { date: clock.date, weekday, minutes: clock.minutes },
    businessDay: at.businessDay.date,
    groupSize: 1,
    groupOrder: false,
    memberOf: () => memberId,
    segmentsOf: () => [],
    used: (offerId, member) => {
      const inAll = uses[`use ${offerId}`];
      return { byMember: member === null ? 0 : (uses[`member ${offerId}`]?.uses ?? 0), inAll: inAll?.uses ?? 0, sen: inAll?.sen ?? 0 };
    },
  };
  const childIdOf = (parent: RecordId, ordinal: number) => recordIdOf(parent as string as CommandId, ordinal);
  return priceOrder(saleLinesOf(read, view.dinerId, childIdOf), state.offers?.offers ?? [], context, state.rule?.rule ?? OFFER_COMBINING[0], (index) => recordIdOf(command.commandId, 10 + index));
}

function quoteOf(state: Pricing & { readonly menu?: SiteMenu | undefined }, outlet: OutletRow, view: DinerViewRow, lines: DinerViewRow['lines'], command: PricingCommand) {
  if (lines.bowls.length === 0 && lines.drinks.length === 0 && lines.snacks.length === 0) return null;
  const read = readLines(lines, state.menu ?? EMPTY_MENU, view.outletId, true);
  if (isLinesProblem(read)) return null;
  const priced = priceDraft(state, outlet, { ...view, lines }, read, command);
  return { totals: priced.totals, discounts: [...priced.discounts] };
}

export const decider = define({
  ...paymentDecider,
  'start online draft': on('start online draft', {
    load: (command) => ({
      outlet: row(outlets, command.body.outletId),
      settings: row(orderingSiteSettings, command.body.outletId),
      market: row(market, GROUP_ROW),
      slot: row(pickupSlots, slotKeyOf(command.body.outletId, command.body.when)),
    }),
    decide(state, command) {
      const { fulfilment, when, displayName, entry, hostKey } = command.body;
      if (state.outlet === undefined) return refuse('unknown outlet');
      const settings = state.settings?.settings;
      if (settings == null || !settings.open) return refuse('ordering closed');
      if (fulfilment === 'pickup' && !settings.pickup) return refuse('outlet not taking pickup');
      if (fulfilment === 'delivery' && !settings.delivery) return refuse('outlet not taking delivery');
      if (when.kind === 'slot') {
        const local = marketAt(state.outlet, state.market?.market);
        if (!slotOffered(settings.pickupSlots, when.slotStart, command.issuedAt, local.utcOffsetMinutes)) return refuse('pickup slot not offered');
        if (slotFull(settings.pickupSlots, when, state.slot)) return refuse('pickup slot full');
      }
      const codeKey = hostKey?.keys[0];
      if (hostKey === undefined || codeKey === undefined) throw new Error('start online draft: the cloud minted no diner key');
      const draftId = recordIdOf(command.commandId);
      const hostDinerId = recordIdOf(command.commandId, 1);
      const memberId = command.actor.kind === 'member' ? command.actor.memberId : null;
      return accept(
        [OnlineDraftStarted.emit({ draftId, hostDinerId, hostKey: { keyId: hostKey.keyId, codeKey }, memberId, fulfilment, when, entry }, atOutlet(state.outlet, command.issuedAt, state.market?.market))],
        [write(dinerDetails, hostDinerId, { displayName, phone: null })],
      );
    },
  }),

  'set diner lines': on('set diner lines', {
    load: (command) => ({ view: viewOf(command.body.diner), menu: row(orderingSiteMenu, GROUP_ROW), offers: row(automaticOfferTerms, GROUP_ROW), rule: row(combiningRule, GROUP_ROW) }),
    thenLoad: (state, command) => ({ ...outletOf(state.view), ...usesOf(state.offers?.offers ?? [], command.actor.kind === 'member' ? command.actor.memberId : null) }),
    decide(state, command) {
      const { diner, revision, lines } = command.body;
      const view = dinerOf(diner, state.view);
      if (view === null || state.outlet === undefined) return refuse('unknown diner');
      if (view.state === 'ended') return refuse('online draft ended');
      if (view.state !== 'open') return refuse('draft locked');
      if (revision < view.revision) return refuse('stale lines', { revision: view.revision });
      if (revision === view.revision) return same(view.lines, lines) ? accept([]) : refuse('stale lines', { revision: view.revision });
      const read = readLines(lines, state.menu ?? EMPTY_MENU, view.outletId, false);
      if (isLinesProblem(read)) return refuse(read.refusal, read.detail);
      const quote = quoteOf(state, state.outlet, view, lines, command);
      return accept([DinerLinesSet.emit({ draftId: view.draftId, dinerId: view.dinerId, revision, lines, quote }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),

  'end online draft': on('end online draft', {
    load: (command) => ({ view: viewOf(command.body.diner) }),
    thenLoad: (state) => outletOf(state.view),
    decide(state, command) {
      const view = dinerOf(command.body.diner, state.view);
      if (view === null || state.outlet === undefined) return refuse('unknown diner');
      if (view.state === 'ended') return refuse('online draft ended');
      if (!view.host) return refuse('not the host');
      if (view.state === 'paid' || view.state === 'collected' || view.payments.some((payment) => ACTIVE_PAYMENTS.has(payment.state) || TAKEN_PAYMENTS.has(payment.state))) return refuse('payment in flight');
      return accept([OnlineDraftEnded.emit({ draftId: view.draftId, host: view.dinerId, reason: 'by host' }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),

  'tap sold-out menu item': on('tap sold-out menu item', {
    load: (command) => ({ view: viewOf(command.body.diner), menu: row(orderingSiteMenu, GROUP_ROW) }),
    thenLoad: (state) => outletOf(state.view),
    decide(state, command) {
      const { itemId } = command.body;
      const view = dinerOf(command.body.diner, state.view);
      if (view === null || state.outlet === undefined) return refuse('unknown diner');
      if (view.state === 'ended') return refuse('online draft ended');
      const soldOut = state.menu?.soldOut.find((each) => each.outletId === view.outletId)?.items ?? [];
      if (!soldOut.some((each) => String(each) === String(itemId))) return refuse('not sold out');
      if (view.soldOutTaps.includes(itemId)) return accept([]);
      return accept([SoldOutMenuItemTapped.emit({ draftId: view.draftId, dinerId: view.dinerId, itemId }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),

  'start share payment': on('start share payment', {
    load: (command) => ({ view: viewOf(command.body.diner), menu: row(orderingSiteMenu, GROUP_ROW), offers: row(automaticOfferTerms, GROUP_ROW), rule: row(combiningRule, GROUP_ROW) }),
    thenLoad: (state, command) => {
      const outletId = state.view?.outletId ?? NO_ROW;
      const memberId = command.actor.kind === 'member' ? command.actor.memberId : null;
      return {
        ...outletOf(state.view),
        settings: row(orderingSiteSettings, outletId),
        minimum: row(minimumWeights, outletId),
        slot: row(pickupSlots, state.view === undefined ? NO_ROW : slotKeyOf(outletId, state.view.when)),
        ...usesOf(state.offers?.offers ?? [], memberId),
      };
    },
    decide(state, command) {
      const { family, seenTotal } = command.body;
      const view = dinerOf(command.body.diner, state.view);
      const outlet = state.outlet;
      if (view === null || outlet === undefined) return refuse('unknown diner');
      if (view.state === 'ended') return refuse('online draft ended');
      if (view.state === 'paid' || view.state === 'collected') return refuse('share not owed');
      if (view.payments.some((payment) => ACTIVE_PAYMENTS.has(payment.state))) return refuse('payment in flight');
      if (view.payments.some((payment) => TAKEN_PAYMENTS.has(payment.state))) return refuse('share not owed');
      const settings = state.settings?.settings;
      if (settings == null || !settings.open) return refuse('ordering closed');
      const at = atOutlet(outlet, command.issuedAt, state.market?.market);
      const paymentId = recordIdOf(command.commandId);
      const started = (amount: number) => SharePaymentStarted.emit({ draftId: view.draftId, paymentId, payer: view.dinerId, shares: [view.dinerId], amount, family }, { ...at, ...PRICED });

      if (view.state === 'locked') {
        if (view.share?.state !== 'owed') return refuse('share not owed');
        if (seenTotal !== view.share.amount) return refuse('total changed', { total: view.share.amount });
        return accept([started(view.share.amount)]);
      }

      const { bowls, drinks, snacks } = view.lines;
      if (bowls.length === 0 && drinks.length === 0 && snacks.length === 0) return refuse('nothing on the order');
      const read = readLines(view.lines, state.menu ?? EMPTY_MENU, view.outletId, true);
      if (isLinesProblem(read)) return refuse(read.refusal, read.detail);
      const light = bowlUnderMinimum(read, state.minimum?.grams ?? DEFAULT_MINIMUM_GRAMS);
      if (light !== null) return refuse('bowl under minimum weight', { bowlId: light });
      if (slotFull(settings.pickupSlots, view.when, state.slot)) return refuse('pickup slot full');

      const priced = priceDraft(state, outlet, view, read, command);
      const { collected } = priced.totals;
      if (seenTotal !== collected) return refuse('total changed', { total: collected });
      const share = { dinerId: view.dinerId, amount: collected, parts: { lines: priced.totals.totalSales, fee: 0, rounding: priced.totals.rounding } };
      return accept([
        OnlineDraftLocked.emit({ draftId: view.draftId, host: view.dinerId, lines: [...priced.lines], discounts: [...priced.discounts], serviceCharge: { rateBp: 0, taxBase: 'outside' }, totals: priced.totals, offers: priced.offers, shares: [share], payBy: null }, { ...at, ...PRICED }),
        started(collected),
      ]);
    },
  }),

  'set ordering site settings': on('set ordering site settings', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), current: row(orderingSiteSettings, command.body.outletId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const { settings } = command.body;
      if (settings.delivery && !deliverySetUp(state.current?.money)) return refuse('delivery not set up');
      if (sameSettings(state.current?.settings, settings)) return accept([]);
      return accept([OrderingSiteSettingsSet.emit({ settings }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),

  'set ordering site money settings': on('set ordering site money settings', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), current: row(orderingSiteSettings, command.body.outletId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const { money } = command.body;
      if (sameSettings(state.current?.money, money)) return accept([]);
      return accept([OrderingSiteMoneySettingsSet.emit({ money }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),

  'set delivery target': on('set delivery target', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), current: row(orderingSiteSettings, command.body.outletId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const was = state.current?.deliveryTargetMinutes ?? null;
      if (was === command.body.minutes) return accept([]);
      return accept([DeliveryTargetSet.emit({ minutes: command.body.minutes, was }, atOutlet(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),

  'mark online order collected': on('mark online order collected', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), order: row(onlineOrders, command.body.draftId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      const { order, outlet } = state;
      if (order === undefined || outlet === undefined || order.outletId !== command.body.outletId) return refuse('unknown online order');
      if (order.state === 'collected') return accept([]);
      if (order.state !== 'paid') return refuse('not paid yet');
      return accept([OrderCollected.emit({ orderId: order.draftId, draftId: order.draftId, host: order.host, source: 'ordering site' }, atOutlet(outlet, command.issuedAt, state.market?.market))]);
    },
  }),
});
