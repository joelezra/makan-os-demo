import type { OutletId, Registry, Sequence, StationId } from '@makan/contracts';
import type { StationAdapters } from './adapters.ts';

type Store = Pick<StationAdapters['station event store'], 'holdCloud' | 'switchCloud' | 'cloudCopies' | 'readCloud'>;
type Link = Pick<StationAdapters['cloud link'], 'pull'>;

/**
 * What the kiosk may do after a turn of station sync (fnb-pos
 * docs/spec/station-sync.md 1.3 to 1.6):
 *  - ready: it holds a complete copy and sells from it, however old;
 *  - getting ready: it holds no complete copy yet and takes no order;
 *  - update app: it holds no complete copy, and the cloud holds an event its app cannot read;
 *  - set up: the cloud does not know its login, or names another outlet for it;
 *  - replaced: it was bound again; its login only uploads its last sales.
 */
export type SyncState = 'ready' | 'getting ready' | 'update app' | 'set up' | 'replaced';

export interface SyncTurn {
  readonly state: SyncState;
  readonly more: boolean;
  readonly held: number;
}

export interface SyncDeps {
  readonly link: Link;
  readonly store: Store;
  /** Each down kind this app folds, at the newest version it reads (`readsOf`). */
  readonly reads: Readonly<Record<string, number>>;
  /** The station and outlet this kiosk was set up as. */
  readonly binding: { readonly stationId: StationId; readonly outletId: OutletId };
  /**
   * Which cloud, group and outlet this kiosk syncs with (`syncScope`): part of every copy key it keeps, so a copy kept
   * for another (a reinstall over a kept store, or a build for another cloud) is never sold from or pulled on from.
   */
  readonly scope: string;
  /** Where a failed pull or an unreadable event is logged, with its cause; never shown to a diner. */
  readonly warn: (line: string) => void;
}

/** Each kind the cloud sends down, at the newest version this app's registry reads. */
export function readsOf(registry: Registry): Readonly<Record<string, number>> {
  return registry.downReads();
}

/** The part of a copy key this app adds: the kinds and versions it reads, so a new build that reads more builds a new copy. */
const readsKeyOf = (reads: Readonly<Record<string, number>>): string =>
  Object.entries(reads)
    .map(([kind, version]) => `${kind}@${String(version)}`)
    .sort()
    .join(',');

/** Which cloud, group and outlet a kiosk syncs with, as its copy keys name them. */
export function syncScope(origin: string, groupId: string, outletId: string): string {
  return `${origin} ${groupId} ${outletId}`;
}

/** A copy key: the cloud's down set, the kinds this app reads, and the cloud, group and outlet it is of. */
const keyOf = (cloudCopy: string, reads: Readonly<Record<string, number>>, scope: string): string => `${cloudCopy}/${readsKeyOf(reads)}/of ${scope}`;
/** The cloud's part of a copy key (the cloud's down set, before the first `/`). */
const cloudPartOf = (key: string): string => {
  const cut = key.indexOf('/');
  return cut === -1 ? key : key.slice(0, cut);
};

/**
 * One turn: pull from the cursor of the copy being built, else the one in
 * use; keep what comes down under the copy key (the cloud's down set and the
 * kinds this app reads); start a new copy beside the one in use when the key
 * changed; switch a built copy in once it is complete. `more` says to turn
 * again at once; `held` is how many down events the turn kept. `from` is the
 * copy to pull for when the last answer named another than the one being built.
 */
export async function syncOnce(deps: SyncDeps, from?: { readonly key: string; readonly through: Sequence | 0 }): Promise<SyncTurn> {
  const kept = await deps.store.cloudCopies();
  // A copy of another cloud, group or outlet is as good as none: never sold from, never pulled on from.
  const ours = (held: typeof kept.inUse) => (held?.key.endsWith(`/of ${deps.scope}`) === true ? held : null);
  const inUse = ours(kept.inUse);
  const building = ours(kept.building);
  const selling = inUse?.complete === true;
  const idle = (blocked = false): SyncState => (selling ? 'ready' : blocked ? 'update app' : 'getting ready');
  const current = from ?? building ?? inUse;
  // The cloud is asked with its own part of the key (it caps the field at 200 characters); the app's part is the reads it sends beside it.
  const asked = { after: current?.through ?? 0, copy: current?.key === undefined ? '' : cloudPartOf(current.key), reads: deps.reads };
  const result = await deps.link.pull(asked);
  switch (result.outcome) {
    case 'failed':
      deps.warn(`station sync: the pull failed (${result.cause}); trying again on the next turn`);
      return { state: idle(), more: false, held: 0 };
    case 'unknown':
      return { state: 'set up', more: false, held: 0 };
    case 'replaced':
      return { state: 'replaced', more: false, held: 0 };
    case 'answered':
      break;
  }
  const { answer } = result;
  if (answer.binding.stationId !== deps.binding.stationId || answer.binding.outletId !== deps.binding.outletId) {
    deps.warn(`station sync: the cloud names station ${answer.binding.stationId} at outlet ${answer.binding.outletId ?? 'none'}; this kiosk was set up as ${deps.binding.stationId} at ${deps.binding.outletId}`);
    return { state: 'set up', more: false, held: 0 };
  }
  const key = keyOf(answer.copy, deps.reads, deps.scope);
  const target = inUse?.key === key ? inUse : building?.key === key ? building : null;
  if (target === null) {
    // A new down set or a new build: a new copy from the start, beside the one in use.
    await deps.store.holdCloud(key, [], { through: 0, complete: false });
    return { state: idle(), more: true, held: 0 };
  }
  // The answer ran from another copy's cursor (a copy being built under a key the cloud no longer answers): ask again, now, from this copy's own.
  if (target.through !== asked.after) return from === undefined ? syncOnce(deps, target) : { state: idle(), more: true, held: 0 };
  const complete = !answer.more && answer.blocked === null;
  await deps.store.holdCloud(key, answer.events, { through: answer.through, complete: target.complete || complete });
  if (answer.blocked !== null) deps.warn(`station sync: app update needed: ${answer.blocked.kind}@${String(answer.blocked.version)} at ${String(answer.blocked.at)}; selling on what this kiosk holds`);
  if (target !== inUse && complete) {
    await deps.store.switchCloud(key);
    return { state: 'ready', more: false, held: answer.events.length };
  }
  return { state: target === inUse || selling ? 'ready' : idle(answer.blocked !== null), more: answer.more, held: answer.events.length };
}
