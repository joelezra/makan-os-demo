import { z } from 'zod';
import { CalendarDate, GROUP_ROW, GroupId, Instant, MoneyRulesVersion, OutletId, RecordId, defineProjection } from '@makan/contracts';
import { CallNumber, MatchingKey, MinimumWeightSet, RailBrand, SaleDiscount, SaleServiceCharge, SaleTotals, TenderScheme } from '../../bill-and-receipt/domain/index.ts';
import { OfferDecision } from '../../crm/domain/index.ts';
import { SenAmount } from '../../menu-catalogue/domain/index.ts';
import { CheckoutHandle, DeliveryTargetMinutes, DinerLines, Fulfilment, OnlineFamily, OrderingSiteMoneySettings, OrderingSiteSettings, RailRef, When } from './commands.ts';
import {
  CheckoutOpened,
  Due,
  DinerLinesSet,
  OnlineBillIssued,
  OnlineDraftEnded,
  OnlineDraftLocked,
  OnlineDraftStarted,
  OnlineLine,
  OrderCollected,
  OnlineOrderSentToKitchen,
  OrderingSiteMoneySettingsSet,
  DeliveryTargetSet,
  OrderingSiteSettingsSet,
  SharePaymentCaptured,
  SharePaymentDeclined,
  SharePaymentHeld,
  SharePaymentReleased,
  SharePaymentStarted,
  Share,
  SoldOutMenuItemTapped,
} from './events.ts';
import { DRAFT_ENDINGS, DRAFT_STATES, FAILED_REASONS, PAYMENT_STATES, SHARE_STATES } from './values.ts';

const PaymentRow = z.object({ paymentId: RecordId, payer: RecordId, amount: SenAmount, state: z.enum(PAYMENT_STATES), railRef: RailRef.nullable(), checkout: CheckoutHandle.nullable(), scheme: TenderScheme.nullable(), declinedBecause: z.enum(FAILED_REASONS).nullable() });
type PaymentRow = z.infer<typeof PaymentRow>;

function paymentMoved(payments: readonly PaymentRow[], paymentId: string, change: Partial<PaymentRow>): PaymentRow[] {
  return payments.map((payment) => (payment.paymentId === paymentId ? { ...payment, ...change } : payment));
}

const SHARE_OF_PAYMENT = { started: 'paying', opened: 'paying', held: 'held', declined: 'owed', captured: 'captured', released: 'released' } as const satisfies Record<(typeof PAYMENT_STATES)[number], (typeof SHARE_STATES)[number]>;

export const DinerViewRow = z.object({
  draftId: RecordId,
  dinerId: RecordId,
  outletId: OutletId,
  host: z.boolean(),
  state: z.enum(DRAFT_STATES),
  endedBecause: z.enum(DRAFT_ENDINGS).nullable(),
  fulfilment: Fulfilment,
  when: When,
  revision: z.number().int().min(0),
  lines: DinerLines,
  share: z.object({ amount: SenAmount, state: z.enum(SHARE_STATES) }).nullable(),
  total: SenAmount.nullable(),
  payments: z.array(PaymentRow).max(30),
  callNumber: CallNumber.nullable(),
  due: Due.nullable(),
  soldOutTaps: z.array(RecordId).max(200),
});
export type DinerViewRow = z.infer<typeof DinerViewRow>;

/**
 * One row per diner: what their page shows (their lines, the draft's state,
 * their share and payment, the call number once paid). Anyone reads one row
 * by naming its diner id, which only the answer to `start online draft`
 * gives the diner's phone, as a sign-up's code page reads its challenge;
 * the owner reads them all. A read by the diner key itself, a bearer code
 * the cloud would swap for the row it names, waits on the kit (design 3.2,
 * hypothesis 2). A personal order's one diner is its host.
 */
