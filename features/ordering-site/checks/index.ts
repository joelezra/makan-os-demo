import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { orderChecks } from './order.check.ts';
import { paymentChecks } from './payment.check.ts';
import { recipes } from './recipes.ts';
import { settingsChecks } from './settings.check.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks in order, and the recipes. */
export const checks = { feature, checks: [...settingsChecks, ...orderChecks, ...paymentChecks], recipes, words } satisfies FeatureChecks;
export { onlineOrderFiles, onlineOrderWrites, paidOnlineOrderSteps } from './recipes.ts';
