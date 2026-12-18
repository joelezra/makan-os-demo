import { relative } from 'node:path';
import { layout } from '@makan/features-tool/layout';
import { describe, expect, it } from 'vitest';
import { createVitest } from 'vitest/node';
import { fixLine } from '../rules.ts';
import { REPO_ROOT, repoFiles } from './repo.ts';

const CODE = /\.(c|m)?(t|j)sx?$/;

describe('docs hold prose, not code', () => {
  it('no code file under docs/ and no docs/design/*/sketch/: a design copy of the code goes stale and misleads', () => {
    const files = repoFiles().filter((file) => file.startsWith('docs/'));
    expect(files.filter((file) => CODE.test(file) || /^docs\/design\/[^/]+\/sketch\//.test(file)).map((file) => `V01: ${file} is code under docs/. ${fixLine('V01')}`)).toEqual([]);
  });
});

describe('vitest discovers every test file', () => {
  it('each *.test.ts and *.test.tsx in the repository is run by exactly one vitest project', async () => {
    const vitest = await createVitest({ watch: false, config: `${REPO_ROOT}vitest.config.ts`, root: REPO_ROOT });
    const runs = new Map<string, string[]>();
    try {
      for (const project of vitest.projects) {
        for (const file of (await project.globTestFiles()).testFiles) {
          const path = relative(REPO_ROOT, file);
          runs.set(path, [...(runs.get(path) ?? []), project.name]);
        }
      }
    } finally {
      await vitest.close();
    }
    const tests = repoFiles().filter((file) => /\.test\.tsx?$/.test(file));
    expect(tests.filter((file) => runs.get(file)?.length !== 1).map((file) => `V02: ${file} runs in ${runs.get(file)?.join(' and ') ?? 'no vitest project'}. ${fixLine('V02')}`)).toEqual([]);
    expect(tests.length).toBeGreaterThan(0);
  });
});

/** A Playwright testMatch or testIgnore: this repository writes them as regular expressions over the absolute path. */
type Pattern = RegExp | readonly RegExp[] | undefined;
interface PlaywrightConfig {
  readonly testMatch?: Pattern;
  readonly projects?: readonly { readonly name?: string; readonly testMatch?: Pattern; readonly testIgnore?: Pattern }[];
}
const hits = (pattern: Pattern, path: string): boolean => (pattern === undefined ? false : [pattern].flat().some((regex) => regex.test(path)));

describe('Playwright discovers every spec file', () => {
  it("each *.spec.ts outside the probe fixtures is matched by a project of packages/command-center/playwright.config.ts", async () => {
    const module = (await import(`${REPO_ROOT}packages/command-center/playwright.config.ts`)) as { default: PlaywrightConfig; ALL_PROJECTS: NonNullable<PlaywrightConfig['projects']> };
    const config = module.default;
    const projects = module.ALL_PROJECTS;
    const run = (file: string): boolean => projects.some((project) => hits(project.testMatch ?? config.testMatch, `${REPO_ROOT}${file}`) && !hits(project.testIgnore, `${REPO_ROOT}${file}`));
    const specs = repoFiles().filter((file) => file.endsWith('.spec.ts') && !layout.fixtures.some((fixture) => file.startsWith(fixture)));
    expect(specs.filter((file) => !run(file)).map((file) => `V02: ${file}: no Playwright project runs it (testMatch in packages/command-center/playwright.config.ts). ${fixLine('V02')}`)).toEqual([]);
    expect(specs.length).toBeGreaterThan(0);
  });
});
