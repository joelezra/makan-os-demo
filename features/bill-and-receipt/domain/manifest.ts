import { z } from 'zod';
import { declareFeature, defineFeature, down, type UploadSale } from '@makan/contracts';
import { ApplyCard, ApplyVoucher, EndDraft, RecordVoucherAnswer, LiftWeightLock, RemoveCard, RemoveVoucher, WeighBowl, PickBase, PickOptions, PickSpice, RemoveBowl, ReviewOrder, SetItemCount, SetStationIdleTimes, SetMinimumWeight, SetOrdersWithoutABowl, StartDraft, commands } from './commands.ts';
import { decider } from './decider.ts';
import { BasePicked, CardApplied, BowlAdded, BowlRemoved, CardRemoved, VoucherApplied, VoucherRemoved, TariffUnitSet, DraftEnded, DraftStarted, StationIdleTimesSet, LineAdded, LineQuantityChanged, LineRemoved, MinimumWeightSet, OrderReviewed, OptionsPicked, OrdersWithoutABowlSet, SpicePicked, WeightLockLifted, WeightLocked, events } from './events.ts';
import { projections } from './projections.ts';
import { AbandonAttempt, ApplyTerminalCheck, RecordTerminalCheck, SetFailedPaymentLimit, SetTaxRegistration, ConfirmZeroBill, RecordRailAnswer, RecordRefusedAnswer, RecordVoidAnswer, ResolveAttempt, SendVoid, StartTenderAttempt } from './tender-commands.ts';
import { BillIssued, FailedPaymentLimitSet, TaxRegistrationSet, LateRailAnswerRecorded, PaymentAttempted, PaymentConfirmed, PaymentDeclined, PaymentNotSent, TenderAttemptAbandoned, TenderAttemptParked, TenderAttemptVoidNotConfirmed, TenderAttemptVoidSent, TenderAttemptVoided, RailAnswerRefused, TerminalCheckRecorded, TerminalCheckApplied, TerminalCheckNotApplied, VoucherRedeemRefused, VoucherRedeemConfirmed, VoucherGivenBack } from './tender-events.ts';
import { tenderProjections } from './tender-projections.ts';
import { RecordReceiptNotPrinted, RecordReceiptPrinted, ReprintReceipt, SetReceiptPrinting } from './receipt-commands.ts';
import { ReceiptNotPrinted, ReceiptPrinted, ReceiptPrintingSet, ReceiptReprintAsked } from './receipt-events.ts';
import { receiptProjections } from './receipt-projections.ts';
import { cardTerminal } from '../../../seams/card-terminal/port/index.ts';
import { cloudLink } from '../../../seams/cloud-link/port/index.ts';
import { printer } from '../../../seams/printer/port/index.ts';
import { lookUpCashbackToCollect, printReceipt } from './receipt-effect.ts';
import { giveBackVoucher, redeemVoucher } from './tell-crm.ts';
import { endDraftsOfAClosedDay } from './reactions.ts';
import { cardCharge } from './card-charge.ts';
import { abandonParkedAttempts, applyTerminalChecks, cardVoid, hearLateAnswer, hearLateVoid, sendOwedVoids, paymentFollowUps } from './after-the-terminal.ts';
import { PAYMENT_STARTED } from './tender.values.ts';
import { RecordRefund, RefundReasonsSet, RefundRecorded, SetRefundReasons } from './refund.ts';
import { refundProjections } from './refund-projections.ts';
import { RecordSettlementAnswer, SendSettlement, SettlementAnswered, SettlementSent } from './settlement.ts';
import { settlements } from './settlement-projections.ts';
import { cardSettlement, settleAtClose } from './settlement-at-close.ts';

/** Refusals every draft command shares: a draft this station does not hold, one already ended, and one whose weight is locked (lift it first). */
const ON_A_DRAFT = ['unknown draft', 'draft ended'] as const;
const WHILE_OPEN = [...ON_A_DRAFT, 'weight is locked'] as const;

