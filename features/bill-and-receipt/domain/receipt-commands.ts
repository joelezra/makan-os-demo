import { z } from 'zod';
import { BillId, COUNTER_GATE, defineCommand, OUTLET_ID_GATE, OutletId } from '@makan/contracts';
import { ReceiptNumber } from './tender-commands.ts';
import { RECEIPT_NOT_PRINTED_WHYS, RECEIPT_PRINTINGS } from './receipt.values.ts';

/**
 * The receipt's commands: the station's receipt effect (receipt-effect.ts, a
 * station effect) prints a copy after a staff reprint and settles each with
 * one of the two device commands; receipt-decider.ts decides them.
 */
const runsWhenClosed = { authority: 'station', whenClosed: 'runs' } as const;

/** Device only: the receipt effect's settling command; its event is the record that the paper came out. */
export const RecordReceiptPrinted = {
  ...defineCommand({
    kind: 'record receipt printed',
    intent: 'Record that the receipt of a bill came out of the printer: the first print, or a staff copy.',
    actorKinds: ['device'],
    schema: z.object({ billId: BillId, receiptNumber: ReceiptNumber, copy: z.boolean(), paperLow: z.boolean() }),
  }),
  ...runsWhenClosed,
};

/** Device only: the receipt effect gave up (2 min with no paper or no printer) or could not build the receipt; staff can reprint it. */
export const RecordReceiptNotPrinted = {
  ...defineCommand({
    kind: 'record receipt not printed',
    intent: 'Record that the receipt of a bill did not print, and why, so the kiosk tells the diner to ask staff for a copy.',
    actorKinds: ['device'],
    schema: z.object({ billId: BillId, receiptNumber: ReceiptNumber, copy: z.boolean(), why: z.enum(RECEIPT_NOT_PRINTED_WHYS) }),
  }),
  ...runsWhenClosed,
};

/** Staff, no manager: a copy of an issued bill's receipt, marked COPY; the actor on the envelope is the audit. */
export const ReprintReceipt = {
  ...defineCommand({
    kind: 'reprint receipt',
    intent: "Print a copy of an issued bill's receipt, marked COPY, from the kiosk staff screen.",
    actorKinds: ['staff'],
    staff: COUNTER_GATE,
    schema: z.object({ billId: BillId }),
  }),
  ...runsWhenClosed,
};

/** When an outlet's kiosk prints a bill's receipt. */
export const ReceiptPrintingChoice = z.enum(RECEIPT_PRINTINGS);

/** The owner or the outlet's own manager, in the command centre: another outlet's is refused outside your outlets. */
export const SetReceiptPrinting = defineCommand({
  kind: 'set receipt printing',
  intent: "Set when an outlet's kiosk prints a bill's receipt: every bill once it is paid (with the cashback QR where the bill earns cashback), or only when staff ask for one. An outlet that never set it prints every bill.",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, printing: ReceiptPrintingChoice }),
});

export const receiptCommands = [RecordReceiptPrinted, RecordReceiptNotPrinted, ReprintReceipt, SetReceiptPrinting] as const;
