import type { SyncState } from './sync.ts';

/** How long a kiosk waits between sync rounds (fnb-pos docs/spec/station-sync.md 1.1). */
const SYNC_EVERY_MS = 30_000;
/** At most this many turns in one round, so a long catch-up still lets the app breathe between rounds. */
const MOST_TURNS = 50;

export interface KeepSyncedOptions {
  /** One turn of station sync (`station.sync`). */
  sync(): Promise<{ readonly state: SyncState; readonly more: boolean }>;
  /** What the kiosk may do after each round: the app shows the sync screen for any state but ready. */
  onState(state: SyncState): void;
  /** Where a turn that throws is logged; the loop goes on. */
  warn(line: string): void;
  readonly everyMs?: number;
  readonly wait?: (ms: number) => Promise<void>;
}

/**
 * Keep a kiosk synced: a round at once, its turns repeated at once while the
 * cloud says there is more, then a round every 30 s. Returns the function that
 * stops it after the round under way.
 */
export function keepSynced(options: KeepSyncedOptions): () => void {
  const { everyMs = SYNC_EVERY_MS, wait = (ms) => new Promise<void>((done) => setTimeout(done, ms)) } = options;
  let stopped = false;
  // Read through a call, so the loop sees the flag the returned function sets while it awaited.
  const isStopped = () => stopped;
  const round = async () => {
    try {
      for (let turn = 0; turn < MOST_TURNS; turn += 1) {
        const done = await options.sync();
        if (!done.more || turn === MOST_TURNS - 1) {
          options.onState(done.state);
          return;
        }
      }
    } catch (error) {
      options.warn(`station sync: a turn failed (${error instanceof Error ? error.message : String(error)}); trying again on the next round`);
    }
  };
  void (async () => {
    while (!isStopped()) {
      await round();
      if (isStopped()) return;
      await wait(everyMs);
    }
  })();
  return () => {
    stopped = true;
  };
}
