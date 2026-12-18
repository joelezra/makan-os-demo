import type { ZodType } from 'zod';
import type { Environment } from '../client.ts';
import type { SeamTraits } from './station.ts';

/**
 * A seam is an interface with at least two adapters: the emulator and one real
 * one (proposal section 2). The seam declaration carries the scenario names the
 * emulator scripts and the bench reproduces, so `pos <feature> drill <process>
 * --scenario <name>` and the emulator draw from one list (CLI standard s7).
 *
 * A seam is a capability, not a feature: it lives in seams/<name>/ with three
 * parts, each compiled by one shell (tools/features/layout.json): `port/` (this
 * declaration and the adapter interface, pure), `emulator/` (defineEmulator,
 * composed by packages/emulators) and `adapters/` (defineAdapters, composed by
 * packages/cloud). The adapter interface `A` is a plain TypeScript interface
 * the feature's process managers call.
 */
export interface Seam<Name extends string, A, Scenario extends string> {
  readonly name: Name;
  readonly scenarios: readonly Scenario[];
  /** Phantom; never read at runtime. Keeps `A` on the type. */
  readonly __adapter?: A;
}

export function defineSeam<A>() {
  return <Name extends string, Scenario extends string>(name: Name, scenarios: readonly Scenario[]): Seam<Name, A, Scenario> =>
    Object.freeze({ name, scenarios });
}

export type AnySeam = Seam<string, unknown, string>;
export type AdapterOf<S extends AnySeam> = S extends Seam<string, infer A, string> ? A : never;
export type ScenarioOf<S extends AnySeam> = S['scenarios'][number];

/**
 * Every emulator adapter implements this on top of its seam interface, so a
 * drill can arm a scenario before the process manager runs, and a test can read
 * what the adapter observed (the code it "sent", for the Playwright journey).
 */
export interface EmulatorControls<Scenario extends string, Observed> {
  arm(scenario: Scenario): void;
  observed(): readonly Observed[];
  reset(): void;
}

/**
 * A seam's emulator part, as packages/emulators composes it from
 * seams/<seam>/emulator/index.ts (`export const emulator = defineEmulator(...)`):
 * the emulator set is keyed by `seam.name`, so no shell spells a seam.
 */
export interface EmulatorPart<S extends AnySeam, E extends EmulatorControls<ScenarioOf<S>, object>, State> {
  readonly seam: S;
  /** A fresh emulator, or one that continues from an earlier `state()` (the CLI's `--state` directory). */
  create(restored?: State): E;
  /** What a later `create` needs to continue: plain JSON. */
  state(emulator: E): State;
  /** One line `pnpm dev` prints so a person can use this emulator by hand (the value it always answers, say), built from the emulator's own constant. */
  readonly banner?: string;
  /** The port's traits (`pays`, `runsOn`), for a seam that runs on a station: what the station's adapter check (F16) reads. */
  readonly traits?: SeamTraits;
  /** What a person or a recipe puts into a device emulator from outside (`pos seam scale feed 412`: a weight on the plate, a code under the scanner); a value it cannot take throws. */
  readonly feed?: { readonly value: string; give(emulator: E, value: string): void };
  /** What the device reads now (`pos seam scale read`), or undefined when it reads nothing (a disconnected scale). */
  now?(emulator: E): object | undefined;
}

export type AnyEmulatorPart = EmulatorPart<AnySeam, EmulatorControls<string, object>, unknown>;

export function defineEmulator<S extends AnySeam, E extends AdapterOf<S> & EmulatorControls<ScenarioOf<S>, object>, State>(part: EmulatorPart<S, E, State>): EmulatorPart<S, E, State> {
  return part;
}

/** A settings problem in words an operator acts on: the variables it needs, or what is wrong with one. */
export type AdapterSettings<A> = { readonly ok: true; readonly adapter: A } | { readonly ok: false; readonly problems: readonly string[] };

/**
 * What the cloud hands a real adapter besides its settings: `warn`, the cloud's
 * one log line (stderr, main.ts). A line holds no personal value, code or
 * credential: the adapter writes only what it chose to say.
 */
export interface AdapterRuntime {
  readonly warn: (line: string) => void;
}

/** Checking settings before the cloud starts builds with no log to write to. */
const SILENT: AdapterRuntime = { warn: () => undefined };

