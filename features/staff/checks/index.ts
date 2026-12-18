import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { recipes } from './recipes.ts';
import { staffChecks } from './staff.check.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes. */
export const checks = { feature, checks: staffChecks, recipes, words } satisfies FeatureChecks;

