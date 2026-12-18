import { describe, expect, it } from 'vitest';
import { defineSeam, Instant, type AnyStationEffect, type StoredEvent } from '@makan/contracts';
import { emulators } from '@makan/emulators';
import { DEMO_SHOP } from '../../demo-shop.ts';
import { bootStation } from '../boot.ts';

/**
 * The station effects at boot: each declared effect runs on the adapter the
 * binding picks for its seam, wakes on every append the executor makes, and
 * the station says what holds it.
 */
const u1 = DEMO_SHOP['u1'];
if (u1 === undefined) throw new Error('the demo shop has u1');

const clockFrom = (iso: string) => {
  let now = Instant.parse(iso);
  return {
    clock: () => now,
    set: (to: string) => {
      now = Instant.parse(to);
    },
  };
};

describe('station effects at boot', () => {
  it('an effect wakes on what the executor appends, and calls the emulator its binding picks by default', async () => {
    const time = clockFrom('2026-11-07T03:00:00+08:00');
    const devices = emulators();
    const seen: { kind: string; probe: string }[] = [];
    const station = await bootStation(u1, {
      clock: time.clock,
      devices,
      registry: (generated) => {
        const join = generated.stationDay();
        if (join === undefined) throw new Error('a station keeps its day');
        const effect = {
          name: 'toy weigh on open',
          intent: 'x',
          delivery: 'at least once',
          on: [join.opens],
          seam: defineSeam<object>()('scale', ['stable']),
          kinds: ['unattended'],
          issues: [],
          timeoutMs: 1_000,
          giveUpAfterMs: 60_000,
          run: async (event: StoredEvent, scale: { probe(): Promise<string> }) => {
            seen.push({ kind: event.kind, probe: await scale.probe() });
            return { settled: [] };
          },
          fallback: () => [],
        } as unknown as AnyStationEffect;
        return { ...generated, stationEffects: () => [effect] };
      },
    });
    let told = 0;
    station.changed(() => {
      told += 1;
    });
    await station.effectsIdle();
    expect(seen).toEqual([]);
    time.set('2026-11-08T05:00:00+08:00');
    await station.executor.keepDay();
    await station.effectsIdle();
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen.map((s) => s.probe))).toEqual(new Set(['connected']));
    expect(told).toBeGreaterThan(0);
    expect(station.effects()).toEqual([{ effect: 'toy weigh on open', seam: 'scale', waiting: 0, held: null, since: null, unrecorded: false, calling: null, reached: null }]);
  });

  it('a listener that throws never fails an accepted command, and the other listeners still hear of it', async () => {
    const time = clockFrom('2026-11-07T03:00:00+08:00');
    const warnings: string[] = [];
    const station = await bootStation(u1, { clock: time.clock, warn: (line) => warnings.push(line) });
    await station.effectsIdle();
    station.changed(() => {
      throw new Error('the screen is gone');
    });
    let told = 0;
    station.changed(() => {
      told += 1;
    });
    time.set('2026-11-08T05:00:00+08:00');
    await expect(station.executor.keepDay()).resolves.toBeUndefined();
    expect(told).toBeGreaterThan(0);
    expect(warnings).toContainEqual(expect.stringMatching(/a station change listener threw: Error: the screen is gone/));
  });

  it('an effect that does not name this station\'s kind does not run here: a kiosk runs no kitchen printer', async () => {
    let called = 0;
    const station = await bootStation(u1, {
      clock: () => Instant.parse('2026-11-07T03:00:00+08:00'),
      registry: (generated) => {
        const effect = {
          name: 'toy print elsewhere',
          intent: 'x',
          delivery: 'at least once',
          on: [],
          seam: defineSeam<object>()('printer', ['printed']),
          kinds: ['kds'],
          issues: [],
          timeoutMs: 1_000,
          giveUpAfterMs: 60_000,
          run: () => {
            called += 1;
            return Promise.resolve({ settled: [] });
          },
          fallback: () => [],
        } as unknown as AnyStationEffect;
        return { ...generated, stationEffects: () => [effect] };
      },
    });
    await station.effectsIdle();
    expect(station.effects()).toEqual([]);
    expect(station.adapters).toEqual({ ok: true });
    expect(called).toBe(0);
  });
});
