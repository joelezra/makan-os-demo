import { z } from 'zod';
import { OPERATIONS_GATE, OUTLET_ID_GATE, OutletId, RecordId, defineCommand, type CommandOf } from '@makan/contracts';
import { ReceiptNumber, tenderCommands } from './tender-commands.ts';
import { receiptCommands } from './receipt-commands.ts';
import { RecordRefund, SetRefundReasons } from './refund.ts';
import { settlementCommands } from './settlement.ts';
import { OptionGroupId, OptionId } from '../../menu-catalogue/domain/index.ts';
import { BOWL_CHOICES_MOST, DRAFT_END_REASONS, STATION_IDLE_TIME_BOUNDS, MINIMUM_WEIGHTS, MOST_GRAMS, MOST_OF_ONE_ITEM } from './values.ts';

/** A weight in whole grams, as the scale gives it, never rounded or snapped (money register row 9.6). */
export const Grams = z.number().int().min(0).max(MOST_GRAMS);

/** The most of one add-on or drink a draft holds. */
export const LineCount = z.number().int().min(0).max(MOST_OF_ONE_ITEM);

/**
 * A reading from the station's scale (seams/scale port), passed in by the
 * station runtime as it reads it: never typed by anyone (mvp.md unattended
 * station rule 10, no manual weight).
 */
export const ScaleReading = z.object({
  netGrams: Grams,
  stable: z.boolean(),
  checksumOk: z.boolean(),
  /**
   * Whether the plate has read empty (0 g or less, or under range) since the
   * station last took a weight from it, or since the scale started (the scale
   * seam keeps it: seams/scale/port `emptiedSinceTaken`; false at start, as a
   * restored order's bowl may still be on the plate): `weigh bowl` refuses a
   * next bowl while the last one is still on the scale, so one bowl is never
   * added and charged twice.
   */
  emptiedSinceLastBowl: z.boolean(),
});

const station = { authority: 'station' } as const;

export const StartDraft = {
  ...defineCommand({
    kind: 'start draft',
    intent: 'Open a draft on this station: the diner tapped Start, as a guest or after a member scan.',
    actorKinds: ['device'],
    schema: z.object({}),
  }),
  ...station,
};

export const PickBase = {
  ...defineCommand({
    kind: 'pick base',
    intent: "Choose the soup of the bowl being added, which sets its tariff per 100 g; picking again replaces it, until that bowl is added.",
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, itemId: RecordId }),
  }),
  ...station,
};

export const PickSpice = {
  ...defineCommand({
    kind: 'pick spice',
    intent: "Choose the spice level of the bowl being added, a zero-price modifier on the base; picking again replaces it, until that bowl is added. Refused on a base that offers no spice level.",
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, itemId: RecordId }),
  }),
  ...station,
};

const OptionPick = z.object({ optionGroupId: OptionGroupId, optionId: OptionId, count: z.number().int().min(1).max(BOWL_CHOICES_MOST) });

export const PickOptions = {
  ...defineCommand({
    kind: 'pick options',
    intent:
      "Choose the options of the bowl being added, whole, from the option groups on its soup, each with how many: picking again replaces them until that bowl is added, and a new soup clears them. Refused before a soup is picked, and for an option its soup does not offer or past a group's most picks or most of one (choice not allowed). A group that applies only with an ingredient is offered on every bowl, since the station weighs the bowl and cannot see inside it.",
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, choices: z.array(OptionPick).max(BOWL_CHOICES_MOST) }),
  }),
  ...station,
};

export const SetItemCount = {
  ...defineCommand({
    kind: 'set item count',
    intent: 'How many of one add-on or drink the draft holds, 0 to take it off, priced by the money engine at its menu price.',
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, itemId: RecordId, count: LineCount }),
  }),
  ...station,
};

export const WeighBowl = {
  ...defineCommand({
    kind: 'weigh bowl',
    intent: "Add the bowl on the scale to the order, at the weight the scale gives now and with the soup, spice and options picked for it: refused when the order holds the most bowls, with no bowl, the last bowl still on the scale (the plate has not read 0 g since it was added), an unsteady reading, a failed reading (bad checksum), a bowl under the outlet's minimum (with the grams still missing), no base, no spice on a base that offers one, or fewer options than a group of its soup needs (choice not allowed; a group that applies only with an ingredient never needs one), in that order. The next bowl starts with no soup picked.",
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, reading: ScaleReading }),
  }),
  ...station,
  /** The station fills `reading` from its scale as it decides: no one types a weight (mvp.md rule 10). */
  fromDevice: { reading: 'scale' },
};

