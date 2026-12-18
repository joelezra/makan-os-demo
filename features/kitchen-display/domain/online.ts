import type { z } from 'zod';
import { businessDayAt, marketOfTimezone, type BusinessDay, type EventOf, type Instant } from '@makan/contracts';
import type { OnlineOrderSentToKitchen } from '../../ordering-site/domain/index.ts';
import type { KitchenOrder } from './commands.ts';

/**
 * The kitchen's copy of a paid online order (lane 12): placed when the
 * order went to the kitchen, takeaway, no clip and no receipt number, each
 * bowl its own unit (its base as the soup, its ingredients and its choices), then
 * the snacks and the drinks, marked online with pickup or delivery and its
 * due time. Pure: the board folds it from the cloud's event.
 */
export function onlineKitchenOrder(payload: EventOf<typeof OnlineOrderSentToKitchen>['payload'], placedAt: Instant): z.output<typeof KitchenOrder> {
  const line = (each: (typeof payload.drinks)[number], index: number) => ({ position: index + 1, item: each.itemId, count: each.count, choices: each.choices.map(({ option, count }) => ({ option, count })) });
  return {
    orderId: payload.orderId,
    callNumber: payload.callNumber.number,
    dining: 'takeaway',
    placedAt,
    receiptNumber: null,
    bowls: payload.bowls.map((bowl, index) => ({
      position: index + 1,
      clip: null,
      grams: bowl.grams,
      soup: bowl.base.itemId,
      spice: bowl.spice?.itemId ?? null,
      addOns: [],
      remarks: [],
      ingredients: bowl.fill.map(({ itemId, portions, grams }) => ({ menuItemId: itemId, portions, grams })),
      choices: bowl.choices.map(({ option, count }) => ({ option, count })),
    })),
    snacks: payload.snacks.map(line),
    drinks: payload.drinks.map(line),
    online: { fulfilment: payload.fulfilment, dueAt: payload.due?.at ?? null },
  };
}

function dayOf(at: Instant, received: BusinessDay): string {
  return businessDayAt(at, { ...received, utcOffsetMinutes: marketOfTimezone(received.timezone).utcOffsetMinutes }).date;
}

/**
 * The business day a ticket counts on: an online order's is the day it was
 * paid, even when a KDS that was away takes it after the day changed; any
 * other order's is the day the KDS took it.
 */
export function paidDayOf(order: z.output<typeof KitchenOrder>, received: BusinessDay): string {
  return order.online === undefined ? received.date : dayOf(order.placedAt, received);
}

/**
 * The last business day a ticket stays open on the board: the day its due
 * time falls in when that is later than the day it counts on, so a delivery
 * paid at 23:40 and due after the day changes is cooked, not ended as a
 * ticket of an ended day (K32).
 */
export function lastDayOf(order: z.output<typeof KitchenOrder>, received: BusinessDay): string {
  const paid = paidDayOf(order, received);
  const dueAt = order.online?.dueAt ?? null;
  if (dueAt === null) return paid;
  const due = dayOf(dueAt, received);
  return due > paid ? due : paid;
}
