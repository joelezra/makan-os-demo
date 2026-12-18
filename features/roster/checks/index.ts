import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { rosterClockInOut, rosterCrewMemberEnded, rosterDutySwap, rosterLeave, rosterPublish } from './recipes.ts';
import { rosterChecks } from './roster.check.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes, each proving a roster journey but the last, which proves an ended crew member comes off the roster. */
export const checks = {
  feature,
  checks: rosterChecks,
  recipes: [rosterPublish, rosterClockInOut, rosterLeave, rosterDutySwap, rosterCrewMemberEnded],
  words,
  provenElsewhere: [
    { process: 'uncover-ended-crew-member', testFile: 'features/roster/checks/recipes.ts', why: "It reacts only to a crew member's end, from another feature, and a check touches no real crew member; the crew-member-ended recipe ends one with published duties and open offers." },
  ],
} satisfies FeatureChecks;
