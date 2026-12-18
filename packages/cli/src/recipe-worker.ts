import { parentPort } from 'node:worker_threads';
import { featureChecks } from './features.gen.ts';
import type { RecipeJob } from './recipe-lanes.ts';
import { runRecipe, type RecipeVerdict } from './recipe-run.ts';
import { runPos } from './showroom.ts';

/** A lane of recipe-lanes.ts: runs each recipe it is handed, through `pos` in this thread, and answers its verdict. */
async function verdictOf({ feature, index }: RecipeJob): Promise<RecipeVerdict> {
  const recipe = featureChecks.find((entry) => entry.feature.name === feature)?.recipes[index];
  return recipe === undefined ? { held: false, why: `no recipe ${String(index)} in ${feature}'s checks` } : runRecipe(recipe, runPos);
}

parentPort?.on('message', (job: RecipeJob) => {
  void verdictOf(job).then((verdict) => parentPort?.postMessage(verdict));
});
