import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Registry } from '@makan/contracts';
import type { Finding } from './check.ts';

const GLOSSARY = 'docs/glossary';

const KINDS = ['command', 'event', 'projection', 'record', 'refusal'] as const;

type GlossaryKind = (typeof KINDS)[number];

const HEADING: Readonly<Record<GlossaryKind, string>> = {
  command: 'Commands',
  event: 'Events',
  projection: 'Projections',
  record: 'Records',
  refusal: 'Refusals',
};
const KIND_OF = new Map(KINDS.map((kind) => [HEADING[kind], kind]));

/** Per feature, the names each kind has a row for. */
export type Glossary = ReadonlyMap<string, ReadonlyMap<GlossaryKind, ReadonlySet<string>>>;

/** The rows of glossary files: a `| \`name\` | ... |` row under `## Feature \`<feature>\`` and `### Commands` (Events, Projections, Records, Refusals). */
export function glossaryOf(texts: readonly string[]): Glossary {
  const glossary = new Map<string, Map<GlossaryKind, Set<string>>>();
  for (const text of texts) {
    let feature: string | undefined;
    let kind: GlossaryKind | undefined;
    for (const line of text.split('\n')) {
      const section = /^##\s+(.*)$/.exec(line);
      if (section !== null) {
        feature = /^Feature\s+`([a-z][a-z0-9-]*)`\s*$/.exec(section[1] ?? '')?.[1];
        kind = undefined;
        continue;
      }
      const sub = /^###\s+(\w+)\s*$/.exec(line);
      if (sub !== null) {
        kind = KIND_OF.get(sub[1] ?? '');
        continue;
      }
      if (/^#\s/.test(line)) {
        feature = undefined;
        kind = undefined;
        continue;
      }
      const row = /^\|\s*`([^`]+)`\s*\|/.exec(line);
      if (feature === undefined || kind === undefined || row?.[1] === undefined) continue;
      const kinds = glossary.get(feature) ?? new Map<GlossaryKind, Set<string>>();
      const names = kinds.get(kind) ?? new Set<string>();
      names.add(row[1]);
      kinds.set(kind, names);
      glossary.set(feature, kinds);
    }
  }
  return glossary;
}

/** The glossary of a repository: every Markdown file in docs/glossary. */
export function readGlossary(root: string): Glossary {
  const folder = join(root, GLOSSARY);
  if (!existsSync(folder)) return new Map();
  const files = readdirSync(folder).filter((name) => name.endsWith('.md')).sort();
  return glossaryOf(files.map((name) => readFileSync(join(folder, name), 'utf8')));
}

/**
 * F19: every command, event, projection, record and refusal a feature
 * declares has a row in the glossary, under its feature and its kind, so a
 * name lands only with its row and its meaning, where the naming owner
 * reviews it.
 */
export function glossaryRule(registry: Pick<Registry, 'features'>, glossary: Glossary): readonly Finding[] {
  return registry.features.flatMap((feature) => {
    const declared: readonly (readonly [GlossaryKind, string])[] = [
      ...Object.keys(feature.commands).map((name) => ['command', name] as const),
      ...Object.keys(feature.events).map((name) => ['event', name] as const),
      ...feature.projections.map((projection) => ['projection', projection.name] as const),
      ...feature.records.map((record) => ['record', record.name] as const),
      ...[...new Set(Object.values(feature.commands).flatMap((command) => command.refuses))].map((name) => ['refusal', name] as const),
    ];
    const rows = glossary.get(feature.name);
    return declared
      .filter(([kind, name]) => rows?.get(kind)?.has(name) !== true)
      .map(([kind, name]): Finding => ({
        rule: 'F19',
        file: `features/${feature.name}/domain/index.ts`,
        message: `${kind} '${name}' has no row in ${GLOSSARY}`,
        fix: `add the row \`| \`${name}\` | what it means |\` under \`## Feature \`${feature.name}\`\`, \`### ${HEADING[kind]}\` in its system's file in ${GLOSSARY}, for the naming owner to review`,
      }));
  });
}
