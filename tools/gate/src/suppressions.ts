import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * V14, a suppression only falls. ESLint's bulk suppressions file,
 * `eslint-suppressions.json` at the repository root, holds the old breaches of
 * a new row by count, per file and ESLint rule: `{ file: { rule: { count } } }`.
 * The ESLint CLI applies it on every run: a file breaking a rule at most its
 * count passes, one breach more reports every breach of that rule in the file.
 * The gate adds the rest (lint.ts): a count above a file's breaches fails until
 * `pnpm lint --prune` lowers it, an entry for a file that is gone fails, as
 * does, on a full lint, one for a file no lint reaches, and the static tier (this file's script, `--base <ref>`) fails a count raised
 * or a key added against the base.
 */
export type Suppressions = Readonly<Record<string, Readonly<Record<string, { readonly count: number }>>>>;

export const SUPPRESSIONS_FILE = 'eslint-suppressions.json';

/** Per linted file, its error count per ESLint rule, suppressed ones included; a file with none is `{}`. */
export type Breaches = ReadonlyMap<string, Readonly<Record<string, number>>>;

/** A line that fails the run, or the parsed file. */
type Parsed = { readonly suppressions: Suppressions } | { readonly error: string };

/**
 * The suppressions in `text`, or why they cannot be read. A merge conflict
 * leaves markers, which never parse: whoever resolves it takes either side
 * whole and runs `pnpm lint --prune`, which lowers each count to the breaches
 * there are, so no count is ever merged by hand.
 */
export function parseSuppressions(text: string | null): Parsed {
  if (text === null) return { suppressions: {} };
  const conflict = /^(<{7}|={7}|>{7})( |$)/m.test(text);
  const why = conflict ? 'it holds merge conflict markers' : (() => {
    try {
      const parsed: unknown = JSON.parse(text);
      return wellFormed(parsed) ? null : 'it is not { file: { rule: { count } } } with whole counts above 0';
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  })();
  if (why !== null) return { error: `V14: ${SUPPRESSIONS_FILE} cannot be read (${why}): after a merge conflict take either side whole (git checkout --ours ${SUPPRESSIONS_FILE}, or --theirs), then run pnpm lint --prune` };
  return { suppressions: JSON.parse(text) as Suppressions };
}

function wellFormed(value: unknown): value is Suppressions {
  const isRecord = (item: unknown): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item);
  return isRecord(value) && Object.values(value).every((rules) => isRecord(rules) && Object.values(rules).every((entry) => isRecord(entry) && Number.isSafeInteger(entry['count']) && (entry['count'] as number) > 0));
}

export function readSuppressions(root: string): Parsed {
  const path = join(root, SUPPRESSIONS_FILE);
  return parseSuppressions(existsSync(path) ? readFileSync(path, 'utf8') : null);
}

/** The file as ESLint writes it: keys sorted, two spaces; an entry at 0 and a file with no entry left out. */
export function formatSuppressions(suppressions: Suppressions): string {
  const files = Object.keys(suppressions).sort().flatMap((file) => {
    const rules = Object.keys(suppressions[file] ?? {}).sort().filter((rule) => (suppressions[file]?.[rule]?.count ?? 0) > 0);
    return rules.length === 0 ? [] : [[file, Object.fromEntries(rules.map((rule) => [rule, { count: suppressions[file]?.[rule]?.count ?? 0 }]))] as const];
  });
  return `${JSON.stringify(Object.fromEntries(files), null, 2)}\n`;
}

export function writeSuppressions(root: string, suppressions: Suppressions): void {
  writeFileSync(join(root, SUPPRESSIONS_FILE), formatSuppressions(suppressions));
}

/**
 * What a lint finds wrong with the file, given the breaches of the files it
 * linted: a count above its file's breaches (prune it), a count below them
 * (ESLint reports every breach of that rule in the file), an entry for a file
 * that is gone, whatever the run linted, and with `full`, an entry for a file
 * no run linted: a dead entry for an ignored file would come back to life when
 * the ignore is lifted and silently suppress that many new breaches, and the
 * growth step never sees it, since the entry did not grow.
 */
export function suppressionFindings(suppressions: Suppressions, breaches: Breaches, full: boolean, exists: (file: string) => boolean): readonly string[] {
  const found: string[] = [];
  for (const [file, rules] of Object.entries(suppressions)) {
    const linted = breaches.get(file);
    if (linted === undefined) {
      if (full || !exists(file)) found.push(`V14: ${SUPPRESSIONS_FILE} holds ${file}, which ${exists(file) ? 'no lint reaches (ESLint ignores it)' : 'is gone (deleted or renamed)'}: run pnpm lint --prune`);
      continue;
    }
    for (const [rule, { count }] of Object.entries(rules)) {
      const now = linted[rule] ?? 0;
      if (now < count) found.push(`V14: ${file} now breaks ${rule} ${String(now)} times, its suppression says ${String(count)}: run pnpm lint --prune`);
      if (now > count) found.push(`V14: ${file} breaks ${rule} ${String(now)} times, its suppression allows ${String(count)}: fix the new breach (ESLint lists every one of them above); a suppression only falls`);
    }
  }
  return found;
}

/** `pnpm lint --prune` over a full lint: each count lowered to its file's breaches, never raised; an entry at 0, or for a file no run linted, removed. */
export function pruned(suppressions: Suppressions, breaches: Breaches): Suppressions {
  return Object.fromEntries(
    Object.entries(suppressions).map(([file, rules]) => {
      const linted = breaches.get(file);
      return [file, linted === undefined ? {} : Object.fromEntries(Object.entries(rules).map(([rule, { count }]) => [rule, { count: Math.min(count, linted[rule] ?? 0) }]))];
    }),
  );
}

/** `pnpm lint --suppress <rule>` over a full lint: that rule's entries become the breaches there are now, in every file; the other rules' stay. */
export function suppressed(suppressions: Suppressions, breaches: Breaches, rule: string): Suppressions {
  const next: Record<string, Record<string, { count: number }>> = Object.fromEntries(Object.entries(suppressions).map(([file, rules]) => [file, Object.fromEntries(Object.entries(rules).filter(([name]) => name !== rule))]));
  for (const [file, counts] of breaches) {
    const count = counts[rule] ?? 0;
    if (count > 0) next[file] = { ...next[file], [rule]: { count } };
  }
  return next;
}

/** A key of the file that grew against the base: a count raised (`from` the base's), or a key the base does not hold (`from` null). */
interface Growth {
  readonly file: string;
  readonly rule: string;
  readonly from: number | null;
  readonly to: number;
}

/**
 * The keys that grew against the base. A file git sees renamed (`renamedFrom`,
 * new path to old) keeps its old path's counts, so moving a suppressed file
 * grows nothing.
 */
function growth(base: Suppressions, head: Suppressions, renamedFrom: ReadonlyMap<string, string>): readonly Growth[] {
  return Object.entries(head).flatMap(([file, rules]) =>
    Object.entries(rules).flatMap(([rule, { count }]) => {
      const from = base[file]?.[rule]?.count ?? base[renamedFrom.get(file) ?? '']?.[rule]?.count ?? null;
      return from !== null && count <= from ? [] : [{ file, rule, from, to: count }];
    }),
  );
}

/** The repo's own ESLint plugin (eslint.boundaries.js): a row that lands with suppressions names its rule there, `boundaries/<name>`. */
const OWN_RULES = 'boundaries/';

/** What the base says about ESLint rules: its rule table's text (null: none git can read), the text of its ESLint config files, and the rules its suppressions file already holds. */
interface BaseRules {
  readonly table: string | null;
  readonly config: string;
  readonly suppressed: ReadonlySet<string>;
}

/**
 * Why an ESLint rule already exists on the base, or null when it is new
 * there. Only a new rule's growth can be its row's own PR: an old one's
 * entries would carry breaches the base already had of every row and config
 * block that turns it on (ESLint counts a suppression by rule), and a PR that
 * deletes or renames that owner still lands on a base that had it. So it is
 * judged on the base alone: a core or package rule is old on every base (a
 * preset such as typescript-eslint's turns rules on without naming them); a
 * rule of the repo's own plugin is old when the base's suppressions hold it or
 * its rule table or ESLint config names it; and with no rule table to read,
 * every rule is old.
 */
function oldOnBase(rule: string, base: BaseRules): string | null {
  if (base.table === null) return `the base has no ${RULES_TS} to read, so no rule counts as new`;
  if (!rule.startsWith(OWN_RULES)) return `${rule} is no rule of the repo's own plugin (${OWN_RULES}<name>): a core or package rule exists on every base, and a preset may turn it on`;
  if (base.suppressed.has(rule)) return `the base's ${SUPPRESSIONS_FILE} already suppresses ${rule}`;
  const quoted = new RegExp(`(['"\`])${rule.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}\\1`);
  if (quoted.test(base.table) || quoted.test(base.config)) return `the base's ${RULES_TS} or ESLint config already names ${rule}`;
  return null;
}

/**
 * Why a rule new to the base is not its own rows' PR, or null when it is:
 * some row of the head's rule table configures it, and every such row is new.
 * A row counts as old when the base's rule table names its id anywhere (a
 * comment too), so an old row that takes on a new rule, or renames its own,
 * cannot bring its old breaches in under that name.
 */
function rowsWhy(rule: string, rows: readonly string[], table: string): string | null {
  if (rows.length === 0) return `no row of ${RULES_TS} configures ${rule} at HEAD`;
  const old = rows.filter((row) => new RegExp(`(?<![\\w$])${row.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?![\\w$])`).test(table));
  return old.length === 0 ? null : `${rule} is configured at HEAD by ${old.join(', ')}, a row the base's ${RULES_TS} already names, so its entries could carry that row's old breaches`;
}

/** The line a growth fails the static tier with, and why its rule's growth is not excused. */
function growthLine({ file, rule, from, to }: Growth, base: string, why: string): string {
  const what = from === null ? `${file} gains a suppression of ${rule} (${String(to)}) that ${base} does not hold` : `${file} raises its suppression of ${rule} from ${String(from)} to ${String(to)} against ${base}`;
  return `V14: ${what}: a suppression only falls (${why}). Fix the breach instead; only a git rename of a suppressed file, or the PR that adds to ${RULES_TS} the row of a rule new to the base (${OWN_RULES}<name>, eslint.boundaries.js), adds to the file`;
}

const RULES_TS = 'tools/boundaries/rules.ts';

function git(root: string, args: readonly string[]): { readonly ok: boolean; readonly out: string } {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { ok: run.status === 0, out: run.stdout };
}

/** Per path changed since `commit` (working tree included) that git sees as a rename (`-M`), the path it had. */
function renamesSince(root: string, commit: string): ReadonlyMap<string, string> {
  const fields = git(root, ['diff', '-M', '--name-status', '-z', commit]).out.split('\0');
  const renamed = new Map<string, string>();
  for (let i = 0; i < fields.length; ) {
    const status = fields[i] ?? '';
    if (status.startsWith('R') || status.startsWith('C')) {
      if (status.startsWith('R')) renamed.set(fields[i + 2] ?? '', fields[i + 1] ?? '');
      i += 3;
    } else i += 2;
  }
  return renamed;
}

interface TableModule {
  readonly zones: readonly { readonly rules?: Readonly<Record<string, Readonly<Record<string, unknown>>>> }[];
}

/** The head's rows whose zones configure each ESLint rule, read from its rule table (keyed by its text, so a process that reads two versions, the tests, loads each). */
async function headRows(root: string): Promise<(rule: string) => readonly string[]> {
  const path = join(root, RULES_TS);
  if (!existsSync(path)) return () => [];
  const { zones } = (await import(`${pathToFileURL(path).href}?${createHash('sha256').update(readFileSync(path)).digest('hex')}`)) as TableModule;
  return (rule) => [...new Set(zones.flatMap((zone) => Object.entries(zone.rules ?? {}).flatMap(([row, rules]) => (rule in rules ? [row] : []))))].sort();
}

/**
 * The static tier's step: `pnpm run suppressions --base <ref>` fails on a
 * count raised or a key added against the merge base of `ref` and HEAD
 * (growth), except under a git rename or in the PR that edits rules.ts to add
 * the rows, all new, of a rule new to the base (oldOnBase, rowsWhy). It reads the file, git, the base's rule
 * table and ESLint config as text and the head's rule table, not ESLint, so it
 * holds whether main lints green or red. Without `--base` (CI on main)
 * nothing is compared and it passes; a base git cannot read is an error.
 */
export async function checkGrowth(root: string, argv: readonly string[]): Promise<{ readonly code: number; readonly lines: readonly string[] }> {
  const at = argv.indexOf('--base');
  const ref = at === -1 ? undefined : argv[at + 1];
  if (ref === undefined) return { code: 0, lines: ['suppressions: no --base, so no branch to judge: passed'] };
  const mergeBase = git(root, ['merge-base', ref, 'HEAD']);
  if (!mergeBase.ok) return { code: 2, lines: [`suppressions: git cannot find the merge base of ${ref} and HEAD`] };
  const commit = mergeBase.out.trim();
  const shown = commit.startsWith(ref) ? commit.slice(0, 8) : `${ref} (${commit.slice(0, 8)})`;
  const atBase = git(root, ['show', `${commit}:${SUPPRESSIONS_FILE}`]);
  const base = parseSuppressions(atBase.ok ? atBase.out : null);
  if ('error' in base) return { code: 1, lines: [`suppressions: the base's ${SUPPRESSIONS_FILE} cannot be read: ${base.error}`] };
  const head = readSuppressions(root);
  if ('error' in head) return { code: 1, lines: [head.error] };
  const grown = growth(base.suppressions, head.suppressions, renamesSince(root, commit));
  if (grown.length === 0) return { code: 0, lines: [`suppressions: no count raised and no key added against ${shown}`] };
  const shownAt = (file: string) => {
    const read = git(root, ['show', `${commit}:${file}`]);
    return read.ok ? read.out : null;
  };
  const baseRules: BaseRules = {
    table: shownAt(RULES_TS),
    config: ['eslint.config.js', 'tools/boundaries/eslint.boundaries.js'].map((file) => shownAt(file) ?? '').join('\n'),
    suppressed: new Set(Object.values(base.suppressions).flatMap((rules) => Object.keys(rules))),
  };
  const edited = git(root, ['diff', '--name-only', commit, '--', RULES_TS]);
  const rows = await headRows(root);
  const why = (rule: string): string | null => oldOnBase(rule, baseRules) ?? (edited.ok && edited.out.trim() !== '' ? rowsWhy(rule, rows(rule), baseRules.table ?? '') : `this change does not edit ${RULES_TS}, so it adds no row`);
  const carried = grown.filter((grew) => why(grew.rule) === null);
  const note = carried.length === 0 ? [] : [`suppressions: ${String(carried.length)} added by the rows this change adds to ${RULES_TS}: ${[...new Set(carried.map((grew) => `${grew.rule} (${rows(grew.rule).join(', ')})`))].join(', ')}`];
  const failing = grown.flatMap((grew) => {
    const reason = why(grew.rule);
    return reason === null ? [] : [growthLine(grew, shown, reason)];
  });
  return failing.length === 0 ? { code: 0, lines: note } : { code: 1, lines: [...note, ...failing] };
}

if (import.meta.main) {
  const { code, lines } = await checkGrowth(process.cwd(), process.argv.slice(2));
  (code === 0 ? process.stdout : process.stderr).write(lines.map((line) => `${line}\n`).join(''));
  process.exitCode = code;
}
