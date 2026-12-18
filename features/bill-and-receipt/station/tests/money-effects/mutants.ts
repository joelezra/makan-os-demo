import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { cwd } from 'node:process';
import { runInThisContext } from 'node:vm';
import { refuse, type AnyFeature, type AnyProjection, type AnyStationEffect, type Registry } from '@makan/contracts';
import { cardCharge, feature } from '../../../domain/index.ts';
import type { Subject } from './world.ts';

/**
 * The past bugs, put back into today's code so the check is seen to fail on
 * each. Feature code is data the registry hands the runtime, so its bug goes
 * back through the registry hook (StationStart.registry, boot.ts). The effects
 * runtime has no hook, so its bug is today's effects.ts with the old change
 * applied as an anchored text edit, compiled in memory and swapped in with
 * vi.doMock in its own test file. An anchor that no longer matches fails
 * loudly: a mutant never silently stops being the bug.
 */
export interface RegistryMutant extends Subject {
  /** The review run that found the bug, and the commit whose fix this reverts. */
  readonly run: string;
  readonly reverts: string;
}

export interface RuntimeMutant {
  readonly label: string;
  readonly run: string;
  readonly reverts: string;
  readonly edits: readonly { readonly find: string; readonly replace: string }[];
}

type Decide = (state: { readonly attempt?: { readonly state: string } }, command: unknown) => unknown;

const withFeature = (generated: Registry, replaced: AnyFeature): Registry => ({
  ...generated,
  features: generated.features.map((one) => (one.name === replaced.name ? replaced : one)),
  feature: (name) => (name === replaced.name ? replaced : generated.feature(name)),
  commandKind: (kind) => {
    const found = generated.commandKind(kind);
    return found?.feature.name === replaced.name ? { ...found, feature: replaced } : found;
  },
  stationEffects: () => generated.stationEffects().map((effect) => (replaced.stationEffects ?? []).find((one) => one.name === effect.name) ?? effect),
});

const ours = (generated: Registry): AnyFeature => generated.feature(feature.name) ?? feature;

const resolveRefusesAbandoned = (generated: Registry): Registry => {
  const kind = 'resolve attempt';
  const current = ours(generated);
  const handler = current.decider[kind] as { readonly decide: Decide } | undefined;
  if (handler === undefined) throw new Error(`re-derive J5C1ZCYF: bill-and-receipt has no '${kind}' decider`);
  const decide: Decide = (state, command) => (state.attempt !== undefined && state.attempt.state !== 'parked' ? refuse('attempt closed') : handler.decide(state, command));
  const decider: AnyFeature['decider'] = { ...current.decider, [kind]: { ...handler, decide } as unknown as AnyFeature['decider'][string] };
  return withFeature(generated, { ...current, decider });
};

const hearingRoutesByItsRead = (generated: Registry): Registry => {
  const current = ours(generated);
  const effects = current.stationEffects ?? [];
  const hearing = effects.find((effect) => effect.name === 'hear a late answer');
  const recordRailAnswer = cardCharge.issues[0]?.kind;
  if (hearing?.delivery !== 'at least once' || recordRailAnswer === undefined) throw new Error('re-derive J5C1ZCYF effect: hear a late answer is not where af93a9c3 left it');
  const run: typeof hearing.run = async (event, terminal, at) => {
    let read: string | undefined;
    const rows = async <R extends AnyProjection>(projection: R) => {
      const found = await at.rows(projection);
      read = (found.get((event.payload as { readonly attemptId: string }).attemptId) as { readonly state?: string } | undefined)?.state;
      return found;
    };
    const answer = await hearing.run(event, terminal, { ...at, rows });
    const [issue] = 'settled' in answer ? answer.settled : [];
    return read === 'abandoned' && issue !== undefined ? { settled: [{ ...issue, kind: recordRailAnswer }] as const } : answer;
  };
  const effect: AnyStationEffect = { ...hearing, run };
  return withFeature(generated, { ...current, stationEffects: effects.map((one) => (one === hearing ? effect : one)) });
};

