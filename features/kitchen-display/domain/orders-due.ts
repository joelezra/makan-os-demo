import { z } from 'zod';
import { MenuItemId, RecordId, StationId, defineProjection, type FoldAt } from '@makan/contracts';
import { BillIssued, BowlAdded, BowlRemoved, DraftEnded, LineAdded, LineQuantityChanged, LineRemoved } from '../../bill-and-receipt/domain/index.ts';
import { ListingSet, PriceOrTariffChanged } from '../../menu-catalogue/domain/index.ts';
import { isOwnListing } from '../../menu-catalogue/domain/values.ts';
import { KioskKitchenOrder, ReceiptNumber, TokenNumber } from './commands.ts';
import { OrderSentToKitchen } from './events.ts';

const BuiltBowl = z.object({ bowlId: RecordId, soup: RecordId, spice: RecordId.nullable(), grams: z.number().int(), choices: z.array(z.object({ option: RecordId, count: z.number().int().min(1) })).default([]) });

/** An add-on or drink line of an order being built: an order line of its own, never a bowl's, as the bill holds it (K36). */
const BuiltLine = z.object({ item: RecordId, count: z.number().int().min(1) });

const Building = z.object({ draftId: RecordId, bowls: z.array(BuiltBowl), lines: z.array(BuiltLine) });
type Building = z.infer<typeof Building>;

/** A paid order owed to the kitchen, with the business day its bill was issued on: only today's are sent (`send paid orders`). */
const Due = z.object({ day: z.string(), order: KioskKitchenOrder });

/**
 * The kiosk's paid orders the kitchen has not been sent yet (K1). It follows
 * each order as the diner builds it and, on `bill issued`, makes the kitchen
 * ticket: the bill's buzzer and dining, payment time, receipt counter, each
 * bowl on its clip in the order bowls were added with the options picked for it, then the snacks (every line
 * that is not a drink, K36), then the drinks, told apart by the menu's drink
 * section: an item whose own listing is a drink. An order stays due until the kiosk
 * records it sent, kept with its business day.
 */
export const ordersDue = defineProjection({
  name: 'orders-due',
  staffReads: { 'operations-manager': 'all' },
  intent: 'The paid orders this kiosk owes the kitchen: each as the ticket the kitchen shows, until it is sent.',
  trading: 'all',
  consumes: [ListingSet, PriceOrTariffChanged, BowlAdded, BowlRemoved, LineAdded, LineQuantityChanged, LineRemoved, DraftEnded, BillIssued, OrderSentToKitchen],
  row: z.object({ stationId: StationId, drinks: z.array(MenuItemId), building: z.array(Building), due: z.array(Due) }),
  stationField: 'stationId',
  // Folded on a kiosk only, from its own orders and the menu it holds.
  keyOf: (event, at) => {
    if (at?.kind !== 'unattended') return null;
    if (event.kind === ListingSet.kind || event.kind === PriceOrTariffChanged.kind) return at.station;
    return event.stationId === at.station ? at.station : null;
  },
  apply: (row, event, at) => {
    const now = row ?? { stationId: kiosk(at), drinks: [], building: [], due: [] };
    const change = (draftId: string, next: (order: Building) => Building) => ({ ...now, building: now.building.map((order) => (order.draftId === draftId ? next(order) : order)) });
    switch (event.kind) {
      case ListingSet.kind:
        return isOwnListing(event.payload, event.payload.itemId) ? { ...now, drinks: drinksWith(now.drinks, event.payload.itemId, event.payload.price.section) } : now;
      case PriceOrTariffChanged.kind:
        return { ...now, drinks: drinksWith(now.drinks, event.payload.itemId, event.payload.price.section) };
      case BowlAdded.kind: {
        const { draftId, bowlId, base, spice, choices, netGrams } = event.payload;
        const bowl = { bowlId, soup: base.itemId, spice: spice?.itemId ?? null, grams: netGrams, choices: choices.map(({ optionId, count }) => ({ option: optionId, count })) };
        if (!now.building.some((order) => order.draftId === draftId)) return { ...now, building: [...now.building, { draftId, bowls: [bowl], lines: [] }] };
        return change(draftId, (order) => ({ ...order, bowls: [...order.bowls, bowl] }));
      }
      case BowlRemoved.kind:
        return change(event.payload.draftId, (order) => ({ ...order, bowls: order.bowls.filter((bowl) => bowl.bowlId !== event.payload.bowlId) }));
      case LineAdded.kind: {
        const { draftId, itemId, count } = event.payload;
        if (!now.building.some((order) => order.draftId === draftId)) return { ...now, building: [...now.building, { draftId, bowls: [], lines: [{ item: itemId, count }] }] };
        return change(draftId, (order) => ({ ...order, lines: [...order.lines, { item: itemId, count }] }));
      }
      case LineQuantityChanged.kind:
        return change(event.payload.draftId, (order) => ({ ...order, lines: order.lines.map((line) => (line.item === event.payload.itemId ? { ...line, count: event.payload.count } : line)) }));
      case LineRemoved.kind:
        return change(event.payload.draftId, (order) => ({ ...order, lines: order.lines.filter((line) => line.item !== event.payload.itemId) }));
      case DraftEnded.kind:
        return { ...now, building: now.building.filter((order) => order.draftId !== event.payload.draftId) };
      case BillIssued.kind: {
        const order = now.building.find((o) => o.draftId === event.payload.draftId);
        const building = now.building.filter((o) => o.draftId !== event.payload.draftId);
        if (order === undefined) return { ...now, building };
        const { billId, service, receipt, steps } = event.payload;
        const drinks = new Set<string>(now.drinks);
        const lines = (drink: boolean) => order.lines.filter((line) => drinks.has(line.item) === drink).map((line, index) => ({ position: index + 1, item: line.item, count: line.count }));
        const ticket = {
          orderId: RecordId.parse(billId),
          callNumber: TokenNumber.parse(service.buzzer),
          dining: service.dining,
          placedAt: steps.paymentConfirmedAt ?? event.eventTime,
          receiptNumber: ReceiptNumber.parse(receipt.counter),
          bowls: order.bowls.map((bowl, index) => ({
            position: index + 1,
            // The pay screen puts one clip on every bowl, in the order they were added.
            clip: TokenNumber.parse(service.clips[index] ?? service.clips.at(-1)),
            grams: bowl.grams,
            soup: bowl.soup,
            spice: bowl.spice,
            addOns: [],
            remarks: [],
            ...(bowl.choices.length > 0 && { choices: bowl.choices }),
          })),
          snacks: lines(false),
          drinks: lines(true),
        };
        return { ...now, building, due: [...now.due, { day: event.businessDay.date, order: ticket }] };
      }
      case OrderSentToKitchen.kind:
        return { ...now, due: now.due.filter((owed) => owed.order.orderId !== event.payload.orderId) };
    }
  },
});

function drinksWith(drinks: readonly MenuItemId[], itemId: MenuItemId, section: string): MenuItemId[] {
  const others = drinks.filter((drink) => drink !== itemId);
  return section === 'drink' ? [...others, itemId] : others;
}

function kiosk(at: FoldAt | undefined): z.output<typeof StationId> {
  if (at === undefined) throw new Error('kitchen-display: orders-due is folded only at a kiosk');
  return at.station;
}
