import type { FeatureChecks } from '@makan/cli/kit';
import { feature, recordOutletSales } from '../domain/index.ts';
import { bridgeChecks } from './bridge.check.ts';
import { testOutletMovesNoStock } from './recipes.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks, the recipe, and the bridge proven in the cloud. */
export const checks = {
  feature,
  checks: bridgeChecks,
  recipes: [testOutletMovesNoStock],
  words,
  provenElsewhere: [{ process: recordOutletSales.name, testFile: 'features/suite-sales/cloud/tests/bridge.test.ts', why: 'It reads live trading only, and the emulator trades as test; the cloud test closes a live outlet.' }],
} satisfies FeatureChecks;
