import { z } from 'zod';
import { BearerCodeKey, Instant, OUTLET_KIND, RecordId, defineEvent, type KindTraits } from '@makan/contracts';
import { CallNumber, FillPortion, MatchingKey, RailBrand, SaleDiscount, SaleLine, SaleServiceCharge, SaleTender, SaleTotals, schemeInFamily, SeriesReceipt, TenderScheme } from '../../bill-and-receipt/domain/index.ts';
import { OfferDecision } from '../../crm/domain/index.ts';
import { SenAmount } from '../../menu-catalogue/domain/index.ts';
import {
  CheckoutHandle,
  Choice,
  DinerLines,
  Entry,
  Fulfilment,
  LinesRevision,
  OnlineFamily,
  OrderingSiteMoneySettings,
  OrderingSiteSettings,
  DeliveryTargetMinutes,
  RailRef,
  When,
} from './commands.ts';
import { COLLECTED_SOURCES, DRAFT_ENDINGS, FAILED_REASONS, READY_BASES, RELEASE_IS } from './values.ts';


const ONLINE_MONEY_KIND = { scope: 'outlet', stationRaised: false, salePath: false, money: true } as const satisfies KindTraits;

const ONLINE_SALE_KIND = { scope: 'outlet', stationRaised: false, salePath: true, money: true } as const satisfies KindTraits;

/**
 * A line of an online bill: the sale's line (bill-and-receipt sale.ts; a
 * bowl's fill is in its `portions` quantity), with the diner it is theirs
 * and its free choices (a priced choice is a child line of its own).
 */
export const OnlineLine = SaleLine.extend({
  dinerId: RecordId,
  freeChoices: z.array(Choice).max(20),
});
export type OnlineLine = z.infer<typeof OnlineLine>;

const Priced = {
  lines: z.array(OnlineLine).max(200),
  discounts: z.array(SaleDiscount).max(4),
  serviceCharge: SaleServiceCharge,
  totals: SaleTotals,
  offers: OfferDecision,
};

/** One diner's share as fixed at lock: their lines with their part of the discounts, tax and charges, their part of the fee, and on the host's the bill rounding and the fee's leftover sen. */
export const Share = z.object({
  dinerId: RecordId,
  amount: SenAmount,
  parts: z.object({ lines: SenAmount, fee: SenAmount, rounding: z.number().int().min(-2).max(2) }),
});

/**
 * When the order is due and what that time was read from. `kitchen load`
 * (asap): the minutes quoted at payment and the kitchen's queue depth then
 * (its open orders), the inputs a later fit of the quote reads. `slot start`:
 * the slot's start, nothing quoted.
 */
export const Due = z.discriminatedUnion('basis', [
  z.object({ basis: z.literal(READY_BASES[0]), at: Instant, quotedMinutes: z.number().int().min(0).max(600), queueDepth: z.number().int().min(0).max(9_999) }),
  z.object({ basis: z.literal(READY_BASES[1]), at: Instant }),
]);

const OfPayment = { paymentId: RecordId, draftId: RecordId, payer: RecordId };

const KeyIndexed = z.object({ keyId: z.number().int().min(1).max(32767), codeKey: BearerCodeKey });

export const OnlineDraftStarted = defineEvent({
  kind: 'online draft started',
  version: 1,
  intent: 'A personal order started at an outlet: its host diner, the host\'s diner key (as its keyed hash), pickup or delivery, when, and how the diner reached the site (attribution).',
  payload: z.object({ draftId: RecordId, hostDinerId: RecordId, hostKey: KeyIndexed, memberId: RecordId.nullable(), fulfilment: Fulfilment, when: When, entry: Entry }),
  traits: OUTLET_KIND,
});

export const DinerLinesSet = defineEvent({
  kind: 'diner lines set',
  version: 1,
  intent: "A diner's lines as they now stand, at a revision: the whole list, so a reader never replays to learn it, and what they would pay for them now with the automatic offers (null while a line still wants a choice, absent on a save from before the quote).",
  payload: z.object({ draftId: RecordId, dinerId: RecordId, revision: LinesRevision, lines: DinerLines, quote: z.object({ totals: SaleTotals, discounts: z.array(SaleDiscount).max(4) }).nullable().optional() }),
  traits: OUTLET_KIND,
});

