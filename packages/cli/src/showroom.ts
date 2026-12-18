import { main } from './main.ts';
import { typedIn } from './password.ts';
import type { RunPos } from './recipe-run.ts';

export { runRecipe, type RecipeRunOptions, type RecipeVerdict, type StepRun } from './recipe-run.ts';
export { featureChecks } from './features.gen.ts';
export { EMULATOR_GROUP } from './tree.ts';
export { EMULATOR_CARD_CODE_KEYS, EMULATOR_SECRET } from './targets/emulator.ts';

export const runPos: RunPos = async (argv, stdin) => {
  let out = '';
  let err = '';
  const code = await main(
    argv,
    {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
    undefined,
    stdin === undefined ? undefined : typedIn(stdin),
  );
  return { code, out, err };
};
