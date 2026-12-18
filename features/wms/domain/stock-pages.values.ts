export { MOST_WASTE_REASONS, MOST_WASTE_REASON_CHARS, STARTING_WASTE_REASONS } from './waste.values.ts';
export { CORRECTABLE_KINDS, MOST_CORRECTION_REASON_CHARS } from './correction.values.ts';
export { COUNT_STATES, MOST_COUNT_CHARS, MOST_COUNT_SCOPES, STARTING_COUNT_SCOPES } from './count.values.ts';

/** The pages of waste, counts and stock on hand (wms.md 4.4, 4.5, 4.7, 7.1): what each shows, for the command centre's menu and the map. */
export const STOCK_PAGE_ROUTES = {
  waste: { path: '/stock/waste', access: 'staff', intent: "What was thrown away at each stock location, newest first, with its reason and cost; staff record waste from the group's waste reasons, the owner keeps the reasons (J02), and a waste keyed wrong is corrected from its record." },
  wasteSignOff: { path: '/stock/waste/sign-off', access: 'staff', intent: "The night's waste at the stock locations a manager looks after, ready to review: the nights still waiting on a sign-off first, oldest first, then each record with its photos on the scale, who logged it and when; the manager signs each off as logged or corrects its quantity with a reason, the original kept, or signs off every one waiting at once." },
  stockCounts: { path: '/stock/counts', access: 'staff', intent: "The counts at each stock location, newest first; staff start one from a count scope, key what they count on its sheet in shelf order, then finish it, making the count the stock on hand, or withdraw it; the owner keeps the count scopes (J02)." },
  stockOnHand: { path: '/stock/on-hand', access: 'staff', intent: "Each stock location's stock on hand: every item's quantity and its value at cost; an item's movements behind its figure, newest first, and an opening balance, delivery or waste keyed wrong corrected from there, the original staying readable." },
} as const;
