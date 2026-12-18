import type { Actor, AnyFeature, AnySeam, EventOf, InputOf } from '@makan/contracts';
import type { WireOutcome } from '@makan/cloud';
import type { Emulators } from '@makan/emulators';

/**
 * `@makan/cli/kit`: what a feature's checks surface (features/<f>/checks)
 * imports. A leaf: types and pure helpers only, never the CLI's tree or
 * its generated composition, so shell -> features.gen -> checks -> kit has
 * no cycle.
 *
 * A check is TypeScript against the target interface (CLI standard s8): one
 * check runs on the emulator and on a staging cloud unchanged. It is typed
 * by its feature's manifest, the one place the feature is named:
 *
 *   export const noteChecks = defineChecks(feature, (check) => [
 *     check('a full notebook refuses a note', { writes: true }, async (t) => {
 *       const answer = await t.run('add note', { label: 'one too many' }, staff);
 *       t.expect(answer).toBeRefused('notebook full'); // only add note's declared refusals compile
 *     }),
 *   ]);
 *
 * Command kinds, projection and process names, and refusals are checked by
 * tsc (T07). Coverage is observed, not declared: the runner records what
 * each passing check ran, showed and drilled, and `pos <f> verify` fails a
 * full run that leaves a command, projection or process unexercised (F10).
 */
export type CommandName<F extends AnyFeature> = keyof F['commands'] & string;
export type CommandInput<F extends AnyFeature, K extends CommandName<F>> = InputOf<F['commands'][K]['command']>;
export type RefusalOf<F extends AnyFeature, K extends CommandName<F>> = F['commands'][K]['refuses'][number];
export type ProjectionName<F extends AnyFeature> = F['projections'][number]['name'];
export type ProcessName<F extends AnyFeature> = F['processes'][number]['name'];
export type ScheduleName<F extends AnyFeature> = NonNullable<F['schedules']>[number]['name'];

/** A command's answer, remembering which command gave it, so `toBeRefused` is typed by that command's refusals. */
export type Answer<K extends string> = WireOutcome & { readonly '~command'?: K };

export interface MemberByPass {
  readonly pass: string;
}

/** A call through a bound station: by `actor` (the check's staff by default) signed in at it, or by a customer, which makes the station itself the actor. */
export interface AtStation {
  readonly station: string;
  readonly actor?: Actor;
}

export interface CheckContext<F extends AnyFeature> {
  /** Issue a command by its kind (`add note`) as `as` (an actor, or the member holding a member pass), or as the target's default actor. */
  run<K extends CommandName<F>>(command: K, input: CommandInput<F, K>, as?: Actor | MemberByPass | AtStation): Promise<Answer<K>>;
  /** A projection's rows, read as the target's default actor, as the member holding a pass, or through a station; anything but rows fails the check. */
  show(projection: ProjectionName<F>, query?: unknown, as?: MemberByPass | AtStation): Promise<readonly Record<string, unknown>[]>;
  /** Run one of the feature's schedules now (the check must declare `schedules: true`): its commands count as exercised. */
  tick(schedule: ScheduleName<F>): Promise<void>;
  /** Arm a scenario of the process's seam for its next run. */
  drill(process: ProcessName<F>, scenario: string): Promise<void>;
  /** What a seam's emulator observed for `key`; fails the check on a target without emulators. The seam is its port's value, not a name. */
  observe(seam: AnySeam, key: string): Promise<object | undefined>;
  /** Retry `probe` until it stops throwing: a process runs inline on the emulator and after the reply on a cloud. */
  eventually<T>(probe: () => Promise<T>, timeoutMs?: number): Promise<T>;
  expect<T>(value: T): Expectation<F, T>;
  /** A fresh E.164 phone no earlier check used, so checks do not collide on the identity index. */
  freshPhone(): string;
  /** The same target as another feature, typed by its manifest: set up what this feature reads from it (an outlet). Its commands count for neither feature's coverage. */
  alongside<G extends AnyFeature>(feature: G): CheckContext<G>;
}

export interface Expectation<F extends AnyFeature, T> {
  toBe(expected: T): void;
  toEqual(expected: unknown): void;
  toMatchObject(expected: object): void;
  /** The answer is a refusal with this name; only a refusal the answering command declares compiles. */
  toBeRefused(refusal: T extends { readonly '~command'?: infer K extends CommandName<F> } ? RefusalOf<F, K> : never): void;
}

