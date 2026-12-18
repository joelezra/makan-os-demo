import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ZodType } from 'zod';
import { recipeWords } from '@makan/cli/kit';
import { cliName, type AnyFeature, type Registry } from '@makan/contracts';
import type { Finding } from './check.ts';
import { stepAsserts, type Journey } from './journeys.ts';

type Does = string | { readonly who: string; readonly does: string };

interface Words {
  readonly title: string;
  readonly commands: Readonly<Record<string, Does>>;
  readonly events: Readonly<Record<string, string | { readonly says: string }>>;
  readonly projections: Readonly<Record<string, string | { readonly says: string; readonly screen?: string; readonly one?: string; readonly many?: string }>>;
  readonly fields: Readonly<Record<string, string | null>>;
  readonly values: Readonly<Record<string, string>>;
  readonly memberPass?: string;
}

interface RecipeShape {
  readonly name: string;
  readonly intent: string;
  readonly journey?: string;
  readonly files?: Readonly<Record<string, string>>;
  readonly steps: readonly { readonly line: string; readonly expect?: unknown; readonly events?: readonly string[]; readonly row?: object; readonly noRow?: object; readonly printed?: Printed; readonly capture?: Readonly<Record<string, string>> }[];
}

type Printed = { readonly kind?: string; readonly trading?: string; readonly lines?: readonly PrintedLine[] } | 'nothing';
type PrintedLine = { readonly kind: string; readonly text?: string; readonly size?: string; readonly left?: string; readonly right?: string; readonly data?: string };

interface ChecksShape {
  readonly recipes?: readonly RecipeShape[];
  readonly words?: Words;
}

export interface Showroom {
  readonly registry: Registry;
  readonly checks: ReadonlyMap<string, ChecksShape>;
  readonly routes: ReadonlyMap<string, Readonly<Record<string, { readonly path: string; readonly access?: string }>>>;
}

const SYSTEM = 'Makan OS';
const PHONE = "The customer's phone";
const MANAGER = 'The manager';
const STATION = 'The station';
const TESTER = 'The test system';

const asserts = (recipe: RecipeShape) => recipe.steps.some(stepAsserts);

export const showroomPath = (feature: string) => `features/${feature}/SHOWROOM.gen.json`;

async function exported<T>(root: string, files: readonly string[], path: string, name: string): Promise<T | undefined> {
  if (!files.includes(path)) return undefined;
  return ((await import(pathToFileURL(join(root, path)).href)) as Readonly<Record<string, T | undefined>>)[name];
}

export async function showroomSources(root: string, files: readonly string[], registry: Registry): Promise<Showroom> {
  const names = registry.features.map((feature) => feature.name);
  const checks = await Promise.all(names.map(async (name) => [name, (await exported<ChecksShape>(root, files, `features/${name}/checks/index.ts`, 'checks')) ?? {}] as const));
  const routes = await Promise.all(names.map(async (name) => [name, (await exported<Readonly<Record<string, { readonly path: string }>>>(root, files, `features/${name}/domain/values.ts`, 'routes')) ?? {}] as const));
  return { registry, checks: new Map(checks), routes: new Map(routes) };
}