export const dinerView = defineProjection({
  name: 'diner-view',
  intent: "Each diner's own view of an online draft: their lines, the draft's state, their share and payment, and the W call number once paid.",
  trading: 'all',
  consumes: [OnlineDraftStarted, DinerLinesSet, OnlineDraftLocked, SharePaymentStarted, CheckoutOpened, SharePaymentHeld, SharePaymentDeclined, SharePaymentCaptured, SharePaymentReleased, OnlineDraftEnded, OnlineBillIssued, OrderCollected, SoldOutMenuItemTapped],
  row: DinerViewRow,
  query: z.object({ dinerId: RecordId }),
  publicByKey: { field: 'dinerId', limit: { max: 15_000, windowMs: 10 * 60_000 } },
  keyOf: (event) => {
    switch (event.kind) {
      case 'online draft started':
        return event.payload.hostDinerId;
      case 'diner lines set':
        return event.payload.dinerId;
      case 'online draft locked':
        return event.payload.host;
      case 'share payment started':
      case 'checkout opened':
      case 'share payment held':
      case 'share payment declined':
      case 'share payment captured':
      case 'share payment released':
        return event.payload.payer;
      case 'online draft ended':
      case 'online bill issued':
      case 'order collected':
        return event.payload.host;
      case 'sold-out menu item tapped':
        return event.payload.dinerId;
    }
  },
  apply: (row, event): DinerViewRow => {
    if (event.kind === 'online draft started') {
      const { draftId, hostDinerId, fulfilment, when } = event.payload;
      return { draftId, dinerId: hostDinerId, outletId: event.outletId, host: true, state: 'open', endedBecause: null, fulfilment, when, revision: 0, lines: { bowls: [], drinks: [], snacks: [] }, share: null, total: null, payments: [], callNumber: null, due: null, soldOutTaps: [] };
    }
    if (row === undefined) throw new Error(`${event.kind}: no diner row`);
    switch (event.kind) {
      case 'diner lines set':
        return { ...row, revision: event.payload.revision, lines: event.payload.lines };
      case 'online draft locked': {
        const share = event.payload.shares.find((each) => each.dinerId === row.dinerId);
        return { ...row, state: 'locked', total: event.payload.totals.collected, share: share === undefined ? null : { amount: share.amount, state: 'owed' } };
      }
      case 'share payment started': {
        const { paymentId, payer, amount } = event.payload;
        return { ...row, share: row.share === null ? null : { ...row.share, state: 'paying' }, payments: [...row.payments, { paymentId, payer, amount, state: 'started', railRef: null, checkout: null, scheme: null, declinedBecause: null }] };
      }
      case 'checkout opened':
        return { ...row, payments: paymentMoved(row.payments, event.payload.paymentId, { state: 'opened', railRef: event.payload.railRef, checkout: event.payload.checkout }) };
      case 'share payment held':
        return { ...row, share: row.share === null ? null : { ...row.share, state: SHARE_OF_PAYMENT.held }, payments: paymentMoved(row.payments, event.payload.paymentId, { state: 'held', scheme: event.payload.scheme }) };
      case 'share payment declined':
        return { ...row, share: row.share === null ? null : { ...row.share, state: SHARE_OF_PAYMENT.declined }, payments: paymentMoved(row.payments, event.payload.paymentId, { state: 'declined', declinedBecause: event.payload.reason }) };
      case 'share payment captured':
        return { ...row, share: row.share === null ? null : { ...row.share, state: SHARE_OF_PAYMENT.captured }, payments: paymentMoved(row.payments, event.payload.paymentId, { state: 'captured' }) };
      case 'share payment released':
        return { ...row, share: row.share === null ? null : { ...row.share, state: SHARE_OF_PAYMENT.released }, payments: paymentMoved(row.payments, event.payload.paymentId, { state: 'released' }) };
      case 'online draft ended':
        return { ...row, state: 'ended', endedBecause: event.payload.reason };
      case 'online bill issued':
        return { ...row, state: 'paid', callNumber: event.payload.callNumber, due: event.payload.due };
      case 'order collected':
        return { ...row, state: 'collected' };
      case 'sold-out menu item tapped':
        return { ...row, soldOutTaps: [...row.soldOutTaps, event.payload.itemId] };
    }
  },
});

export const OnlineOrderRow = z.object({
  draftId: RecordId,
  outletId: OutletId,
  host: RecordId,
  state: z.enum(DRAFT_STATES),
  endedBecause: z.enum(DRAFT_ENDINGS).nullable(),
  fulfilment: Fulfilment,
  when: When,
  startedAt: Instant,
  placedAt: Instant.nullable(),
  callNumber: CallNumber.nullable(),
  due: Due.nullable(),
  total: SenAmount.nullable(),
  discounts: z.array(SaleDiscount).max(4).nullable(),
  lines: z.array(OnlineLine).max(200).nullable(),
  kitchenBowls: z.array(RecordId).max(300).nullable(),
  payments: z.array(PaymentRow).max(30),
});
export type OnlineOrderRow = z.infer<typeof OnlineOrderRow>;