export interface CheckSpec<F extends AnyFeature> {
  readonly name: string;
  /** The feature it was defined for: the runner refuses a check registered under another. */
  readonly feature: string;
  readonly writes: boolean;
  /** It drives a schedule with `t.tick`: it runs only on a target that runs schedules on demand (the emulator), and is skipped elsewhere. */
  readonly schedules: boolean;
  /** It may write only to the emulator (it uses up a number a real business keeps, or its seams send for real elsewhere): it is skipped on a cloud before it runs a command. */
  readonly emulator: boolean;
  run(t: CheckContext<F>): Promise<void>;
}

export type CheckBuilder<F extends AnyFeature> = (name: string, options: { readonly writes: boolean; readonly schedules?: boolean; readonly emulator?: boolean }, run: (t: CheckContext<F>) => Promise<void>) => CheckSpec<F>;

/** The checks of one feature, typed by its manifest value: the only place they name it. */
export function defineChecks<F extends AnyFeature>(feature: F, build: (check: CheckBuilder<F>) => readonly CheckSpec<F>[]): readonly CheckSpec<F>[] {
  return build((name, options, run) => ({ name, feature: feature.name, writes: options.writes, schedules: options.schedules === true, emulator: options.emulator === true, run }));
}

/** What the printer port prints (seams/printer/port), read through the composed emulator's type: the kit may not import a seam (R17), and a type taken from it cannot drift from the port. */
type PrintDocument = Parameters<Emulators['printer']['print']>[0];

/** A line of a printed document, matched by the fields given: each of the port's line kinds with its other fields optional (T11). */
export type PrintedLine = PrintDocument['lines'][number] extends infer Line ? (Line extends { readonly kind: infer Kind } ? { readonly kind: Kind } & Partial<Omit<Line, 'kind'>> : never) : never;

/** A document the printer emulator printed under a key, matched by the fields given; `{name}` in a string is a captured value. */
export interface PrintedDocument {
  readonly kind?: PrintDocument['kind'];
  readonly trading?: PrintDocument['trading'];
  /** Lines the document holds in this order, others allowed between and around them, so a line added later breaks no proof. */
  readonly lines?: readonly PrintedLine[];
}

/**
 * A recipe: how a person or an agent drives the feature by hand, as `pos`
 * lines to paste. `pos <f> verify` runs each line through the CLI's own
 * argv parser on a fresh emulator (`--emulator --state <tmp> --json`), so a
 * line an agent copies from the feature map is a line CI ran (F10).
 *
 * `{phone}` in a line is a fresh E.164 phone, and `{phone2}`, `{phone3}`... each
 * another one, the same wherever it recurs; `{name}` is what an earlier
 * step captured from its JSON envelope's `result`, by a dotted path.
 */
export interface RecipeStep {
  /** Without the leading `pos` and the target flags, e.g. `notebook add-note --label {label}`. */
  readonly line: string;
  /** Exit 0 always, unless refused (exit 1, and the refusal's detail holds every field of `detail` when given), turned away as invalid (exit 2: a body its command's schema does not take, one of the issues saying this), not let in (exit 4: an unknown pass or station token), not allowed (exit 4: an actor or staff role the command does not take) or an unknown group (exit 2: a group id no one opened); `accepted` and `rows` also check the outcome. */
  readonly expect?: 'accepted' | 'rows' | 'not allowed' | 'unknown group' | { readonly refused: string; readonly detail?: Readonly<Record<string, unknown>> } | { readonly invalid: string } | { readonly unauthenticated: string };
  /** Event kinds the answer emitted, each at least once (the answer must be accepted): what the step promises, not only that it was accepted. Empty: the answer emitted no event (a repeat that changes nothing). */
  readonly events?: readonly string[];
  /** A row the answer lists (the answer must be rows): one row holds every field given, nested objects by their own fields; `{name}` in a string is a captured value. */
  readonly row?: Readonly<Record<string, unknown>>;
  /** A row the answer must not list (the answer must be rows): no shown row holds every field given, matched as `row` is; `{name}` in a string is a captured value. */
  readonly noRow?: Readonly<Record<string, unknown>>;
  /** What the printer put on paper, read only on a `seam printer inbox --key <id>` line and never beside `expect`: a document holding the kind, trading mode or lines given, at least one (exit 0), or `'nothing'`, nothing printed under a key an earlier step captured from an event id or a row's `...EventId` field (exit 1, which then passes in place of the exit check). recipe() throws on any other use (T11). */
  readonly printed?: PrintedDocument | 'nothing';
  /** name -> dotted path in the envelope's `result`, e.g. { noteId: 'events.0.payload.noteId' }. */
  readonly capture?: Readonly<Record<string, string>>;
  /** The line's first line of stdin, for a value that never rides a flag: the password of `staff add` and `staff set-password` with `--password-stdin`. */
  readonly stdin?: string;
}