const title = (id: string) => {
  const words = id.slice(id.indexOf('.') + 1).replaceAll('-', ' ');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

/** The word after `option` in a line's words, or undefined when the line does not name it. */
const wordAfter = (argv: readonly string[], option: string) => (argv.includes(option) ? argv[argv.indexOf(option) + 1] : undefined);

function actorOf(argv: readonly string[]): string | undefined {
  const as = argv[argv.indexOf('--as') + 1];
  if (!argv.includes('--as') || as === undefined) return argv.includes('--at-station') ? 'Staff at the counter' : undefined;
  if (as.startsWith('cashier')) return 'The cashier';
  if (as.startsWith('customer')) return 'A customer';
  if (as.startsWith('member')) return 'A member';
  if (as.startsWith('system')) return 'Makan OS';
  return argv.includes('--at-station') ? 'Staff at the counter' : MANAGER;
}

interface Step {
  readonly who: string;
  readonly does: string;
  readonly records: readonly string[];
  readonly promises: readonly string[];
  readonly screen?: string;
  readonly one?: string;
  readonly many?: string;
  readonly storage?: Readonly<Record<string, string>>;
  readonly place?: string;
  readonly phone?: boolean;
}

const lineSaid = (line: PrintedLine) => {
  if (line.kind === 'pair') return [line.left, line.right].filter((part) => part !== undefined).join(' ');
  if (line.kind === 'qr') return 'a QR code';
  if (line.kind === 'rule') return 'a rule';
  return `${line.text ?? 'text'}${line.size === undefined || line.size === 'normal' ? '' : ` (${line.size})`}`;
};
const printedSaid = (printed: Printed) => {
  if (printed === 'nothing') return 'Prints nothing';
  const { kind, trading, lines = [] } = printed;
  return `Prints a ${trading === undefined ? '' : `${trading} `}${kind ?? 'document'}${lines.length === 0 ? '' : ` holding, in order: ${lines.map(lineSaid).join(', ')}`}`;
};

const saysOf = (said: string | { readonly says: string } | undefined, kind: string) => (said === undefined ? kind : typeof said === 'string' ? said : said.says);

export function peopleOf(recipe: Pick<RecipeShape, 'intent' | 'steps'>): ReadonlyMap<string, string> {
  const named = new Set(recipe.intent.match(/\b[A-Z][a-z]+\b/g) ?? []);
  const people = new Map<string, string>();
  for (const step of recipe.steps) {
    for (const pass of step.line.match(/pass-[a-z]+-[\w-]*/g) ?? []) {
      const first = pass.split('-')[1] ?? '';
      const name = `${first.charAt(0).toUpperCase()}${first.slice(1)}`;
      if (named.has(name)) people.set(pass, name);
    }
  }
  for (const step of recipe.steps) {
    const pass = [...people.keys()].find((token) => step.line.includes(token));
    const challenge = /^\{(\w+)\}$/.exec(wordAfter(recipeWords(step.line), '--challenge-id') ?? '')?.[1];
    if (pass === undefined || challenge === undefined) continue;
    const started = recipe.steps.find((other) => other.capture?.[challenge] !== undefined);
    const phone = /^\{phone\d*\}$/.exec(started === undefined ? '' : (wordAfter(recipeWords(started.line), '--phone') ?? ''))?.[0];
    const name = people.get(pass);
    if (phone !== undefined && name !== undefined) people.set(phone, name);
  }
  return people;
}

function stepOf(sources: Showroom, step: RecipeShape['steps'][number], people: ReadonlyMap<string, string> = new Map()): Step {
  const person = [...people].find(([token]) => step.line.includes(token))?.[1];
  const named = (made: Step): Step => (person !== undefined && (made.who === 'A customer' || made.who === 'A member') ? { ...made, who: person } : made);
  const argv = recipeWords(step.line);
  const [unit = '', verb = '', name = ''] = argv;
  const actor = actorOf(argv);
  const fallback = argv.includes('--station') ? STATION : MANAGER;
  const words = sources.checks.get(unit)?.words;
  const promises = [
    ...(step.events ?? []).map((kind) => saysOf(words?.events[kind], kind)),
    ...(typeof step.expect === 'object' && step.expect !== null && 'refused' in step.expect ? [`Refused: ${String(step.expect.refused)}`] : []),
    ...(typeof step.expect === 'object' && step.expect !== null && 'unauthenticated' in step.expect ? ['Not let in'] : []),
    ...(typeof step.expect === 'object' && step.expect !== null && 'invalid' in step.expect ? [`Turned away: ${String(step.expect.invalid)}`] : []),
    ...(step.expect === 'not allowed' ? ['Not allowed for them'] : []),
    ...(step.expect === 'unknown group' ? ['No such shop: nothing is made'] : []),
    ...(step.printed === undefined ? [] : [printedSaid(step.printed)]),
  ];
  if (unit === 'seam') {
    const device = `The ${sources.registry.seams().find((seam) => cliName(seam.name) === verb)?.name ?? verb.replaceAll('-', ' ')}`;
    const [, , op = '', value = ''] = argv;
    if (op === 'feed') return { who: device, does: `reads ${value}`, records: [], promises };
    if (op === 'arm') return { who: TESTER, does: `sets ${device.toLowerCase()} to ${value}`, records: [], promises };
    if (op === 'read') return { who: device, does: 'shows what it reads now', records: [], promises };
    if (op === 'inbox' && step.printed !== undefined) return { who: device, does: 'shows what it printed', records: [], promises };
    return { who: person === undefined ? PHONE : `${person}'s phone`, does: 'receives the code', records: [], promises };
  }
  if (verb === 'drill') return { who: TESTER, does: `makes the next attempt end as ${argv[argv.indexOf('--scenario') + 1] ?? 'a failure'}`, records: [], promises };
  if (verb === 'show') {
    const shown = words?.projections[name] ?? `looks at ${name}`;
    const limit = argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : undefined;
    const paging = [limit === undefined ? undefined : `${limit} at a time`, argv.includes('--after') ? 'the next page' : undefined].filter((part) => part !== undefined);
    const says = `${typeof shown === 'string' ? shown : shown.says}${paging.length === 0 ? '' : `, ${paging.join(', ')}`}`;
    const noun = typeof shown === 'string' || shown.one === undefined ? {} : { one: shown.one, many: shown.many ?? shown.one };
    const as = argv.includes('--as') ? argv[argv.indexOf('--as') + 1] : undefined;
    const pass = as?.startsWith('member:') === true ? as.slice('member:'.length) : undefined;
    const storage = pass === undefined || words?.memberPass === undefined ? undefined : { [words.memberPass]: pass };
    const declared = typeof shown === 'string' || shown.screen === undefined ? undefined : sources.routes.get(unit)?.[shown.screen];
    const screen = declared !== undefined && [...declared.path.matchAll(/:(\w+)/g)].every((param) => param[1] === 'groupId') ? declared.path : undefined;
    const place = typeof shown === 'string' ? undefined : shown.screen;
    return named({ who: actor ?? fallback, does: says, records: [], promises, ...(screen !== undefined && { screen, ...(place !== undefined && { place }), ...(declared?.access === 'public' && { phone: true }), ...(storage !== undefined && { storage }) }), ...noun });
  }
  const feature = sources.registry.feature(unit);
  const kind = Object.keys(feature?.commands ?? {}).find((k) => cliName(k) === verb);
  const does = kind === undefined ? undefined : words?.commands[kind];
  const declared = kind === undefined ? [] : (feature?.commands[kind]?.emits ?? []);
  const writes = step.expect === undefined || step.expect === 'accepted';
  const records = (!writes ? [] : step.events !== undefined && step.events.length > 0 ? step.events : declared.length <= 2 ? declared : []).map((event) => saysOf(words?.events[event], event));
  if (does === undefined) return named({ who: actor ?? fallback, does: verb.replaceAll('-', ' '), records, promises });
  return named(typeof does === 'string' ? { who: actor ?? fallback, does, records, promises } : { who: actor ?? does.who, does: does.does, records, promises });
}


export const setupOf = (steps: readonly Step[]) => {
  const first = steps.findIndex((step) => step.who !== MANAGER || step.promises.length > 0 || step.screen !== undefined);
  return first === -1 ? 0 : first;
};
const said = (text: string) => text.replace(/[;#]/g, ',').replace(/\s+/g, ' ').trim();
const screenOf = (step: Step) => {
  const name = (step.place ?? step.screen?.split('/').filter((part) => part !== '' && !part.startsWith(':')).at(-1) ?? 'screen').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return `${name.charAt(0).toUpperCase()}${name.slice(1).replaceAll('-', ' ')} page`;
};

export function journeyDiagram(steps: readonly Step[]): string {
  const ids = new Map<string, string>();
  const declare: string[] = [];
  const idOf = (name: string, kind: 'actor' | 'participant') => {
    const known = ids.get(name);
    if (known !== undefined) return known;
    const id = `${kind === 'actor' ? 'A' : 'S'}${String(ids.size + 1)}`;
    ids.set(name, id);
    declare.push(`  ${kind} ${id} as ${said(name)}`);
    return id;
  };
  const setup = setupOf(steps);
  const first = steps[0];
  const head =
    setup === 0 || first === undefined
      ? []
      : ['  rect rgba(0, 0, 0, 0.05)', `  ${idOf(first.who, 'actor')}->>${idOf(SYSTEM, 'participant')}: sets things up, ${String(setup)} ${setup === 1 ? 'step' : 'steps'}`, '  end'];
  const lines = steps.slice(setup).flatMap((step) => {
    if (step.who === PHONE || step.who.endsWith("'s phone")) {
      const system = idOf(SYSTEM, 'participant');
      return [`  ${system}-->>${idOf(step.who, 'actor')}: sends the code`];
    }
    if (step.who === SYSTEM) {
      const system = idOf(SYSTEM, 'participant');
      return [`  Note over ${system}: ${said(step.does)}`, ...step.records.map((record) => `  Note over ${system}: ${said(record)}`)];
    }
    const who = idOf(step.who, 'actor');
    if (step.screen !== undefined) {
      const screen = idOf(screenOf(step), 'participant');
      return [`  ${who}->>${screen}: ${said(step.does)}`];
    }
    const system = idOf(SYSTEM, 'participant');
    return [`  ${who}->>${system}: ${said(step.does)}`, ...(step.records.length === 0 ? [] : [`  Note over ${system}: ${said(step.records.join(', '))}`])];
  });
  return ['sequenceDiagram', ...declare, ...head, ...lines].join('\n');
}

interface Def {
  readonly type: string;
  readonly innerType?: ZodType;
  readonly in?: ZodType;
  readonly getter?: () => ZodType;
  readonly shape?: Readonly<Record<string, ZodType>>;
  readonly element?: ZodType;
  readonly options?: readonly ZodType[];
  readonly entries?: Readonly<Record<string, string | number>>;
  readonly values?: readonly unknown[];
}

const defOf = (schema: ZodType): Def => schema._zod.def;

function unwrapped(schema: ZodType): ZodType {
  const def = defOf(schema);
  const inner = def.innerType ?? def.in ?? def.getter?.();
  return inner === undefined || !['optional', 'nullable', 'default', 'prefault', 'readonly', 'catch', 'nonoptional', 'pipe', 'lazy'].includes(def.type) ? schema : unwrapped(inner);
}

function literals(schema: ZodType): readonly (string | number | boolean)[] | undefined {
  const def = defOf(unwrapped(schema));
  if (def.type === 'enum') return Object.values(def.entries ?? {});
  if (def.type === 'literal') return (def.values ?? []).filter((value): value is string | number | boolean => ['string', 'number', 'boolean'].includes(typeof value));
  if (def.type === 'union') {
    const all = (def.options ?? []).map(literals);
    return all.every((list) => list !== undefined) ? all.flat() : undefined;
  }
  return undefined;
}

function fitting(options: readonly ZodType[], value: unknown): ZodType | undefined {
  const objects = options.map(unwrapped).filter((option) => defOf(option).type === 'object');
  return objects.find((option) =>
    Object.entries(defOf(option).shape ?? {}).every(([key, field]) => {
      const allowed = literals(field);
      return allowed === undefined || allowed.length !== 1 || (typeof value === 'object' && value !== null && (value as Record<string, unknown>)[key] === allowed[0]);
    }),
  );
}

function choices(schema: ZodType | undefined, value: unknown, path: string, out: Record<string, readonly (string | number | boolean)[]>): void {
  if (schema === undefined) return;
  const bare = unwrapped(schema);
  const def = defOf(bare);
  if (def.type === 'union' && typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const options = (def.options ?? []).map(unwrapped).filter((option) => defOf(option).type === 'object');
    for (const key of Object.keys(value)) {
      const kinds = options.map((option) => literals(defOf(option).shape?.[key] ?? bare)).filter((list) => list?.length === 1).flatMap((list) => list ?? []);
      if (kinds.length === options.length && kinds.length > 1) out[path === '' ? key : `${path}.${key}`] = [...new Set(kinds)];
    }
    choices(fitting(def.options ?? [], value), value, path, out);
    return;
  }
  if (def.type === 'object' && typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      const at = path === '' ? key : `${path}.${key}`;
      if (out[at] !== undefined) continue;
      choices(def.shape?.[key], item, at, out);
    }
    return;
  }
  if (def.type === 'array' && Array.isArray(value)) {
    value.forEach((item, i) => {
      choices(def.element, item, `${path}.${String(i)}`, out);
    });
    return;
  }
  const allowed = literals(bare);
  if (allowed !== undefined && allowed.length > 1) out[path] = allowed;
}

type Leaf = string | number | boolean;

function leaves(value: unknown, path = ''): readonly { readonly path: string; readonly value: Leaf }[] {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return [{ path, value }];
  if (Array.isArray(value)) return value.flatMap((item, i) => leaves(item, path === '' ? String(i) : `${path}.${String(i)}`));
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, item]) => leaves(item, path === '' ? key : `${path}.${key}`));
  return [];
}