/** The staff's list of an outlet's online orders: their state, call number, due time, total, lines and every share payment. */
export const onlineOrders = defineProjection({
  name: 'online-orders',
  intent: "Each outlet's online orders as they stand: state, W call number, when placed and due, the bill's lines and total, and every share payment.",
  trading: 'all',
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  consumes: [OnlineDraftStarted, OnlineDraftLocked, SharePaymentStarted, CheckoutOpened, SharePaymentHeld, SharePaymentDeclined, SharePaymentCaptured, SharePaymentReleased, OnlineDraftEnded, OnlineBillIssued, OnlineOrderSentToKitchen, OrderCollected],
  row: OnlineOrderRow,
  query: z.object({ outletId: OutletId.optional(), draftId: RecordId.optional() }),
  order: 'descending',
  keyOf: (event) => event.payload.draftId,
  apply: (row, event): OnlineOrderRow => {
    if (event.kind === 'online draft started') {
      const { draftId, hostDinerId, fulfilment, when } = event.payload;
      return { draftId, outletId: event.outletId, host: hostDinerId, state: 'open', endedBecause: null, fulfilment, when, startedAt: event.eventTime, placedAt: null, callNumber: null, due: null, total: null, discounts: null, lines: null, kitchenBowls: null, payments: [] };
    }
    if (row === undefined) throw new Error(`${event.kind}: no online order row`);
    switch (event.kind) {
      case 'online draft locked':
        return { ...row, state: 'locked', total: event.payload.totals.collected, discounts: event.payload.discounts };
      case 'share payment started': {
        const { paymentId, payer, amount } = event.payload;
        return { ...row, payments: [...row.payments, { paymentId, payer, amount, state: 'started', railRef: null, checkout: null, scheme: null, declinedBecause: null }] };
      }
      case 'checkout opened':
        return { ...row, payments: paymentMoved(row.payments, event.payload.paymentId, { state: 'opened', railRef: event.payload.railRef, checkout: event.payload.checkout }) };
      case 'share payment held':
        return { ...row, payments: paymentMoved(row.payments, event.payload.paymentId, { state: 'held', scheme: event.payload.scheme }) };
      case 'share payment declined':
        return { ...row, payments: paymentMoved(row.payments, event.payload.paymentId, { state: 'declined', declinedBecause: event.payload.reason }) };
      case 'share payment captured':
        return { ...row, payments: paymentMoved(row.payments, event.payload.paymentId, { state: 'captured' }) };
      case 'share payment released':
        return { ...row, payments: paymentMoved(row.payments, event.payload.paymentId, { state: 'released' }) };
      case 'online draft ended':
        return { ...row, state: 'ended', endedBecause: event.payload.reason };
      case 'online bill issued': {
        const { placedAt, callNumber, due, totals, discounts, lines } = event.payload;
        return { ...row, state: 'paid', placedAt, callNumber, due, total: totals.collected, discounts, lines };
      }
      case 'online order sent to kitchen':
        return { ...row, kitchenBowls: event.payload.bowls.map((bowl) => bowl.bowlId) };
      case 'order collected':
        return { ...row, state: 'collected' };
    }
  },
});

export const SettingsRow = z.object({ outletId: OutletId, settings: OrderingSiteSettings.nullable(), money: OrderingSiteMoneySettings.nullable(), minimumGrams: z.number().int().nonnegative().nullable(), deliveryTargetMinutes: DeliveryTargetMinutes.nullable() });
export type SettingsRow = z.infer<typeof SettingsRow>;

/** Each outlet's ordering-site settings, public: the site shows whether it is open, pickup and delivery, the windows and the delivery fee and minimum, the delivery target (null until set, when delivery is due by the pickup lead time), and the outlet's lightest bowl (bill-and-receipt's `minimum weight set`, which the server checks a bowl against). Null until first saved, when design section 4's defaults apply. */
export const orderingSiteSettings = defineProjection({
  name: 'ordering-site-settings',
  intent: "Each outlet's ordering-site settings, money settings, delivery target and lightest bowl as they stand, read by the site.",
  public: true,
  trading: 'all',
  consumes: [OrderingSiteSettingsSet, OrderingSiteMoneySettingsSet, DeliveryTargetSet, MinimumWeightSet],
  row: SettingsRow,
  query: z.object({ outletId: OutletId.optional() }),
  keyOf: (event) => event.outletId,
  apply: (row, event) => {
    const base = row ?? { outletId: event.outletId, settings: null, money: null, minimumGrams: null, deliveryTargetMinutes: null };
    if (event.kind === MinimumWeightSet.kind) return { ...base, minimumGrams: event.payload.grams };
    switch (event.kind) {
      case 'ordering site settings set':
        return { ...base, settings: event.payload.settings };
      case 'ordering site money settings set':
        return { ...base, money: event.payload.money };
      case 'delivery target set':
        return { ...base, deliveryTargetMinutes: event.payload.minutes };
    }
  },
});

