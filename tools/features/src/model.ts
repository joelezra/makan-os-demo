import { dirname, relative, resolve, sep } from 'node:path';
import { Node, SyntaxKind, type CallExpression, type ObjectLiteralExpression, type Project, type SourceFile } from 'ts-morph';
import type { ZodType } from 'zod';
import { cliName, pillarWords, shapeOf, type AnyFeature, type ProjectionOrder, type Registry } from '@makan/contracts';

/**
 * The domain half of a feature's map (MAP.gen.md, map.ts) as data. Two
 * sources, joined by name:
 *   - the manifest (the registry), for everything declared: kinds, schemas,
 *     traits, seams, scenarios, records with identity and retention,
 *     projections and what they consume, processes and what they issue,
 *     each command's declared emits and refusals;
 *   - ts-morph over the source, for what only the code knows: the exported
 *     symbols as `file#Symbol`, each handler's `load` as text, the name a
 *     field's schema has in the folder (`RecordId`, `SourceTag`), each
 *     projection's key, which units (features, seams, shell files) import
 *     this feature's index.ts (importers). Consumers come from the other features' manifests.
 *
 * ts-morph reads syntax only (no type checker), so a map costs one parse of
 * the files it names.
 *
 * Deterministic: every list sorted, paths relative to the repo root with
 * forward slashes, no times, no absolute paths, schema fields in declaration
 * order. Same input, same bytes (research #36 s4 item 3: the card,
 * FEATURE.md, holds what cannot be derived; the map holds what can).
 */
export interface FeatureMap {
  readonly name: string;
  readonly pillar: string;
  readonly intent: string;
  readonly folder: string;
  readonly entry: string;
  readonly commands: readonly {
    readonly kind: string;
    readonly cli: string;
    readonly intent: string;
    readonly actorKinds: readonly string[];
    readonly fields: readonly FieldDoc[];
    readonly emits: readonly string[];
    readonly refuses: readonly string[];
    /** The handler's `load` as text, from ts-morph: which rows and records it decides on. */
    readonly state: string;
  }[];
  readonly events: readonly { readonly kind: string; readonly version: number; readonly intent: string; readonly scope: string; readonly traits: readonly string[]; readonly payload: readonly FieldDoc[] }[];
  readonly records: readonly { readonly name: string; readonly intent: string; readonly fields: readonly FieldDoc[]; readonly identity: readonly string[]; readonly retention: string }[];
  readonly projections: readonly { readonly name: string; readonly intent: string; readonly key: string; readonly order: ProjectionOrder; readonly consumes: readonly string[]; readonly row: readonly FieldDoc[]; readonly cli: string }[];
  readonly processes: readonly { readonly name: string; readonly intent: string; readonly on: readonly string[]; readonly seam: string | null; readonly scenarios: readonly string[]; readonly issues: readonly string[]; readonly cli: string | null }[];
  readonly decider: { readonly symbol: string; readonly refusals: readonly string[] };
  readonly consumes: readonly { readonly kind: string; readonly from: string }[];
  readonly consumers: readonly { readonly kind: string; readonly by: string }[];
  readonly importers: readonly string[];
  readonly symbols: readonly string[];
}

export interface FieldDoc {
  readonly name: string;
  readonly type: string;
  readonly optional: boolean;
  readonly personal: boolean;
}

/** Where a feature's domain lives, relative to the repo root. */
export const featureFolder = (name: string) => `features/${name}/domain`;

/** The source files a map reads: every package, feature, seam and tool source. */
export const SOURCE_GLOBS = ['packages/*/src/**/*.{ts,tsx}', 'features/*/*/**/*.{ts,tsx}', 'seams/*/*/**/*.ts', 'tools/*/src/**/*.ts', '!**/node_modules/**', '!**/dist/**', '!**/.tsbuild/**'];

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (items: Iterable<string>) => [...items].sort(byText);
const isTest = (path: string) => /(^|\/)tests\/|\.test\.tsx?$/.test(path);

