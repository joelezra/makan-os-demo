import { z } from 'zod';
import { OUTLET_KIND, RecordId, defineEvent, type EventOf, type KindTraits } from '@makan/contracts';
import { ItemName, OptionGroupId, OptionId, OptionName, SenAmount } from '../../menu-catalogue/domain/index.ts';
import { DISCOUNT_REMOVAL_REASONS, HeldCard, HeldVoucher, Grams, LineCount } from './commands.ts';
import { RefundReasonsSet, RefundRecorded } from './refund.ts';
import { settlementEvents } from './settlement.ts';
import { tenderEvents } from './tender-events.ts';
import { receiptEvents } from './receipt-events.ts';
import { BOWL_CHOICES_MOST, DRAFT_END_REASONS } from './values.ts';

/**
 * A draft's kinds: raised by the station about its outlet, and carrying money,
 * so each holds the money-rules version it was priced under (ADR 0002 rule 10).
 * Not on the sale path: a draft is no sale until `bill issued` (a later slice).
 */
export const DRAFT_KIND = { scope: 'outlet', stationRaised: true, salePath: false, money: true } as const satisfies KindTraits;

/**
 * Each event that changes the bill states the subtotal it stands at (results,
 * not diffs), computed by the money engine's `subtotal`, so the bill reads
 * from the last event and never adds up by itself. `draft ended` changes no
 * bill, so it carries none.
 */
const Subtotal = { subtotal: SenAmount };

/**
 * What the draft's voucher or card takes off the draft as it stands, as the
 * money engine gives it (its BillDiscount), so the order page and the bill
 * sheet read it and never work it out:
 * - `reached`: the order meets the minimum spend the hold fixed (always true with none); unreached, it prices as no discount and the page says what is missing.
 * - `amount`: what comes off now, 0 while unreached; never more than the lines it applies to (the RM 0.00 floor, cash-voucher-cards R2).
 * - `unused`: the part of an amount off or a card's face value the floor leaves unused, which the diner is told before confirming (R2); 0 for a percent off, a free item or free grams.
 */
export const DiscountMoney = z.object({ reached: z.boolean(), amount: SenAmount, unused: SenAmount });

/**
 * What a bill-changing event states about the discount, results not diffs:
 * left out when the draft holds no voucher or card, so every event stored
 * before discounts reads as one with none. Its subtotal stays before the
 * discount.
 */
const Discounted = { ...Subtotal, discount: DiscountMoney.optional() };

/** Names from fnb-pos mvp.md (unattended station: draft started, weight locked; cashier: line added, line removed, line quantity changed). */

export const DraftStarted = defineEvent({
  kind: 'draft started',
  version: 1,
  intent: 'A diner opened a draft on this station.',
  payload: z.object({ draftId: RecordId, ...Subtotal }),
  traits: DRAFT_KIND,
});

/** An option group a base must have picks from before its bowl is added, and the fewest picks it takes. */
export const BaseNeed = z.object({ optionGroupId: OptionGroupId, least: z.number().int().min(1).max(BOWL_CHOICES_MOST) });

export const BasePicked = defineEvent({
  kind: 'base picked',
  version: 1,
  intent: "The bowl's base, with its tariff, its fixed amount, whether it offers a spice level and the option groups it must have picks from (each with its least) as the menu held them; the fixed amount is its own priced line under the bowl. A base picked before the spice setting says nothing of it, and offers one; a base with no group that needs picks, or picked before needs were held, says nothing of them.",
  payload: z.object({ draftId: RecordId, itemId: RecordId, name: ItemName, senPer100g: SenAmount, fixedAmount: SenAmount, offersSpice: z.boolean().optional(), needs: z.array(BaseNeed).optional(), ...Discounted }),
  traits: DRAFT_KIND,
});

export const SpicePicked = defineEvent({
  kind: 'spice picked',
  version: 1,
  intent: "The bowl's spice level, a zero-price modifier.",
  payload: z.object({ draftId: RecordId, itemId: RecordId, name: ItemName, ...Discounted }),
  traits: DRAFT_KIND,
});

export const BowlChoice = z.object({ optionGroupId: OptionGroupId, optionId: OptionId, name: OptionName, price: SenAmount, count: z.number().int().min(1).max(BOWL_CHOICES_MOST) });

