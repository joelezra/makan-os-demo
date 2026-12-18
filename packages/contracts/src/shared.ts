import { z } from 'zod';
import { BASE_UNITS, RECEIPT_NUMBER_PATTERN, TOKEN_NUMBER_MOST } from './client.ts';

/**
 * The owner's own code for a thing on a list: a menu item's code (the
 * client's PLU, like `119` or `S1`) or a stock item's (the client's SKU).
 * The two lists stay apart and a recipe links them; both judge a duplicate by
 * `foldKey`.
 */
export const ItemCode = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'letters, digits, dots, dashes and underscores')
  .brand<'ItemCode'>();
export type ItemCode = z.infer<typeof ItemCode>;

/** The unit a stock item is held and counted in, fixed when the item is added. */
export const BaseUnit = z.enum(BASE_UNITS);
export type BaseUnit = z.infer<typeof BaseUnit>;

/** A whole number of grams. A feature narrows its range, never its unit. */
export const Grams = z.number().int().nonnegative().brand<'Grams'>();
export type Grams = z.infer<typeof Grams>;

/** A whole number of millilitres. */
export const Millilitres = z.number().int().nonnegative().brand<'Millilitres'>();
export type Millilitres = z.infer<typeof Millilitres>;

/** A whole number of pieces: a can, an egg, a pack counted as one. */
export const Pieces = z.number().int().nonnegative().brand<'Pieces'>();
export type Pieces = z.infer<typeof Pieces>;

/**
 * A day on the calendar, `2026-12-11`, with no hour and no zone: an outlet's
 * business day carries one, and a warehouse movement is dated by one.
 */
export const CalendarDate = z.iso.date().brand<'CalendarDate'>();
export type CalendarDate = z.infer<typeof CalendarDate>;

/** A time of day at a place, 24-hour HH:MM, in that place's own time zone (an outlet's pickup hours). */
export const TimeOfDay = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/).brand<'TimeOfDay'>();
export type TimeOfDay = z.infer<typeof TimeOfDay>;

/**
 * A calendar month, `2026-12`: the month WMS closes stock in (a stock month),
 * and the month accounts read closing stock for.
 */
export const StockMonth = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .brand<'StockMonth'>();
export type StockMonth = z.infer<typeof StockMonth>;

/**
 * A buzzer's or a clip's number, as its sticker shows it: 1 to
 * TOKEN_NUMBER_MOST. Owned by token-pool; a bill and a kitchen ticket carry
 * it to call the diner.
 */
export const TokenNumber = z.number().int().min(1).max(TOKEN_NUMBER_MOST).brand<'TokenNumber'>();
export type TokenNumber = z.infer<typeof TokenNumber>;

/**
 * A bill's receipt number as printed and as every reader keys a bill by
 * (refunds, CRM's one card per receipt, the kitchen's ticket, WMS sales in,
 * the ledger, the e-invoice): RECEIPT_NUMBER_PATTERN. With the bill's outlet
 * it is unique by construction (ADR 0006), so it never repeats when the
 * counter starts again on a new day. Never the bare counter. Owned by
 * bill-and-receipt, which allocates it when the bill is issued.
 */
export const ReceiptNumber = z.string().regex(RECEIPT_NUMBER_PATTERN).brand<'ReceiptNumber'>();
export type ReceiptNumber = z.infer<typeof ReceiptNumber>;