export function featureMap(registry: Registry, feature: AnyFeature, project: Project, repoRoot: string): FeatureMap {
  const rel = (path: string) => relative(repoRoot, path).split(sep).join('/');
  const folder = featureFolder(feature.name);
  const entry = `${folder}/index.ts`;
  const folderFiles = project.getSourceFiles().filter((file) => {
    const path = rel(file.getFilePath());
    return path.startsWith(`${folder}/`) && !isTest(path);
  });
  const fileNamed = (name: string) => folderFiles.find((file) => file.getBaseName() === name);

  const commands = Object.entries(feature.commands)
    .map(([kind, declared]) => ({
      kind,
      cli: cliName(kind),
      intent: declared.command.intent,
      actorKinds: [...declared.command.actorKinds],
      fields: fieldsOf(declared.command.schema, schemaNames(folderFiles, 'defineCommand', 'kind', kind, 'schema')),
      emits: [...declared.emits],
      refuses: [...declared.refuses],
      state: handlerLoad(fileNamed('decider.ts'), kind),
    }))
    .sort((a, b) => byText(a.cli, b.cli));

  const events = Object.values(feature.events)
    .map((event) => ({
      kind: event.kind,
      version: event.kindVersion,
      intent: event.intent,
      scope: event.traits.scope,
      traits: (['stationRaised', 'salePath', 'money'] as const).filter((trait) => event.traits[trait]),
      payload: fieldsOf(event.payload, schemaNames(folderFiles, 'defineEvent', 'kind', event.kind, 'payload')),
    }))
    .sort((a, b) => byText(a.kind, b.kind));

  const records = feature.records
    .map((record) => ({
      name: record.name,
      intent: record.intent,
      fields: fieldsOf(record.schema, schemaNames(folderFiles, 'defineRecord', 'name', record.name, 'schema')),
      identity: [...record.identity],
      retention:
        record.retention.kind === 'expires'
          ? `expires ${String(record.retention.hoursAfterLastWrite)} h after last write`
          : `until erased${record.retention.keepIdentityKeyOnErasure ? ', keep identity key' : ''}`,
    }))
    .sort((a, b) => byText(a.name, b.name));

  const projections = feature.projections
    .map((projection) => ({
      name: projection.name,
      intent: projection.intent,
      key: projectionKey(folderFiles, projection.name),
      order: projection.order,
      consumes: projection.consumes.map((kind) => kind.kind),
      row: fieldsOf(projection.row, schemaNames(folderFiles, 'defineProjection', 'name', projection.name, 'row')),
      cli: `pos ${feature.name} show ${projection.name}`,
    }))
    .sort((a, b) => byText(a.name, b.name));

  const processes = feature.processes
    .map((process) => ({
      name: process.name,
      intent: process.intent,
      on: process.on.map((kind) => kind.kind),
      seam: process.seam?.name ?? null,
      scenarios: [...(process.seam?.scenarios ?? [])],
      issues: process.issues.map((command) => command.kind),
      cli: process.seam === null ? null : `pos ${feature.name} drill ${process.name} --scenario <${process.seam.scenarios.join('|')}>`,
    }))
    .sort((a, b) => byText(a.name, b.name));

  const symbols = sorted(
    folderFiles
      .filter((file) => file.getBaseName() !== 'index.ts')
      .flatMap((file) => [...file.getExportedDeclarations().keys()].map((name) => `${file.getBaseName()}#${name}`)),
  );

  const ownKinds = new Set(Object.keys(feature.events));
  const definerOf = (kind: string) => registry.features.find((other) => kind in other.events)?.name ?? '(unknown)';

  return {
    name: feature.name,
    pillar: pillarWords(feature.pillar),
    intent: feature.intent,
    folder,
    entry,
    commands,
    events,
    records,
    projections,
    processes,
    decider: {
      symbol: symbols.find((symbol) => symbol.endsWith('#decider')) ?? '(none)',
      refusals: sorted(new Set(Object.values(feature.commands).flatMap((declared) => declared.refuses))),
    },
    consumes: feature.consumes.map((kind) => ({ kind: kind.kind, from: definerOf(kind.kind) })).sort((a, b) => byText(a.kind, b.kind)),
    consumers: registry.features
      .filter((other) => other.name !== feature.name)
      .flatMap((other) => other.consumes.filter((kind) => ownKinds.has(kind.kind)).map((kind) => ({ kind: kind.kind, by: other.name })))
      .sort((a, b) => byText(`${a.kind} ${a.by}`, `${b.kind} ${b.by}`)),
    importers: importersOf(project, resolve(repoRoot, entry), folder, rel),
    symbols,
  };
}

// --- fields ------------------------------------------------------------------

/** The fields of an object schema in declaration order, each typed by its name in the folder or by its zod shape. */
function fieldsOf(schema: ZodType, names: ReadonlyMap<string, string>): readonly FieldDoc[] {
  const shape = (schema._zod.def as { shape?: Readonly<Record<string, ZodType>> }).shape ?? {};
  return Object.entries(shape).map(([name, field]) => {
    const { optional, personal } = shapeOf(field);
    return { name, type: names.get(name) ?? typeText(field), optional, personal };
  });
}