export const OptionsPicked = defineEvent({
  kind: 'options picked',
  version: 1,
  intent: "The options of the bowl being added, whole, as the menu held them: each with its group, name, extra for one and how many. They join the bowl when it is weighed; a new soup clears them.",
  payload: z.object({ draftId: RecordId, choices: z.array(BowlChoice).max(BOWL_CHOICES_MOST), ...Discounted }),
  traits: DRAFT_KIND,
});

const Line = { draftId: RecordId, itemId: RecordId, name: ItemName, count: LineCount, unitPrice: SenAmount, menuAmount: SenAmount, ...Discounted };

export const LineAdded = defineEvent({
  kind: 'line added',
  version: 1,
  intent: 'An add-on or a drink joined the draft, with its count and the amount the money engine gave the line.',
  payload: z.object(Line),
  traits: DRAFT_KIND,
});

export const LineQuantityChanged = defineEvent({
  kind: 'line quantity changed',
  version: 1,
  intent: "A line's count and amount now.",
  payload: z.object(Line),
  traits: DRAFT_KIND,
});

export const LineRemoved = defineEvent({
  kind: 'line removed',
  version: 1,
  intent: 'An add-on or a drink left the draft.',
  payload: z.object({ draftId: RecordId, itemId: RecordId, ...Discounted }),
  traits: DRAFT_KIND,
});

/** A bowl's soup as the menu held it when the bowl was added, and its spice level. */
export const BowlBase = z.object({ itemId: RecordId, name: ItemName, senPer100g: SenAmount, fixedAmount: SenAmount });
export const BowlSpice = z.object({ itemId: RecordId, name: ItemName });

const BowlAddedV1 = z.object({ draftId: RecordId, bowlId: RecordId, base: BowlBase, spice: BowlSpice.nullable(), netGrams: Grams, minimumGrams: Grams, menuAmount: SenAmount, ...Discounted });

export const BowlAdded = defineEvent({
  kind: 'bowl added',
  version: 2,
  intent: "A bowl joined the order: its soup with the tariff and fixed amount the menu held, its spice level where the soup offers one, the net grams taken from a steady reading at or over the outlet's minimum (and the minimum in force), and the bowl as the money engine priced it by weight (never a minimum charge). The soup's fixed amount is its own line under the bowl, in the subtotal, and so is each paid option picked for it (its extra times how many); a free option has no money line. A bowl added before options were picked holds none.",
  payload: z.object({ draftId: RecordId, bowlId: RecordId, base: BowlBase, spice: BowlSpice.nullable(), choices: z.array(BowlChoice).max(BOWL_CHOICES_MOST), netGrams: Grams, minimumGrams: Grams, menuAmount: SenAmount, ...Discounted }),
  upcast: { 1: (older) => ({ ...BowlAddedV1.parse(older), choices: [] }) },
  traits: DRAFT_KIND,
});

export const BowlRemoved = defineEvent({
  kind: 'bowl removed',
  version: 1,
  intent: 'A bowl left the order before paying.',
  payload: z.object({ draftId: RecordId, bowlId: RecordId, ...Discounted }),
  traits: DRAFT_KIND,
});

export const OrderReviewed = defineEvent({
  kind: 'order reviewed',
  version: 1,
  intent: 'The diner opened the bill: the order holds as it stands until they go back.',
  payload: z.object({ draftId: RecordId, ...Discounted }),
  traits: DRAFT_KIND,
});

export const WeightLocked = defineEvent({
  kind: 'weight locked',
  version: 1,
  intent: "Before several bowls on one order: the one bowl's net grams taken from a steady reading at or over the outlet's minimum weight, the minimum in force, and the bowl line as the money engine priced it by weight (the bowl is never charged a minimum). No command raises it now (`bowl added`, `order reviewed`); an order weighed before still reads.",
  payload: z.object({
    draftId: RecordId,
    netGrams: Grams,
    minimumGrams: Grams,
    senPer100g: SenAmount,
    menuAmount: SenAmount,
    ...Discounted,
  }),
  traits: DRAFT_KIND,
});

export const WeightLockLifted = defineEvent({
  kind: 'weight lock lifted',
  version: 1,
  intent: 'The diner went back to change the order: it opens again with its bowls as they were weighed (an order from before several bowls loses its one bowl, weighed again at the next Review).',
  payload: z.object({ draftId: RecordId, ...Discounted }),
  traits: DRAFT_KIND,
});

export const DraftEnded = defineEvent({
  kind: 'draft ended',
  version: 1,
  intent: 'A draft ended with no bill: Start over, idle past the timeout, the business day closed mid-order, or its payment never completed.',
  payload: z.object({ draftId: RecordId, reason: z.enum(DRAFT_END_REASONS) }),
  traits: DRAFT_KIND,
});

