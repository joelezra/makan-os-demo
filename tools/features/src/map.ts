import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Project } from 'ts-morph';
import ts from 'typescript';
import { cliName, pillarWords, seamVariable, type AnyFeature, type Registry } from '@makan/contracts';
import { layout, placementOf } from './layout.ts';
import { SOURCE_GLOBS, featureFolder, featureMap } from './model.ts';
import { journeys, type Journey } from './journeys.ts';
import { renderDomain } from './render.ts';
import { journeyPictures, showroomSources } from './showroom.ts';

/**
 * features/<f>/MAP.gen.md: everything derivable from code about one
 * feature, the first file an agent opens there. Written by `pnpm features
 * gen`, held current by `pnpm features check` (F02). FEATURE.md holds the
 * prose (who, why, the decisions) and is refreshed by the daily
 * /maintain-verification-skill run, never gated.
 *
 * Sources, each the authority for its part:
 *   - the file list and layout.json: the surfaces, their entries and files;
 *   - the feature's values entry (routes) and checks entry (checks and
 *     recipes), imported as they are, so the map shows what the command
 *     center composes and what `pos <f> verify` runs;
 *   - the registry: commands, events, records, projections, processes, seams
 *     (model.ts, with ts-morph for what only the source says);
 *   - tools/features/journeys.gen.json: the product's approved journeys of the feature,
 *     drawn as sequence diagrams from their recipes (showroom.ts);
 *   - the TypeScript parser: the e2e tests' titles.
 */
interface RouteDecl {
  readonly path: string;
  readonly access: string;
  readonly intent: string;
  readonly staffHome?: true;
}
interface RecipeStep {
  readonly line: string;
  readonly expect?: string | { readonly refused: string } | { readonly invalid: string } | { readonly unauthenticated: string };
  readonly capture?: Readonly<Record<string, string>>;
  readonly events?: readonly string[];
  readonly row?: object;
  readonly noRow?: object;
  readonly printed?: { readonly kind?: string; readonly trading?: string; readonly lines?: readonly object[] } | 'nothing';
  readonly stdin?: string;
}
interface Recipe {
  readonly name: string;
  readonly intent: string;
  readonly journey?: string;
  readonly files?: Readonly<Record<string, string>>;
  readonly steps: readonly RecipeStep[];
}
interface Checks {
  readonly checks: readonly { readonly name: string; readonly writes: boolean }[];
  readonly recipes: readonly Recipe[];
  readonly provenElsewhere?: readonly { readonly process: string; readonly testFile: string; readonly why: string }[];
}

/** An entry's named export, imported from the file as Node runs it; undefined when the feature has no such entry. */
async function exportOf<T>(root: string, files: readonly string[], path: string, name: string): Promise<T | undefined> {
  if (!files.includes(path)) return undefined;
  const module = (await import(pathToFileURL(join(root, path)).href)) as Readonly<Record<string, unknown>>;
  return module[name] as T | undefined;
}

