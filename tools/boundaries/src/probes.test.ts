import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ESLint, type Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import { registry } from '@makan/domain';
import { check } from '@makan/features-tool/check';
import { eslintRowOf, fixLine, rules, zones, type RuleRow } from '../rules.ts';
import { PROBE_ROOT, probeFiles } from './probes.ts';
import { REPO_ROOT } from './repo.ts';
import { reexports, type Cruised } from './reexports.ts';
import { removals } from './removals.ts';
import { zonesOf } from './zones.ts';

/**
 * Checks configured that enforced nothing (ce00842, the bare package names,
 * the store contract outside the include): each engine-checked rule must fire
 * on its probe, the smallest file that breaks it, and nothing may fire on a
 * `// probe: none` file. dependency-cruiser runs the real config file from
 * the probe tree; ESLint runs the real root eslint.config.js, so a later
 * block that switches a zone rule off silences its probe; `pnpm features
 * check` runs the real check over the tree.
 */
const P = 'tools/boundaries/probes/repo/';

function depcruise(cwd: string, output: 'json' | 'err-long'): string {
  const run = spawnSync(join(REPO_ROOT, 'node_modules/.bin/depcruise'), ['--config', join(REPO_ROOT, 'tools/boundaries/dependency-cruiser.mjs'), '--output-type', output, '.'], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.stdout === '') throw new Error(`dependency-cruiser printed nothing: ${run.stderr}`);
  return run.stdout;
}

function cruise(cwd: string): Cruised & { readonly summary: { readonly violations: readonly { from: string; rule: { name: string }; cycle?: { name: string }[] }[] } } {
  return JSON.parse(depcruise(cwd, 'json')) as ReturnType<typeof cruise>;
}

function cruisePrinted(cwd: string): Printed[] {
  return depcruise(cwd, 'err-long').trim().split(/\n\s*\n/).flatMap((block) => {
    const [head = '', ...body] = block.split('\n');
    const match = /^\s*error (\S+): (\S+)/.exec(head);
    return match?.[1] === undefined || match[2] === undefined ? [] : [{ file: match[2], id: match[1], engine: 'depcruise' as const, text: body.map((line) => line.trim()).join(' ') }];
  });
}

interface Printed {
  readonly file: string;
  readonly id: string;
  readonly engine: 'depcruise' | 'eslint';
  readonly text: string;
}

async function fired(): Promise<{ readonly found: ReadonlyMap<string, ReadonlySet<string>>; readonly printed: readonly Printed[] }> {
  const found = new Map<string, Set<string>>();
  const printed: Printed[] = [];
  const add = (file: string, id: string) => found.set(file, (found.get(file) ?? new Set()).add(id));

  const cruised = cruise(PROBE_ROOT);
  for (const v of cruised.summary.violations) {
    for (const file of [v.from, ...(v.cycle ?? []).map((c) => c.name)]) add(file, v.rule.name);
  }
  const cruisedPrinted = cruisePrinted(PROBE_ROOT);
  if (cruisedPrinted.length !== cruised.summary.violations.length) throw new Error(`read ${String(cruisedPrinted.length)} of the ${String(cruised.summary.violations.length)} violations dependency-cruiser printed`);
  printed.push(...cruisedPrinted);
  for (const { file } of reexports(PROBE_ROOT, cruised)) add(file, 'R12');
  for (const { file } of removals(PROBE_ROOT, probeFiles().map((probe) => probe.file))) add(file, 'V11');
  // The real registry's names (F04 reads crm's); the rules about this repository's own folders do not run here.
  for (const finding of (await check(PROBE_ROOT, { registry })).findings) add(finding.file, finding.rule);

  const config = ((await import(join(REPO_ROOT, 'eslint.config.js'))) as { default: readonly Linter.Config[] }).default;
  const eslint = new ESLint({
    cwd: PROBE_ROOT,
    overrideConfigFile: true,
    overrideConfig: [...config, { languageOptions: { parserOptions: { projectService: false, project: './tsconfig.json', tsconfigRootDir: PROBE_ROOT } } }],
  });
  const zoneRules = new Set(zones.flatMap((zone) => Object.values(zone.rules ?? {}).flatMap((entries) => Object.keys(entries))));
  for (const result of await eslint.lintFiles(['.'])) {
    const file = result.filePath.slice(PROBE_ROOT.length);
    for (const message of result.messages) {
      if (message.ruleId !== null && !zoneRules.has(message.ruleId)) continue;
      const id = message.ruleId === null ? undefined : zonesOf(file).map((zone) => eslintRowOf(zone, message.ruleId ?? '', message.message)).find((row) => row !== undefined);
      add(file, id ?? `unmapped ${message.ruleId ?? 'parse error'}: ${message.message}`);
      if (id !== undefined) printed.push({ file, id, engine: 'eslint', text: message.message });
    }
  }
  return { found, printed };
}