const PaymentRailRefRow = z.object({ railRef: RailRef, groupId: GroupId, outletId: OutletId, draftId: RecordId, paymentId: RecordId });

/**
 * The webhook route's lookup, across every group: a payment rail's webhook names
 * only its own reference, so the cloud finds the group and the share payment
 * by it (as `host-holders` finds a host's group). Never queried: it names
 * other groups.
 */
export const paymentRailRefs = defineProjection({
  name: 'payment-rail-refs',
  intent: "Which group's share payment each payment rail reference is, across every group, so a webhook that names only the reference reaches its payment.",
  acrossGroups: true,
  trading: 'all',
  consumes: [CheckoutOpened],
  row: PaymentRailRefRow,
  keyOf: (event) => event.payload.railRef,
  apply: (_row, event) => {
    const { railRef, draftId, paymentId } = event.payload;
    return { railRef, groupId: event.groupId, outletId: event.outletId, draftId, paymentId };
  },
});

export const PickupSlotRow = z.object({ outletId: OutletId, slotStart: Instant, orders: z.number().int().min(0) });
export type PickupSlotRow = z.infer<typeof PickupSlotRow>;

/** How many paid orders each pickup slot holds, so the site greys out a full slot and `start share payment` refuses `pickup slot full`. An order for as soon as possible is routed nowhere. */
export const pickupSlots = defineProjection({
  name: 'pickup-slots',
  intent: 'How many paid orders each pickup slot of an outlet holds, read by the site to show which slots are full.',
  public: true,
  trading: 'all',
  consumes: [OnlineBillIssued],
  row: PickupSlotRow,
  query: z.object({ outletId: OutletId }),
  keyOf: (event) => (event.payload.when.kind === 'slot' ? `${event.outletId}:${event.payload.when.slotStart}` : null),
  apply: (row, event) => {
    const slotStart = event.payload.when.kind === 'slot' ? event.payload.when.slotStart : event.payload.placedAt;
    return { outletId: event.outletId, slotStart, orders: (row?.orders ?? 0) + 1 };
  },
});

const HeldTender = z.object({ rail: RailBrand, family: OnlineFamily, scheme: TenderScheme, matchingKey: MatchingKey });

const MoneyPayment = z.object({
  paymentId: RecordId,
  payer: RecordId,
  shares: z.array(RecordId).max(30),
  amount: SenAmount,
  state: z.enum(PAYMENT_STATES),
  railRef: RailRef.nullable(),
  tender: HeldTender.nullable(),
});
export type MoneyPayment = z.infer<typeof MoneyPayment>;

const LockedDraft = z.object({
  at: Instant,
  moneyRulesVersion: MoneyRulesVersion,
  lines: z.array(OnlineLine).max(200),
  discounts: z.array(SaleDiscount).max(4),
  serviceCharge: SaleServiceCharge,
  totals: SaleTotals,
  offers: OfferDecision,
  shares: z.array(Share).min(1).max(30),
  payBy: Instant.nullable(),
});

export const OnlineDraftPaymentsRow = z.object({
  draftId: RecordId,
  outletId: OutletId,
  host: RecordId,
  memberId: RecordId.nullable(),
  fulfilment: Fulfilment,
  when: When,
  state: z.enum(DRAFT_STATES),
  diners: z.array(z.object({ dinerId: RecordId, lines: DinerLines })).min(1).max(30),
  locked: LockedDraft.nullable(),
  payments: z.array(MoneyPayment).max(100),
});
export type OnlineDraftPaymentsRow = z.infer<typeof OnlineDraftPaymentsRow>;

function paymentChanged(row: OnlineDraftPaymentsRow, paymentId: string, change: Partial<MoneyPayment>): OnlineDraftPaymentsRow {
  return { ...row, payments: row.payments.map((payment) => (payment.paymentId === paymentId ? { ...payment, ...change } : payment)) };
}

/**
 * One row per draft: what its share payments and its online bill are decided
 * from. Each diner's lines in the order they joined (the kitchen slip's
 * places), the lock as priced, and every share payment with its rail
 * reference and, once held, the tender the rail named. Read by `record
 * payment answer` and the payment processes; nobody else reads it.
 */
