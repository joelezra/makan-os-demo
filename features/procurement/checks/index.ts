import { contactChecks } from './contacts.check.ts';
import { messageChecks } from './messages.check.ts';
import { orderChecks } from './order.check.ts';
import type { FeatureChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';
import { contactRecipes } from './contacts.recipes.ts';
import { orderRecipes } from './order.recipes.ts';
import { words } from './words.ts';

/** The checks surface entry, read by the CLI's generated features.gen.ts: the checks and the recipes that prove the order and supplier contact journeys. */
export const checks = {
  feature,
  checks: [...orderChecks, ...contactChecks, ...messageChecks],
  recipes: [...orderRecipes, ...contactRecipes],
  words,
  provenElsewhere: [
    { process: 'remove-ended-supplier-contacts', testFile: 'features/procurement/checks/contacts.recipes.ts', why: "It reacts only to a supplier's end, from WMS, and a check ends no real supplier; the supplier sign-in recipe ends Ah Seng and its signed-in contact's pass is turned away." },
  ],
} satisfies FeatureChecks;
