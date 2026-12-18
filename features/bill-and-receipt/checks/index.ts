import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { billChecks } from './bill.check.ts';
import { refundChecks } from './refund.check.ts';
import { settlementChecks } from './settlement.check.ts';
import { tenderChecks } from './tender.check.ts';
import { receiptChecks } from './receipt.check.ts';
import { bowlOptions, bowlOptionsReceipt } from './option-recipes.ts';
import { buildTheBill, minimumWeight, pickVoucher, removeBowl, settingsByOwner, settingsReachKiosk, severalBowls, spiceWhereOffered } from './recipes.ts';
import { refundRecipes } from './refund-recipes.ts';
import { tenderRecipes } from './tender-recipes.ts';
import { receiptRecipes } from './receipt-recipes.ts';
import { voucherRecipes } from './voucher-recipes.ts';
import { closeRecipes } from './close-recipes.ts';
import { words } from './words.ts';

export { draftEndedStep, startDraftStep } from './recipes.ts';
export { paidOrderFiles, paidOrderSteps } from './tender-recipes.ts';
export { paidOptionsOrderFiles, paidOptionsOrderSteps } from './option-recipes.ts';
export { abandonedAt, noSettlementWhileParked, parkedBeforeTheClose, settleAgain, settledOnce, settlementFiles } from './settlement-steps.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes. */
// Annotated, not inferred: the inferred type of every check and recipe outgrew what tsc will write out (TS7056).
export const checks: FeatureChecks = { feature, checks: [...billChecks, ...tenderChecks, ...receiptChecks, ...refundChecks, ...settlementChecks], recipes: [minimumWeight, buildTheBill, settingsReachKiosk, settingsByOwner, pickVoucher, spiceWhereOffered, severalBowls, removeBowl, bowlOptions, bowlOptionsReceipt, ...tenderRecipes, ...voucherRecipes, ...receiptRecipes, ...closeRecipes, ...refundRecipes], words };
