import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import type { Journey, Surface, User } from './journeys-table.ts';

/**
 * F17, a report: an approved journey a passing recipe proves and a person sees
 * on a screen (its Surface in the Journeys table is not none) has a test tagged
 * `journey('<id>')` on that surface. The tags are read from the spec files
 * Playwright runs (packages/command-center/playwright.config.ts names the
 * same folders and suffixes); whether those tests pass is the browser jobs'
 * answer.
 */
type TestKind = 'station' | 'browser';

/** The test that shows each surface; a new Surface fails tsc here. */
const TEST_ON: Record<Surface, TestKind | null> = {
  'unattended station': 'station',
  'KDS display': 'station',
  'command center': 'browser',
  'customer page': 'browser',
  'member page': 'browser',
  none: null,
};

/** One journey a test tags, in the spec file that holds it. */
export interface ScreenTag {
  readonly file: string;
  readonly test: TestKind;
  readonly journey: string;
}

const SPEC = /^(packages\/command-center\/e2e|features\/[^/]+\/e2e)\/.+\.spec\.ts$/;

/** A spec file Playwright runs, by its project: station-web (`*.station.spec.ts`), dev and drills (none of a screen's), or a browser project. */
function testKindOf(file: string): TestKind | null {
  if (!SPEC.test(file) || /\.(dev|drill)\.spec\.ts$/.test(file)) return null;
  return file.endsWith('.station.spec.ts') ? 'station' : 'browser';
}

const SKIPPED = new Set(['skip', 'fixme', 'fail']);

/** A call to `test` or a chain rooted at it (`test.describe`): `skips` when a name on the chain is skip, fixme or fail. */
function testCallOf(node: ts.Node): 'runs' | 'skips' | undefined {
  if (!ts.isCallExpression(node)) return undefined;
  let callee: ts.Expression = node.expression;
  let skips = false;
  while (ts.isPropertyAccessExpression(callee)) {
    skips ||= SKIPPED.has(callee.name.text);
    callee = callee.expression;
  }
  if (!ts.isIdentifier(callee) || callee.text !== 'test') return undefined;
  return skips ? 'skips' : 'runs';
}

/**
 * The journeys a spec file's tests tag: `journey('<id>', ...)` with string-literal ids, a direct argument of a call to
 * `test` or a chain rooted at it (`test.describe`), with no skip, fixme or fail on that chain or on one around it.
 */
export function tagsIn(file: string, source: string): readonly ScreenTag[] {
  const test = testKindOf(file);
  if (test === null) return [];
  const tags: ScreenTag[] = [];
  const visit = (node: ts.Node, skipped: boolean): void => {
    const call = testCallOf(node);
    if (call === 'runs' && !skipped && ts.isCallExpression(node)) {
      for (const arg of node.arguments) {
        if (!ts.isCallExpression(arg) || !ts.isIdentifier(arg.expression) || arg.expression.text !== 'journey') continue;
        if (arg.arguments.length === 0 || !arg.arguments.every(ts.isStringLiteralLike)) continue;
        for (const id of arg.arguments) tags.push({ file, test, journey: id.text });
      }
    }
    ts.forEachChild(node, (child) => {
      visit(child, skipped || call === 'skips');
    });
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS), false);
  return tags;
}

/** Every tag in the spec files Playwright runs, read from `root`. */
export function screenTags(root: string, files: readonly string[]): readonly ScreenTag[] {
  return files.filter((file) => testKindOf(file) !== null && existsSync(join(root, file))).flatMap((file) => tagsIn(file, readFileSync(join(root, file), 'utf8')));
}

/** A journey a person sees on a screen. */
interface OnScreen {
  readonly id: string;
  readonly name: string;
  readonly surface: Exclude<Surface, 'none'>;
  readonly user: Exclude<User, 'none'>;
}

/** Without the Surface and User columns nothing is checked; with them, the proven journeys on a screen and which of them no test there tags. */
export type ScreenReport =
  | { readonly surfaces: false }
  | {
      readonly surfaces: true;
      readonly covered: number;
      /** Each with the spec files that tag it on the other surface, which do not count. */
      readonly uncovered: readonly (OnScreen & { readonly elsewhere: readonly string[] })[];
    };

/** F17 over the journeys a passing recipe proves. */
export function screenReport(surfaces: boolean, proven: readonly Journey[], tags: readonly ScreenTag[]): ScreenReport {
  if (!surfaces) return { surfaces: false };
  const onScreen = proven.flatMap(({ id, name, surface, user }): OnScreen[] => (surface === undefined || surface === 'none' ? [] : [{ id, name, surface, user }]));
  const uncovered = onScreen.flatMap((journey) => {
    const tagged = tags.filter((tag) => tag.journey === journey.id);
    if (tagged.some((tag) => tag.test === TEST_ON[journey.surface])) return [];
    return [{ ...journey, elsewhere: [...new Set(tagged.map((tag) => tag.file))].sort() }];
  });
  return { surfaces: true, covered: onScreen.length - uncovered.length, uncovered };
}

/** The report as `pnpm features check` prints it, after the journeys. */
export function screenLines(report: ScreenReport): readonly string[] {
  if (!report.surfaces) return ['screens: the vendored Journeys table has no Surface and User columns yet, so no journey is checked for a screen test (F17, report only)'];
  const { covered, uncovered } = report;
  return [
    `screens: ${String(covered)} of ${String(covered + uncovered.length)} approved journeys a passing recipe proves and a person sees on a screen have a test tagged with their id on that surface; ${String(uncovered.length)} have none (F17, report only)`,
    ...uncovered.map((j) => `  no screen test  ${j.id} (${j.surface}, ${j.user}): ${j.name}${j.elsewhere.length === 0 ? '' : ` - tagged only in ${j.elsewhere.join(', ')}, the wrong surface`}`),
  ];
}
