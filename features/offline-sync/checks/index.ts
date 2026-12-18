import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { menuChecks } from './menu.check.ts';
import { kioskSellsOffline } from './recipes.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks, the recipes, and the words. */
export const checks = { feature, checks: menuChecks, recipes: [kioskSellsOffline], words } satisfies FeatureChecks;
