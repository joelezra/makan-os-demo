import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CheckFailure, pinsClock, recipeFault, recipeWords, type PrintedDocument, type Recipe, type RecipeStep } from './kit.ts';

/** `pos` itself, run in this process: what a recipe line goes through. */
export type RunPos = (argv: readonly string[], stdin?: string) => Promise<{ readonly code: number; readonly out: string; readonly err: string }>;

export interface StepRun {
  readonly index: number;
  readonly step: RecipeStep;
  readonly line: string;
  readonly code: number;
  readonly result: Readonly<Record<string, unknown>> | undefined;
  readonly state: string;
  readonly verdict?: string;
}

export interface RecipeRunOptions {
  readonly files?: Readonly<Record<string, string>>;
  readonly phone?: (name: string) => string;
  readonly at?: (index: number) => string | undefined;
  readonly afterStep?: (step: StepRun) => Promise<void>;
}

export type RecipeVerdict = { readonly held: true } | { readonly held: false; readonly why: string; readonly step?: number };

/** `actual` holds every field of `expected` with a matching value; arrays match element by element. */
export function matches(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((e, i) => matches(actual[i], e));
  if (typeof expected === 'object' && expected !== null) {
    if (typeof actual !== 'object' || actual === null) return false;
    return Object.entries(expected).every(([key, e]) => matches((actual as Record<string, unknown>)[key], e));
  }
  return Object.is(actual, expected);
}

/** `{phone}`, `{phone2}`, `{phone3}`...: each a fresh E.164 phone, so a recipe can sign up more than one person. */
const RECIPE_PHONE = /^phone\d*$/;

/** A fresh E.164 phone, unlike every value the recipe holds so far. */
function freshPhone(values: ReadonlyMap<string, string>): string {
  const held = new Set(values.values());
  for (;;) {
    const [n = 0] = crypto.getRandomValues(new Uint32Array(1));
    const phone = `+6012${String(n % 10_000_000).padStart(7, '0')}`;
    if (!held.has(phone)) return phone;
  }
}

