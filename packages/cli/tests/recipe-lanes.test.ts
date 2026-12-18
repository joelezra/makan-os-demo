import { describe, expect, it } from 'vitest';
import { featureChecks } from '../src/features.gen.ts';
import { recipeWorkers, startRecipeWorker } from '../src/recipe-lanes.ts';

/**
 * The real worker lanes on the first two recipes of the composed feature with
 * the fewest: two lanes, one recipe each, both holding as they do in
 * `pos <f> verify`'s full run (F10). Two, not all: each recipe opens PGlite
 * afresh for every line, and every recipe already runs through these lanes in
 * `pnpm features check`. How verdicts map back to recipes is verify.test.ts's.
 * A pending recipe (a shape PR's) does not hold yet, so it is left out.
 */
const holding = featureChecks.map((entry) => ({ name: entry.feature.name, recipes: entry.recipes.filter((r) => r.pending === undefined) }));
const smallest = holding.filter((entry) => entry.recipes.length > 1).reduce((a, b) => (b.recipes.length < a.recipes.length ? b : a));

describe('recipe worker lanes', () => {
  it('run each recipe in a worker thread of its own lane and answer its verdict', async () => {
    expect(await recipeWorkers(2)(smallest.name, smallest.recipes.slice(0, 2))).toEqual([{ held: true }, { held: true }]);
  }, 120_000);

  it('hand a lane to a fresh worker once its worker has run its share of recipes, start none after the last, and still answer every verdict', async () => {
    const counted = (started: { count: number }) => () => {
      started.count += 1;
      return startRecipeWorker();
    };
    const one = { count: 0 };
    const each = { count: 0 };
    const recipes = smallest.recipes.slice(0, 2);
    expect(await recipeWorkers(1, 2, counted(one))(smallest.name, recipes)).toEqual([{ held: true }, { held: true }]);
    expect(await recipeWorkers(1, 1, counted(each))(smallest.name, recipes)).toEqual([{ held: true }, { held: true }]);
    expect([one.count, each.count]).toEqual([1, 2]);
  }, 240_000);
});
