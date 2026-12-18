import { defineRoutes, defineScreens } from '@makan/contracts/client';

/**
 * The values entry: facts code outside the domain reads by value (the KDS
 * board screen, the command center's kitchen pages, the checks, the feature
 * map), with no zod (rule R20). The routes are the manager's kitchen pages
 * in the command center; the board itself is a station screen.
 */
export const routes = defineRoutes({
  orders: { path: '/kitchen', access: 'staff', intent: "A manager sees the outlet's open kitchen orders and puts one first, with a reason from the list, or takes its priority off." },
  pressure: { path: '/kitchen/pressure', access: 'staff', intent: 'A manager reads a business day of each kitchen screen as its pressure levels: green normal, yellow under pressure, red critical, with when each change came and which department held it up.' },
  settings: { path: '/kitchen/settings', access: 'staff', intent: "A manager sets an outlet's kitchen settings: the target time per order type, ticket colours, when the kitchen counts as under pressure or critical, and the screen's chime, language, clock and theme." },
  departments: { path: '/kitchen/departments', access: 'staff', intent: "A manager adds or changes the outlet's kitchen departments: cooks at once, the usual cook time, their own target per order type, and which one takes items no department names." },
  items: { path: '/kitchen/items', access: 'staff', intent: "A manager names the department that makes each menu item and its own cook time, or the department's usual." },
  screens: { path: '/kitchen/screens', access: 'staff', intent: 'A manager picks what each kitchen screen of the outlet shows: the whole order (the pass) or one department.' },
  alerts: { path: '/kitchen/alerts', access: 'staff', intent: "A manager sees the items the kitchen can't make at every outlet they read and closes each: swapped for another item, or refunded at the counter, with a note when the cook picked Other." },
});

/** The kitchen display's one screen (design 5 as the playable prototype of 18 Nov 2026 draws it), bound in features/kitchen-display/station. */
export const screens = defineScreens({
  board: { kinds: ['kds'], intent: 'The kitchen board: the orders in queue order as columns, or one team\'s items with Cook now and the all-day count; Done per item, Mark all done, the Ready strip to recall, and one problem strip.' },
});

/** How the diner eats the order: one word on the ticket, takeaway made to stand out (kds.md section 3 item 2). */
export const DINING = ['dine in', 'takeaway'] as const;

/** The highest buzzer or clip number an outlet holds, as the token pool caps it (fnb-pos token-pool-page.md). */
export const TOKEN_MOST = 999;

/** The highest number a ticket is called by: a buzzer reaches TOKEN_MOST, an online order's W call number this (bill-and-receipt CallNumber). */
export const CALL_NUMBER_MOST = 9_999;

/** The most bowls and drink lines one order carries to the kitchen: a bound on the event, well past any real order. */
export const BOWLS_MOST = 20;
export const DRINK_LINES_MOST = 40;

/** The most lines a bill holds (bill-and-receipt tender events): the bound on an order line's position on the kitchen order. */
export const ORDER_LINES_MOST = 60;

/** The most snack lines one order carries to the kitchen (K36): as many as the bill holds. */
export const SNACK_LINES_MOST = ORDER_LINES_MOST;

/** The most departments an outlet's kitchen has: a bound on the setup a KDS takes, well past any real kitchen. */
export const DEPARTMENTS_MOST = 20;

/** The longest note a manager adds to an Other priority reason, in characters after trimming. */
export const REASON_MOST = 200;

/** How large a kitchen screen draws its text (the prototype's large text): a cook may still switch it on the tablet. */
export const KDS_TEXT_SIZES = ['standard', 'large'] as const;

/**
 * The kitchen screens the board is checked at, in dp: a 7" and an 8" tablet,
 * a 3:2 tablet (Kampong Mala's), a 22-32" monitor or TV at 1080p and 1440p,
 * and a tablet on its side. The layout rules (station/tests/fit.test.ts) and
 * the browser fit check (e2e/board-fit.station.spec.ts) both run at each.
 */
