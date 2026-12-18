import { describe, expect, it } from 'vitest';
import { SCALE_SCENARIOS, type ScaleReading } from '../../port/index.ts';
import { scaleEmulator } from '../index.ts';

describe('scale emulator', () => {
  it('reports the weight placed on it, stable, to every watcher', async () => {
    const scale = scaleEmulator();
    const seen: ScaleReading[] = [];
    const stop = scale.watch((r) => seen.push(r));
    scale.place(412);
    stop();
    scale.place(500);
    expect(seen).toEqual([
      { netGrams: 0, stable: true, checksumOk: true },
      { netGrams: 412, stable: true, checksumOk: true },
    ]);
    expect(scale.reading()).toEqual({ netGrams: 500, stable: true, checksumOk: true });
    expect(await scale.probe()).toBe('connected');
  });

  it('plays every scenario its port declares', async () => {
    const scale = scaleEmulator();
    scale.place(250);
    const play = async (scenario: (typeof SCALE_SCENARIOS)[number]) => {
      scale.arm(scenario);
      return { reading: scale.reading(), probe: await scale.probe() };
    };
    expect(await play('unstable')).toEqual({ reading: { netGrams: 250, stable: false, checksumOk: true }, probe: 'connected' });
    expect(await play('checksum-error')).toEqual({ reading: { netGrams: 250, stable: true, checksumOk: false }, probe: 'connected' });
    expect(await play('disconnected')).toEqual({ reading: undefined, probe: 'disconnected' });
    expect(await play('under-range')).toEqual({ reading: { underRange: true }, probe: 'connected' });
    expect(await play('stable')).toEqual({ reading: { netGrams: 250, stable: true, checksumOk: true }, probe: 'connected' });
    expect(() => {
      scale.arm('wobbly' as never);
    }).toThrow("no script for 'wobbly'");
  });

  it('takes whole grams only, under zero too (net of tare, the bowl lifted), and continues from its state', () => {
    const scale = scaleEmulator();
    scale.place(-50);
    expect(scale.reading()).toEqual({ netGrams: -50, stable: true, checksumOk: true });
    expect(() => {
      scale.place(1.5);
    }).toThrow();
    scale.place(300);
    scale.arm('unstable');
    expect(scaleEmulator(scale.state()).reading()).toEqual({ netGrams: 300, stable: false, checksumOk: true });
  });

  it('reads the plate as emptied once it reads 0 g or less or under range, until the station takes a weight, and keeps that in its state', () => {
    const scale = scaleEmulator();
    expect(scale.emptiedSinceTaken()).toBe(false);
    scale.place(486);
    expect(scale.emptiedSinceTaken()).toBe(false);
    scale.place(0);
    expect(scale.emptiedSinceTaken()).toBe(true);
    scale.place(380);
    scale.taken();
    expect(scale.emptiedSinceTaken()).toBe(false);
    expect(scaleEmulator(scale.state()).emptiedSinceTaken()).toBe(false);
    scale.arm('under-range');
    expect(scale.emptiedSinceTaken()).toBe(true);
    expect(scaleEmulator(scale.state()).emptiedSinceTaken()).toBe(true);
    expect(scaleEmulator({ scenario: 'stable', netGrams: 486 }).emptiedSinceTaken()).toBe(false);
  });
});
