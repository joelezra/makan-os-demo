/** The longest reason a correction takes, in characters. */
export const MOST_CORRECTION_REASON_CHARS = 200;

/** The movements a correction may name (wms.md 4.7): what came in and what was thrown away. A count's figure stands, and a transfer and a transfer difference have their own ways back. */
export const CORRECTABLE_KINDS = ['opening balance', 'supplier delivery', 'waste'] as const;