export const KDS_SCREENS = [
  { name: '7in tablet', width: 1024, height: 600 },
  { name: '8in tablet', width: 1280, height: 800 },
  { name: '3-2 tablet', width: 1440, height: 960 },
  { name: '1080p monitor', width: 1920, height: 1080 },
  { name: '1440p TV', width: 2560, height: 1440 },
  { name: 'tablet on its side', width: 800, height: 1280 },
] as const;

/** Why a cook can't make a paid item (K31): presets a KDS shows with no keyboard (Other means the manager will check, and adds the note when closing the alert). */
export const NOT_COMING_REASONS = ['out of stock', 'equipment', 'quality problem', 'other'] as const;

/** How a manager settles an item the kitchen can't make (K31): swapped for another, or refunded at the counter. */
export const ALERT_OUTCOMES = ['swapped', 'refunded'] as const;

/** The kitchen's pressure levels (K28, Joel 18 Nov): normal, under pressure (warn) and critical, each recorded once per change. */
export const PRESSURE_LEVELS = ['normal', 'under pressure', 'critical'] as const;

/** Why a manager puts an order first (K27, Joel 18 Nov): the common service reasons, and Other with a short note. Who the diner is never skips the queue, so there is no regular or VIP reason. */
export const PRIORITY_REASONS = ['remake after a complaint', 'waited too long', 'large group', 'rider waiting', 'other'] as const;

/** How far ahead the queue's pressure forecast looks: the share of open orders predicted to miss their target within it. */
export const FORECAST_MINUTES = 15;

/** The clock format the ticket's order time shows in (section 3 item 5). */
export const CLOCK_FORMATS = ['24h', '12h'] as const;

/** The KDS's language, one of the kiosk's three (Q5). */
export const KDS_LANGUAGES = ['en', 'ms', 'zh'] as const;

/** The board's look: dark by default for kitchen glare, light as a setting. */
export const KDS_THEMES = ['dark', 'light'] as const;

/** Where a ticket is: on the open list, ready (the Ready strip, then history), or handled on paper (the paper count, K16). */
export const TICKET_STATES = ['open', 'ready', 'paper', 'not served'] as const;

/**
 * The kitchen settings an outlet starts with (K22, K22a, K10, K15, K18):
 * warn and overdue minutes, the target turnaround for dine in and takeaway,
 * the predicted miss share that puts the kitchen under pressure and the one
 * that eases it with the minutes either state holds, the chime on each new
 * ticket, the language, the clock format, how long a ready number stays on
 * the Ready strip, how long a kiosk retries before it prints a paper slip,
 * the restored-ticket cutoff and the board's theme.
 */
export const DEFAULT_KITCHEN_SETTINGS = {
  warnMinutes: 6,
  overdueMinutes: 10,
  dineInTargetMinutes: 8,
  takeawayTargetMinutes: 7,
  pressurePercent: 20,
  easedPercent: 10,
  criticalPercent: 40,
  criticalEasedPercent: 30,
  pressureHoldMinutes: 3,
  lateGraceMinutes: 1,
  pressureMinOpenOrders: 5,
  chime: true,
  language: 'en',
  clock: '24h',
  readyStripMinutes: 3,
  paperAfterSeconds: 30,
  kitchenPrinter: false,
  textSize: 'standard',
  restoredCutoffMinutes: 30,
  theme: 'dark',
} as const;

/**
 * The kitchen an outlet runs before a manager sets any department: one
 * department that takes every item, so a paid order always has a place in
 * the queue. The first department a manager sets replaces it.
 */
export const DEFAULT_KITCHEN_DEPARTMENTS = [{ department: 'kitchen', name: 'Kitchen', cooks: 1, cookSeconds: 240, takesUnnamed: true, dineInTargetMinutes: null, takeawayTargetMinutes: null }] as const;