export const onlineDraftPayments = defineProjection({
  name: 'online-draft-payments',
  intent: "Each online draft's money as its payment and bill are decided from: every diner's lines in the order they joined, the lock as priced, and each share payment with its rail reference and the tender it was held with.",
  trading: 'all',
  consumes: [OnlineDraftStarted, DinerLinesSet, OnlineDraftLocked, SharePaymentStarted, CheckoutOpened, SharePaymentHeld, SharePaymentDeclined, SharePaymentCaptured, SharePaymentReleased, OnlineDraftEnded, OnlineBillIssued],
  row: OnlineDraftPaymentsRow,
  keyOf: (event) => event.payload.draftId,
  apply: (row, event): OnlineDraftPaymentsRow => {
    if (event.kind === 'online draft started') {
      const { draftId, hostDinerId, memberId, fulfilment, when } = event.payload;
      return { draftId, outletId: event.outletId, host: hostDinerId, memberId, fulfilment, when, state: 'open', diners: [{ dinerId: hostDinerId, lines: { bowls: [], drinks: [], snacks: [] } }], locked: null, payments: [] };
    }
    if (row === undefined) throw new Error(`${event.kind}: no online draft money row`);
    switch (event.kind) {
      case 'diner lines set': {
        const { dinerId, lines } = event.payload;
        const known = row.diners.some((diner) => diner.dinerId === dinerId);
        return { ...row, diners: known ? row.diners.map((diner) => (diner.dinerId === dinerId ? { dinerId, lines } : diner)) : [...row.diners, { dinerId, lines }] };
      }
      case 'online draft locked': {
        const { lines, discounts, serviceCharge, totals, offers, shares, payBy } = event.payload;
        return { ...row, state: 'locked', locked: { at: event.eventTime, moneyRulesVersion: event.moneyRulesVersion, lines, discounts, serviceCharge, totals, offers, shares, payBy } };
      }
      case 'share payment started': {
        const { paymentId, payer, shares, amount } = event.payload;
        return { ...row, payments: [...row.payments, { paymentId, payer, shares, amount, state: 'started', railRef: null, tender: null }] };
      }
      case 'checkout opened':
        return paymentChanged(row, event.payload.paymentId, { state: 'opened', railRef: event.payload.railRef });
      case 'share payment held': {
        const { paymentId, railRef, rail, family, scheme, matchingKey } = event.payload;
        return paymentChanged(row, paymentId, { state: 'held', railRef, tender: { rail, family, scheme, matchingKey } });
      }
      case 'share payment declined':
        return paymentChanged(row, event.payload.paymentId, { state: 'declined' });
      case 'share payment captured':
        return paymentChanged(row, event.payload.paymentId, { state: 'captured' });
      case 'share payment released':
        return paymentChanged(row, event.payload.paymentId, { state: 'released' });
      case 'online draft ended':
        return { ...row, state: 'ended' };
      case 'online bill issued':
        return { ...row, state: 'paid' };
    }
  },
});

const SharePaymentRow = z.object({ paymentId: RecordId, draftId: RecordId, outletId: OutletId });

/** Which draft, at which outlet, each share payment is of: a payment rail's answer names only the payment. Nobody reads it but the payment commands. */
export const sharePayments = defineProjection({
  name: 'share-payments',
  intent: 'Which online draft each share payment is of, so an answer that names only the payment reaches its draft.',
  trading: 'all',
  consumes: [SharePaymentStarted],
  row: SharePaymentRow,
  keyOf: (event) => event.payload.paymentId,
  apply: (_row, event) => ({ paymentId: event.payload.paymentId, draftId: event.payload.draftId, outletId: event.outletId }),
});

const OpenOnlineDraft = z.object({
  draftId: RecordId,
  outletId: OutletId,
  host: RecordId,
  touchedAt: Instant,
  lockedAt: Instant.nullable(),
  payBy: Instant.nullable(),
  inFlight: z.array(RecordId).max(100),
});
export type OpenOnlineDraft = z.infer<typeof OpenOnlineDraft>;

export const OpenOnlineDraftsRow = z.object({ drafts: z.array(OpenOnlineDraft) });
export type OpenOnlineDraftsRow = z.infer<typeof OpenOnlineDraftsRow>;

