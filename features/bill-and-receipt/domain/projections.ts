import { z } from 'zod';
import { BusinessDay, OutletId, RecordId, StationId, defineProjection } from '@makan/contracts';
import { ItemName, SenAmount } from '../../menu-catalogue/domain/index.ts';
import { HeldCard, HeldVoucher, Grams, LineCount } from './commands.ts';
import { BaseNeed, BasePicked, BowlAdded, BowlBase, BowlChoice, BowlRemoved, BowlSpice, CardApplied, CardRemoved, DiscountMoney, DraftEnded, DraftStarted, StationIdleTimesSet, LineAdded, LineQuantityChanged, LineRemoved, MinimumWeightSet, OptionsPicked, OrderReviewed, OrdersWithoutABowlSet, SpicePicked, VoucherApplied, VoucherRemoved, WeightLockLifted, WeightLocked } from './events.ts';
import { BillIssued, PaymentAttempted, PaymentDeclined, PaymentNotSent, TenderAttemptAbandoned } from './tender-events.ts';
import { DRAFT_END_REASONS } from './values.ts';

const DraftLine = z.object({ itemId: RecordId, name: ItemName, count: LineCount, unitPrice: SenAmount, menuAmount: SenAmount });

const DraftBowl = z.object({ bowlId: RecordId, base: BowlBase, spice: BowlSpice.nullable(), choices: z.array(BowlChoice).default([]), netGrams: Grams, minimumGrams: Grams, menuAmount: SenAmount });

/**
 * The draft's one discount, an e-voucher or a voucher card (never both: R7),
 * with the terms the hold fixed and what it takes off now (events.ts
 * DiscountMoney); null with none. Every bill-changing event restates what
 * it takes off, re-priced, so the row never works it out.
 */
const DraftDiscount = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('voucher'), voucher: HeldVoucher, ...DiscountMoney.shape }),
  z.object({ kind: z.literal('card'), card: HeldCard, ...DiscountMoney.shape }),
]);

type DraftDiscountRow = z.infer<typeof DraftDiscount>;

/** The held discount with what a bill-changing event says it takes off now; none stays none. */
const restated = (discount: DraftDiscountRow | null, money: z.infer<typeof DiscountMoney> | undefined): DraftDiscountRow | null => (discount === null || money === undefined ? discount : { ...discount, ...money });

/**
 * One row per draft: the bill as the diner sees it on the Review sheet, every
 * amount as the events carried it from the money engine. On an ended row the
 * subtotal is its value at the end (the abandoned order's value, from the last
 * event that changed the bill), not a live bill. A draft whose bill is issued
 * is ended too, with no reason: it takes no change, no payment and no end. A station's working view, so
 * it reads the current test epoch too (`trading: 'all'`, RATIONALE 3.4).
 */
