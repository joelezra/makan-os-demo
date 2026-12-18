import { defineRoutes } from '@makan/contracts/client';

/**
 * The values entry: facts code outside the domain reads by value (the
 * checks, the feature map, later the pages), with no zod (rule R20). The
 * command center's landlord pages come with the next unit; until then the
 * feature has no route.
 */
export const routes = defineRoutes({});

/** The format a Tangent transmission is rendered in, stamped on what is sent so a re-render reproduces the bytes. */
export const TANGENT_FORMAT = 'tangent-saleshourly-2.6';

/** Tangent's tender columns, in the order its SalesHourly rows carry them: the landlord's tender codes. */
export const TANGENT_TENDER_CODES = ['cash', 'tng', 'visa', 'mastercard', 'amex', 'voucher', 'othersamount'] as const;

/**
 * The card schemes a terminal names a card by (bill-and-receipt's
 * `Payer.scheme`), each a tender scheme the landlord maps to a tender code.
 * commands.ts fails tsc when this list and bill-and-receipt's differ.
 */
export const CARD_SCHEMES = ['visa', 'mastercard', 'diners', 'amex', 'mydebit', 'jcb', 'unionpay', 'unknown'] as const;

/** The rung of the money ladder gross turnover starts from (fnb-pos mvp rule 19). */
export const GROSS_TURNOVER_RUNGS = ['net sales', 'total sales', 'collected'] as const;
/** Whether the service charge, or the cash rounding, counts in gross turnover, whatever the rung holds. */
export const COUNTS_IN = ['in', 'out'] as const;
/** Whether a refund comes off the day of the bill it refunds. */
export const REFUND_RULES = ['deduct', 'keep'] as const;

/** Until a landlord says otherwise (TRX's terms; fnb-pos mvp landlord feed rule 4): sent at 01:00 outlet time, due 24 hours after the business day ends, the last 7 business days in every send, and revisions up to 30 days back. */
export const DEFAULT_SEND_AT = '01:00';
export const DEFAULT_DEADLINE_HOURS = 24;
/** The latest deadline a landlord may set: a week after the day ends. */
export const MOST_DEADLINE_HOURS = 168;
export const DEFAULT_WINDOW_DAYS = 7;
export const DEFAULT_CORRECTION_DAYS = 30;
/** The most days one send carries: a Tangent request holds at most a month, and 128 KB (about 17 days of 24 rows). */
export const MOST_WINDOW_DAYS = 14;
export const MOST_CORRECTION_DAYS = 366;

/** Why our own checks stop a business day's submission before it is sent: a blocked submission names its gap. */
export const BLOCK_GAPS = ['negative gross turnover', 'tenders do not sum', 'over size', 'not in format'] as const;

/** The longest reason an owner gives for ending a feed. */
export const END_REASON_MOST = 500;
