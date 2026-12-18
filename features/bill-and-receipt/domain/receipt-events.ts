import { z } from 'zod';
import { BillId, defineEvent, type KindTraits, OUTLET_KIND } from '@makan/contracts';
import { ReceiptNumber } from './tender-commands.ts';
import { ReceiptPrintingChoice } from './receipt-commands.ts';
import { RECEIPT_NOT_PRINTED_WHYS } from './receipt.values.ts';

/** Raised by the kiosk about its outlet; no money moves on a print. */
const RECEIPT_KIND = { scope: 'outlet', stationRaised: true, salePath: false, money: false } as const satisfies KindTraits;

export const ReceiptPrinted = defineEvent({
  kind: 'receipt printed',
  version: 1,
  intent: 'The receipt of a bill came out of the kiosk printer: the first print, or a staff copy (marked COPY).',
  payload: z.object({ billId: BillId, receiptNumber: ReceiptNumber, copy: z.boolean(), paperLow: z.boolean() }),
  traits: RECEIPT_KIND,
});

export const ReceiptNotPrinted = defineEvent({
  kind: 'receipt not printed',
  version: 1,
  intent: 'The receipt of a bill did not print, and why: the diner is told to ask staff for a copy.',
  payload: z.object({ billId: BillId, receiptNumber: ReceiptNumber, copy: z.boolean(), why: z.enum(RECEIPT_NOT_PRINTED_WHYS) }),
  traits: RECEIPT_KIND,
});

export const ReceiptReprintAsked = defineEvent({
  kind: 'receipt reprint asked',
  version: 1,
  intent: "A staff member asked for a copy of an issued bill's receipt; the receipt effect prints it marked COPY.",
  payload: z.object({ billId: BillId, receiptNumber: ReceiptNumber }),
  traits: RECEIPT_KIND,
});

export const ReceiptPrintingSet = defineEvent({
  kind: 'receipt printing set',
  version: 1,
  intent: "When an outlet's kiosk prints a bill's receipt from now on (every bill, or when staff ask), and the choice it replaced; the outlet is the event's own (outlet-scoped).",
  payload: z.object({ printing: ReceiptPrintingChoice, was: ReceiptPrintingChoice }),
  traits: OUTLET_KIND,
});

export const receiptEvents = [ReceiptPrinted, ReceiptNotPrinted, ReceiptReprintAsked, ReceiptPrintingSet] as const;
