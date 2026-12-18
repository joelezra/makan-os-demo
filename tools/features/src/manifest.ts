import { readFileSync } from 'node:fs';
import { cliName, personalPaths, type AnySeam, type Registry } from '@makan/contracts';
import type { Finding } from './check.ts';

/**
 * The rules about what a feature declares, read from the registry (what
 * the types cannot check, or check only for a schema written in place):
 *
 *   F01 every feature folder registers a manifest of its own name, and every manifest has its folder
 *   T05 no personal() field in an event payload or a projection row, at run time (a schema built past the types)
 *   F07 command, event, projection and record names use CONTEXT.md's words, not its avoided terms
 *   F08 every scenario a seam declares is armable on its emulator
 *
 * Was `pos manifest audit` (rules 1, 3, 5 and 6); the CLI drives features,
 * this holds the repository to them.
 */
export interface AvoidedTerm {
  readonly term: string;
  readonly avoid: readonly string[];
}

/** The glossary's avoided terms, vendored from CONTEXT.md. */
export function avoidedTerms(): readonly AvoidedTerm[] {
  return (JSON.parse(readFileSync(new URL('../avoided-terms.json', import.meta.url), 'utf8')) as { terms: AvoidedTerm[] }).terms;
}

const entry = (feature: string) => `features/${feature}/domain/index.ts`;

/** F01's second half: folders and manifests name each other. */
export function namesRule(registry: Registry, folders: readonly string[]): readonly Finding[] {
  const registered = registry.features.map((feature) => feature.name);
  return [
    ...folders.filter((folder) => !registered.includes(folder)).map((folder): Finding => ({ rule: 'F01', file: `features/${folder}`, message: `registers no feature named '${folder}'`, fix: `export the manifest as \`feature\` from ${entry(folder)} with name '${folder}', then run \`pnpm features gen\`` })),
    ...registered.filter((name) => !folders.includes(name)).map((name): Finding => ({ rule: 'F01', file: 'packages/domain/src/features.gen.ts', message: `registers '${name}', which has no folder features/${name}`, fix: `name the manifest after its folder (features/<name>/domain/manifest.ts)` })),
  ];
}

/** T05: the log holds no personal data, checked on the schemas the registry holds (ADR 0005 Q5.2). */
export function personalRule(registry: Registry): readonly Finding[] {
  return registry.features.flatMap((feature) => [
    ...Object.values(feature.events).flatMap((event) =>
      personalPaths(event.payload).map((path): Finding => ({ rule: 'T05', file: entry(feature.name), message: `event '${event.kind}' holds the personal field ${path}`, fix: 'move the field to a record and carry its id in the event' })),
    ),
    ...feature.projections.flatMap((projection) =>
      personalPaths(projection.row).map((path): Finding => ({ rule: 'T05', file: entry(feature.name), message: `projection '${projection.name}' holds the personal field ${path} in its row`, fix: "join the record by id in the query layer (the manifest's `identity`)" })),
    ),
  ]);
}

/**
 * F07: names use the glossary's words. A word one term avoids that is itself a term (Department avoids "station", and Station is a term) is that term's word, not an avoided one;
 * so is one wholly inside a term the name spells (Token register avoids "lock", and "weight lock lifted" spells the term Weight lock), but not one that only overlaps it ("captured weight lock" still uses "captured weight").
 */
export function termsRule(registry: Registry, avoided: readonly AvoidedTerm[]): readonly Finding[] {
  const words = (name: string) => ` ${name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
  const terms = new Set(avoided.map(({ term }) => words(term)));
  const at = (text: string, part: string) => [...text.matchAll(new RegExp(`(?= ${part.trim()} )`, 'g'))].map((match) => match.index);
  const checked = avoided.map(({ term, avoid }) => ({ term, avoid: avoid.filter((a) => !terms.has(words(a))).map((a) => ({ a, phrase: words(a) })) }));
  /** The name's avoided words: each spoken outside every term the name spells. */
  const avoidedIn = (name: string) => {
    const spoken = words(name);
    const spans = [...terms].flatMap((term) => at(spoken, term).map((start) => [start, start + term.length] as const));
    const uses = (phrase: string) => at(spoken, phrase).some((start) => !spans.some(([from, to]) => from <= start && start + phrase.length <= to));
    return checked.flatMap(({ term, avoid }) => avoid.filter(({ phrase }) => uses(phrase)).map(({ a }) => `'${a}' (say '${term}')`));
  };
  return registry.features.flatMap((feature) => {
    const names = [
      ...Object.keys(feature.commands).map((name) => ['command', name] as const),
      ...Object.keys(feature.events).map((name) => ['event', name] as const),
      ...feature.projections.map((p) => ['projection', p.name] as const),
      ...feature.records.map((r) => ['record', r.name] as const),
    ];
    return names.flatMap(([what, name]): Finding[] => {
      const hits = avoidedIn(name);
      return hits.length === 0 ? [] : [{ rule: 'F07', file: entry(feature.name), message: `${what} '${name}' uses an avoided term from CONTEXT.md: ${hits.join(', ')}`, fix: 'rename it with the glossary word' }];
    });
  });
}

/** F08: a drill can arm every scenario a seam declares, because its emulator scripts each one. */
export function scenariosRule(registry: Registry, emulatorSet: Readonly<Record<string, { arm(scenario: string): void } | undefined>>): readonly Finding[] {
  return registry.seams().flatMap((seam: AnySeam): Finding[] => {
    const file = `seams/${cliName(seam.name)}/emulator/index.ts`;
    const emulator = emulatorSet[seam.name];
    if (emulator === undefined) return [{ rule: 'F08', file, message: `the seam '${seam.name}' has no emulator`, fix: 'export `emulator = defineEmulator(...)` from it, then run `pnpm features gen`' }];
    return seam.scenarios.flatMap((scenario): Finding[] => {
      try {
        emulator.arm(scenario);
        return [];
      } catch {
        return [{ rule: 'F08', file, message: `the emulator of '${seam.name}' has no script for the scenario '${scenario}'`, fix: 'script it in the emulator, or drop it from the seam' }];
      }
    });
  });
}