const fieldKey = (path: string) => path.split('.').filter((part) => !/^\d+$/.test(part)).join('.');

/** The words the CLI gets (recipeWords) from the step that reads `file` with `--from`. */
const readerOf = (recipe: RecipeShape, file: string) => recipe.steps.map((step) => recipeWords(step.line)).find((argv) => wordAfter(argv, '--from') === file);

function inputsOf(sources: Showroom, recipe: RecipeShape) {
  return Object.entries(recipe.files ?? {}).flatMap(([file, text]) => {
    const reader = readerOf(recipe, file);
    if (reader === undefined) return [];
    const value = JSON.parse(text) as unknown;
    const [unit = '', verb = ''] = reader;
    const words = sources.checks.get(unit)?.words;
    const command = Object.entries(sources.registry.feature(unit)?.commands ?? {}).find(([kind]) => cliName(kind) === verb)?.[1].command;
    const found: Record<string, readonly Leaf[]> = {};
    choices(command?.schema, value, '', found);
    const fields = leaves(value).flatMap(({ path }) => {
      const label = words?.fields[fieldKey(path)];
      if (label === null) return [];
      const index = path.split('.').findLast((part) => /^\d+$/.test(part));
      const options = found[path]?.map((option) => ({ value: option, label: words?.values[String(option)] ?? String(option) }));
      return [{ path, label: `${label ?? fieldKey(path)}${index === undefined ? '' : ` ${String(Number(index) + 1)}`}`, ...(options !== undefined && { choices: options }) }];
    });
    const named = (from: unknown): string | undefined => (typeof from === 'object' && from !== null ? (from as Record<string, unknown>)['name'] : undefined) as string | undefined;
    const title = named(value) ?? named((value as Record<string, unknown> | null)?.['campaign']) ?? file.replace(/\.json$/, '');
    return [{ file, title, value, fields }];
  });
}

