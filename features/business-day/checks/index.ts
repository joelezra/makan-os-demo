import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { autoClose, closeStyle, manualClose, settledAtClose } from './recipes.ts';
import { dayChecks } from './day.check.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes. */
export const checks = { feature, checks: dayChecks, recipes: [manualClose, autoClose, closeStyle, settledAtClose], words } satisfies FeatureChecks;