const touched = (row: OpenOnlineDraftsRow, draftId: string, change: (draft: OpenOnlineDraft) => OpenOnlineDraft): OpenOnlineDraftsRow => ({ drafts: row.drafts.map((draft) => (draft.draftId === draftId ? change(draft) : draft)) });
const settled = (row: OpenOnlineDraftsRow, draftId: string, paymentId: string): OpenOnlineDraftsRow => touched(row, draftId, (draft) => ({ ...draft, inFlight: draft.inFlight.filter((id) => id !== paymentId) }));
const without = (row: OpenOnlineDraftsRow, draftId: string): OpenOnlineDraftsRow => ({ drafts: row.drafts.filter((draft) => draft.draftId !== draftId) });

/**
 * One row for the group: what `advance online drafts` reads each minute.
 * Every draft not yet paid or ended, when it was last touched, locked and
 * due to be paid, and the share payments still at the checkout.
 */
export const openOnlineDrafts = defineProjection({
  name: 'open-online-drafts',
  intent: "The group's online drafts not yet paid or ended, with when each was last touched, locked and due to be paid and its payments still at the checkout: what the minute's clock ends them by.",
  trading: 'all',
  consumes: [OnlineDraftStarted, DinerLinesSet, OnlineDraftLocked, SharePaymentStarted, SharePaymentHeld, SharePaymentDeclined, SharePaymentReleased, OnlineDraftEnded, OnlineBillIssued],
  row: OpenOnlineDraftsRow,
  keyOf: () => GROUP_ROW,
  apply: (current, event): OpenOnlineDraftsRow => {
    const row = current ?? { drafts: [] };
    switch (event.kind) {
      case 'online draft started': {
        const { draftId, hostDinerId } = event.payload;
        return { drafts: [...row.drafts, { draftId, outletId: event.outletId, host: hostDinerId, touchedAt: event.eventTime, lockedAt: null, payBy: null, inFlight: [] }] };
      }
      case 'diner lines set':
        return touched(row, event.payload.draftId, (draft) => ({ ...draft, touchedAt: event.eventTime }));
      case 'online draft locked':
        return touched(row, event.payload.draftId, (draft) => ({ ...draft, touchedAt: event.eventTime, lockedAt: event.eventTime, payBy: event.payload.payBy }));
      case 'share payment started':
        return touched(row, event.payload.draftId, (draft) => ({ ...draft, touchedAt: event.eventTime, inFlight: [...draft.inFlight, event.payload.paymentId] }));
      case 'share payment held':
      case 'share payment declined':
      case 'share payment released':
        return settled(row, event.payload.draftId, event.payload.paymentId);
      case 'online draft ended':
      case 'online bill issued':
        return without(row, event.payload.draftId);
    }
  },
});

export const OnlineReceiptCounterRow = z.object({
  outletId: OutletId,
  businessDate: CalendarDate,
  last: z.number().int().min(0).max(999_999),
  open: z.array(RecordId).max(9_999),
});
export type OnlineReceiptCounterRow = z.infer<typeof OnlineReceiptCounterRow>;

/**
 * One row per outlet: how its next online bill takes its numbers. The last
 * online receipt and W call number of its business day, and that day's paid
 * orders not yet collected (the kitchen's queue a due time is quoted
 * against). Read by `record payment answer`.
 */
export const onlineReceiptCounters = defineProjection({
  name: 'online-receipt-counters',
  intent: "Each outlet's last online receipt and call number of the business day, and that day's paid online orders not yet collected: what the next online bill is numbered and its due time quoted from.",
  trading: 'all',
  consumes: [OnlineBillIssued, OrderCollected],
  row: OnlineReceiptCounterRow,
  keyOf: (event) => (event.kind === 'order collected' && event.payload.draftId === null ? null : event.outletId),
  apply: (row, event): OnlineReceiptCounterRow => {
    switch (event.kind) {
      case 'online bill issued': {
        const { draftId, receipt } = event.payload;
        const open = row?.businessDate === receipt.businessDate ? row.open : [];
        return { outletId: event.outletId, businessDate: receipt.businessDate, last: receipt.counter, open: [...open, draftId] };
      }
      case 'order collected': {
        if (row === undefined) throw new Error(`order collected: no online receipt counter at outlet ${event.outletId}`);
        const { draftId } = event.payload;
        return { ...row, open: row.open.filter((id) => id !== draftId) };
      }
    }
  },
});

export const projections = [dinerView, onlineOrders, orderingSiteSettings, paymentRailRefs, pickupSlots, onlineDraftPayments, sharePayments, openOnlineDrafts, onlineReceiptCounters] as const;
