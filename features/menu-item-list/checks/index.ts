import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { listChecks } from './list.check.ts';
import { categoryNames, codesByHand, sourceIdsByHand } from './recipes.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes. */
export const checks = { feature, checks: listChecks, recipes: [sourceIdsByHand, codesByHand, categoryNames], words } satisfies FeatureChecks;