export const MinimumWeightSet = defineEvent({
  kind: 'minimum weight set',
  version: 1,
  intent: "An outlet's lightest bowl from now on, and the one it replaced; the outlet is the event's own (outlet-scoped).",
  payload: z.object({ grams: Grams, was: Grams }),
  traits: OUTLET_KIND,
});

const TariffUnit = Grams.refine((grams) => grams === 50 || grams === 100, 'a tariff unit is 50 or 100 g');

/**
 * Read only: the grams an outlet's kiosk stated the bowl's price per, 50 or
 * 100, before every weighed price a customer sees was stated per 50 g
 * (STATED_PER_GRAMS, values.ts). A store may still hold it, so it stays
 * declared and readable; no command emits it and no projection folds it.
 */
export const TariffUnitSet = defineEvent({
  kind: 'tariff unit set',
  version: 1,
  intent: "The grams an outlet's kiosk states the bowl's price per from now on, and the unit it replaced; the outlet is the event's own (outlet-scoped). Display only: no amount changes.",
  payload: z.object({ grams: TariffUnit, was: TariffUnit }),
  traits: OUTLET_KIND,
});

export const OrdersWithoutABowlSet = defineEvent({
  kind: 'orders without a bowl set',
  version: 1,
  intent: "Whether an outlet's kiosks take an order with no bowl from now on, and what it replaced; the outlet is the event's own (outlet-scoped).",
  payload: z.object({ allowed: z.boolean(), was: z.boolean() }),
  traits: OUTLET_KIND,
});

const StationIdleTimes = z.object({ askAfterSeconds: z.number().int().positive(), countdownSeconds: z.number().int().positive() });

export const StationIdleTimesSet = defineEvent({
  kind: 'station idle times set',
  version: 1,
  intent: "How long an open order sits with no input at an outlet's kiosks before they ask to continue, and how long that question counts down, from now on, and the times they replaced; the outlet is the event's own (outlet-scoped).",
  payload: StationIdleTimes.extend({ was: StationIdleTimes }),
  traits: OUTLET_KIND,
});

/** Applied and removed events carry the bill's subtotal before the discount, as every bill-changing event does, and an applied one the discount it stands at. */
const Applied = { ...Subtotal, discount: DiscountMoney };

export const VoucherApplied = defineEvent({
  kind: 'voucher applied',
  version: 1,
  intent: "A member's e-voucher is on the draft with the terms CRM's hold fixed, replacing any voucher before it, and what it takes off the draft now.",
  payload: z.object({ draftId: RecordId, voucher: HeldVoucher, ...Applied }),
  traits: DRAFT_KIND,
});

export const VoucherRemoved = defineEvent({
  kind: 'voucher removed',
  version: 1,
  intent: 'The e-voucher left the draft, and why; the draft has no discount now.',
  payload: z.object({ draftId: RecordId, voucherId: RecordId, reason: z.enum(DISCOUNT_REMOVAL_REASONS), ...Subtotal }),
  traits: DRAFT_KIND,
});

export const CardApplied = defineEvent({
  kind: 'card applied',
  version: 1,
  intent: "A cash voucher card is on the draft, by print run and serial with the terms CRM's hold fixed, and what it takes off the draft now.",
  payload: z.object({ draftId: RecordId, card: HeldCard, ...Applied }),
  traits: DRAFT_KIND,
});

export const CardRemoved = defineEvent({
  kind: 'card removed',
  version: 1,
  intent: 'The cash voucher card left the draft, and why; the draft has no discount now.',
  payload: z.object({ draftId: RecordId, printRunId: RecordId, serial: HeldCard.shape.serial, reason: z.enum(DISCOUNT_REMOVAL_REASONS), ...Subtotal }),
  traits: DRAFT_KIND,
});

export const events = [DraftStarted, BasePicked, SpicePicked, OptionsPicked, LineAdded, LineQuantityChanged, LineRemoved, BowlAdded, BowlRemoved, OrderReviewed, WeightLocked, WeightLockLifted, DraftEnded, MinimumWeightSet, TariffUnitSet, OrdersWithoutABowlSet, StationIdleTimesSet, VoucherApplied, VoucherRemoved, CardApplied, CardRemoved, ...tenderEvents, ...receiptEvents, RefundReasonsSet, RefundRecorded, ...settlementEvents] as const;
export type BillEvent = EventOf<(typeof events)[number]>;
