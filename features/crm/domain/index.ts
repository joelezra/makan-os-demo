/**
 * crm's domain entry: with values.ts, the only files another feature or
 * another crm surface may import (rule R01). It exports the manifest as
 * `feature`, the fixed name the domain shell's generated features.gen.ts
 * reads, and the event kinds other pillars may consume (ADR 0005 B.4, B.6).
 * Commands, decider, records and projections stay inside the folder.
 */
export { manifest as feature } from './manifest.ts';
export { BillRewardsOffered, MemberJoined, MemberIdentified, VoucherHeld, VoucherIssued, VoucherRedeemed, ConsentRecorded, ConsentWithdrawn } from './events.ts';
export type { CrmEvent } from './events.ts';
export type { CardReleaseReason, MarketingChannel, OrderType, RevokeReason, VoucherReleaseReason } from './commands.ts';
// The offers foundation (design 3.13): an automatic offer's terms, and the offer decision an online order records.
export { AutomaticTerms, OfferDecision } from './commands.ts';
export type { AutomaticOfferRow, OfferUseRow } from './projections.ts';
export { AutomaticOfferPublished, OfferArchived } from './events.ts';
export { combiningRule, offerUse, offerUseByMember } from './projections.ts';
export { ChangeCrmSettings, ExportMembers, OfferBillRewards, GiveCardBack, GiveVoucherBack, HoldVoucher, IdentifyMember, KeepDraftHolds, RedeemCardAtPayment, RedeemVoucher, RedeemVoucherAtPayment } from './commands.ts';
export { crmSettings, member, memberVouchers, programme } from './projections.ts';
export type { CampaignResultsRow, CampaignRow, InviteRow, MembershipRow, OfferRow, OpenReferralRow, PrintRunRow, SignUpRow, VoucherRow } from './projections.ts';
export { memberRemoval, type MemberToRemove, type RemovalPlan, type RemovalRule } from './removal.ts';
export { identifyAtKiosk, type CloudCommandRun, type KioskIdentified } from './kiosk-identify.ts';
export { offerRewardsAtKiosk, offerRewardsCommandId, programmeNow, type KioskBill } from './kiosk-rewards.ts';
export { giveBackAtKiosk, holdAtKiosk, keepAtKiosk, redeemAtKiosk, redeemAtPaymentCommandId, vouchersAtKiosk, type CloudShowRun, type KioskAnswer, type KioskHeld, type KioskHold, type KioskRelease, type KioskVoucher } from './kiosk-vouchers.ts';