export interface Recipe {
  readonly name: string;
  readonly intent: string;
  /**
   * The product journey this recipe proves, an id from tools/features/journeys.gen.json (the Journeys table of fnb-pos docs/spec/mvp.md); `pnpm features check` reports the journeys no passing recipe proves.
   * F09 holds the id to the list and the recipe to an assertion of the journey's promise: at least one step expects event kinds, a row, no such row, a printed document or a refusal (`printed: 'nothing'` counts only beside a printed document).
   */
  readonly journey?: string;
  /**
   * The journey this recipe will prove once its logic lands (R-020, R-022), given instead of `journey` on a shape PR.
   * It runs and is reported, and its failure fails nothing on the push tier; `pnpm features check` fails (F15) while any
   * recipe is pending, so CI never merges one. The logic PR turns `pending` into `journey`.
   */
  readonly pending?: string;
  /** Files the lines write (`--codes-to cards.csv`): named here, a line's file lands beside the ones it reads and goes with them, not in the caller's folder. */
  readonly writes?: readonly string[];
  /** Files the lines read (`--from consent.json`), written beside them first. */
  readonly files?: Readonly<Record<string, string>>;
  /** Either no step sets `--at`, or every step does (`onClock`): runRecipe refuses a recipe that mixes the real clock with a fixed one. */
  readonly steps: readonly RecipeStep[];
}

/** Throws when a step could pass without proving what it reads (recipeFault): a recipe that cannot hold a promise never loads. */
export function recipe(name: string, spec: Omit<Recipe, 'name'>): Recipe {
  const built = { name, ...spec };
  const fault = recipeFault(built);
  if (fault !== undefined) throw new Error(fault);
  return built;
}

/**
 * The words `pos` gets from a recipe line, as runRecipe hands them over: split at spaces, a double-quoted run one word without
 * its quotes; a quote inside a word is part of it, so `--name="a b"` is two words. The one reading of a line: the checks, the
 * showroom and the runner read its options in these words, and runRecipe refuses a captured value that would change them
 * (a space, a double quote, a leading `--` or nothing), so the words checked when the recipe loads are the words the CLI gets.
 */
