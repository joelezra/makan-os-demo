import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readsPrinterInbox } from '@makan/cli/kit';
import { z } from 'zod';
import type { Finding } from './check.ts';
import type { Verified } from './verify.ts';
import { JOURNEY_ID, journeysGenJson, parseTable, parseVendored, type Journey, type ProposedJourney } from './journeys-table.ts';

/**
 * The journey bridge. The product (fnb-pos docs/spec/mvp.md) asks for the
 * journeys; `pnpm features journeys:sync` vendors its Journeys table as
 * ../journeys.fnb-pos.txt (journeys-table.ts), and the list here is read
 * from that copy; a feature's recipe declares
 * the one it proves (`journey: 'crm.sign-up-with-voucher'`), and `pos <f>
 * verify` runs it. So `pnpm features check` can say which approved journeys a
 * passing recipe proves and which none does yet (a report, not a finding:
 * the list holds journeys still to build, though fewer proven than the
 * committed `provenFloor` of ../journeys.floor.json is F11), and F09 holds every declared id to the
 * list and to its own feature, and its recipe to an assertion of the promise.
 * Where the table says a person sees a journey on a screen (its Surface and
 * User columns), F17 reports a proven one no test of that screen tags (screens.ts).
 */
export type { Journey, ProposedJourney } from './journeys-table.ts';

export const JOURNEYS_GEN = 'tools/features/journeys.gen.json';

const FloorFile = z.strictObject({ '//': z.string(), provenFloor: z.int().nonnegative() });

export interface JourneyList {
  /** The fnb-pos commit the table was vendored at. */
  readonly commit: string;
  readonly provenFloor: number;
  /** The table has the Surface and User columns, so every journey carries both. */
  readonly surfaces: boolean;
  /** The approved journeys: each counts as proven or not. */
  readonly journeys: readonly Journey[];
  /** Listed apart: not approved yet, so not counted. */
  readonly proposed: readonly ProposedJourney[];
}

/** Read at the boundary: a hand-edited copy or a malformed floor is a tool error (exit 2) whose message is one line. */
function read(name: string): string {
  return readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
}

/** The vendored table, its hash checked: a copy edited by hand throws. */
function vendoredCopy() {
  return parseVendored(read('journeys.fnb-pos.txt'));
}

/** The product's journeys and the proven floor. */
export function journeyList(): JourneyList {
  const copy = vendoredCopy();
  const { surfaces, approved, proposed } = parseTable(copy.table);
  const floorFile = 'tools/features/journeys.floor.json';
  let json: unknown;
  try {
    json = JSON.parse(read('journeys.floor.json'));
  } catch (error) {
    throw new Error(`${floorFile}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  const floor = FloorFile.safeParse(json);
  if (!floor.success) throw new Error(`${floorFile}: ${floor.error.issues.map((issue) => `${issue.path.join('.') || '(file)'}: ${issue.message}`).join('; ')}`);
  return { commit: copy.commit, provenFloor: floor.data.provenFloor, surfaces, journeys: approved, proposed };
}

/** The approved journeys. */
export function journeys(): readonly Journey[] {
  return journeyList().journeys;
}

/** tools/features/journeys.gen.json as `pnpm features gen` writes it (F02 holds the committed one to it). */
export function journeysGenerated(): { readonly path: string; readonly content: string } {
  return { path: JOURNEYS_GEN, content: journeysGenJson(vendoredCopy()) };
}

/** A recipe as a feature's checks entry declares it, read as Node runs it. */
export interface DeclaredRecipe {
  readonly feature: string;
  readonly recipe: string;
  readonly journey?: string;
  /** The journey a pending recipe will prove (R-022): F09 holds it to the list like a journey; it proves nothing yet. */
  readonly pending?: string;
  /** A step expects event kinds, a row, no such row, a printed document or a refusal: the recipe asserts what the journey promises, not only that its commands were accepted. */
  readonly asserts: boolean;
}

interface RecipeShape {
  readonly name: string;
  readonly journey?: string;
  readonly pending?: string;
  readonly steps?: readonly RecipeStepShape[];
}

interface RecipeStepShape {
  readonly line: string;
  readonly expect?: unknown;
  readonly events?: readonly string[];
  readonly row?: object;
  readonly noRow?: object;
  readonly printed?: unknown;
}

/**
 * The step asserts what the journey promises (F09): event kinds, a row, no such row, a refusal, or a document the printer inbox
 * shows (`printed` on another line proves nothing: @makan/cli/kit refuses it when the recipe loads, and a recipe built past
 * recipe() still proves nothing by it). `printed: 'nothing'` alone asserts nothing, since keyed on an event that never prints
 * it always holds: it counts only in a recipe that also holds a printed document, which asserts on its own.
 */
export function stepAsserts(step: RecipeStepShape): boolean {
  return (step.events?.length ?? 0) > 0 || step.row !== undefined || step.noRow !== undefined || (step.printed !== undefined && step.printed !== 'nothing' && readsPrinterInbox(step.line)) || typeof step.expect === 'object';
}

/** Every feature's recipes, from its checks entry (features/<f>/checks/index.ts, export `checks`). */
export async function declaredRecipes(root: string, files: readonly string[], features: readonly string[]): Promise<readonly DeclaredRecipe[]> {
  const lists = await Promise.all(
    features.map(async (feature) => {
      const entry = `features/${feature}/checks/index.ts`;
      if (!files.includes(entry)) return [];
      const module = (await import(pathToFileURL(join(root, entry)).href)) as { checks?: { recipes?: readonly RecipeShape[] } };
      return (module.checks?.recipes ?? []).map(
        (r): DeclaredRecipe => ({
          feature,
          recipe: r.name,
          ...(r.journey === undefined ? {} : { journey: r.journey }),
          ...(r.pending === undefined ? {} : { pending: r.pending }),
          asserts: (r.steps ?? []).some(stepAsserts),
        }),
      );
    }),
  );
  return lists.flat();
}

/** A recipe declared `pending: '<journey>'` (R-022): a shape PR's recipe, which will prove the journey once its logic lands. */
export interface PendingRecipe {
  readonly feature: string;
  readonly name: string;
  readonly journey: string;
}

/**
 * The declared pending recipes, the one answer to "does this tree hold a pending recipe": F15 fails `check` on each
 * (pendingRule), and `pnpm features pending` fails the gate's unit and browser jobs at once while one is declared,
 * since `check` cannot pass.
 */
export function pendingRecipes(declared: readonly DeclaredRecipe[]): readonly PendingRecipe[] {
  return declared.flatMap(({ feature, recipe, pending }) => (pending === undefined ? [] : [{ feature, name: recipe, journey: pending }]));
}

/** A pending recipe of an asked feature, and whether its run on the emulator held. */
export interface PendingRun extends PendingRecipe {
  readonly holds: boolean;
}

/**
 * F15: no recipe is pending (R-022). Each declared pending recipe of an asked feature is joined to its feature's verify
 * report, so the fix names the next step: `holds` when the run held. The gate's push tier lets pending recipes through
 * (`allowPending`, still listed); CI, the merge tier, never does.
 */
export function pendingRule(declared: readonly DeclaredRecipe[], reports: ReadonlyMap<string, Verified>, asked: readonly string[], allowPending: boolean): { readonly pending: readonly PendingRun[]; readonly findings: readonly Finding[] } {
  const holds = (feature: string, recipe: string) => {
    const report = reports.get(feature);
    return report !== undefined && !('broken' in report) && (report.recipes.pending ?? []).some((run) => run.name === recipe && run.holds);
  };
  const pending = pendingRecipes(declared)
    .filter((recipe) => asked.includes(recipe.feature))
    .map((recipe) => ({ ...recipe, holds: holds(recipe.feature, recipe.name) }));
  const findings: readonly Finding[] = allowPending
    ? []
    : pending.map(({ feature, name, journey, holds }) => ({
        rule: 'F15',
        file: `features/${feature}/checks/index.ts`,
        message: `recipe '${name}' is pending: it will prove '${journey}' and ${holds ? 'already holds' : 'does not hold yet'}`,
        fix: holds ? `turn \`pending: '${journey}'\` into \`journey: '${journey}'\`` : 'build the logic until the recipe holds, then turn `pending` into `journey`',
      }));
  return { pending, findings };
}