export function wordsRule(sources: Showroom): readonly Finding[] {
  return [...sources.checks].flatMap(([feature, checks]) =>
    (checks.recipes ?? []).flatMap((recipe) =>
      Object.entries(recipe.files ?? {}).flatMap(([file, text]) => {
        const reader = readerOf(recipe, file);
        if (reader === undefined) return [];
        const [unit = ''] = reader;
        const words = sources.checks.get(unit)?.words;
        const value = JSON.parse(text) as unknown;
        const command = Object.entries(sources.registry.feature(unit)?.commands ?? {}).find(([kind]) => cliName(kind) === reader[1])?.[1].command;
        const found: Record<string, readonly Leaf[]> = {};
        choices(command?.schema, value, '', found);
        const where = `features/${unit}/checks/words.ts`;
        const fields = leaves(value).map(({ path }) => fieldKey(path)).filter((key) => words?.fields[key] === undefined);
        const values = Object.values(found).flat().map(String).filter((option) => words?.values[option] === undefined);
        return [
          ...[...new Set(fields)].map((key): Finding => ({ rule: 'F13', file: where, message: `the field '${key}' of ${file} (recipe '${recipe.name}' of ${feature}) has no owner words`, fix: `add '${key}' to fields in ${where} (null hides an id the owner never sets)` })),
          ...[...new Set(values)].map((option): Finding => ({ rule: 'F13', file: where, message: `the choice '${option}' in ${file} (recipe '${recipe.name}' of ${feature}) has no owner words`, fix: `add '${option}' to values in ${where}` })),
        ];
      }),
    ),
  );
}

