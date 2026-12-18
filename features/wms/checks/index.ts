import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { setUpChecks } from './set-up.check.ts';
import { stockInChecks } from './stock-in.check.ts';
import { transferChecks } from './transfer.check.ts';
import { recipeAndMonthChecks } from './recipe-and-month.check.ts';
import { wasteAndDifferenceChecks } from './waste-and-difference.check.ts';
import { wastePhoneChecks } from './waste-phone.check.ts';
import { countChecks } from './count.check.ts';
import { locationCheckChecks } from './location-check.check.ts';
import { correctionChecks } from './correction.check.ts';
import { setUpRecipes } from './set-up.recipes.ts';
import { stockInRecipes } from './stock-in.recipes.ts';
import { salesRecipes } from './sales.recipes.ts';
import { transferRecipes } from './transfer.recipes.ts';
import { accountsChecks } from './accounts.check.ts';
import { accountsRecipes } from './accounts.recipes.ts';
import { stockMonthRecipes } from './stock-month.recipes.ts';
import { movementsExportRecipes } from './movements-export.recipes.ts';
import { wasteAndDifferenceRecipes } from './waste-and-difference.recipes.ts';
import { wastePhoneRecipes } from './waste-phone.recipes.ts';
import { countRecipes } from './count.recipes.ts';
import { correctionRecipes } from './correction.recipes.ts';
import { locationScopeRecipes } from './location-scope.recipes.ts';
import { words } from './words.ts';

export { locationManagers, locationScopeFiles, locationScopeSetUp } from './location-scope.recipes.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: it only gathers each area's checks and recipes, in order, so two areas' PRs never edit the same file. */
export const checks: FeatureChecks = { feature, checks: [...setUpChecks, ...stockInChecks, ...transferChecks, ...recipeAndMonthChecks, ...wasteAndDifferenceChecks, ...wastePhoneChecks, ...accountsChecks, ...countChecks, ...correctionChecks, ...locationCheckChecks], recipes: [...setUpRecipes, ...stockInRecipes, ...transferRecipes, ...locationScopeRecipes, ...wasteAndDifferenceRecipes, ...wastePhoneRecipes, ...accountsRecipes, ...stockMonthRecipes, ...movementsExportRecipes, ...salesRecipes, ...countRecipes, ...correctionRecipes], words };