/** F09: a recipe proves a journey the product lists, of its own feature, and asserts its promise. */
export function journeyRule(declared: readonly DeclaredRecipe[], list: readonly Journey[]): readonly Finding[] {
  const ids = new Set(list.map((j) => j.id));
  return declared.flatMap(({ feature, recipe, journey: proves, pending, asserts }): Finding[] => {
    const journey = proves ?? pending;
    if (journey === undefined) return [];
    const file = `features/${feature}/checks/index.ts`;
    if (!ids.has(journey)) return [{ rule: 'F09', file, message: `recipe '${recipe}' proves '${journey}', which ${JOURNEYS_GEN} does not list`, fix: 'use an id from tools/features/journeys.gen.json; a new journey goes in the Journeys table of fnb-pos docs/spec/mvp.md first, then `pnpm features journeys:sync`' }];
    if (JOURNEY_ID.exec(journey)?.[1] !== feature) return [{ rule: 'F09', file, message: `recipe '${recipe}' proves '${journey}', a journey of another feature`, fix: `prove it from that feature's recipes, or a ${feature}.* journey here` }];
    if (!asserts) return [{ rule: 'F09', file, message: `recipe '${recipe}' proves '${journey}' but asserts nothing it promises: commands accepted are not a journey held`, fix: 'give the step that keeps the promise `events: [...]` (kinds the answer emits), `row: {...}` (fields a shown row holds), `noRow: {...}` (fields no shown row holds), `printed: {...}` (what the printer put on paper; `printed: \'nothing\'` counts only beside one) or `expect: { refused }`' }];
    return [];
  });
}

export interface JourneyReport {
  readonly proven: readonly (Journey & { readonly recipe: string })[];
  readonly unproven: readonly Journey[];
}

/** Which journeys a passing recipe that asserts the promise proves; `passed` answers from each feature's verify run. */
export function journeyReport(declared: readonly DeclaredRecipe[], list: readonly Journey[], passed: (feature: string, recipe: string) => boolean): JourneyReport {
  const proof = (journey: Journey) => declared.find((d) => d.journey === journey.id && d.asserts && passed(d.feature, d.recipe));
  return {
    proven: list.flatMap((journey) => {
      const by = proof(journey);
      return by === undefined ? [] : [{ ...journey, recipe: `${by.feature}: ${by.recipe}` }];
    }),
    unproven: list.filter((journey) => proof(journey) === undefined),
  };
}

/** F11: passing recipes prove at least the committed floor of journeys, so a proof that stops holding is red, not a shorter report. */
export function floorRule(report: JourneyReport, floor: number): readonly Finding[] {
  if (report.proven.length >= floor) return [];
  return [
    {
      rule: 'F11',
      file: 'tools/features/journeys.floor.json',
      message: `${String(report.proven.length)} journeys proven by a passing recipe, below the committed floor of ${String(floor)} (provenFloor)`,
      fix: 'make the recipe that proved the missing journey pass and assert its promise again (the report lists the journeys not proven); lower provenFloor only when the product drops a journey',
    },
  ];
}
