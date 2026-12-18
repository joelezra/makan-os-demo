/**
 * The domain surface's entry: what the domain shell registers (the fixed
 * export `feature`) and the only file another feature or surface may import,
 * with values.ts (dependency-cruiser R01).
 */
export { manifest as feature } from './manifest.ts';
export { drafts, stationIdleTimes, minimumWeights, ordersWithoutABowl } from './projections.ts';
export { EndDraft, PickBase, PickSpice, ReviewOrder, SetItemCount, SetMinimumWeight, StartDraft, WeighBowl, type DiscountRemovalReason, type HeldVoucherTerms } from './commands.ts';
export { BasePicked, BowlAdded, BowlRemoved, LineAdded, LineQuantityChanged, LineRemoved, DraftEnded, DraftStarted, MinimumWeightSet, OrdersWithoutABowlSet } from './events.ts';
export { BillIssued, FailedPaymentLimitSet, PaymentConfirmed, PaymentAttempted, PaymentDeclined, TerminalCheckRecorded, TenderAttemptAbandoned, TenderAttemptParked } from './tender-events.ts';
export { draftPayments, failedPaymentLimits, taxRegistrations, tenderAttempts, voidOwed } from './tender-projections.ts';
export { StartTenderAttempt } from './tender-commands.ts';
export { billOfDraft } from './tender-price.ts';
export { cardCharge } from './card-charge.ts';
export { paymentFollowUps } from './after-the-terminal.ts';
export { cardVoid } from './after-the-terminal.ts';
export { endDraftsOfAClosedDay } from './reactions.ts';
export { CallNumber, FillPortion, MatchingKey, RailBrand, SaleDiscount, SaleLine, SaleServiceCharge, SaleTender, SaleTotals, schemeInFamily, SeriesReceipt, TenderFamily, TenderScheme } from './sale.ts';
export { issuedReceipts } from './receipt-projections.ts';
export { RecordRefund, RefundRecorded } from './refund.ts';
export { ReprintReceipt } from './receipt-commands.ts';
export { ReceiptPrintingSet, ReceiptReprintAsked } from './receipt-events.ts';
export { DEFAULT_RECEIPT_PRINTING, type ReceiptPrinting } from './receipt.values.ts';
export { CASHBACK_TO_COLLECT_WAIT_MS, RECEIPT_GIVE_UP_MS, cashbackToCollect, printReceipt } from './receipt-effect.ts';
export { ringgit, type CashbackToCollect } from './receipt-document.ts';
export { settlements } from './settlement-projections.ts';
export { SettlementAnswered, SettlementSent } from './settlement.ts';
export { legalEntityKeyOn, taxIdentityOn } from './tax-identity.ts';