export const OnlineDraftLocked = defineEvent({
  kind: 'online draft locked',
  version: 1,
  intent: 'The draft was priced once and its shares fixed: every line, discount and total, the offer decision, each share, and the pay deadline (null on a personal order).',
  payload: z.object({ draftId: RecordId, host: RecordId, ...Priced, shares: z.array(Share).min(1).max(30), payBy: Instant.nullable() }),
  traits: ONLINE_MONEY_KIND,
});

export const SharePaymentStarted = defineEvent({
  kind: 'share payment started',
  version: 1,
  intent: 'A payer started paying: their own share and every share they cover, the amount, and the tender family they chose on the page.',
  payload: z.object({ draftId: RecordId, paymentId: RecordId, payer: RecordId, shares: z.array(RecordId).min(1).max(30), amount: SenAmount, family: OnlineFamily }),
  traits: ONLINE_MONEY_KIND,
});

export const CheckoutOpened = defineEvent({
  kind: 'checkout opened',
  version: 1,
  intent: "The payment rail opened the share payment's checkout: its reference, and how the payer's page reaches it.",
  payload: z.object({ ...OfPayment, railRef: RailRef, checkout: CheckoutHandle }),
  traits: OUTLET_KIND,
});

export const ReturnedFromCheckout = defineEvent({
  kind: 'returned from checkout',
  version: 1,
  intent: "The payer's page came back from the checkout: the cloud asks the payment rail at once.",
  payload: z.object(OfPayment),
  traits: OUTLET_KIND,
});

export const SharePaymentHeld = defineEvent({
  kind: 'share payment held',
  version: 1,
  intent: 'The payment rail holds the share payment (authorised, not taken): the rail, the tender the payer used, what a release would mean for them, and the money\'s id.',
  payload: schemeInFamily(z.object({ ...OfPayment, railRef: RailRef, rail: RailBrand, family: OnlineFamily, scheme: TenderScheme, releaseIs: z.enum(RELEASE_IS), matchingKey: MatchingKey })),
  traits: OUTLET_KIND,
});

export const SharePaymentDeclined = defineEvent({
  kind: 'share payment declined',
  version: 1,
  intent: 'The share payment failed (declined, cancelled or expired at the checkout, or never opened with the rail down): the shares it paid are owed again.',
  payload: z.object({ ...OfPayment, reason: z.enum(FAILED_REASONS) }),
  traits: OUTLET_KIND,
});

export const SharePaymentCaptured = defineEvent({
  kind: 'share payment captured',
  version: 1,
  intent: 'The payment rail took the held money.',
  payload: z.object({ ...OfPayment, matchingKey: MatchingKey }),
  traits: OUTLET_KIND,
});

export const SharePaymentReleased = defineEvent({
  kind: 'share payment released',
  version: 1,
  intent: 'The payment rail gave a held payment back: no attempt on it can move money now.',
  payload: z.object(OfPayment),
  traits: OUTLET_KIND,
});

export const OnlineDraftEnded = defineEvent({
  kind: 'online draft ended',
  version: 1,
  intent: 'The draft ended unpaid: idle for the outlet\'s idle time (3 hours unless it set one), unpaid when its windows ran out, or by its host. Every held payment of it is released.',
  payload: z.object({ draftId: RecordId, host: RecordId, reason: z.enum(DRAFT_ENDINGS) }),
  traits: OUTLET_KIND,
});

export const OnlineBillIssued = defineEvent({
  kind: 'online bill issued',
  version: 1,
  intent: "Every share of the draft is held: the online bill, one per order, with its receipt number of the outlet's online series, its W call number, when it was placed and is due, every line as priced at lock, the offer decision and one tender per share payment.",
  payload: z.object({
    billId: RecordId,
    draftId: RecordId,
    host: RecordId,
    receipt: SeriesReceipt,
    callNumber: CallNumber,
    placedAt: Instant,
    fulfilment: Fulfilment,
    when: When,
    due: Due.nullable(),
    ...Priced,
    tenders: z
      .array(z.object({ payer: RecordId, memberId: RecordId.nullable(), tender: SaleTender }))
      .min(1)
      .max(60),
  }),
  traits: ONLINE_SALE_KIND,
});

