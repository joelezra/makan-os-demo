import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { poolChecks } from './pool.check.ts';
import { deleteToken, makeTokens, printStickers } from './recipes.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes. */
export const checks = { feature, checks: poolChecks, recipes: [makeTokens, deleteToken, printStickers], words } satisfies FeatureChecks;