describe('every rule fires on its probe', async () => {
  const probes = probeFiles();
  const { found: got, printed } = await fired();

  it('every line dependency-cruiser and ESLint print on a probe names its rule id and what broke, then what to do instead (its row\'s fix)', () => {
    const half = printed.filter(({ id, engine, text }) => !text.replace(/\s+/g, ' ').endsWith(fixLine(id).replace(/\s+/g, ' ')) || (engine === 'eslint' && !text.includes(`${id}: `)));
    expect(half.map(({ file, engine, text }) => `${file} (${engine}): ${text}`)).toEqual([]);
    expect(new Set(printed.map(({ engine }) => engine))).toEqual(new Set(['depcruise', 'eslint']));
  });

  for (const probe of probes) {
    it(`${probe.file}: ${probe.expects.join(' ') || 'none'}`, () => {
      expect([...(got.get(probe.file) ?? [])].sort()).toEqual(probe.expects);
    });
  }

  it('every dependency-cruiser, ESLint and features-check check, and every check with a probe in the tree, is named by its probe', () => {
    const named = new Set(probes.flatMap((probe) => probe.expects));
    const inTree = rules.flatMap((row: RuleRow) => row.checks.flatMap((check) => (check.enforcer !== 'judgment' && (check.enforcer === 'depcruise' || check.enforcer === 'eslint' || check.probe.startsWith(P)) ? [{ id: row.id, probe: check.probe }] : [])));
    expect(inTree.filter((check) => !named.has(check.id)).map((check) => check.id)).toEqual([]);
    const pointed = inTree.filter((check) => !probes.some((probe) => `${P}${probe.file}` === check.probe && probe.expects.includes(check.id)));
    expect(pointed.map((check) => `${check.id}: ${check.probe}`)).toEqual([]);
  });

  it('no probe names a rule the table does not have', () => {
    const ids = new Set<string>(rules.map((row) => row.id));
    expect(probes.flatMap((probe) => probe.expects.filter((id) => !ids.has(id)).map((id) => `${probe.file}: ${id}`))).toEqual([]);
  });

  it("every tsc check's probe holds `@ts-expect-error <id>`, and every other probe exists", () => {
    const broken = rules.flatMap((row: RuleRow) =>
      row.checks.flatMap((check) => {
        if (check.enforcer === 'judgment') return check.why.trim() === '' ? [`${row.id}: a judgment rule names why no engine can check it`] : [];
        const path = join(REPO_ROOT, check.probe);
        if (!existsSync(path)) return [`${row.id}: ${check.probe} does not exist`];
        if (check.enforcer === 'tsc' && !new RegExp(`@ts-expect-error ${row.id}\\b`).test(readFileSync(path, 'utf8'))) return [`${row.id}: ${check.probe} has no @ts-expect-error ${row.id}`];
        return [];
      }),
    );
    expect(broken).toEqual([]);
  });
});

// Cruising the whole repository takes over 5 s on a CI runner.
describe('the repository', { timeout: 60_000 }, () => {
  it('re-exports neither reveal() nor the identity key (R12)', () => {
    expect(reexports(REPO_ROOT, cruise(REPO_ROOT)).map(({ file, of }) => `R12: ${file} re-exports ${of}. ${fixLine('R12')}`)).toEqual([]);
  });

  it('removes no event outside forget in a station event store adapter (V11)', () => {
    expect(removals(REPO_ROOT).map(({ file, line, what }) => `V11: ${file}:${String(line)} removes or overwrites with \`${what}\`. ${fixLine('V11')}`)).toEqual([]);
  });
});
