import { defineRoutes } from '@makan/contracts/client';


/** The site's order page (`entry: 'site'`, public, bound in ui/site.ts); the command center's settings and online orders pages are #171's. */
export const routes = defineRoutes({
  orderingSiteSettings: { path: '/ordering-site/settings', access: 'staff', intent: "A manager sets an outlet's ordering site: open or closed, pickup, delivery, group orders, the pay and late-share windows, the cut-off and the pickup slots; the owner sets its delivery fee, minimum and area and the minimum share." },
  order: { path: '/order/:groupId', access: 'public', entry: 'site', intent: 'A diner orders ahead for pickup on their phone: the outlet, a ready-by slot or as soon as ready, and a name; a soup and its spice; each bowl filled by the scoop to its minimum weight, with sides and drinks; then pays online by card or DuitNow QR and gets the W call number to collect with.' },
  onlineOrders: { path: '/ordering-site/orders', access: 'staff', intent: "Staff see today's paid online orders at an outlet (W call number, pickup slot or ready time, lines, paid) and mark one collected when it is handed over." },
});

/** The online payment seam's declared name, as GET /api/seams-off lists it when the cloud takes no online payment, so the order page says so before Pay. */
export const ONLINE_PAYMENT_SEAM = 'online payment';

export const ORDERING_SITE = { feature: 'ordering-site', onlineOrders: 'online-orders', settings: 'ordering-site-settings', setDeliveryTarget: 'set delivery target' } as const;

/** How an order reaches its diner. Delivery is offered only once its area, fee and minimum are set (#172). */
export const FULFILMENTS = ['pickup', 'delivery'] as const;

/** Where a draft stands: open while diners fill it, locked once priced, paid once every share is held, then ended or collected. */
export const DRAFT_STATES = ['open', 'locked', 'paid', 'ended', 'collected'] as const;

/** Why a draft ended unpaid: nobody touched it for the outlet's idle time (DRAFT_IDLE_HOURS unless set), its shares were not all held in time, or its host ended it. */
export const DRAFT_ENDINGS = ['idle', 'unpaid', 'by host'] as const;

/** Where one diner's share stands (design 3.4). A personal order meets owed, paying, held, captured and released; covered and removed are group orders' (#169). */
export const SHARE_STATES = ['owed', 'covered', 'paying', 'held', 'captured', 'removed', 'released'] as const;

/** Where one share payment stands at the payment rail, as the cloud heard it. */
export const PAYMENT_STATES = ['started', 'opened', 'held', 'declined', 'captured', 'released'] as const;

/** How a diner reached the site, kept for attribution (it cannot be recovered later): straight to it, by a campaign's link or QR, or from the sign-up badge. */
export const ENTRY_KINDS = ['direct', 'campaign link', 'qr', 'sign-up badge'] as const;

/** What releasing a held payment means for the payer (the seam's ReleaseIs). */
export const RELEASE_IS = ['hold dropped', 'refund'] as const;

/** Why a share payment failed: the checkout's own reasons (the seam's FailedReason); `not opened`, the rail down when it was asked to open one (the seam's `provider down`); or `online payment off`, the cloud taking no online payment (ONLINE_PAYMENT=off). */
export const FAILED_REASONS = ['declined', 'cancelled', 'expired', 'not opened', 'online payment off'] as const;

/** What a quoted ready time was read from: the kitchen's load when paid (asap), or the slot's start. */
export const READY_BASES = ['kitchen load', 'slot start'] as const;

/**
 * The surface an order's handover was recorded on (CONTEXT.md "Order
 * collected": once per order, on whichever surface the outlet configures).
 * The ordering site's staff tap today; the kitchen display and the cashier
 * station issue the same kind later, so no reader folds two.
 */
export const COLLECTED_SOURCES = ['ordering site', 'kitchen display', 'cashier station'] as const;

/** The most bowls in one diner's lines (a fixed bound, not a setting: design section 4). */
export const BOWLS_MOST = 10;

/** An open draft nobody touched for this long ends as `idle` (design decision 12), unless the outlet's `untouchedMinutes` setting says otherwise (J02). */
export const DRAFT_IDLE_HOURS = 3;


export { bowlPrice, isLinesProblem, priceOrder, readLines, saleLinesOf, type LinesProblem } from './lines.values.ts';
/** The receipt letters of an outlet's online series: longer than any station's (one to three letters and its series), so an online receipt number never repeats a station's at the same outlet. */
export const ONLINE_RECEIPT_LETTERS = 'ONLINE';