export const declared = declareFeature(commands, events)({
  name: 'bill-and-receipt',
  pillar: 'POS',
  intent: 'A diner builds a bill at an unattended station and pays it: pick the base and spice and weigh each bowl, several on one order, add add-ons and drinks, every amount from the money engine; then card or QR, and the bill is issued only when the rail confirms.',
  commands: {
    'start draft': { command: StartDraft, emits: ['draft started'], refuses: [] },
    'pick base': { command: PickBase, emits: ['base picked'], refuses: [...WHILE_OPEN, 'not a base on the menu', 'sold out'] },
    'pick spice': { command: PickSpice, emits: ['spice picked'], refuses: [...WHILE_OPEN, 'not a spice on the menu', 'base offers no spice'] },
    'pick options': { command: PickOptions, emits: ['options picked'], refuses: [...WHILE_OPEN, 'no base picked', 'choice not allowed'] },
    'set item count': { command: SetItemCount, emits: ['line added', 'line quantity changed', 'line removed'], refuses: [...WHILE_OPEN, 'not an add-on or drink on the menu', 'sold out'] },
    'weigh bowl': { command: WeighBowl, emits: ['bowl added'], refuses: [...WHILE_OPEN, 'order holds the most bowls', 'no bowl on the scale', 'last bowl still on the scale', 'scale not steady', 'scale reading failed', 'bowl under minimum weight', 'no base picked', 'no spice picked', 'choice not allowed', 'sold out'] },
    'remove bowl': { command: RemoveBowl, emits: ['bowl removed'], refuses: [...WHILE_OPEN, 'unknown bowl'] },
    // 'no bowl on the order' where the outlet does not allow orders without a bowl; 'nothing on the order' where it does, and the order holds no line.
    'review order': { command: ReviewOrder, emits: ['order reviewed'], refuses: [...WHILE_OPEN, 'no bowl on the order', 'nothing on the order'] },
    'lift weight lock': { command: LiftWeightLock, emits: ['weight lock lifted'], refuses: [...ON_A_DRAFT, 'weight not locked', PAYMENT_STARTED] },
    'end draft': { command: EndDraft, emits: ['draft ended'], refuses: [...ON_A_DRAFT, PAYMENT_STARTED] },
    'set minimum weight': { command: SetMinimumWeight, emits: ['minimum weight set'], refuses: ['unknown outlet'] },
    'set orders without a bowl': { command: SetOrdersWithoutABowl, emits: ['orders without a bowl set'], refuses: ['unknown outlet'] },
    'set station idle times': { command: SetStationIdleTimes, emits: ['station idle times set'], refuses: ['unknown outlet'] },
    /**
     * A voucher or card goes on or off a draft with its weight locked too: the
     * bill sheet (Review) has "Change" and "Remove", and a card scan is taken
     * until payment starts (kiosk-vouchers section 1 step 8; cash-voucher-cards
     * section 1 step 2). It changes the discount, never the weighed bowl, so
     * these refuse ON_A_DRAFT, and 'payment started' while a tender attempt
     * holds the draft (payments T2): the discount is frozen with the amount asked.
     */
    'apply voucher': { command: ApplyVoucher, emits: ['voucher applied'], refuses: [...ON_A_DRAFT, PAYMENT_STARTED, 'not with a voucher card'] },
    'remove voucher': { command: RemoveVoucher, emits: ['voucher removed'], refuses: [...ON_A_DRAFT, PAYMENT_STARTED] },
    'apply card': { command: ApplyCard, emits: ['card applied'], refuses: [...ON_A_DRAFT, PAYMENT_STARTED, 'second card', 'not with a voucher'] },
    'remove card': { command: RemoveCard, emits: ['card removed'], refuses: [...ON_A_DRAFT, PAYMENT_STARTED] },
    // Never refused: what CRM answered must reach the stream, or the station effect that tells CRM stops.
    'record voucher answer': { command: RecordVoucherAnswer, emits: ['voucher given back', 'voucher redeem confirmed', 'voucher redeem refused'], refuses: [] },
    // The tender (fnb-pos docs/spec/payments.md section 4). The draft's own
    // events ride the same appends: a confirmation makes the bill, and a
    // parked attempt that declines or is abandoned ends its draft (T1, T8).
    'set tax registration': { command: SetTaxRegistration, emits: ['tax registration set'], refuses: ['unknown outlet'] },
    'set failed payment limit': { command: SetFailedPaymentLimit, emits: ['failed payment limit set'], refuses: ['unknown outlet'] },
    'start tender attempt': { command: StartTenderAttempt, emits: ['payment attempted'], refuses: [...ON_A_DRAFT, 'weight not locked', 'attempt open', 'over the bill ceiling', 'due is zero', 'tax setting missing', 'no legal entity', 'terminal not live', 'discount not checked', 'void owed', 'clips do not match the bowls', 'no receipt letters'] },
    'record rail answer': {
      command: RecordRailAnswer,
      emits: ['payment confirmed', 'bill issued', 'payment declined', 'payment not sent', 'tender attempt parked', 'draft ended', 'late rail answer recorded'],
      refuses: ['unknown attempt', 'attempt closed', 'answer for another attempt'],
    },
    'resolve attempt': { command: ResolveAttempt, emits: ['payment confirmed', 'bill issued', 'payment declined', 'tender attempt parked', 'draft ended', 'late rail answer recorded'], refuses: ['unknown attempt', 'attempt closed', 'answer for another attempt'] },
    'abandon attempt': { command: AbandonAttempt, emits: ['tender attempt abandoned', 'draft ended'], refuses: ['unknown attempt', 'attempt closed', 'window not ended'] },
    'send void': { command: SendVoid, emits: ['tender attempt void sent'], refuses: ['unknown attempt', 'nothing to void', 'void already sent'] },
    'record void answer': { command: RecordVoidAnswer, emits: ['tender attempt voided', 'tender attempt void not confirmed'], refuses: ['unknown attempt', 'no void sent'] },
    'record refused answer': { command: RecordRefusedAnswer, emits: ['rail answer refused'], refuses: ['unknown attempt'] },
    // A manager's terminal check, what the card terminal itself shows (payments T7a, T9a): recorded in the command center, applied by the kiosk that holds the payment.
    'record terminal check': { command: RecordTerminalCheck, emits: ['terminal check recorded'], refuses: ['unknown outlet', 'unknown station', 'approval code required'] },
    'apply terminal check': { command: ApplyTerminalCheck, emits: ['terminal check applied', 'bill issued', 'terminal check not applied'], refuses: [] },
    // The receipt: the station's receipt effect prints a staff copy after `reprint receipt`
    // and settles it with one of the two device commands.
    'record receipt printed': { command: RecordReceiptPrinted, emits: ['receipt printed'], refuses: ['unknown bill'] },
    'record receipt not printed': { command: RecordReceiptNotPrinted, emits: ['receipt not printed'], refuses: ['unknown bill'] },
    'reprint receipt': { command: ReprintReceipt, emits: ['receipt reprint asked'], refuses: ['unknown bill'] },
    'set receipt printing': { command: SetReceiptPrinting, emits: ['receipt printing set'], refuses: ['unknown outlet'] },
    'confirm zero bill': { command: ConfirmZeroBill, emits: ['bill issued'], refuses: [...ON_A_DRAFT, 'weight not locked', 'attempt open', 'due is not zero', 'tax setting missing', 'no legal entity', 'discount not checked', 'clips do not match the bowls', 'no receipt letters'] },
    'set refund reasons': { command: SetRefundReasons, emits: ['refund reasons set'], refuses: ['refund reason named twice'] },
    'record refund': { command: RecordRefund, emits: ['refund recorded'], refuses: ['unknown outlet', 'unknown bill', 'unknown refund reason', 'nothing collected', 'unknown line', 'line named twice', 'line already refunded', 'part of a weighed bowl', 'more than the line holds'] },
    'send settlement': { command: SendSettlement, emits: ['settlement sent'], refuses: ['not the closed business day', 'settlement already sent', 'attempt open'] },
    'record settlement answer': { command: RecordSettlementAnswer, emits: ['settlement answered'], refuses: ['no settlement sent', 'settlement already answered'] },
  },
  events: {
    'draft started': DraftStarted,
    'base picked': BasePicked,
    'spice picked': SpicePicked,
    'options picked': OptionsPicked,
    'line added': LineAdded,
    'line quantity changed': LineQuantityChanged,
    'line removed': LineRemoved,
    'bowl added': BowlAdded,
    'bowl removed': BowlRemoved,
    'order reviewed': OrderReviewed,
    'weight locked': WeightLocked,
    'weight lock lifted': WeightLockLifted,
    'draft ended': DraftEnded,
    'minimum weight set': MinimumWeightSet,
    'tariff unit set': TariffUnitSet,
    'orders without a bowl set': OrdersWithoutABowlSet,
    'station idle times set': StationIdleTimesSet,
    'voucher applied': VoucherApplied,
    'voucher removed': VoucherRemoved,
    'card applied': CardApplied,
    'card removed': CardRemoved,
    'tax registration set': TaxRegistrationSet,
    'failed payment limit set': FailedPaymentLimitSet,
    'payment attempted': PaymentAttempted,
    'payment confirmed': PaymentConfirmed,
    'payment declined': PaymentDeclined,
    'payment not sent': PaymentNotSent,
    'tender attempt parked': TenderAttemptParked,
    'tender attempt abandoned': TenderAttemptAbandoned,
    'tender attempt void sent': TenderAttemptVoidSent,
    'tender attempt voided': TenderAttemptVoided,
    'tender attempt void not confirmed': TenderAttemptVoidNotConfirmed,
    'late rail answer recorded': LateRailAnswerRecorded,
    'rail answer refused': RailAnswerRefused,
    'terminal check recorded': TerminalCheckRecorded,
    'terminal check applied': TerminalCheckApplied,
    'terminal check not applied': TerminalCheckNotApplied,
    'bill issued': BillIssued,
    'voucher redeem refused': VoucherRedeemRefused,
    'voucher redeem confirmed': VoucherRedeemConfirmed,
    'voucher given back': VoucherGivenBack,
    'receipt printed': ReceiptPrinted,
    'receipt not printed': ReceiptNotPrinted,
    'receipt reprint asked': ReceiptReprintAsked,
    'receipt printing set': ReceiptPrintingSet,
    'refund reasons set': RefundReasonsSet,
    'refund recorded': RefundRecorded,
    'settlement sent': SettlementSent,
    'settlement answered': SettlementAnswered,
  },
});

