/**
 * The costing methods WMS offers (wms.md 7.3). Weighted average per item per
 * location is the only one until Kampong Mala's accountant answers Q-WMS-6;
 * another joins this list with the money rules that work it out, never as a
 * setting alone.
 */
export const COSTING_METHODS = ['weighted average'] as const;

/** The method a group costs by until the owner sets one. */
export const STARTING_COSTING_METHOD = 'weighted average';

/** The longest account code: AutoCount's account numbers are at most 12 characters. */
export const MOST_ACCOUNT_CODE_CHARS = 12;

/**
 * The accounts pages in the command center: the costing method and each legal
 * entity's account codes are the business's choice (rule J02), so the owner
 * sets them there; stock value reads them. values.ts gathers them into the
 * feature's routes.
 */
export const ACCOUNTS_ROUTES = {
  stockValue: { path: '/stock/value', access: 'staff', intent: "The value of stock in ringgit at each stock location, in transit between them and in total, by the group's costing method; each item's quantity and value, a position below zero flagged, and what each movement did to an item's cost month by month." },
  stockMonths: { path: '/stock/months', access: 'staff', intent: "Each stock location's stock months: the last one closed, the next to close, and each month end's stock and value, a position below zero flagged; the owner closes a month once it is over, after which a movement dated in it is refused and its correction lands in the open month (wms.period-lock)." },
  ledgerAccounts: { path: '/stock/accounts', access: 'staff', intent: "The group's costing method and each legal entity's AutoCount account codes for stock, purchases, waste and stock lost in transit, which the month-end pack posts to; the owner sets them." },
} as const;
