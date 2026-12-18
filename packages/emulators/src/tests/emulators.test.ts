import { describe, expect, it } from 'vitest';
import type { EmulatorControls } from '@makan/contracts';
import { emulators, emulatorsState } from '../index.ts';
import { emulatorParts } from '../seams.gen.ts';

/** The composition: one emulator per seam folder, keyed by the seam's name, and a state that restores each. */
describe('emulators', () => {
  it('gives one fresh emulator per seam, keyed by its name', () => {
    const set = emulators();
    expect(Object.keys(set)).toEqual(emulatorParts.map((part) => part.seam.name));
    for (const emulator of Object.values(set)) expect(emulator.observed()).toEqual([]);
  });

  it('restores each emulator from emulatorsState(), through JSON', () => {
    const set = emulators();
    for (const part of emulatorParts) {
      const last = part.seam.scenarios.at(-1);
      const emulator: EmulatorControls<string, object> = set[part.seam.name];
      if (last !== undefined) emulator.arm(last);
    }
    const again = emulators(JSON.parse(JSON.stringify(emulatorsState(set))) as ReturnType<typeof emulatorsState>);
    expect(emulatorsState(again)).toEqual(emulatorsState(set));
  });
});
