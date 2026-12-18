/** The states the test puts the printer in. */
export type PrinterState = 'ready' | 'cover open' | 'recovering' | 'silent';

/**
 * What the kiosk's Printer-80 (0483:5743) answers to DLE EOT n, by n, in each
 * state, as captured on the kiosk on 6 Dec 2026 (board evidence
 * 257/captures, 02-status-ready-n* and 08b-cover-paper-poll): ready 16 12 12
 * for n = 1, 2 and 4; cover open 1e 16 for n = 1 and 2; for about 3 s after the cover shuts,
 * 1e 12 (offline, no cause). Paper low and paper out were not captured
 * (board task 79), so they are not here. Silent: a printer that answers
 * nothing.
 */
export const STATUS_REPLIES: Readonly<Record<PrinterState, Readonly<Partial<Record<number, number>>>>> = {
  ready: { 1: 0x16, 2: 0x12, 4: 0x12 },
  'cover open': { 1: 0x1e, 2: 0x16, 4: 0x12 },
  recovering: { 1: 0x1e, 2: 0x12, 4: 0x12 },
  silent: {},
};
