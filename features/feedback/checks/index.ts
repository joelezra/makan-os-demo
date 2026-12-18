import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { feedbackChecks } from './feedback.check.ts';
import { feedbackByHand, githubByHand, testersByHand } from './recipes.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts. */
export const checks = { feature, checks: feedbackChecks, recipes: [feedbackByHand, githubByHand, testersByHand], words } satisfies FeatureChecks;