export const drafts = defineProjection({
  name: 'drafts',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Each draft as it stands: the bowls added to it (soup, spice, options, grams, amount), the soup, spice and options picked for the bowl being added, add-on and drink lines, the subtotal, and whether it is open, locked (the bill is open) or ended (billed, or ended with no bill).',
  trading: 'all',
  consumes: [DraftStarted, BasePicked, SpicePicked, OptionsPicked, LineAdded, LineQuantityChanged, LineRemoved, BowlAdded, BowlRemoved, OrderReviewed, WeightLocked, WeightLockLifted, DraftEnded, VoucherApplied, VoucherRemoved, CardApplied, CardRemoved, BillIssued],
  row: z.object({
    status: z.enum(['open', 'locked', 'ended']),
    base: z.object({ itemId: RecordId, name: ItemName, senPer100g: SenAmount, fixedAmount: SenAmount, offersSpice: z.boolean(), needs: z.array(BaseNeed).default([]) }).nullable(),
    spice: z.object({ itemId: RecordId, name: ItemName }).nullable(),
    choices: z.array(BowlChoice).default([]),
    bowls: z.array(DraftBowl),
    lines: z.array(DraftLine),
    subtotal: SenAmount,
    /** Defaulted, so a row kept before discounts reads as one with none. */
    discount: DraftDiscount.nullable().default(null),
    ended: z.enum(DRAFT_END_REASONS).nullable(),
  }),
  keyOf: (event) => event.payload.draftId,
  apply: (current, event) => {
    if (event.kind === 'draft started') return { status: 'open' as const, base: null, spice: null, choices: [], bowls: [], lines: [], subtotal: event.payload.subtotal, discount: null, ended: null };
    // The decider refuses 'unknown draft', so an event on no row is a defect.
    if (current === undefined) throw new Error(`'${event.kind}' for draft ${event.payload.draftId}, which was never started`);
    const row = current;
    switch (event.kind) {
      case 'base picked': {
        const { itemId, name, senPer100g, fixedAmount, subtotal, discount } = event.payload;
        const offersSpice = event.payload.offersSpice !== false;
        return { ...row, base: { itemId, name, senPer100g, fixedAmount, offersSpice, needs: event.payload.needs ?? [] }, spice: offersSpice ? row.spice : null, choices: [], subtotal, discount: restated(row.discount, discount) };
      }
      case 'spice picked':
        return { ...row, spice: { itemId: event.payload.itemId, name: event.payload.name }, subtotal: event.payload.subtotal, discount: restated(row.discount, event.payload.discount) };
      case 'options picked':
        return { ...row, choices: event.payload.choices, subtotal: event.payload.subtotal, discount: restated(row.discount, event.payload.discount) };
      case 'line added':
      case 'line quantity changed': {
        const { itemId, name, count, unitPrice, menuAmount, subtotal, discount } = event.payload;
        const line = { itemId, name, count, unitPrice, menuAmount };
        const held = row.lines.some((l) => l.itemId === itemId);
        return { ...row, lines: held ? row.lines.map((l) => (l.itemId === itemId ? line : l)) : [...row.lines, line], subtotal, discount: restated(row.discount, discount) };
      }
      case 'line removed':
        return { ...row, lines: row.lines.filter((l) => l.itemId !== event.payload.itemId), subtotal: event.payload.subtotal, discount: restated(row.discount, event.payload.discount) };
      case 'bowl added': {
        const { bowlId, base, spice, choices, netGrams, minimumGrams, menuAmount, subtotal, discount } = event.payload;
        return { ...row, base: null, spice: null, choices: [], bowls: [...row.bowls, { bowlId, base, spice, choices, netGrams, minimumGrams, menuAmount }], subtotal, discount: restated(row.discount, discount) };
      }
      case 'bowl removed':
        return { ...row, bowls: row.bowls.filter((bowl) => bowl.bowlId !== event.payload.bowlId), subtotal: event.payload.subtotal, discount: restated(row.discount, event.payload.discount) };
      case 'order reviewed':
        return { ...row, status: 'locked' as const, subtotal: event.payload.subtotal, discount: restated(row.discount, event.payload.discount) };
      case 'weight locked': {
        // An order from before several bowls: its one bowl, named by the draft, on the soup and spice it had picked.
        const { draftId, netGrams, minimumGrams, menuAmount, subtotal, discount } = event.payload;
        if (row.base === null) throw new Error(`'weight locked' for draft ${draftId}, which picked no base`);
        const { itemId, name, senPer100g, fixedAmount } = row.base;
        return { ...row, status: 'locked' as const, bowls: [{ bowlId: draftId, base: { itemId, name, senPer100g, fixedAmount }, spice: row.spice, choices: [], netGrams, minimumGrams, menuAmount }], subtotal, discount: restated(row.discount, discount) };
      }
      case 'weight lock lifted':
        // The bowl of an order from before several bowls (named by the draft) is weighed again; bowls added on their own stay.
        return { ...row, status: 'open' as const, bowls: row.bowls.filter((bowl) => bowl.bowlId !== event.payload.draftId), subtotal: event.payload.subtotal, discount: restated(row.discount, event.payload.discount) };
      case 'voucher applied':
        return { ...row, subtotal: event.payload.subtotal, discount: { kind: 'voucher' as const, voucher: event.payload.voucher, ...event.payload.discount } };
      case 'card applied':
        return { ...row, subtotal: event.payload.subtotal, discount: { kind: 'card' as const, card: event.payload.card, ...event.payload.discount } };
      case 'voucher removed':
      case 'card removed':
        return { ...row, subtotal: event.payload.subtotal, discount: null };
      case 'draft ended':
        return { ...row, status: 'ended' as const, ended: event.payload.reason };
      case 'bill issued':
        return { ...row, status: 'ended' as const };
    }
  },
});