export const RemoveBowl = {
  ...defineCommand({
    kind: 'remove bowl',
    intent: 'Take one bowl off the order before paying; to change a bowl the diner removes it and weighs it again.',
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, bowlId: RecordId }),
  }),
  ...station,
};

export const ReviewOrder = {
  ...defineCommand({
    kind: 'review order',
    intent: 'Open the bill on the order as it stands (Review): nothing is weighed, every bowl was weighed as it was added. The order then holds until the diner goes back; refused on an order with no bowl, unless the outlet allows orders without a bowl, and then on an order with nothing on it.',
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId }),
  }),
  ...station,
};

export const LiftWeightLock = {
  ...defineCommand({
    kind: 'lift weight lock',
    intent: 'Let the diner change the order again (Change, Add another bowl or Remove on the bill): the order opens with its bowls as they were weighed.',
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId }),
  }),
  ...station,
};

export const EndDraft = {
  ...defineCommand({
    kind: 'end draft',
    intent: 'End a draft with no bill: the diner pressed Start over, or the draft sat idle past the timeout.',
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, reason: z.enum(DRAFT_END_REASONS) }),
  }),
  ...station,
  /** A draft still ends on a closed day: the close ends the open ones (business-day-close.md B6). */
  whenClosed: 'runs',
};

export const SetMinimumWeight = defineCommand({
  kind: 'set minimum weight',
  intent: "Set an outlet's lightest bowl in grams: under it the kiosk asks for more, and never charges a minimum.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ outletId: OutletId, grams: Grams.min(MINIMUM_WEIGHTS.least).max(MINIMUM_WEIGHTS.most) }),
});

export const SetOrdersWithoutABowl = defineCommand({
  kind: 'set orders without a bowl',
  intent: "Allow or stop orders of only drinks and add-ons at an outlet's kiosks: allowed, a diner reviews and pays an order with no bowl; not allowed, Review asks for a bowl first. An outlet that never set it does not allow them.",
  actorKinds: ['staff'],
  // The owner, or the outlet's own manager (staff-roles.md): another outlet's is refused outside your outlets.
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, allowed: z.boolean() }),
});

const IdleSeconds = (range: { readonly least: number; readonly most: number }) => z.number().int().min(range.least).max(range.most);

export const SetStationIdleTimes = defineCommand({
  kind: 'set station idle times',
  intent: 'Set how long an open order sits with no input at an outlet\'s kiosks before they ask "Would you like to continue?", and how long that question counts down before the order ends. An outlet that never set them takes 45 s and 20 s.',
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, askAfterSeconds: IdleSeconds(STATION_IDLE_TIME_BOUNDS.askAfterSeconds), countdownSeconds: IdleSeconds(STATION_IDLE_TIME_BOUNDS.countdownSeconds) }),
});

/**
 * A draft carries at most one discount: one member e-voucher or one cash
 * voucher card, never both (kiosk-vouchers.md section 4; cash-voucher-cards.md
 * R6, R7). The station applies one only after the cloud accepted CRM's `hold
 * voucher` or `hold card`, which the station runtime calls, and passes the
 * terms that hold fixed (kiosk-vouchers O4): the decider never asks CRM.
 */

/** An offer's name, or a free item's, as CRM holds it (crm OfferName and ItemName: up to 60 characters). */
export const OfferText = z.string().trim().min(1).max(60).brand<'OfferText'>();

/** The offer and the revision of it the hold fixed (crm OfferRef). */
export const HeldOffer = z.object({ offerId: RecordId, revision: z.number().int().min(1) });

/**
 * A benefit as CRM's OfferTerms carries it (crm commands.ts Benefit), kind for
 * kind, so the station keeps the terms the hold answered with unchanged and
 * the nightly voucher check compares like with like. Pricing maps it to the
 * money engine's DiscountInput (money-engine bill.values.ts): `amount off` to
 * a bill `amount`, `percent off` to a bill `percent` (rateBp = percent x 100,
 * cap = capSen), `free grams` to the bowl line's `free grams`, `free item` to
 * the `free item` of the draft line whose menu name is `item`.
 */
export const HeldBenefit = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('amount off'), sen: z.number().int().min(1) }),
  z.object({ kind: z.literal('percent off'), percent: z.number().int().min(1).max(100), capSen: z.number().int().min(1).nullable() }),
  z.object({ kind: z.literal('free item'), item: OfferText }),
  z.object({ kind: z.literal('free grams'), grams: z.number().int().min(1) }),
]);

