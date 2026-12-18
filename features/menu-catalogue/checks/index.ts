import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { menuChecks } from './menu.check.ts';
import { basePricePer50g, ingredientByThePiece, itemCostHistory, itemTwoListings, menuReachesKiosk, noOptionsUntilMade, setUpTheMenu, siteMenu, soldOut, soupSpiceChoice } from './recipes.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes. */
export const checks = { feature, checks: menuChecks, recipes: [setUpTheMenu, menuReachesKiosk, soupSpiceChoice, basePricePer50g, soldOut, itemTwoListings, siteMenu, itemCostHistory, noOptionsUntilMade, ingredientByThePiece], words } satisfies FeatureChecks;
export { localNamesSteps, menuAtKioskStep, noSpiceBaseFiles, noSpiceBaseStep, riceLaterStep, sampleItemFiles, sampleMenuSteps } from './recipes.ts';