const KitchenPick = z.object({ itemId: RecordId, listingId: RecordId });

export const OnlineOrderSentToKitchen = defineEvent({
  kind: 'online order sent to kitchen',
  version: 1,
  intent: "A paid online order goes to its outlet's kitchen: its W call number, pickup or delivery, when it is due, each bowl as its own unit (base, spice, fill, choices, grams, and its diner's place on the slip), and the drinks and snacks.",
  payload: z.object({
    orderId: RecordId,
    draftId: RecordId,
    callNumber: CallNumber,
    fulfilment: Fulfilment,
    due: Due.nullable(),
    bowls: z
      .array(
        z.object({
          bowlId: RecordId,
          dinerIndex: z.number().int().min(0).max(29),
          base: KitchenPick,
          spice: KitchenPick.nullable(),
          fill: z.array(FillPortion.omit({ amount: true })).min(1).max(40),
          choices: z.array(Choice).max(20),
          grams: z.number().int().min(1).max(10_000),
        }),
      )
      .max(300),
    drinks: z.array(KitchenPick.extend({ lineId: RecordId, choices: z.array(Choice).max(10), count: z.number().int().min(1).max(20) })).max(600),
    snacks: z.array(KitchenPick.extend({ lineId: RecordId, choices: z.array(Choice).max(10), count: z.number().int().min(1).max(20) })).max(600),
  }),
  traits: OUTLET_KIND,
});

export const OrderCollected = defineEvent({
  kind: 'order collected',
  version: 1,
  intent: 'A paid order was handed to its diner, once per order (CONTEXT.md "Order collected"): the order, its online draft and host where it has them (an online order\'s), and the surface it was recorded on.',
  payload: z.object({ orderId: RecordId, draftId: RecordId.nullable(), host: RecordId.nullable(), source: z.enum(COLLECTED_SOURCES) }),
  traits: OUTLET_KIND,
});

export const SoldOutMenuItemTapped = defineEvent({
  kind: 'sold-out menu item tapped',
  version: 1,
  intent: 'A diner tapped an item marked sold out: demand the stock-out hid, once per item per draft.',
  payload: z.object({ draftId: RecordId, dinerId: RecordId, itemId: RecordId }),
  traits: OUTLET_KIND,
});

export const OrderingSiteSettingsSet = defineEvent({
  kind: 'ordering site settings set',
  version: 1,
  intent: "An outlet's ordering-site settings as they now stand.",
  payload: z.object({ settings: OrderingSiteSettings }),
  traits: OUTLET_KIND,
});

export const DeliveryTargetSet = defineEvent({
  kind: 'delivery target set',
  version: 1,
  intent: "An outlet's delivery target from now on, in minutes from payment to ready, and the one it replaced (null when none was set).",
  payload: z.object({ minutes: DeliveryTargetMinutes, was: DeliveryTargetMinutes.nullable() }),
  traits: OUTLET_KIND,
});

export const OrderingSiteMoneySettingsSet = defineEvent({
  kind: 'ordering site money settings set',
  version: 1,
  intent: "An outlet's ordering-site money settings as they now stand.",
  payload: z.object({ money: OrderingSiteMoneySettings }),
  traits: OUTLET_KIND,
});

export const events = [
  OnlineDraftStarted,
  DinerLinesSet,
  OnlineDraftLocked,
  SharePaymentStarted,
  CheckoutOpened,
  ReturnedFromCheckout,
  SharePaymentHeld,
  SharePaymentDeclined,
  SharePaymentCaptured,
  SharePaymentReleased,
  OnlineDraftEnded,
  OnlineBillIssued,
  OnlineOrderSentToKitchen,
  OrderCollected,
  SoldOutMenuItemTapped,
  OrderingSiteSettingsSet,
  OrderingSiteMoneySettingsSet,
  DeliveryTargetSet,
] as const;
