import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { outletChecks } from './outlets.check.ts';
import { bindStation, brandLogo, customHost, siteLogo, demoShop, emptyKioskRefused, kioskReplaced, liveSalesCount, marketInUse, outletAbroad, outletByHand, legalEntity, legalEntityOnBill, reportingHourMoves, singaporeMarket, stationUnbound, stockStation, testSalesKeptAside, wmsAloneEdition } from './recipes.ts';
import { words } from './words.ts';

export const checks = { feature, checks: outletChecks, recipes: [outletByHand, brandLogo, siteLogo, bindStation, singaporeMarket, marketInUse, outletAbroad, customHost, demoShop, kioskReplaced, liveSalesCount, testSalesKeptAside, emptyKioskRefused, stationUnbound, stockStation, legalEntity, legalEntityOnBill, reportingHourMoves, wmsAloneEdition], words } satisfies FeatureChecks;
export { ORCHARD_CASHIER, TRX_CASHIER, aCashierStation, aKiosk, aVoucherStation, anOutlet, anUnattendedStation, groupMarket, kmTestAtSteps, kmTestCashierSteps, kmTestEntranceSteps, orchardAtSteps, orchardCashierSteps, trxAtSteps, trxCashierSteps, trxEntranceSteps, trxKioskSteps, trxSteps, KM_TEST_CASHIER } from './outlets.check.ts';
export { closingsStep, demoShopSteps, groupClosingStep, operationsManagerStep, outletClosingStep, outletManagerStep } from './recipes.ts';
