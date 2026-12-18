import { z } from 'zod';
import { BillId, EventId, OutletId, TaxIdentitySnapshot, defineProjection } from '@makan/contracts';
import { BillIssued } from './tender-events.ts';
import { ReceiptNumber } from './tender-commands.ts';
import { ReceiptPrinted, ReceiptPrintingSet } from './receipt-events.ts';
import { ReceiptPrintingChoice } from './receipt-commands.ts';

/**
 * One row per issued bill on this station: what its receipt prints from (the
 * `bill issued` payload and its envelope's tax identity snapshot, so a reprint
 * needs nothing else) and whether it has printed. The receipt effect reads
 * it for a reprint; `reprint receipt` refuses a bill with no row ('unknown
 * bill'). `billIssuedEventId` is the `bill issued` event's id: the first
 * print is kept on the printer under it, as a reprint is under its ask.
 * The kiosk's own view, so a test outlet's receipts too.
 */
export const issuedReceipts = defineProjection({
  name: 'issued-receipts',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each issued bill on the station, what its receipt prints from (the bill and its legal entity's tax identity as it stood), and whether it printed.",
  trading: 'all',
  consumes: [BillIssued, ReceiptPrinted],
  row: z.object({ billId: BillId, billIssuedEventId: EventId, receiptNumber: ReceiptNumber, bill: BillIssued.payload, snapshot: TaxIdentitySnapshot, printed: z.boolean(), copies: z.number().int().min(0) }),
  keyOf: (event) => event.payload.billId,
  apply: (row, event) => {
    switch (event.kind) {
      case 'bill issued':
        return { billId: event.payload.billId, billIssuedEventId: event.eventId, receiptNumber: event.payload.receipt.number, bill: event.payload, snapshot: event.snapshot, printed: false, copies: 0 };
      case 'receipt printed':
        if (row === undefined) throw new Error(`receipt printed for '${event.payload.billId}', a bill this station never issued`);
        return event.payload.copy ? { ...row, copies: row.copies + 1 } : { ...row, printed: true };
    }
  },
});

/** One row per outlet that set when its kiosk prints receipts; an outlet with none prints every bill (DEFAULT_RECEIPT_PRINTING). */
export const receiptPrinting = defineProjection({
  name: 'receipt-printing',
  trading: 'all',
  staffReads: { 'outlet-manager': { outletField: 'outletId' } },
  intent: "When each outlet's kiosk prints a bill's receipt, where a manager set it.",
  consumes: [ReceiptPrintingSet],
  row: z.object({ outletId: OutletId, printing: ReceiptPrintingChoice }),
  keyOf: (event) => event.outletId,
  apply: (_row, event) => ({ outletId: event.outletId, printing: event.payload.printing }),
});

export const receiptProjections = [issuedReceipts, receiptPrinting] as const;