/** `test('title', ...)` calls in a spec file. */
function journeyTitles(text: string): readonly string[] {
  const source = ts.createSourceFile('spec.ts', text, ts.ScriptTarget.Latest, true);
  const titles: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'test') {
      const [title] = node.arguments;
      if (title !== undefined && (ts.isStringLiteral(title) || ts.isNoSubstitutionTemplateLiteral(title))) titles.push(title.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return titles;
}

const code = (text: string) => `\`${text}\``;
const cell = (text: string) => text.replaceAll('|', '\\|');

function surfacesSection(feature: string, files: readonly string[]): readonly string[] {
  const surfaces = layout.roots['features']?.surfaces ?? {};
  const rows = Object.entries(surfaces).flatMap(([name, surface]) => {
    const own = files.flatMap((file) => {
      const placed = placementOf(file);
      return placed.kind === 'surface' && placed.unit === feature && placed.surface === name ? [{ file: file.slice(`features/${feature}/${name}/`.length), test: placed.test }] : [];
    });
    if (own.length === 0) return [];
    const code_ = own.filter((f) => !f.test).map((f) => f.file);
    const tests = own.filter((f) => f.test).length;
    const entries = surface.entries.filter((entry) => entry.includes('*') || code_.includes(entry)).map((entry) => code(`${name}/${entry}`));
    const compiled = [code(surface.project), ...(surface.testProject === undefined || tests === 0 ? [] : [`tests: ${code(surface.testProject)}`])].join(', ');
    return [`| ${name} | ${entries.join(', ') || '-'} | ${code_.join(', ') || '-'} | ${tests === 0 ? '-' : `${String(tests)} in ${code(`${name}/${layout.testDir}/`)}`} | ${compiled} |`];
  });
  return ['## Where things are', '', '| Surface | Entry | Files | Tests | Compiled by |', '|---|---|---|---|---|', ...rows];
}

function recipesSection(feature: string, recipes: readonly Recipe[]): readonly string[] {
  if (recipes.length === 0) return ['## Drive it by hand', '', '(no recipe yet: add one to `checks/`)'];
  return [
    '## Drive it by hand',
    '',
    `\`pnpm pos ${feature} verify\` runs every recipe on a fresh emulator, so these lines work as written. The emulator keeps its state in \`.pos/emulator\` between lines.`,
    ...recipes.flatMap((recipe) => {
      // A placeholder captured again later takes the new value from the next line on (verify does the same).
      const sources = new Map<string, { path: string; line: number }[]>();
      recipe.steps.forEach((step, i) => {
        for (const [name, path] of Object.entries(step.capture ?? {})) sources.set(name, [...(sources.get(name) ?? []), { path, line: i + 1 }]);
      });
      const captured = new Map(
        [...sources].map(([name, [first, ...later]]) => [
          name,
          `\`${first?.path ?? ''}\` of the answer to line ${String(first?.line)} (add \`--json\`)${later.map((s) => `, from line ${String(s.line + 1)} on \`${s.path}\` of line ${String(s.line)}`).join('')}`,
        ]),
      );
      const placeholders = [...new Set([...recipe.steps.map((step) => step.line).join(' ').matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? ''))];
      const explained = placeholders.map((name) => `${code(`<${name}>`)}: ${name === 'phone' ? 'a phone, as +60123456789' : (captured.get(name) ?? 'see the recipe')}`);
      const shown = (value: object) => code(JSON.stringify(value).replace(/\{(\w+)\}/g, '<$1>'));
      const printed = ({ kind, trading, lines = [] }: Exclude<RecipeStep['printed'], 'nothing' | undefined>) =>
        `prints a ${trading === undefined ? '' : `${trading} `}${kind ?? 'document'}${lines.length === 0 ? '' : ` holding, in order, ${lines.map(shown).join(', ')}`}`;
      const promised = recipe.steps.flatMap((step, i) => [
        ...(typeof step.expect === 'object' && 'refused' in step.expect ? [`line ${String(i + 1)} is refused ${code(step.expect.refused)}`] : []),
        ...(typeof step.expect === 'object' && 'invalid' in step.expect ? [`line ${String(i + 1)} is turned away as invalid: ${code(step.expect.invalid)}`] : []),
        ...(typeof step.expect === 'object' && 'unauthenticated' in step.expect ? [`line ${String(i + 1)} is not let in ${code(step.expect.unauthenticated)}`] : []),
        ...(step.events === undefined ? [] : [`line ${String(i + 1)} emits ${step.events.map(code).join(', ')}`]),
        ...(step.row === undefined ? [] : [`line ${String(i + 1)} lists a row holding ${shown(step.row)}`]),
        ...(step.noRow === undefined ? [] : [`line ${String(i + 1)} lists no row holding ${shown(step.noRow)}`]),
        ...(step.printed === undefined ? [] : [`line ${String(i + 1)} ${step.printed === 'nothing' ? 'prints nothing' : printed(step.printed)}`]),
      ]);
      return [
        '',
        `### ${recipe.name}`,
        '',
        recipe.intent,
        ...(recipe.journey === undefined ? [] : ['', `Proves the journey ${code(recipe.journey)}.`]),
        ...Object.entries(recipe.files ?? {}).flatMap(([name, text]) => ['', `${code(name)}, beside where you run the lines:`, '', '```json', text, '```']),
        '',
        '```sh',
        ...recipe.steps.map((step) => `${step.stdin === undefined ? '' : `printf '%s\\n' '${step.stdin.replaceAll("'", "'\\''")}' | `}pnpm pos ${step.line.replace(/\{(\w+)\}/g, '<$1>')} --emulator`),
        '```',
        ...(explained.length === 0 ? [] : ['', explained.join('. ') + '.']),
        ...(promised.length === 0 ? [] : ['', `What it asserts: ${promised.join('; ')}.`]),
      ];
    }),
  ];
}

function pagesSection(routes: Readonly<Record<string, RouteDecl>> | undefined): readonly string[] {
  if (routes === undefined) return [];
  return [
    '## Pages',
    '',
    'Routes are data in `domain/values.ts`; `ui/index.ts` binds a page to each.',
    '',
    '| Route | Path | Access | What it is |',
    '|---|---|---|---|',
    ...Object.entries(routes).map(([id, route]) => `| ${id} | ${code(route.path)} | ${route.access}${route.staffHome === true ? ', staff home' : ''} | ${cell(route.intent)} |`),
  ];
}

function checksSection(feature: string, checks: Checks | undefined): readonly string[] {
  if (checks === undefined) return [];
  return [
    `## Checks (\`pnpm pos ${feature} verify\`)`,
    '',
    'Typed by the manifest; a full run fails on any command, projection or process no passing check exercised.',
    '',
    ...checks.checks.map((check) => `- ${check.name}${check.writes ? '' : ' (reads only: runs on a read-only target too)'}`),
    ...((checks.provenElsewhere ?? []).length === 0
      ? []
      : ['', 'Proven elsewhere: no check can reach these processes by design, so a test proves each instead (F10).', '', ...(checks.provenElsewhere ?? []).map((entry) => `- ${code(entry.process)}: ${code(entry.testFile)}. ${entry.why}`)]),
  ];
}

/** The product's approved journeys of this feature (tools/features/journeys.gen.json), each with the recipe that claims to prove it; `pnpm features check` says which pass. */
function journeysSection(feature: string, list: readonly Journey[], recipes: readonly Recipe[]): readonly string[] {
  const own = list.filter((journey) => journey.id.startsWith(`${feature}.`));
  if (own.length === 0) return [];
  return [
    '## Journeys (the product\'s, from `tools/features/journeys.gen.json`)',
    '',
    '| Journey | What | Proved by |',
    '|---|---|---|',
    ...own.map((journey) => {
      const by = recipes.filter((recipe) => recipe.journey === journey.id).map((recipe) => recipe.name);
      return `| ${code(journey.id)} | ${cell(journey.name)} | ${by.length === 0 ? 'no recipe yet' : cell(by.join(', '))} |`;
    }),
  ];
}

function browserSection(feature: string, root: string, files: readonly string[]): readonly string[] {
  const specs = files.filter((file) => file.startsWith(`features/${feature}/e2e/`) && file.endsWith('.spec.ts')).sort();
  if (specs.length === 0) return [];
  return [
    '## In a browser (Playwright, 360 px and desktop: `pnpm e2e`)',
    '',
    ...specs.flatMap((spec) => journeyTitles(readFileSync(join(root, spec), 'utf8')).map((title) => `- ${code(spec.slice(`features/${feature}/`.length))}: ${title}`)),
  ];
}

async function seamsSection(feature: AnyFeature, root: string, files: readonly string[]): Promise<readonly string[]> {
  if (feature.seams.length === 0) return [];
  const lines = await Promise.all(
    feature.seams.map(async (seam) => {
      const folder = `seams/${cliName(seam.name)}`;
      const adapters = await exportOf<{ readonly real: Readonly<Record<string, unknown>> }>(root, files, `${folder}/adapters/index.ts`, 'adapters');
      const real = Object.keys(adapters?.real ?? {});
      return `- ${seam.name} (${code(`${folder}/`)}): scenarios ${seam.scenarios.join(', ')}; adapters emulator${real.map((name) => `, ${name}`).join('')} (${code(`${seamVariable(seam.name)}=<adapter>`)})`;
    }),
  );
  return ['## Seams', '', ...lines];
}

export async function featureMapMarkdown(root: string, files: readonly string[], registry: Registry, feature: AnyFeature, project: Project): Promise<string> {
  const name = feature.name;
  const routes = await exportOf<Readonly<Record<string, RouteDecl>>>(root, files, `features/${name}/domain/values.ts`, 'routes');
  const checks = await exportOf<Checks>(root, files, `features/${name}/checks/index.ts`, 'checks');
  const domain = featureMap(registry, feature, project, root);
  const sections: (readonly string[])[] = [
    [
      `<!-- GENERATED by \`pnpm features gen\` from the registry and features/${name}. Do not edit: \`pnpm features check\` (F02) fails when it is stale. What code cannot say is in FEATURE.md. -->`,
      `# ${name}`,
      '',
      feature.intent,
      '',
      `Pillar ${pillarWords(feature.pillar)}. Who it is for and why: [FEATURE.md](FEATURE.md). Its gate: \`pnpm pos ${name} verify --emulator\`.`,
    ],
    surfacesSection(name, files),
    journeysSection(name, journeys(), checks?.recipes ?? []),
    journeyPictures(await showroomSources(root, files, registry), name, journeys()),
    recipesSection(name, checks?.recipes ?? []),
    pagesSection(routes),
    checksSection(name, checks),
    browserSection(name, root, files),
    await seamsSection(feature, root, files),
    ['## Domain', '', `What \`${featureFolder(name)}\` declares, from the registry and the source.`, '', '```text', renderDomain(domain).trimEnd(), '```'],
  ];
  return `${sections.filter((section) => section.length > 0).map((section) => section.join('\n')).join('\n\n')}\n`;
}

/** The source files the domain half reads, parsed once (syntax only). */
export function sourceProject(root: string): Project {
  const project = new Project({ skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true, compilerOptions: { allowJs: false } });
  project.addSourceFilesAtPaths(SOURCE_GLOBS.map((glob) => (glob.startsWith('!') ? `!${join(root, glob.slice(1))}` : join(root, glob))));
  return project;
}
