import { z } from 'zod';
import { Instant, MintedKeys, TimeOfDay, NAMED_OWNER_ONLY, OPERATIONS_GATE, OUTLET_ID_GATE, OutletId, RecordId, defineCommand, personal } from '@makan/contracts';
import { MatchingKey, RailBrand, schemeInFamily, TenderFamily, TenderScheme } from '../../bill-and-receipt/domain/index.ts';
import { SenAmount } from '../../menu-catalogue/domain/index.ts';
import { BOWLS_MOST, ENTRY_KINDS, FAILED_REASONS, FULFILMENTS, RELEASE_IS } from './values.ts';

/**
 * The ordering site's commands: the personal order (design 3.2, 3.2a), its
 * share payment and the payment rail's answers, the outlet's settings. Group
 * orders' commands are #169's shape; delivery's (`set fulfilment`) #172's.
 *
 * Every menu reference is a listing id (an item in one section at one price,
 * design 3.10), and every choice an option of one of the listing's option
 * groups. Listings and option groups are menu-catalogue's (#162), so they are
 * record ids here until it declares their brands; the wire shape is the same.
 *
 * A diner is named by a diner key, a bearer code the cloud mints on `start
 * online draft` and swaps for the diner it names before the body is parsed
 * (kit/bearer-code.ts): no decider, event or log sees the key.
 */

export const Fulfilment = z.enum(FULFILMENTS);

/** As soon as the kitchen can, or a pickup slot starting at `slotStart` (U11). */
export const When = z.discriminatedUnion('kind', [z.object({ kind: z.literal('asap') }), z.object({ kind: z.literal('slot'), slotStart: Instant })]);
export type When = z.infer<typeof When>;

/** The name a diner orders under, shown on the draft and the kitchen's slip. Personal: kept in the `diner details` record, never in the log. */
export const DisplayName = personal(z.string().trim().min(1).max(40));

const DinerNamed = z.object({ draftId: RecordId, dinerId: RecordId });
type DinerNamed = z.infer<typeof DinerNamed>;

const Diner = DinerNamed.nullable().optional();

/** One option of an option group the listing names, and how many of it. A priced option becomes a child line; a free one a note on its parent. */
export const Choice = z.object({ option: RecordId, count: z.number().int().min(1).max(10) });

const Portion = z.object({ ingredient: RecordId, portions: z.number().int().min(1).max(20) });

const Bowl = z.object({
  bowlId: RecordId,
  base: RecordId,
  spice: RecordId.nullable(),
  fill: z.array(Portion).min(1).max(40),
  choices: z.array(Choice).max(20),
});
type Bowl = z.infer<typeof Bowl>;

const CountedLine = z.object({ lineId: RecordId, listing: RecordId, choices: z.array(Choice).max(10), count: z.number().int().min(1).max(20) });

/** One diner's lines as a whole list: each write replaces the last (design decision 16). In a personal order the drinks and snacks are the order's. */
export const DinerLines = z.object({ bowls: z.array(Bowl).max(BOWLS_MOST), drinks: z.array(CountedLine).max(20), snacks: z.array(CountedLine).max(20) });
export type DinerLines = z.infer<typeof DinerLines>;

/** The revision a write is made at: a write at a revision older than the draft's is refused `stale lines`, one at the same revision changes nothing. */
export const LinesRevision = z.number().int().min(1).max(1_000_000);

/** The payment rail's own name for one share payment's checkout (Curlec: the order id): what a webhook names. */
export const RailRef = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).brand<'RailRef'>();

const CheckoutUrl = z
  .union([z.url({ protocol: /^https$/ }).max(2_000), z.string().regex(/^\/[A-Za-z0-9._~-][A-Za-z0-9._~/-]{0,1998}$/)])
  .brand<'CheckoutUrl'>();

const CheckoutKey = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).brand<'CheckoutKey'>();

/** How the diner's page reaches the checkout: a page to send the payer to, or the payment rail's script opened in the page (the seam's CheckoutHandle). */
export const CheckoutHandle = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('hosted'), url: CheckoutUrl }),
  z.object({ kind: z.literal('script'), railOrderId: RailRef, key: CheckoutKey }),
]);

