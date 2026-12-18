/** Where an outlet order stands (wms.md 4.1): placed, a transfer sent against it, that transfer received, or withdrawn before it was sent. A transfer withdrawn puts its order back to placed. */
export const OUTLET_ORDER_STATES = ['placed', 'sent', 'received', 'withdrawn'] as const;

/** Where a transfer stands (wms.md 2.5, 3.6, 4.2): on the way, received (a line short of what was sent stays in transit as a discrepancy), or withdrawn before it was received. */
export const TRANSFER_STATES = ['in transit', 'received', 'withdrawn'] as const;

/** The longest reason an outlet order or a transfer is withdrawn with, in characters. */
export const MOST_TRANSFER_CHARS = { reason: 200 } as const;

/**
 * How a manager resolves a transfer difference (wms.md 4.3), in the spec's
 * words. A shortfall (received less than sent): lost in transit, written off
 * on the group's lost in transit line and charged to neither location; never
 * left, back on the sender's stock on hand; or did arrive, on the receiver's.
 * An extra (received more than sent): the sender sent more, so it leaves the
 * sender's stock on hand and joins the receiver's; or a receiving mistake,
 * and nothing moves.
 */
export const SHORTFALL_OUTCOMES = ['lost in transit', 'never left', 'did arrive'] as const;
export const EXTRA_OUTCOMES = ['sender sent more', 'receiving mistake'] as const;

/** What a transfer difference resolved does to stock on hand at the location it is a movement at: up, down, or nothing (lost in transit, a receiving mistake). */
export const STOCK_CHANGES = ['up', 'down', 'none'] as const;
