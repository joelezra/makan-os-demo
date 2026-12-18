/** Why a receipt did not print: the printer's last state when the receipt effect gave up, or a receipt it could not build from its bill. */
export const RECEIPT_NOT_PRINTED_WHYS = ['paper out', 'offline', 'gave up', 'cannot build'] as const;
export type ReceiptNotPrintedWhy = (typeof RECEIPT_NOT_PRINTED_WHYS)[number];

/** When an outlet's kiosk prints a bill's receipt: on every bill once it is paid, or only when staff ask for one (a reprint). */
export const RECEIPT_PRINTINGS = ['every bill', 'when staff ask'] as const;
export type ReceiptPrinting = (typeof RECEIPT_PRINTINGS)[number];
/** An outlet that never set it prints every bill (Joel, 12 Dec: the receipt carries the cashback QR). */
export const DEFAULT_RECEIPT_PRINTING: ReceiptPrinting = 'every bill';