interface Def {
  readonly type: string;
  readonly innerType?: ZodType;
  readonly in?: ZodType;
  readonly getter?: () => ZodType;
  readonly shape?: Readonly<Record<string, ZodType>>;
  readonly element?: ZodType;
  readonly options?: readonly ZodType[];
  readonly keyType?: ZodType;
  readonly valueType?: ZodType;
  readonly entries?: Readonly<Record<string, string | number>>;
  readonly values?: readonly unknown[];
}

/** A schema as a short type: `string`, `whatsapp | sms`, `{ a: string, b?: number }`, `string[]`, `T | null`. */
function typeText(schema: ZodType): string {
  const def = schema._zod.def as Def;
  switch (def.type) {
    case 'optional':
    case 'default':
    case 'prefault':
    case 'readonly':
    case 'catch':
    case 'nonoptional':
      return def.innerType ? typeText(def.innerType) : def.type;
    case 'nullable':
      return def.innerType ? `${typeText(def.innerType)} | null` : 'null';
    case 'pipe':
      return def.in ? typeText(def.in) : 'unknown';
    case 'lazy':
      return def.getter ? typeText(def.getter()) : 'unknown';
    case 'enum':
      return Object.values(def.entries ?? {}).map(String).join(' | ');
    case 'literal':
      return (def.values ?? []).map((value) => JSON.stringify(value)).join(' | ');
    case 'object': {
      const fields = Object.entries(def.shape ?? {}).map(([name, field]) => {
        const { optional, personal } = shapeOf(field);
        return `${name}${optional ? '?' : ''}: ${typeText(field)}${personal ? ' [personal]' : ''}`;
      });
      return fields.length === 0 ? '{}' : `{ ${fields.join(', ')} }`;
    }
    case 'array': {
      const element = def.element ? typeText(def.element) : 'unknown';
      return element.includes(' ') ? `(${element})[]` : `${element}[]`;
    }
    case 'union':
      return (def.options ?? []).map(typeText).join(' | ');
    case 'record':
      return `Record<${def.keyType ? typeText(def.keyType) : 'string'}, ${def.valueType ? typeText(def.valueType) : 'unknown'}>`;
    default:
      return def.type;
  }
}

// --- ts-morph ---------------------------------------------------------------------

/** `defineCommand({ kind: 'join', schema: z.object({ challengeId: RecordId, ... }) })` -> challengeId -> RecordId. */
function schemaNames(files: readonly SourceFile[], callee: string, idProperty: string, id: string, schemaProperty: string): ReadonlyMap<string, string> {
  for (const file of files) {
    for (const call of callsTo(file, callee)) {
      const spec = call.getArguments()[0];
      if (!Node.isObjectLiteralExpression(spec) || stringProperty(spec, idProperty) !== id) continue;
      const schema = resolveIdentifier(files, initializerOf(spec, schemaProperty));
      const shape = Node.isCallExpression(schema) && schema.getExpression().getText() === 'z.object' ? schema.getArguments()[0] : undefined;
      if (!Node.isObjectLiteralExpression(shape)) return new Map();
      const names = new Map<string, string>();
      for (const property of shape.getProperties()) {
        if (!Node.isPropertyAssignment(property)) continue;
        const named = schemaName(property.getInitializer()?.getText() ?? '');
        if (named !== undefined) names.set(property.getName(), named);
      }
      return names;
    }
  }
  return new Map();
}

/** `row: MemberRow` -> the initializer of `const MemberRow = z.object(...)` in the folder; anything else as it is. */
function resolveIdentifier(files: readonly SourceFile[], node: Node | undefined): Node | undefined {
  if (!Node.isIdentifier(node)) return node;
  for (const file of files) {
    const declaration = file.getVariableDeclaration(node.getText());
    if (declaration !== undefined) return declaration.getInitializer();
  }
  return node;
}

/**
 * The name a field's schema has in the folder: `personal(DayMonth).optional()`
 * -> `DayMonth`, `RecordId.nullable()` -> `RecordId | null`, `z.array(Instant)`
 * -> `Instant[]`. Anything built inline (`z.string()...`) has no name and is
 * printed from its zod shape instead. Optional is printed as `?` on the field.
 */
