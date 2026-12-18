import { describe, expect, it } from 'vitest';
import type { Instant } from '@makan/contracts';
import { stationEventStoreEmulator, type StationEventStoreEmulator, type StationEventStoreEmulatorState } from '../index.ts';
import { kiosk, neverDeletes, type Subject } from '../../port/tests/contract.ts';

/**
 * R1 at run time (Joel 2026-11-07: test every possible way of a potential
 * deletion path): the emulator through hundreds of random runs of every
 * operation, with a caller that tampers with everything it touches. The
 * SQLite device store runs `neverDeletes` too (device/tests/device.test.ts).
 */
const DAY = 24 * 60 * 60 * 1000;

function emulatorSubject(saved?: StationEventStoreEmulatorState, now = { at: Date.parse('2026-11-06T02:00:00Z') }): Subject {
  // The clock moves on every read of it, up to two days a step, so peer retention lapses and returns.
  const clock = (): Instant => new Date((now.at += Math.floor(DAY / 7))).toISOString() as Instant;
  const store: StationEventStoreEmulator = stationEventStoreEmulator(saved === undefined ? { clock } : { clock, restored: saved });
  return {
    store,
    restart: () => Promise.resolve(emulatorSubject(JSON.parse(JSON.stringify(store.state())) as StationEventStoreEmulatorState, now)),
    arm: (scenario) => {
      store.arm(scenario);
    },
    exposed: () => [store.observed(), ...Object.values(store.state().streams)],
  };
}

const SEEDS = 300;
const STEPS = 80;

describe('R1 at run time: no sequence of operations loses or changes an event', () => {
  it(`holds over ${String(SEEDS)} random runs of ${String(STEPS)} steps`, async () => {
    for (let seed = 1; seed <= SEEDS; seed++) await neverDeletes(() => Promise.resolve(emulatorSubject()), seed, STEPS);
  }, 60_000); // 24k random operations: about 2 s on an idle machine, several times that on a loaded CI runner.

  it('sees a lost event: a store that drops one is caught', async () => {
    // A store that, from its 60th read on, no longer gives back its first live event, before and after a restart.
    let reads = 0;
    const leaky = (subject: Subject): Subject => ({
      ...subject,
      restart: async () => leaky(await subject.restart()),
      store: {
        ...subject.store,
        read: async (stream, after, limit) => {
          const events = await subject.store.read(stream, after, limit);
          const first = events.find((e) => (e as { trading?: { mode: string } }).trading?.mode === 'live');
          return stream.startsWith(`${kiosk}@`) && ++reads >= 60 ? events.filter((e) => e !== first) : events;
        },
      },
    });
    await expect(neverDeletes(() => Promise.resolve(leaky(emulatorSubject())), 1, 200)).rejects.toThrow(/u1@\d+ #\d+, \{"mode":"live"\}\) is gone/);
  });

  it('sees a reused sequence: a store that numbers a new series on from the old one is caught', async () => {
    // A store that, after its first roll, hands back each append as if it were still in the closed stream.
    const reusing = (subject: Subject, rolled = { yes: false }): Subject => ({
      ...subject,
      restart: async () => reusing(await subject.restart(), rolled),
      store: {
        ...subject.store,
        open: async (owner) => {
          const opened = await subject.store.open(owner);
          if (opened.status === 'rolled') rolled.yes = true;
          return opened;
        },
        append: async (events, writeProjections) => {
          const stored = await subject.store.append(events, writeProjections);
          return rolled.yes ? stored.map((e) => ({ ...e, streamId: `${kiosk}@1` }) as typeof e) : stored;
        },
      },
    });
    await expect((async () => {
      for (let seed = 1; seed <= 20; seed++) await neverDeletes(() => Promise.resolve(reusing(emulatorSubject())), seed, 200);
    })()).rejects.toThrow(/u1@1 #\d+ reused/);
  });
});
