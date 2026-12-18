import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { Recipe } from './kit.ts';
import type { RecipeVerdict } from './recipe-run.ts';

/** A feature's recipes, each on its own fresh emulator, side by side: their verdicts in the recipes' order. */
export type RecipeLanes = (feature: string, recipes: readonly Recipe[]) => Promise<readonly RecipeVerdict[]>;

/** What a recipe worker (recipe-worker.ts) is asked: the recipe at this index of the feature's composed recipes. */
export interface RecipeJob {
  readonly feature: string;
  readonly index: number;
}

const RECIPES_PER_WORKER = 4;

/** A fresh recipe worker thread (recipe-worker.ts); recipeWorkers starts one for a lane's first recipe and after each it replaces. */
export function startRecipeWorker(): Worker {
  return new Worker(new URL('./recipe-worker.ts', import.meta.url));
}

/**
 * One worker thread per lane, as many lanes as CPUs: a recipe opens PGlite afresh for every line, so a feature's
 * recipes are bound by one CPU each, and crm's were most of `pnpm features check`. Each worker runs `pos` in its
 * own thread exactly as the in-process path does (recipe-run.ts); it reads the recipe from the generated
 * composition, so only the default registry runs here (main.ts). A worker that errors or exits, even between two
 * recipes, fails the recipe it held or is handed next and is replaced by a fresh one for the lane's next recipe, so a lane never waits on a dead thread. A worker that has run `recipesPerWorker` recipes is replaced too, so no lane holds more than a few recipes' memory (a worker keeps what its recipes' emulators held: bill-and-receipt's 42 recipes on one worker grew past 12 GB); a replacement starts only when the lane takes its next recipe, so no idle worker starts after the last.
 */
export function recipeWorkers(
  lanes: number = availableParallelism(),
  recipesPerWorker: number = RECIPES_PER_WORKER,
  start: () => Worker = startRecipeWorker,
): RecipeLanes {
  return async (feature, recipes) => {
    const verdicts: RecipeVerdict[] = [];
    let next = 0;
    const lane = async (): Promise<void> => {
      let failure: Error | undefined;
      const spawn = () => {
        failure = undefined;
        return start().on('error', (error: Error) => {
          failure = error;
        });
      };
      let worker: Worker | undefined;
      let ran = 0;
      try {
        for (let index = next++; index < recipes.length; index = next++) {
          worker ??= spawn();
          const answer = failure === undefined ? await ask(worker, { feature, index }) : { verdict: failedWith(failure), lost: true };
          verdicts[index] = answer.verdict;
          ran += 1;
          if (answer.lost || ran >= recipesPerWorker) {
            await worker.terminate();
            worker = undefined;
            ran = 0;
          }
        }
      } finally {
        await worker?.terminate();
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(lanes, recipes.length)) }, lane));
    return recipes.map((_, index) => verdicts[index] ?? { held: false, why: 'its recipe worker gave no verdict' });
  };
}

function failedWith(error: Error): RecipeVerdict {
  return { held: false, why: `its recipe worker failed: ${error.message}` };
}

/** The worker's verdict on the job, or a failed one if the worker errored or exited first (`lost`: it needs replacing). */
function ask(worker: Worker, job: RecipeJob): Promise<{ readonly verdict: RecipeVerdict; readonly lost: boolean }> {
  return new Promise((resolve) => {
    const settle = (verdict: RecipeVerdict, lost: boolean) => {
      worker.off('message', answered);
      worker.off('error', failed);
      worker.off('exit', exited);
      resolve({ verdict, lost });
    };
    const answered = (verdict: RecipeVerdict) => {
      settle(verdict, false);
    };
    const failed = (error: Error) => {
      settle(failedWith(error), true);
    };
    const exited = (code: number) => {
      settle({ held: false, why: `its recipe worker exited with code ${String(code)}` }, true);
    };
    worker.on('message', answered);
    worker.on('error', failed);
    worker.on('exit', exited);
    worker.postMessage(job);
  });
}