/** #266 J5C1ZCYF, the decider half alone. */
export const J5C1ZCYF: RegistryMutant = { label: 'J5C1ZCYF (af93a9c3 reverted)', run: 'J5C1ZCYF', reverts: 'af93a9c3', registry: resolveRefusesAbandoned };
/** #266 J5C1ZCYF, the effect half alone: today's decider settles either command on an abandoned attempt, so this one is expected to pass (the two fixes overlap). */
export const J5C1ZCYF_EFFECT: RegistryMutant = { label: 'J5C1ZCYF effect half (139d9484 reverted)', run: 'J5C1ZCYF', reverts: '139d9484', registry: hearingRoutesByItsRead };
/** #266 J5C1ZCYF as the review found it: both fixes reverted. */
export const J5C1ZCYF_AS_FOUND: RegistryMutant = { label: 'J5C1ZCYF as found (af93a9c3 and 139d9484 reverted)', run: 'J5C1ZCYF', reverts: 'af93a9c3 139d9484', registry: (generated) => hearingRoutesByItsRead(resolveRefusesAbandoned(generated)) };

/** #245 PEGED1Z6: `started` is written before the seam is free, as before 516d0c46, so a restart while the sale waits behind a hold sends a sale that never left to `lost`. */
export const PEGED1Z6: RuntimeMutant = {
  label: 'PEGED1Z6 (516d0c46 reverted)',
  run: 'PEGED1Z6',
  reverts: '516d0c46',
  edits: [
    {
      find: "    try {\n      const settled = await onSeam(effect, async () => {\n        await waitForSeam(effect);\n        await store.markEffect(streamOf(event), effect.name, 'started', event.sequence);\n        let answer:",
      replace: "    await store.markEffect(streamOf(event), effect.name, 'started', event.sequence);\n    try {\n      const settled = await onSeam(effect, async () => {\n        await waitForSeam(effect);\n        let answer:",
    },
  ],
};

/** #245 3S1WBFVE: the hold after no answer is kept in memory only, as before 7bcd7326 wrote it down (EffectMarks.heldSince), so a restart drops it. */
export const S1WBFVE: RuntimeMutant = {
  label: '3S1WBFVE (7bcd7326 reverted)',
  run: '3S1WBFVE',
  reverts: '7bcd7326',
  edits: [{ find: '    await store.holdEffect(streamOf(event), effect.name, since);\n    await keepHold({ effect, stream: streamOf(event), event, since });', replace: '    await keepHold({ effect, stream: streamOf(event), event, since });' }],
};

/** F2, found by this check: a restart held the terminal holdAfterNoAnswerMs from the boot, as before 7dd7bd47, not past the interrupted call's own bound, so the next sale could reach a terminal still on the void. */
export const F2: RuntimeMutant = {
  label: 'F2 (7dd7bd47 reverted)',
  run: 'F2',
  reverts: '7dd7bd47',
  edits: [
    { find: '      await holdSeam(effect, event, heldFrom(effect, (await store.effectMarks(streamOf(event), effect.name))?.startedAt ?? null));', replace: '      await holdSeam(effect, event, clock());' },
    { find: '              const since = heldFrom(effect, marks.startedAt);', replace: '              const since = clock();' },
  ],
};

/** packages/station/src/runtime/effects.ts, the module vi.doMock replaces; vitest runs from the repo root (vitest.config.ts). */
export const EFFECTS_PATH = join(cwd(), 'packages/station/src/runtime/effects.ts');

/** Today's effects.ts with the mutant's edits, compiled in memory: it imports types only, so its text runs alone. */
export function compiled(mutant: RuntimeMutant): Record<string, unknown> {
  let source = readFileSync(EFFECTS_PATH, 'utf8');
  for (const { find, replace } of mutant.edits) {
    const at = source.indexOf(find);
    if (at === -1 || source.indexOf(find, at + 1) !== -1) throw new Error(`re-derive ${mutant.run} against effects.ts: its anchor does not match exactly once`);
    source = source.replace(find, replace);
  }
  const names: string[] = [];
  const body = stripTypeScriptTypes(source).replace(/^export (const|function) (\w+)/gm, (_, kind: string, name: string) => {
    names.push(name);
    return `${kind} ${name}`;
  });
  if (/^\s*(import|export)\b/m.test(body)) throw new Error(`re-derive ${mutant.run} against effects.ts: it now has a value import or an export this loader does not rewrite`);
  const load = runInThisContext(`(function () {\n${body}\nreturn { ${names.join(', ')} };\n})`, { filename: EFFECTS_PATH }) as () => Record<string, unknown>;
  return load();
}
