import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { kitchenChecks } from './kitchen.check.ts';
import { recipes } from './recipes.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes. */
export const checks: FeatureChecks = { feature, checks: kitchenChecks, recipes, words };