/** The tender family a diner picks on the page: any but cash, which no online rail takes. */
export const OnlineFamily = TenderFamily.exclude(['cash']);

/** How the diner reached the site, or null when the page could not tell: a campaign's link or QR names its campaign, a direct visit or the sign-up badge none. */
export const Entry = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.enum(ENTRY_KINDS).extract(['campaign link', 'qr']), campaignId: RecordId }),
    z.object({ kind: z.enum(ENTRY_KINDS).extract(['direct', 'sign-up badge']), campaignId: z.null() }),
  ])
  .nullable();

/** What the payment rail said about a share payment, as the cloud heard it (webhook or resolve). */
export const PaymentAnswer = z.discriminatedUnion('answer', [
  schemeInFamily(z.object({ answer: z.literal('held'), railRef: RailRef, rail: RailBrand, family: OnlineFamily, scheme: TenderScheme, releaseIs: z.enum(RELEASE_IS), matchingKey: MatchingKey })),
  z.object({ answer: z.literal('failed'), reason: z.enum(FAILED_REASONS) }),
  z.object({ answer: z.literal('captured'), railRef: RailRef, matchingKey: MatchingKey }),
  z.object({ answer: z.literal('released'), railRef: RailRef }),
]);
export type PaymentAnswer = z.infer<typeof PaymentAnswer>;

/** The pickup slots a diner can choose: from `from` to `until` in steps of `slotMinutes`, none starting sooner than `leadMinutes` from now, each taking at most `ordersPerSlot` paid orders (null: no limit). */
export const PickupSlots = z
  .object({
    from: TimeOfDay,
    until: TimeOfDay,
    slotMinutes: z.number().int().min(5).max(120),
    leadMinutes: z.number().int().min(0).max(240),
    ordersPerSlot: z.number().int().min(1).max(500).nullable(),
  })
  .refine((slots) => slots.from < slots.until, { message: 'from is before until' });
export type PickupSlots = z.infer<typeof PickupSlots>;

export const OrderingSiteSettings = z.object({
  open: z.boolean(),
  pickup: z.boolean(),
  delivery: z.boolean(),
  groupOrders: z.boolean(),
  payWindowMinutes: z.number().int().min(1).max(60),
  lateShareMinutes: z.number().int().min(1).max(60),
  cutOffMinutes: z.number().int().min(0).max(240).nullable(),
  pickupSlots: PickupSlots.nullable(),
  untouchedMinutes: z.number().int().min(30).max(720).optional(),
});
export type OrderingSiteSettings = z.infer<typeof OrderingSiteSettings>;

const Postcode = z.string().regex(/^[0-9A-Z]{3,10}$/).brand<'Postcode'>();

/** An outlet's ordering-site settings that are money, the owner's alone (vision 7). None is set until the owner sets it (Joel): no fee, no minimum, no area, no minimum share. */
export const OrderingSiteMoneySettings = z.object({
  deliveryFee: SenAmount.nullable(),
  deliveryMinimum: SenAmount.nullable(),
  deliveryArea: z.array(Postcode).max(500),
  minimumShare: SenAmount.nullable(),
});
export type OrderingSiteMoneySettings = z.infer<typeof OrderingSiteMoneySettings>;


export const StartOnlineDraft = defineCommand({
  kind: 'start online draft',
  intent: "Start a personal order at an outlet for pickup or delivery, as soon as possible or in a slot, under a display name: the answer holds the host's diner key, once.",
  actorKinds: ['customer', 'member'],
  schema: z.object({
    outletId: OutletId,
    fulfilment: Fulfilment,
    when: When,
    displayName: DisplayName,
    entry: Entry,
    hostKey: MintedKeys.optional(),
  }),
});

export const SetDinerLines = defineCommand({
  kind: 'set diner lines',
  intent: "Replace a diner's lines (bowls, drinks, snacks) with the list given, at a revision: an older revision is refused, the same one changes nothing.",
  actorKinds: ['customer', 'member'],
  schema: z.object({ diner: Diner, revision: LinesRevision, lines: DinerLines }),
});