/** The minimum spend and food-only terms the hold fixed: none is null; food only counts the food lines alone (kiosk-vouchers sections 2 and 3). */
const HeldMinimum = { minSpendSen: z.number().int().min(1).nullable(), minSpendGrams: z.number().int().min(1).nullable(), foodOnly: z.boolean() };

/** The orders a voucher or card works for, as CRM's offer or print run names them (a copy of CRM's ORDER_TYPES: no cross-feature import). */
export const HELD_ORDER_TYPES = ['dine in', 'takeaway'] as const;

/**
 * The order types the hold fixed, so the kiosk can tell when the diner switches dine in to takeaway (Joel's voucher UX, 2026-11-18, case 12).
 * Optional: left out reads as both, so events stored before it stay valid.
 */
const HeldOrderTypes = { orderTypes: z.array(z.enum(HELD_ORDER_TYPES)).min(1).max(HELD_ORDER_TYPES.length).optional() };

/** A card's serial as printed on it (KM-CV-0042): not secret (cash-voucher-cards section 1), and never its code. */
export const SerialText = z.string().trim().min(1).max(32).brand<'SerialText'>();

/** A member's e-voucher as CRM's `hold voucher` fixed it. */
export const HeldVoucher = z.object({ voucherId: RecordId, offer: HeldOffer, name: OfferText, benefit: HeldBenefit, ...HeldMinimum, ...HeldOrderTypes });

/** A held voucher as the kiosk passes it to `apply voucher`: the terms the hold answered with, before parsing. */
export type HeldVoucherTerms = z.input<typeof HeldVoucher>;

/**
 * A cash voucher card as CRM's `hold card` answered it: named by print run and
 * serial, never by its code (cash-voucher-cards X4). `serialText` is the
 * serial as printed (KM-CV-0042), for the bill and the receipt; `faceSen` is
 * the fixed amount off (R1). A card takes its offer's other terms too (R5).
 */
export const HeldCard = z.object({ printRunId: RecordId, serial: z.number().int().min(0), serialText: SerialText, offer: HeldOffer, faceSen: z.number().int().min(1), ...HeldMinimum, ...HeldOrderTypes });

/**
 * Why a voucher or card left the draft. A voucher whose minimum the order has
 * not reached is no removal: it stays, and prices as no discount
 * (kiosk-vouchers section 3).
 * - `diner removed`: "Remove", "Continue without a voucher", or the other kind picked (R7).
 * - `no link at checkout`: Joel 2026-11-18, while the kiosk is offline no voucher and no card discount applies; the diner pays full price.
 * - `hold refused`: the cloud refused the hold the kiosk sent again at checkout.
 * - `order type changed`: the diner switched dine in or takeaway to an order type the voucher or card does not work for, and chose to remove it.
 */
export const DISCOUNT_REMOVAL_REASONS = ['diner removed', 'no link at checkout', 'hold refused', 'order type changed'] as const;
export type DiscountRemovalReason = (typeof DISCOUNT_REMOVAL_REASONS)[number];

export const ApplyVoucher = {
  ...defineCommand({
    kind: 'apply voucher',
    intent: "Put a member's e-voucher on the draft with the terms CRM's hold fixed; applying another replaces it (the cloud swapped the holds). Refused while a voucher card is on the draft.",
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, voucher: HeldVoucher }),
  }),
  ...station,
};

export const RemoveVoucher = {
  ...defineCommand({
    kind: 'remove voucher',
    intent: 'Take the e-voucher off the draft: the diner removed it, the kiosk lost its link at checkout, the hold sent again was refused, or the diner switched to an order type it does not work for.',
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, reason: z.enum(DISCOUNT_REMOVAL_REASONS) }),
  }),
  ...station,
};

export const ApplyCard = {
  ...defineCommand({
    kind: 'apply card',
    intent: "Put a cash voucher card on the draft by print run and serial, never its code, with the terms CRM's hold fixed. Refused for a second card or while an e-voucher is on the draft; the same card again is a resend.",
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, card: HeldCard }),
  }),
  ...station,
};