export function recipeWords(line: string): string[] {
  return (line.match(/"[^"]*"|\S+/g) ?? []).map((word) => word.replace(/^"(.*)"$/, '$1'));
}

/** The values a line gives an option, in the words the CLI gets: the word after a `--<name>` word, or the rest of a `--<name>=` word. */
function optionValues(line: string, name: string): string[] {
  const words = recipeWords(line);
  return words.flatMap((word, i) => (word === `--${name}` ? [words[i + 1] ?? ''] : word.startsWith(`--${name}=`) ? [word.slice(`--${name}=`.length)] : []));
}

/** The line a `printed` step reads: the paper the printer emulator holds under a key. tools/features/src/journeys.ts counts `printed` only on it (F09). */
export function readsPrinterInbox(line: string): boolean {
  const [seam, printer, inbox] = recipeWords(line);
  return seam === 'seam' && printer === 'printer' && inbox === 'inbox';
}

/**
 * Why the recipe cannot load (T11), or undefined: a `printed` step that would pass with nothing proven. It is read only on a
 * `seam printer inbox --key` line, which names one key, counted in the words the runner hands the CLI (recipeWords: a `--key`
 * or `--key=` word, quoted or not; filling a hole never changes the words); `expect` beside it would be ignored; it names something to find; and `'nothing'` keys on an
 * event id an earlier step captured (the printer port keys a document by the asking event's id), since nothing is printed under
 * a literal, a fresh phone or a bill id whatever the feature does.
 */
export function recipeFault(recipe: Recipe): string | undefined {
  const captured = new Map<string, string>();
  for (const [i, step] of recipe.steps.entries()) {
    const fault = inboxFault(step) ?? (step.printed === undefined ? undefined : printedFault(step, step.printed, captured));
    if (fault !== undefined) return `recipe '${recipe.name}' step ${String(i + 1)} \`pos ${step.line}\`: ${fault}`;
    for (const [name, path] of Object.entries(step.capture ?? {})) captured.set(name, path);
  }
  return undefined;
}

/** An inbox line names one key, counted in the words the CLI gets: it reads the last `--key`, so another beside the one checked would read a different document. */
function inboxFault(step: RecipeStep): string | undefined {
  if (readsPrinterInbox(step.line) && optionValues(step.line, 'key').length > 1) return 'a `seam printer inbox` line names more than one `--key`: the CLI reads the last, so give one';
  return undefined;
}

function printedFault(step: RecipeStep, printed: PrintedDocument | 'nothing', captured: ReadonlyMap<string, string>): string | undefined {
  if (!readsPrinterInbox(step.line)) return '`printed` is read only on a `seam printer inbox --key <id>` line, the paper the printer emulator holds under a key';
  if (step.expect !== undefined) return "`expect` beside `printed` would be ignored: `printed` reads the inbox's exit and answer itself, so drop `expect`";
  if (printed === 'nothing') {
    const key = optionValues(step.line, 'key')[0] ?? '';
    const name = /^\{(\w+)\}$/.exec(key)?.[1];
    const path = name === undefined ? undefined : captured.get(name);
    const field = path?.split('.').at(-1) ?? '';
    if (field !== 'eventId' && !field.endsWith('EventId')) return `\`printed: 'nothing'\` needs a key an earlier step captured from an event id (\`capture: { name: 'events.0.eventId' }\` or a row's \`...EventId\` field, then \`--key {name}\`): the printer keys a document by the id of the event that asked for it, so nothing is ever printed under ${key === '' ? 'no key' : `\`${key}\``} and it proves nothing`;
    return undefined;
  }
  if ((printed.kind === undefined && printed.trading === undefined && printed.lines === undefined) || printed.lines?.length === 0) return '`printed` names nothing to find on the paper: give a kind, a trading mode or at least one line';
  return undefined;
}

/** The line sets the emulator clock with its own `--at`, in the words the CLI gets: `--at x`, `"--at" x` or `--at=x`. */
export function pinsClock(line: string): boolean {
  return optionValues(line, 'at').length > 0;
}

/**
 * The steps, each with its own `--at`, so the recipe reads the same on any day it runs: a step without one
 * runs at the instant of the last step before it that has one, and the steps before the first such step at `start`.
 */
export function onClock(start: string, steps: readonly RecipeStep[]): RecipeStep[] {
  let now = start;
  return steps.map((step) => {
    const own = optionValues(step.line, 'at').at(-1);
    if (own !== undefined) {
      now = own;
      return step;
    }
    return { ...step, line: `${step.line} --at ${now}` };
  });
}

export type Does = string | { readonly who: string; readonly does: string };

export interface Tells<P> {
  readonly says: string;
  readonly tells: (payload: P, name: (memberId: unknown) => string) => string;
}

export interface Shows<Screen extends string = string> {
  readonly says: string;
  readonly screen?: Screen;
  readonly one?: string;
  readonly many?: string;
}

export interface FeatureWords<F extends AnyFeature = AnyFeature, Screen extends string = string> {
  readonly title: string;
  readonly commands: { readonly [K in CommandName<F>]: Does };
  readonly events: { readonly [K in keyof F['events'] & string]: string | Tells<EventOf<F['events'][K]>['payload']> };
  readonly projections: { readonly [K in ProjectionName<F>]: string | Shows<Screen> };
  readonly fields: Readonly<Record<string, string | null>>;
  readonly values: Readonly<Record<string, string>>;
  readonly memberPass?: string;
}

export function defineWords<F extends AnyFeature, const R extends Readonly<Record<string, { readonly path: string }>>>(_feature: F, _routes: R, words: FeatureWords<F, keyof R & string>): FeatureWords {
  return words;
}

/** What a feature's checks surface offers the CLI: its checks/index.ts exports `checks` of this shape, read by the generated features.gen.ts. */
export interface FeatureChecks {
  readonly feature: AnyFeature;
  readonly checks: readonly CheckSpec<AnyFeature>[];
  readonly recipes: readonly Recipe[];
  readonly words: FeatureWords;
  /** Journeys many people take at once (`pos <f> crowd <name>`): the load the feature must hold. */
  readonly crowds?: readonly Crowd[];
  /** Processes no check can exercise by design, each named with the test that proves it instead (ProvenElsewhere). */
  readonly provenElsewhere?: readonly ProvenElsewhere[];
}

/**
 * A process no emulator check can reach by design, and the test that
 * proves it instead (F10): one with no seam to drill that reacts only to
 * events of other features, which no command of its own emits, and which
 * reads live trading only while the emulator trades as test (suite-sales'
 * bridge on `business day closed`). `pos <f> verify` refuses an entry for a
 * process it could reach; `pnpm features check` holds `testFile` to a file
 * under the feature's own folder that names the process.
 */
export interface ProvenElsewhere {
  readonly process: string;
  /** The test file, from the repo root, under features/<f>/. */
  readonly testFile: string;
  /** Why no check can reach it; required, and verify refuses an empty one. */
  readonly why: string;
}

/**
 * A crowd: many people taking one journey at the same moment against a
 * target, typed by the feature's manifest like a check. `pos <f> crowd
 * <name> --count N` runs `setup` once as the target's staff, then `person`
 * for every index at once, and reports each command's latency (p50, p95,
 * max), every outcome and every person who failed. A person fails by
 * throwing (CheckFailure, with why).
 *
 * `run` behaves as the public page does: it mints a command id and, when the
 * target does not answer (a dropped connection, an instance gone), sends the
 * same command again under that same id, so a retry lands once.
 */
export interface CrowdContext<F extends AnyFeature> {
  run<K extends CommandName<F>>(command: K, input: CommandInput<F, K>, as?: Actor | MemberByPass): Promise<Answer<K>>;
  /** What a seam's emulator observed for `key`; undefined on a target with real adapters. */
  observe(seam: AnySeam, key: string): Promise<object | undefined>;
  wait(ms: number): Promise<void>;
}

/** One person of the crowd: their index, a phone no other person of this run holds, and the code the target's one-time code adapter accepts (`--code`), if it was given. */
export interface CrowdPerson {
  readonly index: number;
  readonly phone: string;
  readonly code?: string;
}

export interface Crowd<F extends AnyFeature = AnyFeature, P = unknown> {
  readonly name: string;
  readonly feature: string;
  readonly intent: string;
  setup(t: CrowdContext<F>, count: number): Promise<P>;
  person(t: CrowdContext<F>, prepared: P, who: CrowdPerson): Promise<void>;
}

/** A crowd of one feature, typed by its manifest value. */
export function defineCrowd<F extends AnyFeature, P>(feature: F, name: string, spec: Omit<Crowd<F, P>, 'name' | 'feature'>): Crowd {
  return { name, feature: feature.name, ...spec };
}

/** A failed expectation. Its message is the check's verdict. */
export class CheckFailure extends Error {
  override readonly name = 'CheckFailure';
}

export interface EventOut {
  readonly kind: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

/** The events of an accepted outcome; any other outcome fails the check. */
export function eventsOf(outcome: WireOutcome): readonly EventOut[] {
  if (outcome.outcome !== 'accepted') throw new CheckFailure(`expected accepted, got ${JSON.stringify(outcome)}`);
  return outcome.events as readonly EventOut[];
}

export function kindsOf(outcome: WireOutcome): readonly string[] {
  return eventsOf(outcome).map((event) => event.kind);
}

export function payloadOf(outcome: WireOutcome, kind: string): Readonly<Record<string, unknown>> {
  const found = eventsOf(outcome).find((event) => event.kind === kind);
  if (!found) throw new CheckFailure(`expected a '${kind}' event, got ${kindsOf(outcome).join(', ')}`);
  return found.payload;
}
