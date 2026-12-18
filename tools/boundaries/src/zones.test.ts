import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ESLint, type Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import { LEGACY_MARK, LEGACY_PAGES, PAGES_COMPOSE_KIT, eslintBlocks, fixLine } from '../rules.ts';
import { probeFiles } from './probes.ts';
import { REPO_ROOT } from './repo.ts';
import { applies, sourceFiles, zonesOf } from './zones.ts';

/**
 * ce00842: a later `no-restricted-globals` block replaced an earlier one for
 * the same files, so the domain bans did not apply, and block order was held
 * by a comment. Zones make order irrelevant: every source file is in exactly
 * one zone (a new folder cannot sit outside the rules), and no two scoped
 * blocks of the real config configure the same rule for the same file.
 */
describe('ESLint zones', () => {
  it('every source file is in exactly one zone', () => {
    const misplaced = sourceFiles()
      .map((file) => ({ file, zones: zonesOf(file).map((zone) => zone.id) }))
      .filter(({ zones }) => zones.length !== 1)
      .map(({ file, zones }) => `V03: ${file} is in ${zones.join(' and ') || 'no zone'}. ${fixLine('V03')}`);
    expect(misplaced).toEqual([]);
  });

  it('no two blocks configure the same rule for the same file, on the repository and on the probes', async () => {
    const config = ((await import(join(REPO_ROOT, 'eslint.config.js'))) as { default: readonly Linter.Config[] }).default;
    const scoped = config.filter((block) => block.files !== undefined && block.rules !== undefined);
    const collisions = (files: readonly string[], blocks: readonly Linter.Config[]) =>
      files.flatMap((file) => {
        const setters = new Map<string, string[]>();
        blocks.forEach((block, i) => {
          if (applies(file, block)) for (const rule of Object.keys(block.rules ?? {})) setters.set(rule, [...(setters.get(rule) ?? []), block.name ?? `block ${String(i)}`]);
        });
        return [...setters].filter(([, by]) => by.length > 1).map(([rule, by]) => `V03: ${file}: ${rule} set by ${by.join(' and ')}. ${fixLine('V03')}`);
      });
    expect(collisions(sourceFiles(), scoped)).toEqual([]);
    expect(collisions(probeFiles().map((probe) => probe.file), eslintBlocks())).toEqual([]);
  });

  it('legacy pages only go: LEGACY_PAGES counts the marked pages, and each still breaks E07, so a page moved to the kit drops its mark', async () => {
    const marked = sourceFiles().filter((file) => readFileSync(join(REPO_ROOT, file), 'utf8').startsWith(`${LEGACY_MARK}\n`));
    const eslint = new ESLint({ cwd: REPO_ROOT, overrideConfigFile: true, overrideConfig: [{ files: ['**/*.ts', '**/*.tsx'], languageOptions: { parser: tseslint.parser }, linterOptions: { noInlineConfig: true }, rules: PAGES_COMPOSE_KIT }] });
    const clean = (marked.length === 0 ? [] : await eslint.lintFiles(marked)).filter((result) => !result.messages.some((message) => message.ruleId === 'no-restricted-syntax')).map((result) => result.filePath.slice(REPO_ROOT.length));
    expect(clean).toEqual([]);
    expect(marked.length).toBe(LEGACY_PAGES);
  });
});