/** One recipe on its own fresh emulator: its files written to a temp folder, each line run by `pos` with `--emulator --state <folder> --json`. */
export async function runRecipe(recipe: Recipe, runPos: RunPos, options: RecipeRunOptions = {}): Promise<RecipeVerdict> {
  // recipe() refuses these when the recipe loads; one built as a literal is refused here, before any line runs.
  const fault = recipeFault(recipe);
  if (fault !== undefined) return { held: false, why: fault };
  const unpinned = unpinnedSteps(recipe);
  const [firstUnpinned] = unpinned;
  if (firstUnpinned !== undefined) {
    return { held: false, why: `steps ${unpinned.map((i) => String(i + 1)).join(', ')} read the real clock while another step sets --at, so the recipe changes with the day it runs: give every step its own --at (onClock from @makan/cli/kit)`, step: firstUnpinned };
  }
  const dir = mkdtempSync(join(tmpdir(), 'pos-recipe-'));
  const state = join(dir, 'state');
  const files = { ...recipe.files, ...options.files };
  try {
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
    const values = new Map<string, string>();
    for (const [i, step] of recipe.steps.entries()) {
      const valueOf = (name: string): string => {
        const value = values.get(name) ?? (RECIPE_PHONE.test(name) ? (options.phone?.(name) ?? freshPhone(values)) : undefined);
        if (value === undefined) throw new CheckFailure(`step ${String(i + 1)}: {${name}} is neither a {phone} nor captured by an earlier step`);
        values.set(name, value);
        return value;
      };
      const fill = (text: string): string => text.replace(/\{(\w+)\}/g, (_match, name: string) => valueOf(name));
      // A value that would change the line's words is refused, so the words recipeFault, pinsClock and the showroom read in the template are the words the CLI gets.
      const line = step.line.replace(/\{(\w+)\}/g, (_match, name: string) => {
        const value = valueOf(name);
        if (value === '' || /[\s"]/.test(value) || value.startsWith('--')) {
          throw new CheckFailure(`step ${String(i + 1)}: {${name}} would be filled with ${JSON.stringify(value)}, which holds a space or a double quote, starts with --, or is empty, so \`pos\` would get other words than the line names`);
        }
        return value;
      });
      const words = recipeWords(line);
      // A file the step reads is written again with the values captured so far in its `{name}` holes (a held voucher's id); one it names no hole of stays as written.
      for (const arg of words) {
        const text = Object.hasOwn(files, arg) ? files[arg] : undefined;
        if (text !== undefined) writeFileSync(join(dir, arg), text.replace(/\{(\w+)\}/g, (hole, name: string) => values.get(name) ?? hole));
      }
      const argv = words.map((arg) => (Object.hasOwn(files, arg) || recipe.writes?.includes(arg) === true ? join(dir, arg) : arg));
      const at = pinsClock(line) ? undefined : options.at?.(i);
      const run = await runPos(['node', 'pos', ...argv, '--emulator', '--state', state, '--json', ...(at === undefined ? [] : ['--at', at])], step.stdin);
      const envelope = JSON.parse(run.out === '' ? 'null' : run.out) as { ok: boolean; result: Record<string, unknown> } | null;
      const broken = stepVerdict(step, run.code, envelope) ?? promiseVerdict(step, fill, run.code, envelope);
      const verdict = broken === undefined ? undefined : `step ${String(i + 1)} \`pos ${line}\`: ${broken}${run.err === '' ? '' : `; stderr: ${run.err.trim()}`}`;
      await options.afterStep?.({ index: i, step, line, code: run.code, result: envelope?.result, state, ...(verdict !== undefined && { verdict }) });
      if (verdict !== undefined) return { held: false, why: verdict, step: i };
      for (const [name, path] of Object.entries(step.capture ?? {})) {
        const captured = path.split('.').reduce<unknown>((at, key) => (typeof at === 'object' && at !== null ? (at as Record<string, unknown>)[key] : undefined), envelope?.result);
        if (typeof captured !== 'string') return { held: false, why: `step ${String(i + 1)}: nothing at ${path} to capture as {${name}}`, step: i };
        values.set(name, captured);
      }
    }
    return { held: true };
  } catch (error) {
    return { held: false, why: error instanceof Error ? error.message : String(error) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The steps of a recipe that sets `--at` on some step but not on these: they read the real clock beside a fixed one. */
export function unpinnedSteps(recipe: Recipe): readonly number[] {
  const pins = recipe.steps.map((step) => pinsClock(step.line));
  return pins.includes(true) ? pins.flatMap((pinned, i) => (pinned ? [] : [i])) : [];
}

/** A step's `events`, `row`, `noRow` and `printed`: what the journey promises, read from the answer. */
function promiseVerdict(step: RecipeStep, fill: (text: string) => string, code: number, envelope: { result: Record<string, unknown> } | null): string | undefined {
  const result = envelope?.result ?? {};
  if (step.printed === 'nothing' && (code !== 1 || result['observed'] !== null)) return `expected nothing printed, got exit ${String(code)} ${JSON.stringify(result)}`;
  if (step.printed !== undefined && step.printed !== 'nothing') {
    const { lines = [], ...head } = fillDeep(step.printed, fill) as PrintedDocument;
    const expected = `a ${head.trading === undefined ? '' : `${head.trading} `}${head.kind ?? 'document'}${lines.length === 0 ? '' : ` holding ${JSON.stringify(lines)} in order`}`;
    const document = result['document'];
    if (code !== 0 || typeof document !== 'object' || document === null) return `expected ${expected}, got nothing printed under the key: exit ${String(code)} ${JSON.stringify(result)}`;
    if (!matches(document, head)) return `expected ${expected}, got ${JSON.stringify(document)}`;
    const held = ((document as { lines?: unknown }).lines ?? []) as readonly unknown[];
    // Each expected line at the first printed line after the one the line before it matched: the earliest match leaves the most room for the rest.
    let from = 0;
    for (const line of lines) {
      const at = held.findIndex((printed, i) => i >= from && matches(printed, line));
      if (at === -1) return `expected ${expected}, found no ${JSON.stringify(line)}${from === 0 ? '' : ` after printed line ${String(from)}`}; got ${JSON.stringify(document)}`;
      from = at + 1;
    }
  }
  if (step.events !== undefined) {
    if (result['outcome'] !== 'accepted') return `expected the events ${step.events.map((kind) => `'${kind}'`).join(', ')}, got ${JSON.stringify(result)}`;
    const kinds = ((result['events'] ?? []) as readonly { kind: string }[]).map((event) => event.kind);
    if (step.events.length === 0 && kinds.length > 0) return `expected no events, got ${kinds.map((kind) => `'${kind}'`).join(', ')}`;
    const missing = step.events.filter((kind) => !kinds.includes(kind));
    if (missing.length > 0) return `expected the events ${missing.map((kind) => `'${kind}'`).join(', ')}, got ${kinds.map((kind) => `'${kind}'`).join(', ') || 'none'}`;
  }
  if (step.row !== undefined) {
    const expected = fillDeep(step.row, fill);
    if (result['outcome'] !== 'rows') return `expected a row ${JSON.stringify(expected)}, got ${JSON.stringify(result)}`;
    const rows = (result['rows'] ?? []) as readonly unknown[];
    if (!rows.some((row) => matches(row, expected))) return `expected a row ${JSON.stringify(expected)}, got ${JSON.stringify(rows)}`;
  }
  if (step.noRow !== undefined) {
    const unexpected = fillDeep(step.noRow, fill);
    if (result['outcome'] !== 'rows') return `expected no row ${JSON.stringify(unexpected)}, got ${JSON.stringify(result)}`;
    const shown = ((result['rows'] ?? []) as readonly unknown[]).filter((row) => matches(row, unexpected));
    if (shown.length > 0) return `expected no row ${JSON.stringify(unexpected)}, got ${JSON.stringify(shown)}`;
  }
  return undefined;
}

/** `value` with every string's placeholders filled, keys too (a row keyed by a captured id, like `{offerId}`). */
function fillDeep(value: unknown, fill: (text: string) => string): unknown {
  if (typeof value === 'string') return fill(value);
  if (Array.isArray(value)) return value.map((item) => fillDeep(item, fill));
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([key, item]) => [fill(key), fillDeep(item, fill)]));
  return value;
}

function stepVerdict({ expect, printed }: RecipeStep, code: number, envelope: { ok: boolean; result: Record<string, unknown> } | null): string | undefined {
  if (envelope === null) return `exit ${String(code)} with no JSON envelope`;
  // An inbox line exits 1 when nothing was printed under its key: `printed` reads the exit itself (recipeFault refuses `expect` beside it).
  if (printed !== undefined) return undefined;
  if (typeof expect === 'object' && 'unauthenticated' in expect) {
    return code === 4 && envelope.result['outcome'] === 'unauthenticated' && envelope.result['refusal'] === expect.unauthenticated ? undefined : `expected not to be let in ('${expect.unauthenticated}'), got exit ${String(code)} ${JSON.stringify(envelope.result)}`;
  }
  if (expect === 'not allowed') return code === 4 && envelope.result['outcome'] === 'not allowed' ? undefined : `expected not allowed, got exit ${String(code)} ${JSON.stringify(envelope.result)}`;
  if (expect === 'unknown group') return code === 2 && envelope.result['outcome'] === 'unknown group' ? undefined : `expected an unknown group, got exit ${String(code)} ${JSON.stringify(envelope.result)}`;
  if (typeof expect === 'object' && 'invalid' in expect) {
    const issues = (envelope.result['issues'] ?? []) as readonly { readonly message?: unknown }[];
    return code === 2 && envelope.result['outcome'] === 'invalid' && issues.some((issue) => issue.message === expect.invalid) ? undefined : `expected the invalid input '${expect.invalid}', got exit ${String(code)} ${JSON.stringify(envelope.result)}`;
  }
  if (typeof expect === 'object') {
    const held = code === 1 && envelope.result['refusal'] === expect.refused && (expect.detail === undefined || matches(envelope.result['detail'], expect.detail));
    return held ? undefined : `expected the refusal '${expect.refused}'${expect.detail === undefined ? '' : ` ${JSON.stringify(expect.detail)}`}, got exit ${String(code)} ${JSON.stringify(envelope.result)}`;
  }
  if (code !== 0) return `exit ${String(code)}: ${JSON.stringify(envelope.result)}`;
  if (expect === undefined || envelope.result['outcome'] === expect) return undefined;
  return `expected ${expect}, got ${JSON.stringify(envelope.result)}`;
}
