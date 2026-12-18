import type { AnyCommandKind, CommandOf } from './command.ts';
import type { AnyEventKind, EventOf } from './event.ts';
import type { AnyProjection } from './projection.ts';
import type { RecordsReader } from './record.ts';
import type { GroupId } from '../ids.ts';
import type { AdapterOf, AnySeam } from './seam.ts';
import type { Trading } from './station.ts';

/**
 * A process manager: `(event) -> adapter call -> commands`, the only shape
 * that touches a seam (proposal section 2). It runs in the shell, as a
 * `system` actor, driven by a per-process cursor over the group stream (see
 * cloud/processes/dispatcher.ts), so a crash between the append and the
 * reaction is recovered by resuming the cursor. Delivery is at least once; the
 * commands it issues get a command id derived from (process, event id) and,
 * past the first, their place in the answer, so a repeat issues the same
 * command and the executor dedupes it. A command with a `key` takes its id from
 * (process, event id, key) instead, so a repeat whose answer changed between
 * runs (a contact removed meanwhile) still matches each command to its own id.
 *
 * A process never blocks its cursor: the dispatcher bounds `react` with a
 * timeout, and when `react` throws or runs past it, the dispatcher issues
 * what `fallback` returns instead (CRM: `record sign-up code delivery` with
 * `not delivered`, `timed out`) and advances. That keeps one per-process
 * cursor free of head-of-line blocking without a job queue in week 1.
 *
 * It reads personal records through `RecordsReader` (the phone to send a code
 * to); it never writes them. Its tests run against the emulator adapter armed
 * with each declared scenario and assert the expected commands.
 */
export interface Process<Name extends string, E extends AnyEventKind, S extends AnySeam | null, C extends AnyCommandKind> {
  readonly name: Name;
  readonly on: readonly E[];
  /** The seam whose adapter `react` calls, or null for a process that only reads and issues commands (the adapter is then left out of its deps). */
  readonly seam: S;
  /** Commands this process may issue. Typed so `features check` and MAP.gen.md can list them without running it. */
  readonly issues: readonly C[];
  react(event: EventOf<E>, deps: ProcessDeps<S>): Promise<readonly IssuedCommand<C>[]>;
  /** What to issue when `react` throws or exceeds the dispatcher's timeout. Pure. */
  fallback(event: EventOf<E>): readonly IssuedCommand<C>[];
  readonly intent: string;
  /** Which events it reacts to by their outlet's trading (kit/station.ts `Trading`); absent means live: a test outlet's event never reaches it. */
  readonly trading?: Trading;
}

/** A command a process issues; `key`, unique within one answer, names it by what it is for (a contact and a channel), so its command id never depends on its place in the answer. */
export type IssuedCommand<C extends AnyCommandKind> = CommandOf<C> & { readonly key?: string };

export function defineProcess<Name extends string, E extends AnyEventKind, S extends AnySeam | null, C extends AnyCommandKind>(spec: {
  name: Name;
  intent: string;
  on: readonly E[];
  seam: S;
  issues: readonly C[];
  react(event: EventOf<E>, deps: ProcessDeps<S>): Promise<readonly IssuedCommand<C>[]>;
  fallback(event: EventOf<E>): readonly IssuedCommand<C>[];
  trading?: Trading;
}): Process<Name, E, S, C> {
  return Object.freeze({ ...spec });
}

/** What a process reads: personal records by id, projection rows a page at a time (an audience run pages the members), and, for a process that names a seam, that seam's adapter. Never a write. */
export type ProcessDeps<S extends AnySeam | null> = {
  readonly records: RecordsReader;
  readonly projections: ProjectionsReader;
} & (S extends AnySeam ? { readonly adapter: AdapterOf<S> } : unknown);

export interface ProjectionsReader {
  get<P extends AnyProjection>(projection: P, groupId: GroupId, key: string): Promise<ReturnType<P['apply']> | undefined>;
  list<P extends AnyProjection>(projection: P, groupId: GroupId, page: { readonly after?: string; readonly limit: number }): Promise<readonly ReturnType<P['apply']>[]>;
}

export type AnyProcess = Process<string, AnyEventKind, AnySeam | null, AnyCommandKind>;
