import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { tallyByHand } from './recipes.ts';
import { tallyChecks } from './tally.check.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes. */
export const checks = { feature, checks: tallyChecks, recipes: [tallyByHand], words } satisfies FeatureChecks;
