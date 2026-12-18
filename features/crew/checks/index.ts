import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { crewColleaguesRead, crewEnd, crewSignUp, crewUnlock } from './recipes.ts';
import { crewChecks } from './crew.check.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes. */
export const checks = { feature, checks: crewChecks, recipes: [crewSignUp, crewUnlock, crewColleaguesRead, crewEnd], words } satisfies FeatureChecks;
export { addLinkStep, ainaSteps } from './recipes.ts';