export const EndOnlineDraft = defineCommand({
  kind: 'end online draft',
  intent: 'The host ends the draft unpaid.',
  actorKinds: ['customer', 'member'],
  schema: z.object({ diner: Diner }),
});

export const StartSharePayment = defineCommand({
  kind: 'start share payment',
  intent: "Pay a share: on a personal order this prices the draft once, fixes its one share and starts its payment, refused when the total moved from the one the diner saw.",
  actorKinds: ['customer', 'member'],
  schema: z.object({ diner: Diner, family: OnlineFamily, seenTotal: SenAmount }),
});

export const ReturnFromCheckout = defineCommand({
  kind: 'return from checkout',
  intent: "The diner's page came back from the checkout: ask the payment rail where the payment stands now, not only when its webhook arrives.",
  actorKinds: ['customer', 'member'],
  schema: z.object({ diner: Diner, paymentId: RecordId }),
});

export const TapSoldOutMenuItem = defineCommand({
  kind: 'tap sold-out menu item',
  intent: 'A diner tapped an item marked sold out on the cabinet: the demand the stock-out hid, recorded once per item per draft.',
  actorKinds: ['customer', 'member'],
  schema: z.object({ diner: Diner, itemId: RecordId }),
});


export const RecordCheckoutOpened = defineCommand({
  kind: 'record checkout opened',
  intent: "The payment rail opened a share payment's checkout: its reference and how the page reaches it.",
  actorKinds: ['system'],
  schema: z.object({ paymentId: RecordId, railRef: RailRef, checkout: CheckoutHandle }),
});

export const RecordPaymentAnswer = defineCommand({
  kind: 'record payment answer',
  intent: "What the payment rail said about a share payment (held, failed, captured or released), from its webhook or a resolve: a repeat changes nothing.",
  actorKinds: ['system'],
  schema: z.object({ paymentId: RecordId, answer: PaymentAnswer }),
});

export const AdvanceOnlineDrafts = defineCommand({
  kind: 'advance online drafts',
  intent: 'Every minute: end the drafts nobody touched for 3 hours, and the windows that ran out.',
  actorKinds: ['system'],
  schema: z.object({}),
});


export const SetOrderingSiteSettings = defineCommand({
  kind: 'set ordering site settings',
  intent: "Set an outlet's ordering-site settings as a whole: open, pickup, delivery, group orders, the pay and late-share windows, the cut-off and the pickup slots.",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, settings: OrderingSiteSettings }),
});

export const SetOrderingSiteMoneySettings = defineCommand({
  kind: 'set ordering site money settings',
  intent: "Set an outlet's ordering-site money settings as a whole, owner only: the delivery fee, minimum and area, and the minimum share.",
  actorKinds: ['staff'],
  staff: NAMED_OWNER_ONLY,
  schema: z.object({ outletId: OutletId, money: OrderingSiteMoneySettings }),
});

/** The delivery target, in minutes from payment to ready: 1 to 60, like the kitchen's dine in and takeaway targets. */
export const DeliveryTargetMinutes = z.number().int().min(1).max(60);

export const SetDeliveryTarget = defineCommand({
  kind: 'set delivery target',
  intent: "A manager sets an outlet's delivery target from the kitchen settings, beside the dine in and takeaway targets: a delivery order paid as soon as possible is due that many minutes after payment, the ready time its diners see and the deadline the KDS queues it by. Until one is set, delivery is due by the pickup lead time.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ outletId: OutletId, minutes: DeliveryTargetMinutes }),
});

export const MarkOnlineOrderCollected = defineCommand({
  kind: 'mark online order collected',
  intent: 'Staff handed a paid pickup order to its diner: the order is collected, recorded on the ordering site.',
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, draftId: RecordId }),
});

export const commands = [
  StartOnlineDraft,
  SetDinerLines,
  EndOnlineDraft,
  StartSharePayment,
  ReturnFromCheckout,
  TapSoldOutMenuItem,
  RecordCheckoutOpened,
  RecordPaymentAnswer,
  AdvanceOnlineDrafts,
  SetOrderingSiteSettings,
  SetOrderingSiteMoneySettings,
  SetDeliveryTarget,
  MarkOnlineOrderCollected,
] as const;