function schemaName(text: string): string | undefined {
  let current = text.trim();
  let nullable = false;
  for (;;) {
    const suffix = /^([\s\S]*)\.(optional|nullable)\(\)$/.exec(current);
    if (suffix?.[1] !== undefined) {
      nullable ||= suffix[2] === 'nullable';
      current = suffix[1].trim();
      continue;
    }
    const wrapper = /^personal\(([\s\S]*)\)$/.exec(current);
    if (wrapper?.[1] !== undefined) {
      current = wrapper[1].trim();
      continue;
    }
    break;
  }
  const array = /^z\.array\(([A-Z][A-Za-z0-9]*)\)$/.exec(current)?.[1];
  const name = array !== undefined ? `${array}[]` : /^[A-Z][A-Za-z0-9]*$/.test(current) ? current : undefined;
  return name === undefined ? undefined : `${name}${nullable ? ' | null' : ''}`;
}

/** decider.ts: `on('join', { load: (c) => ({ ... }), decide })` -> the load body, on one line. */
function handlerLoad(decider: SourceFile | undefined, kind: string): string {
  if (decider === undefined) return '(no decider.ts)';
  for (const call of callsTo(decider, 'on')) {
    const [name, spec] = call.getArguments();
    if (!Node.isStringLiteral(name) || name.getLiteralValue() !== kind || !Node.isObjectLiteralExpression(spec)) continue;
    const load = initializerOf(spec, 'load');
    const body = Node.isArrowFunction(load) ? load.getBody() : load;
    return body === undefined ? '(no load)' : oneLine(body.getText().replace(/^\(([\s\S]*)\)$/, '$1'));
  }
  return '(no handler)';
}

/** projections.ts: `keyOf: (event) => event.payload.memberId` -> `memberId`; `() => GROUP_ROW` -> `group`. */
function projectionKey(files: readonly SourceFile[], name: string): string {
  for (const file of files) {
    for (const call of callsTo(file, 'defineProjection')) {
      const spec = call.getArguments()[0];
      if (!Node.isObjectLiteralExpression(spec) || stringProperty(spec, 'name') !== name) continue;
      const text = initializerOf(spec, 'keyOf')?.getText() ?? '';
      if (text.includes('GROUP_ROW')) return 'group';
      return /payload\.(\w+)/.exec(text)?.[1] ?? oneLine(text);
    }
  }
  return '(unknown)';
}

/**
 * The units the importing files belong to, each once: a feature or seam by its
 * folder (`features/crm`), any other file by its path (a shell's generated
 * file). A file added to a unit that already imports leaves the list as it
 * was, so a map changes only when a new unit starts importing, and two pull
 * requests in other features do not both rewrite this feature's map.
 */
export function importingUnits(files: readonly string[]): readonly string[] {
  return sorted(new Set(files.map((file) => /^(?:features|seams)\/[^/]+(?=\/)/.exec(file)?.[0] ?? file)));
}

/** Units outside the folder that import the feature's entry (a relative path): the shells' generated files, other features and seams (importingUnits). */
function importersOf(project: Project, entryPath: string, folder: string, rel: (path: string) => string): readonly string[] {
  const found = new Set<string>();
  for (const file of project.getSourceFiles()) {
    const path = rel(file.getFilePath());
    if (path.startsWith(`${folder}/`)) continue;
    const specifiers = [...file.getImportDeclarations(), ...file.getExportDeclarations()].flatMap((d) => d.getModuleSpecifierValue() ?? []);
    const hits = specifiers.some((specifier) => specifier.startsWith('.') && resolve(dirname(file.getFilePath()), specifier) === entryPath);
    if (hits) found.add(path);
  }
  return importingUnits([...found]);
}

/** Each file's calls by callee text, read once: the map asks one file for many callees, and walking it each time was most of `features check`. */
const callsByCallee = new WeakMap<SourceFile, ReadonlyMap<string, readonly CallExpression[]>>();

function callsTo(file: SourceFile, callee: string): readonly CallExpression[] {
  let calls = callsByCallee.get(file);
  if (calls === undefined) {
    const grouped = new Map<string, CallExpression[]>();
    for (const call of file.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      const text = call.getExpression().getText();
      grouped.set(text, [...(grouped.get(text) ?? []), call]);
    }
    calls = grouped;
    callsByCallee.set(file, calls);
  }
  return calls.get(callee) ?? [];
}

function initializerOf(object: ObjectLiteralExpression, name: string): Node | undefined {
  const property = object.getProperty(name);
  if (Node.isPropertyAssignment(property)) return property.getInitializer();
  if (Node.isMethodDeclaration(property)) return property;
  return undefined;
}

function stringProperty(object: ObjectLiteralExpression, name: string): string | undefined {
  const value = initializerOf(object, name);
  return Node.isStringLiteral(value) || Node.isNoSubstitutionTemplateLiteral(value) ? value.getLiteralValue() : undefined;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/,\s*([}\])])/g, ' $1').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
}