/** The environments an adapter may run in, and why no other: the cloud refuses it anywhere else at boot. */
export interface RunsIn {
  readonly environments: readonly Environment[];
  /** Why, as the refusal says it: `it sends a real SMS to a real phone`. */
  readonly because: string;
}

/** One real adapter: it parses its own settings from the environment and builds itself. */
export interface RealAdapter<A> {
  /** Unset, it runs in every environment. */
  readonly runsIn?: RunsIn;
  fromEnv(env: Readonly<Record<string, string | undefined>>, runtime?: AdapterRuntime): AdapterSettings<A>;
}

/**
 * What a device adapter's `build` answers when the hardware it drives is not
 * here (no USB serial module in a laptop browser, no cable): a problem in an
 * operator's words, which the station's adapter check shows.
 */
export class Unavailable {
  readonly problem: string;
  constructor(problem: string) {
    this.problem = problem;
  }
}

export function unavailable(problem: string): Unavailable {
  return new Unavailable(problem);
}

/**
 * A real adapter from the schema of the settings it reads (SMS_GATEWAY_URL,
 * ...) and how it is built from them. The settings live beside the adapter,
 * so the cloud's composition root reads no variable of any seam. A device
 * adapter whose hardware is not here builds `unavailable(...)`.
 */
export function realAdapter<Env, A>(spec: { readonly env: ZodType<Env>; readonly runsIn?: RunsIn; build(env: Env, runtime: AdapterRuntime): A | Unavailable }): RealAdapter<A> {
  return {
    ...(spec.runsIn !== undefined && { runsIn: spec.runsIn }),
    fromEnv(env, runtime = SILENT) {
      const parsed = spec.env.safeParse(env);
      if (parsed.success) {
        const built = spec.build(parsed.data, runtime);
        return built instanceof Unavailable ? { ok: false, problems: [built.problem] } : { ok: true, adapter: built };
      }
      const missing = parsed.error.issues.filter((issue) => issue.code === 'invalid_type' && env[String(issue.path[0])] === undefined).map((issue) => String(issue.path[0]));
      const wrong = parsed.error.issues.filter((issue) => !missing.includes(String(issue.path[0]))).map((issue) => issue.message);
      return { ok: false, problems: [...(missing.length > 0 ? [`needs ${missing.join(', ')}`] : []), ...wrong] };
    },
  };
}

/**
 * A seam's adapters part, as packages/cloud composes it from
 * seams/<seam>/adapters/index.ts (`export const adapters = defineAdapters(...)`),
 * by the name an operator selects: `ONE_TIME_CODE=sms` (seamVariable).
 */
export interface SeamAdapters<S extends AnySeam> {
  readonly seam: S;
  readonly real: Readonly<Record<string, RealAdapter<AdapterOf<S>>>>;
  /** The real adapter staging and production use when the seam's variable is unset: only one that needs no settings (a rule-based policy). Unnamed, an unset variable there is refused. */
  readonly outsideDev?: string;
}

export type AnySeamAdapters = SeamAdapters<AnySeam>;

export function defineAdapters<S extends AnySeam>(seam: S, real: Readonly<Record<string, RealAdapter<AdapterOf<S>>>>, options: { readonly outsideDev?: string } = {}): SeamAdapters<S> {
  if (options.outsideDev !== undefined && real[options.outsideDev] === undefined) throw new Error(`${seam.name}: outsideDev names '${options.outsideDev}', which is not one of its adapters`);
  return options.outsideDev === undefined ? { seam, real } : { seam, real, outsideDev: options.outsideDev };
}

/** `one-time code` -> `ONE_TIME_CODE`: the environment variable that picks a seam's adapter (`emulator` or a real one's name). */
export function seamVariable(seam: string): string {
  return seam.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
}

/**
 * A device store refused a write for want of space: the station event store's
 * disk-full (SQLITE_FULL on the device adapter). Every adapter and emulator of
 * a store rejects with this, never a bare Error, so the station runtime tells a
 * full disk (show the full-disk screen, try again) apart from a bug.
 */
export class StorageFull extends Error {
  constructor(store: string) {
    super(`${store}: disk full`);
    this.name = 'StorageFull';
  }
}
