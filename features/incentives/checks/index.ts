import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { incentivesChecks } from './incentives.check.ts';
import { recipes } from './recipes.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes, each proving an incentives journey. */
export const checks = {
  feature,
  checks: incentivesChecks,
  recipes,
  words,
  provenElsewhere: [
    { process: 'score-duty', testFile: 'features/incentives/checks/recipes.ts', why: "It reacts only to a crew member's clock-out, from another feature, and scores live outlets only, while a check's emulator trades as test; the duty-summary and month-close recipes clock out at a live outlet." },
    { process: 'settle-team-results', testFile: 'features/incentives/checks/recipes.ts', why: "It reacts only to a station closing its business day, from another feature, which reaches it from live outlets only, while a check's emulator trades as test; the duty-summary recipe closes a live outlet's day twice." },
  ],
} satisfies FeatureChecks;