const OUTLET_PAGE = z.object({ limit: z.number().int().min(1).max(500).default(100), after: OutletId.optional() });

/** One row per outlet that set its own minimum; an outlet with none takes DEFAULT_MINIMUM_GRAMS (values.ts). */
export const minimumWeights = defineProjection({
  name: 'minimum-weights',
  // An outlet setting applies at a test outlet too; rows are per outlet, so no test minimum reaches a live outlet.
  trading: 'all',
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  intent: "Each outlet's lightest bowl in grams, where it set one.",
  query: OUTLET_PAGE,
  consumes: [MinimumWeightSet],
  row: z.object({ outletId: OutletId, grams: Grams }),
  keyOf: (event) => event.outletId,
  apply: (_row, event) => ({ outletId: event.outletId, grams: event.payload.grams }),
});

/**
 * One row per station: its drafts not yet ended or billed, each with the
 * business day it was started on and whether a payment attempt holds it
 * (in flight or parked), so the station ends the drafts of a closed day
 * without reading every draft it ever held (`end drafts of a closed day`).
 * Station only: a station reads its own row.
 */
export const openDrafts = defineProjection({
  name: 'open-drafts',
  staffReads: { 'operations-manager': 'all' },
  intent: "The station's drafts not yet ended or billed, each with the business day it started on and whether a payment attempt holds it.",
  trading: 'all',
  consumes: [DraftStarted, DraftEnded, BillIssued, PaymentAttempted, PaymentDeclined, PaymentNotSent, TenderAttemptAbandoned],
  row: z.object({ stationId: StationId, drafts: z.array(z.object({ draftId: RecordId, businessDay: BusinessDay.shape.date, paying: z.boolean() })) }),
  stationField: 'stationId',
  keyOf: (event) => event.stationId,
  apply: (current, event) => {
    const held = current?.drafts ?? [];
    const { draftId } = event.payload;
    const paying = (to: boolean) => ({ stationId: event.stationId, drafts: held.map((draft) => (draft.draftId === draftId ? { ...draft, paying: to } : draft)) });
    switch (event.kind) {
      case 'draft started':
        return { stationId: event.stationId, drafts: [...held, { draftId, businessDay: event.businessDay.date, paying: false }] };
      case 'payment attempted':
        return paying(true);
      case 'payment declined':
      case 'payment not sent':
      case 'tender attempt abandoned':
        return paying(false);
      case 'draft ended':
      case 'bill issued':
        return { stationId: event.stationId, drafts: held.filter((draft) => draft.draftId !== draftId) };
    }
  },
});

/** One row per outlet that set whether its kiosks take an order with no bowl; an outlet with none takes DEFAULT_ORDERS_WITHOUT_A_BOWL (values.ts). */
export const ordersWithoutABowl = defineProjection({
  name: 'orders-without-a-bowl',
  // An outlet setting applies at a test outlet too; rows are per outlet, so no test setting reaches a live outlet.
  trading: 'all',
  // An outlet manager reads their own outlets' rows only.
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  intent: "Whether each outlet's kiosks take an order with no bowl, where a manager set it.",
  query: OUTLET_PAGE,
  consumes: [OrdersWithoutABowlSet],
  row: z.object({ outletId: OutletId, allowed: z.boolean() }),
  keyOf: (event) => event.outletId,
  apply: (_row, event) => ({ outletId: event.outletId, allowed: event.payload.allowed }),
});

/** One row per outlet that set its own kiosk idle times; an outlet with none takes DEFAULT_STATION_IDLE_TIMES (values.ts). */
export const stationIdleTimes = defineProjection({
  name: 'station-idle-times',
  trading: 'all',
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  intent: "How long an open order sits with no input at each outlet's kiosks before they ask to continue, and how long that question counts down, where a manager set them.",
  query: OUTLET_PAGE,
  consumes: [StationIdleTimesSet],
  row: z.object({ outletId: OutletId, askAfterSeconds: z.number().int().positive(), countdownSeconds: z.number().int().positive() }),
  keyOf: (event) => event.outletId,
  apply: (_row, event) => ({ outletId: event.outletId, askAfterSeconds: event.payload.askAfterSeconds, countdownSeconds: event.payload.countdownSeconds }),
});

export const projections = [drafts, stationIdleTimes, minimumWeights, openDrafts, ordersWithoutABowl] as const;