/** Only the figure a kept-aside bill is listed by: a body that does not read gives no money. */
const BillWorth = z.object({ totals: z.object({ collected: z.number().int() }) });
const uploadSales: readonly UploadSale[] = [{ kind: BillIssued, senOf: (payload) => BillWorth.safeParse(payload).data?.totals.collected ?? null }];

export const manifest = defineFeature(declared, {
  decider,
  records: [],
  projections: [...projections, ...tenderProjections, paymentFollowUps, ...receiptProjections, ...refundProjections, settlements],
  processes: [],
  seams: [cardTerminal, cloudLink, printer],
  consumes: [],
  stationReactions: [endDraftsOfAClosedDay, abandonParkedAttempts, sendOwedVoids, applyTerminalChecks, settleAtClose],
  stationEffects: [cardCharge, cardVoid, hearLateAnswer, hearLateVoid, giveBackVoucher, redeemVoucher, lookUpCashbackToCollect, printReceipt, cardSettlement],
  toStations: [down(MinimumWeightSet), down(OrdersWithoutABowlSet), down(StationIdleTimesSet), down(TaxRegistrationSet), down(FailedPaymentLimitSet), down(ReceiptPrintingSet), down(TerminalCheckRecorded)],
  // What a kept-aside append is worth: the rounded total its bill collected (station-stream-epoch.md 10.9).
  uploadSales,
});
