import { defineSeam, type SeamTraits, type TradingMode } from '@makan/contracts';

/** The port (docs/design/2026-11-06-pos-architecture/RATIONALE.md 3.6): what every printer adapter answers; tests/contract.ts holds the emulator and each device adapter to it. */

/**
 * A structured document, never bytes: the adapter lays it out (ESC/POS on the
 * device). `trading: 'test'` prints "TEST - NOT A RECEIPT" on every document,
 * whatever the caller asked (RATIONALE 3.4).
 */
export type PrintDocument =
  | { readonly kind: 'receipt'; readonly trading: TradingMode; readonly lines: readonly PrintLine[] }
  | { readonly kind: 'kitchen slip'; readonly trading: TradingMode; readonly lines: readonly PrintLine[] }
  | { readonly kind: 'close slip'; readonly trading: TradingMode; readonly lines: readonly PrintLine[] };

export type PrintLine =
  | { readonly kind: 'text'; readonly text: string; readonly size: 'normal' | 'large' | 'huge' }
  | { readonly kind: 'pair'; readonly left: string; readonly right: string }
  | { readonly kind: 'qr'; readonly data: string }
  | { readonly kind: 'rule' };

export const PRINT_OUTCOMES = ['printed', 'paper low', 'paper out', 'offline'] as const;
export type PrintOutcome = (typeof PRINT_OUTCOMES)[number];

export interface PrinterAdapter {
  /**
   * The answers this printer can tell apart: a state it cannot tell reads as
   * one it can (the kiosk's Printer-80 reports no paper state, so a real paper
   * out answers offline there). A screen or an alert (board task 79) will read
   * what it may promise from here; none does yet. tests/contract.ts holds each
   * adapter to its own list.
   */
  readonly answers: readonly PrintOutcome[];
  /** `idempotencyKey` is the event id of the event that asked; a repeat prints nothing more where the adapter can tell. */
  print(document: PrintDocument, idempotencyKey: string): Promise<PrintOutcome>;
  probe(): Promise<PrintOutcome>;
}

export const PRINTER_SCENARIOS = ['printed', 'paper-low', 'paper-out', 'offline'] as const;
export const printer = defineSeam<PrinterAdapter>()('printer', PRINTER_SCENARIOS);
export const printerTraits = { pays: false, runsOn: 'device' } as const satisfies SeamTraits;