export const RemoveCard = {
  ...defineCommand({
    kind: 'remove card',
    intent: 'Take the cash voucher card off the draft: the diner removed it, the kiosk lost its link at checkout, the hold sent again was refused, or the diner switched to an order type it does not work for.',
    actorKinds: ['device'],
    schema: z.object({ draftId: RecordId, reason: z.enum(DISCOUNT_REMOVAL_REASONS) }),
  }),
  ...station,
};

/** A discount and where it came from: a member's voucher, or a cash voucher card by its print run and serial, never its code. What a bill, and what the kiosk tells CRM, name it by. */
export const DiscountSource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('voucher'), voucherId: RecordId, offer: HeldOffer }),
  // The card as the draft held it: by print run and serial, never its code.
  z.object({ kind: z.literal('card'), printRunId: RecordId, serial: HeldCard.shape.serial, serialText: SerialText }),
]);

/** A refusal as CRM named it: lower-case words only, so nothing a person typed rides it. */
export const CrmRefusal = z.string().regex(/^[a-z][a-z ]{0,59}$/).brand<'CrmRefusal'>();

/** What CRM answered a redeem: taken, or refused with its reason. Never "no answer": the kiosk asks again until CRM answers, across restarts and days, as CRM's redeem takes a repeat as the first. */
export const RedeemAnswer = z.discriminatedUnion('outcome', [z.object({ outcome: z.literal('accepted') }), z.object({ outcome: z.literal('refused'), refusal: CrmRefusal })]);

/** What CRM answered a give-back: as a redeem, or no answer before the kiosk stopped asking, since the hold lapses by itself after the group's hold window. */
export const GiveBackAnswer = z.discriminatedUnion('outcome', [...RedeemAnswer.options, z.object({ outcome: z.literal('no answer') })]);

/** A held voucher or card by its id alone, as the kiosk gives it back: a voucher by its id, a card by its print run and serial, never its code. */
export const DiscountNamed = z.discriminatedUnion('kind', [z.object({ kind: z.literal('voucher'), voucherId: RecordId }), z.object({ kind: z.literal('card'), printRunId: RecordId, serial: HeldCard.shape.serial })]);

/**
 * What the kiosk told CRM about the discount its draft held, and what CRM
 * answered (kiosk-vouchers.md section 1 step 9, section 5): `given back` when
 * the draft ended unpaid or the discount came off it, so the voucher or card
 * is usable again at any kiosk; `redeemed` when the bill was issued, naming
 * the receipt and what the discount took off it.
 */
export const CrmTold = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('given back'), discount: DiscountNamed, answer: GiveBackAnswer }),
  z.object({ kind: z.literal('redeemed'), discount: DiscountSource, receiptNumber: ReceiptNumber, discountSen: z.number().int().min(0), answer: RedeemAnswer }),
]);
export type CrmTold = z.infer<typeof CrmTold>;

/**
 * What one `record voucher answer` is about, and so its command id: the draft,
 * what was told, and the voucher or card. Two sends about the same thing (an
 * effect run again after a restart) derive the same command id, so the second
 * is a replay and records nothing new.
 */
export function voucherAnswerKey(draftId: string, told: Pick<z.input<typeof CrmTold>, 'kind' | 'discount'>): string {
  const { discount } = told;
  const named = discount.kind === 'voucher' ? `voucher ${discount.voucherId}` : `card ${discount.printRunId} ${String(discount.serial)}`;
  return `${draftId} ${told.kind} ${named}`;
}

export const RecordVoucherAnswer = {
  ...defineCommand({
    kind: 'record voucher answer',
    intent: "Record what CRM answered when the kiosk gave back a held voucher or card, or redeemed it for the issued bill. Issued only by the station effect that tells CRM, under a command id derived from voucherAnswerKey, and never refused, so the answer always reaches the stream once.",
    actorKinds: ['system'],
    schema: z.object({ draftId: RecordId, told: CrmTold }),
  }),
  // A bill issued as the day closes is still redeemed, and a draft the close ended still gives its voucher back.
  authority: 'station',
  whenClosed: 'runs',
} as const;

export const commands = [StartDraft, PickBase, PickSpice, PickOptions, SetItemCount, WeighBowl, RemoveBowl, ReviewOrder, LiftWeightLock, EndDraft, SetMinimumWeight, SetOrdersWithoutABowl, SetStationIdleTimes, ApplyVoucher, RemoveVoucher, ApplyCard, RemoveCard, RecordVoucherAnswer, ...tenderCommands, ...receiptCommands, SetRefundReasons, RecordRefund, ...settlementCommands] as const;
export type BillCommand = CommandOf<(typeof commands)[number]>;