export function journeyPictures(sources: Showroom, feature: string, list: readonly Journey[]): readonly string[] {
  const recipes = sources.checks.get(feature)?.recipes ?? [];
  const pictured = list.flatMap((journey) => {
    const recipe = recipes.find((candidate) => candidate.journey === journey.id && asserts(candidate));
    return journey.id.startsWith(`${feature}.`) && recipe !== undefined ? [{ journey, steps: recipe.steps.map((step) => stepOf(sources, step, peopleOf(recipe))) }] : [];
  });
  if (pictured.length === 0) return [];
  return [
    '## Journeys as pictures',
    '',
    'Who acts, what they do, what the system records (the events each command declares) and which screen shows it, from the recipe that proves each journey, in the words of `checks/words.ts`.',
    ...pictured.flatMap(({ journey, steps }) => ['', `### ${journey.id}`, '', journey.name, '', '```mermaid', journeyDiagram(steps), '```']),
  ];
}

/** The feature's journeys for the showroom: the approved ones, then the proposed ones, marked so, which the showroom lists but never counts. */
export function showroomCatalog(sources: Showroom, feature: AnyFeature, list: readonly (Journey & { readonly proposed?: true })[]): string {
  const recipes = sources.checks.get(feature.name)?.recipes ?? [];
  const catalog = {
    contract: 1,
    feature: feature.name,
    title: sources.checks.get(feature.name)?.words?.title ?? feature.name,
    about: feature.intent,
    journeys: list
      .filter((journey) => journey.id.startsWith(`${feature.name}.`))
      .map((journey) => ({
        id: journey.id,
        title: title(journey.id),
        promises: [{ id: `${journey.id}.p1`, says: journey.name }],
        recipes: recipes
          .filter((recipe) => recipe.journey === journey.id && asserts(recipe))
          .map((recipe) => {
            const people = peopleOf(recipe);
            const steps = recipe.steps.map((step) => stepOf(sources, step, people));
            return { name: recipe.name, about: recipe.intent, steps, setup: setupOf(steps), inputs: inputsOf(sources, recipe), diagram: journeyDiagram(steps) };
          }),
        trace: { text: journey.id, paths: [`features/${feature.name}/checks`] },
        ...(journey.proposed === true && { proposed: true }),
      })),
  };
  return `${JSON.stringify(catalog, null, 2)}\n`;
}
