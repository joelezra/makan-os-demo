import { describe, expect, it } from 'vitest';
import { keepSynced } from '../keep-synced.ts';
import type { SyncState } from '../sync.ts';

/**
 * The kiosk's sync loop (fnb-pos docs/spec/station-sync.md 1.1): a turn at
 * once, more turns at once while the cloud says there is more, then one every
 * 30 s; each settled state is told to the app; a turn that throws is logged
 * and the loop goes on.
 */
type Turn = { readonly state: SyncState; readonly more: boolean };

const script = (turns: readonly (Turn | Error)[]) => {
  let at = 0;
  return () => {
    const next = turns[Math.min(at, turns.length - 1)];
    at += 1;
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next ?? { state: 'ready' as const, more: false });
  };
};

describe('keeping a kiosk synced', () => {
  it('turns again at once while there is more, tells the app each settled state, and waits 30 s between rounds', async () => {
    const told: SyncState[] = [];
    const waits: number[] = [];
    let stop: () => void = () => undefined;
    stop = keepSynced({
      sync: script([{ state: 'getting ready', more: true }, { state: 'ready', more: false }, { state: 'ready', more: false }]),
      onState: (state) => told.push(state),
      warn: () => undefined,
      wait: (ms) => {
        waits.push(ms);
        if (waits.length === 2) stop();
        return Promise.resolve();
      },
    });
    await new Promise((done) => setTimeout(done, 0));
    expect(told).toEqual(['ready', 'ready']);
    expect(waits).toEqual([30_000, 30_000]);
  });

  it('logs a turn that throws and keeps going', async () => {
    const told: SyncState[] = [];
    const lines: string[] = [];
    let rounds = 0;
    let stop: () => void = () => undefined;
    stop = keepSynced({
      sync: script([new Error('store refused'), { state: 'ready', more: false }]),
      onState: (state) => told.push(state),
      warn: (line) => lines.push(line),
      wait: () => {
        rounds += 1;
        if (rounds === 2) stop();
        return Promise.resolve();
      },
    });
    await new Promise((done) => setTimeout(done, 0));
    expect(lines.join('\n')).toContain('store refused');
    expect(told).toEqual(['ready']);
  });
});
