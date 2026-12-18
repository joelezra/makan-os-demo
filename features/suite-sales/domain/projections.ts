import { z } from 'zod';
import { CalendarDate, MenuItemId, OutletId, defineProjection } from '@makan/contracts';
import { BillIssued } from '../../bill-and-receipt/domain/index.ts';
import { Sold } from '../../wms/domain/index.ts';

const SoldItem = z.object({ menuItemId: MenuItemId, sold: Sold });

export type SoldItem = z.infer<typeof SoldItem>;

/** The key of an `outlet-business-day-sales` row: an outlet and its business day. */
export const outletBusinessDayKey = (outletId: string, day: string): string => `${outletId}:${day}`;

type BillLine = z.infer<typeof BillIssued.payload>['lines'][number];

type CountedLine = { readonly line: BillLine; readonly sold: z.infer<typeof Sold> };

const countedLines = (lines: readonly BillLine[]): CountedLine[] => {
  const weighed = new Set(lines.filter((line) => line.quantity.kind === 'weighed').map((line) => line.itemId));
  return lines.flatMap((line): CountedLine[] => {
    if (line.quantity.kind === 'weighed') return [{ line, sold: { kind: 'grams' as const, grams: line.quantity.netGrams } }];
    return weighed.has(line.itemId) ? [] : [{ line, sold: { kind: 'count' as const, count: line.quantity.count } }];
  });
};

const add = (sold: readonly SoldItem[], menuItemId: z.infer<typeof MenuItemId>, more: z.infer<typeof Sold>): SoldItem[] => {
  const held = sold.find((item) => item.menuItemId === menuItemId && item.sold.kind === more.kind);
  if (held === undefined) return [...sold, { menuItemId, sold: more }];
  const total = (one: z.infer<typeof Sold>) => (one.kind === 'grams' ? one.grams : one.count);
  const sum = total(held.sold) + total(more);
  return sold.map((item) => (item === held ? { menuItemId, sold: more.kind === 'grams' ? { kind: 'grams' as const, grams: sum } : { kind: 'count' as const, count: sum } } : item));
};

/**
 * What an outlet sold on our own POS each business day, by menu item, as
 * its bills were issued. A bowl counts once, as grams of its soup base; its
 * soup fixed amount, a count line of the same menu item on the bill, is that
 * bowl's price, never a sale. A refund moves no stock, since what it takes
 * back was already made, so refunds are not read. The business day is the
 * event's, so the outlet's reporting hour decides it. Live trading only, as
 * every process reads: a test outlet's sales never reach stock. Read by
 * `record-outlet-sales` only, so no staff reads it.
 */
export const outletBusinessDaySales = defineProjection({
  name: 'outlet-business-day-sales',
  intent: "Each outlet's sales on our own POS per business day, per menu item, from its issued bills: what the bridge records into stock. Refunds are not read, as a refund moves no stock.",
  consumes: [BillIssued],
  row: z.object({ outletId: OutletId, day: CalendarDate, sold: z.array(SoldItem) }),
  keyOf: (event) => outletBusinessDayKey(event.outletId, event.businessDay.date),
  apply: (current, event) => {
    const day = current ?? { outletId: event.outletId, day: CalendarDate.parse(event.businessDay.date), sold: [] };
    return { ...day, sold: countedLines(event.payload.lines).reduce<SoldItem[]>((held, { line, sold: more }) => add(held, line.itemId, more), [...day.sold]) };
  },
});

export const projections = [outletBusinessDaySales] as const;
