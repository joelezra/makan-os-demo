import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { gameChecks } from './game.check.ts';
import { recipes } from './recipes.ts';
import { words } from './words.ts';

export { aGame, aVisitor } from './game.check.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes. */
export const checks = { feature, checks: gameChecks, recipes, words } satisfies FeatureChecks;
