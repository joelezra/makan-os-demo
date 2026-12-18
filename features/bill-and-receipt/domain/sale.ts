import { z } from 'zod';
import { RecordId } from '@makan/contracts';
import { OfferDecision } from '../../crm/domain/index.ts';
import { ItemName, SenAmount } from '../../menu-catalogue/domain/index.ts';
import { MENU_SECTIONS } from '../../menu-catalogue/domain/values.ts';
import { DiscountSource, Grams, LineCount } from './commands.ts';
import { CalendarDate, ReceiptNumber } from './tender-commands.ts';


const TaxClass = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/).brand<'TaxClass'>();
type TaxClass = z.infer<typeof TaxClass>;

/** One ingredient of a bowl filled by portions, as sold: the item, the listing it was picked under, its portions, their grams and their amount. */
export const FillPortion = z.object({ itemId: RecordId, listingId: RecordId, portions: z.number().int().min(1).max(20), grams: z.number().int().min(1).max(5_000), amount: SenAmount });
export type FillPortion = z.infer<typeof FillPortion>;

const SaleQuantity = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('weighed'), netGrams: Grams, senPer100g: SenAmount }),
  z.object({ kind: z.literal('count'), count: LineCount, unitPrice: SenAmount }),
  z.object({ kind: z.literal('portions'), grams: Grams, fixedAmount: SenAmount, fill: z.array(FillPortion).min(1).max(40) }),
]);
type SaleQuantity = z.infer<typeof SaleQuantity>;

const DiscountShare = z.object({ discountId: RecordId, amount: SenAmount });

/**
 * A line as sold, every figure as the money engine priced it, frozen at the
 * sale (ADR 0005 A.4): a refund replays it, never re-prices it. A priced
 * choice or an add-on sits under its parent line (`parentLineId`).
 */
export const SaleLine = z.object({
  lineId: RecordId,
  parentLineId: RecordId.nullable(),
  itemId: RecordId,
  listingId: RecordId.nullable(),
  name: ItemName,
  section: z.enum(MENU_SECTIONS).nullable(),
  taxClass: TaxClass.nullable(),
  quantity: SaleQuantity,
  menuAmount: SenAmount,
  discountShares: z.array(DiscountShare).max(8),
  discountedValue: SenAmount,
  serviceChargeShare: SenAmount,
  taxRateBp: z.number().int().min(0).max(10_000),
  tax: SenAmount,
});
export type SaleLine = z.infer<typeof SaleLine>;

/**
 * The bill's totals: collected = totalSales + fee + rounding. `fee` is the
 * delivery fee the diner paid (zero on pickup and at a station), outside the
 * sales, so AutoCount, the landlord feed and reporting each read it apart.
 * The service charge is zero today, carried so a later rate needs no new
 * version.
 */
export const SaleTotals = z.object({
  menuAmount: SenAmount,
  discounts: SenAmount,
  netSales: SenAmount,
  serviceCharge: SenAmount,
  tax: SenAmount,
  totalSales: SenAmount,
  fee: SenAmount,
  rounding: z.number().int().min(-2).max(2),
  collected: SenAmount,
});
export type SaleTotals = z.infer<typeof SaleTotals>;

/** The service charge as it applied: its rate and whether it sat inside the tax base. */
export const SaleServiceCharge = z.object({ rateBp: z.number().int().min(0).max(10_000), taxBase: z.enum(['outside', 'inside']) });

const SaleDiscountSource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('offer'), offer: OfferDecision.shape.applied.element.shape.offer }),
  ...DiscountSource.options,
]);

/** A discount on the sale, its source and what it gave. */
export const SaleDiscount = z.object({ discountId: RecordId, source: SaleDiscountSource, amount: SenAmount });
export type SaleDiscount = z.infer<typeof SaleDiscount>;

const TENDER_FAMILIES = ['cash', 'card', 'qr', 'online banking'] as const;
export const TenderFamily = z.enum(TENDER_FAMILIES);
export type TenderFamily = z.infer<typeof TenderFamily>;

const TENDER_SCHEMES = ['visa', 'mastercard', 'amex', 'apple pay', 'other card', 'duitnow qr', 'grabpay', 'touchngo', 'boost', 'shopeepay', 'other qr', 'fpx', 'duitnow pay'] as const;
export const TenderScheme = z.enum(TENDER_SCHEMES);
export type TenderScheme = z.infer<typeof TenderScheme>;

const FAMILY_OF_SCHEME = {
  visa: 'card',
  mastercard: 'card',
  amex: 'card',
  'apple pay': 'card',
  'other card': 'card',
  'duitnow qr': 'qr',
  grabpay: 'qr',
  touchngo: 'qr',
  boost: 'qr',
  shopeepay: 'qr',
  'other qr': 'qr',
  fpx: 'online banking',
  'duitnow pay': 'online banking',
} as const satisfies Record<TenderScheme, TenderFamily>;

/** The schema refused unless its scheme is null or one of its family's. */
export const schemeInFamily = <T extends z.ZodType<{ readonly family: TenderFamily; readonly scheme: TenderScheme | null }>>(schema: T): T =>
  schema.refine((tender) => tender.scheme === null || FAMILY_OF_SCHEME[tender.scheme] === tender.family, { message: 'the scheme is not of the family', path: ['scheme'] });

/**
 * The payment rail or acquirer a tender came by, as its adapter declares it
 * (the seams' `railBrand`: `curlec`, `ghl-ecr-1.0.17`, `emulator`): which
 * settlement report a reconciliation reads its matching key in.
 */
export const RailBrand = z.string().regex(/^[a-z][a-z0-9.-]{0,31}$/).brand<'RailBrand'>();
export type RailBrand = z.infer<typeof RailBrand>;

/** The payment rail's id for the money itself (Curlec: the payment id; a terminal's approval reference): what a settlement report names. */
export const MatchingKey = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).brand<'MatchingKey'>();

/**
 * One tender of the sale. `rail`: money a payment rail confirmed, the rail
 * it came by (`rail`, its adapter's brand), its family and scheme (null where the rail does not say), the payment it came by (the
 * kiosk's tender attempt, the site's share payment) and the rail's matching
 * key. `cashback`: a member's cashback spent, by the hold that kept it.
 */
export const SaleTender = z.discriminatedUnion('kind', [
  schemeInFamily(z.object({ kind: z.literal('rail'), rail: RailBrand, family: TenderFamily, scheme: TenderScheme.nullable(), paymentId: RecordId, matchingKey: MatchingKey.nullable(), amount: SenAmount })),
  z.object({ kind: z.literal('cashback'), holdId: RecordId, amount: SenAmount }),
]);
export type SaleTender = z.infer<typeof SaleTender>;

/** How the diner is called when the order is ready: a buzzer's number, a cashier station's order number, or an online order's W number. */
export const CallNumber = z.object({ kind: z.enum(['buzzer', 'cashier', 'online']), number: z.number().int().min(1).max(9_999) });
export type CallNumber = z.infer<typeof CallNumber>;

/** A receipt number of a series that belongs to no station (the ordering site's, per outlet and business day). */
export const SeriesReceipt = z.object({ number: ReceiptNumber, businessDate: CalendarDate, counter: z.number().int().min(1).max(999_999) });
export type SeriesReceipt = z.infer<typeof SeriesReceipt>;
