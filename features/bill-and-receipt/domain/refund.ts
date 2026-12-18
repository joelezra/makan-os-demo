import { z } from 'zod';
import { OPERATIONS_GATE, BillId, GROUP_KIND, OUTLET_ID_GATE, OUTLET_KIND, OutletId, RecordId, defineCommand, defineEvent } from '@makan/contracts';
import { SenAmount } from '../../menu-catalogue/domain/index.ts';
import { ReceiptNumber, TerminalRef } from './tender-commands.ts';
import { MOST_GRAMS } from './bill.values.ts';
import { PLAIN_REASON, REFUND_REASON_BOUNDS } from './refund.values.ts';

const SiteRefundReference = z.string().regex(/^[0-9A-Za-z-]{1,40}$/).brand<'SiteRefundReference'>();

/** Where the money went back, and the reference it went back under: the terminal's invoice number, or the acquirer site's reference (its format is not known yet: letters, digits and dashes). */
export const RefundMadeAt = z.discriminatedUnion('at', [z.object({ at: z.literal('terminal'), terminalInvoice: TerminalRef }), z.object({ at: z.literal('acquirer site'), reference: SiteRefundReference })]);

/** A reason on the group's refund reason list, as the owner wrote it. */
export const RefundReason = z.string().trim().min(1).max(REFUND_REASON_BOUNDS.mostChars).regex(PLAIN_REASON).brand<'RefundReason'>();

const LineQuantity = z.number().int().min(1).max(MOST_GRAMS);

const RefundLine = z.object({ lineId: RecordId, quantity: LineQuantity });

/** A line a refund took, with its share at the bill's figures. */
export const RefundedLine = z.object({ lineId: RecordId, quantity: LineQuantity, amount: SenAmount });

const MOST_LINES = 60;

export const SetRefundReasons = defineCommand({
  kind: 'set refund reasons',
  intent: "Set the group's refund reason list, every reason given each time: the reasons a manager picks from when recording a refund. Until it is set, the list is the default the code declares (refund.values.ts).",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ reasons: z.array(RefundReason).min(REFUND_REASON_BOUNDS.least).max(REFUND_REASON_BOUNDS.most) }),
});

/**
 * A refund the POS records, never makes (card-payment review G50, CP-11).
 * The X990 has no refund over ECR (its adapter's `refund` rejects), so the
 * money goes back on the terminal's own menu or in the acquirer's site, and
 * a manager records it here, decided in the cloud, where the role gate holds
 * and a bill's refunds are taken one at a time: the lines it repays, the
 * reason from the group's refund reason list, and the reference the terminal
 * or the site gave. The amount is replayed from the bill (refund.values.ts
 * `replayRefund`), never typed. A bill is never voided or edited: the refund
 * is its own record pointing at it, and the bill, its receipt number and its
 * figures stand (journey bill-and-receipt.refund-bill-stands). Joel's rules
 * (26 Nov): an owner or an outlet manager only, and the sum of a bill's
 * refunds never exceeds what the bill collected.
 */
export const RecordRefund = defineCommand({
  kind: 'record refund',
  intent: "Record a refund a manager made on the card terminal or in the acquirer's site, against the bill it repays: the lines it repays, a reason from the group's refund reason list, and the reference it was made under. The amount is replayed from the bill's figures; it moves no money, and a bill's refunds never add up to more than it collected.",
  actorKinds: ['staff'],
  staff: OUTLET_ID_GATE,
  schema: z.object({ outletId: OutletId, billId: BillId, lines: z.array(RefundLine).min(1).max(MOST_LINES), reason: RefundReason, madeAt: RefundMadeAt }),
});

export const RefundReasonsSet = defineEvent({
  kind: 'refund reasons set',
  version: 1,
  intent: "The group's refund reason list, as it now stands.",
  payload: z.object({ reasons: z.array(RefundReason) }),
  traits: GROUP_KIND,
});

export const RefundRecorded = defineEvent({
  kind: 'refund recorded',
  version: 1,
  intent: "A manager recorded a refund of a bill: the lines it repays with each one's share, what goes back in all, the reason, where it was made and its reference, and what the bill collected and had refunded before it. The manager is the event's actor; the bill stands.",
  payload: z.object({ refundId: RecordId, billId: BillId, receiptNumber: ReceiptNumber, lines: z.array(RefundedLine).min(1).max(MOST_LINES), amount: SenAmount, reason: RefundReason, madeAt: RefundMadeAt, collected: SenAmount, refundedBefore: SenAmount }),
  traits: OUTLET_KIND,
});
