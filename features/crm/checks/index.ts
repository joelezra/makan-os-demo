import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { audienceChecks } from './audience.check.ts';
import { automaticOfferChecks } from './automatic-offers.check.ts';
import { campaignChecks } from './campaigns.check.ts';
import { cardHoldChecks } from './card-hold.check.ts';
import { cashbackChecks } from './cashback.check.ts';
import { cardChecks } from './cards.check.ts';
import { drawChecks } from './draws.check.ts';
import { gameRewardChecks } from './game.check.ts';
import { inviteChecks } from './invite.check.ts';
import { memberChecks } from './members.check.ts';
import { membershipChecks } from './membership.check.ts';
import { numberMemberChecks } from './number-members.check.ts';
import { redeemChecks } from './redeem.check.ts';
import { resultsChecks } from './results.check.ts';
import { automaticOfferByHand, catalogueRevision, eraseMember, countStart, cashbackTerms, eventQrCampaign, audienceCampaign, campaignResultsByHand, printRun, cashVoucherRun, cashCardRedeemed, voucherHistoryAtCounter, cardHistoryAtKiosk, cashCardResults, cashCardRefused, cashCardHeldElsewhere, cashCardStaysUsed, cashCardAfterAnOutage, cardResults, cardScanned, claimCard, cardAndJoining, cardOnly, identifyAtOutlet, outletAbroad, testOutletScan, inviteAFriend, referralOnSignUp, cashierCounter, luckyDraw, testOutletDraw, lunchOnly, oneRewardPerCampaign, oneRewardPerCampaignByVoucherQr, campaignPlacements, recruitmentOutlet, testOutletJoin, testOutletLift, testOutletReferral, memberEntersCampaign, weightedCampaignQr, memberLookup, memberNumberLookup, memberTierAndCashback, tierBadges, cardMascot, storeIcon, voucherImage, voucherLapses, memberPassByHand, redeemOnce, groupCountsItsMembers, memberLanguage, memberSignsUpAgain, sendFails, signUpByHand, signUpCodePage, signUpForMadeUpGroup, signUpFromHoarding, signUpThroughQrUtm, withdrawOneChannel, dailyCodeBudget, revealMemberDetails, revealMemberPhone, exportMembers, memberAtKiosk, kioskVoucherHeldElsewhere, kioskVoucherRedeemedAtPayment, kioskVoucherRefused, kioskVoucherHoldLapses, kioskVoucherPinnedWhilePaying, revokeEndsHold, revokeDuringPayment, revokedHeldVoucherRefusedElsewhere, cashCardKeptAlive, cashbackClaimedAfterPayment, tierCashback, rewardPromiseKept, programmeTiers, unlockLockedPhone, phoneLockedUntilTomorrow } from './recipes.ts';
import { signUpChecks } from './sign-up.check.ts';
import { voucherHoldChecks } from './voucher-hold.check.ts';
import { words } from './words.ts';
import { cardSignUps, signUps } from './crowds.ts';

export { cashbackProgrammeFiles, kioskVoucherLines, lunchPickupOfferFiles, memberWithOpeningVoucher, publishCashbackProgrammeStep, publishLunchPickupStep, publishSmallPickupStep } from './recipes.ts';

/**
 * crm's checks surface entry, read by the CLI's generated features.gen.ts:
 * `pos crm verify` runs the checks against the target, in this order, and
 * on the emulator the recipes too.
 */
// Annotated, not inferred: the inferred type of every check and recipe outgrew what tsc will write out (TS7056).
export const checks: FeatureChecks = { feature, checks: [...signUpChecks, ...campaignChecks, ...automaticOfferChecks, ...memberChecks, ...membershipChecks, ...numberMemberChecks, ...redeemChecks, ...inviteChecks, ...resultsChecks, ...cardHoldChecks, ...cashbackChecks, ...audienceChecks, ...drawChecks, ...cardChecks, ...voucherHoldChecks, ...gameRewardChecks], recipes: [automaticOfferByHand, signUpByHand, signUpCodePage, memberSignsUpAgain, memberLanguage, withdrawOneChannel, signUpFromHoarding, signUpForMadeUpGroup, signUpThroughQrUtm, groupCountsItsMembers, eraseMember, countStart, cashbackTerms, catalogueRevision, eventQrCampaign, memberPassByHand, memberEntersCampaign, weightedCampaignQr, identifyAtOutlet, outletAbroad, testOutletScan, redeemOnce, lunchOnly, inviteAFriend, referralOnSignUp, cashierCounter, campaignResultsByHand, voucherLapses, memberLookup, memberTierAndCashback, tierBadges, cardMascot, storeIcon, memberNumberLookup, voucherImage, audienceCampaign, luckyDraw, testOutletDraw, oneRewardPerCampaign, oneRewardPerCampaignByVoucherQr, campaignPlacements, recruitmentOutlet, testOutletJoin, testOutletLift, testOutletReferral, printRun, cashVoucherRun, cashCardRedeemed, voucherHistoryAtCounter, cardHistoryAtKiosk, cashCardResults, cashCardRefused, cashCardHeldElsewhere, cashCardStaysUsed, cashCardAfterAnOutage, claimCard, cardScanned, cardResults, cardAndJoining, cardOnly, sendFails, dailyCodeBudget, revealMemberDetails, revealMemberPhone, exportMembers, memberAtKiosk, kioskVoucherHeldElsewhere, kioskVoucherRedeemedAtPayment, kioskVoucherRefused, kioskVoucherHoldLapses, kioskVoucherPinnedWhilePaying, revokeEndsHold, revokeDuringPayment, revokedHeldVoucherRefusedElsewhere, cashCardKeptAlive, cashbackClaimedAfterPayment, tierCashback, rewardPromiseKept, programmeTiers, unlockLockedPhone, phoneLockedUntilTomorrow], words, crowds: [cardSignUps, signUps] };
