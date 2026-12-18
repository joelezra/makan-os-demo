import { defineEmulator, type EmulatorControls } from '@makan/contracts';
import { isEmpty, scale, scaleTraits, type SCALE_SCENARIOS, type ScaleAdapter, type ScaleNow, type ScaleReading } from '../port/index.ts';

type Scenario = (typeof SCALE_SCENARIOS)[number];

export interface ScaleEmulatorState {
  readonly scenario: Scenario;
  /** The net weight on the plate, in grams. */
  readonly netGrams: number;
  /** Whether the plate has read empty since the station last took a weight (left out in a state saved before it: not emptied). */
  readonly emptiedSinceTaken?: boolean;
}

export interface ScaleEmulator extends ScaleAdapter, EmulatorControls<Scenario, ScaleReading> {
  /** Put a weight on the plate (net of the bowl's tare, so under zero once the bowl is lifted): every watcher gets the reading the armed scenario makes of it. */
  place(netGrams: number): void;
  /** What the scale reads now, or undefined while it is disconnected. */
  reading(): ScaleNow | undefined;
  state(): ScaleEmulatorState;
}

/** What each scenario makes of the weight on the plate; `disconnected` gives no reading at all, `under-range` dashes. */
const SCRIPTS: Readonly<Record<Scenario, (netGrams: number) => ScaleNow | undefined>> = {
  stable: (netGrams) => ({ netGrams, stable: true, checksumOk: true }),
  unstable: (netGrams) => ({ netGrams, stable: false, checksumOk: true }),
  disconnected: () => undefined,
  'checksum-error': (netGrams) => ({ netGrams, stable: true, checksumOk: false }),
  'under-range': () => ({ underRange: true }),
};

/**
 * The scale of an unattended station with no hardware (ADR 0004): it reports
 * the weight placed on it, as the armed scenario reads it.
 *
 *  stable          -> { netGrams, stable, checksum ok }
 *  unstable        -> { netGrams, not stable }: the weight never settles
 *  disconnected    -> no reading; probe answers disconnected
 *  checksum-error  -> { netGrams, stable, checksum not ok }
 *  under-range     -> { underRange }: the scale shows dashes (the bowl lifted after a tare); watchers are not told
 *
 * A watcher gets the current reading when it starts watching, then one per
 * `place` or `arm`. `observed()` lists every reading given.
 */
export function scaleEmulator(restored?: ScaleEmulatorState): ScaleEmulator {
  let scenario: Scenario = restored?.scenario ?? 'stable';
  let netGrams = restored?.netGrams ?? 0;
  let emptied = restored?.emptiedSinceTaken ?? false;
  let given: ScaleReading[] = [];
  const watchers = new Set<(reading: ScaleReading) => void>();
  const reading = () => SCRIPTS[scenario](netGrams);
  const tell = (onReading: (reading: ScaleReading) => void) => {
    const now = reading();
    if (now === undefined || 'underRange' in now) return;
    given.push(now);
    onReading(now);
  };
  const tellAll = () => {
    if (isEmpty(reading())) emptied = true;
    for (const watcher of watchers) tell(watcher);
  };

  return {
    watch(onReading) {
      watchers.add(onReading);
      tell(onReading);
      return () => watchers.delete(onReading);
    },
    probe: () => Promise.resolve(scenario === 'disconnected' ? 'disconnected' : 'connected'),
    place(grams) {
      if (!Number.isInteger(grams)) throw new Error(`the scale emulator takes a whole number of grams, not '${String(grams)}'`);
      netGrams = grams;
      tellAll();
    },
    reading,
    arm(armed) {
      if (!Object.hasOwn(SCRIPTS, armed)) throw new Error(`the scale emulator has no script for '${armed}'`);
      scenario = armed;
      tellAll();
    },
    emptiedSinceTaken: () => emptied,
    taken() {
      emptied = false;
    },
    observed: () => [...given],
    state: () => ({ scenario, netGrams, emptiedSinceTaken: emptied }),
    reset() {
      scenario = 'stable';
      netGrams = 0;
      emptied = false;
      given = [];
      tellAll();
    },
  };
}

export const emulator = defineEmulator({
  seam: scale,
  traits: scaleTraits,
  create: (restored?: ScaleEmulatorState) => scaleEmulator(restored),
  state: (emulator: ScaleEmulator) => emulator.state(),
  feed: {
    value: 'net grams on the plate, a whole number (under zero once the bowl is lifted off its tare)',
    give: (emulator: ScaleEmulator, value: string) => {
      if (!/^-?\d+$/.test(value)) throw new Error(`the scale emulator takes a whole number of grams, not '${value}'`);
      emulator.place(Number(value));
    },
  },
  now: (emulator: ScaleEmulator) => emulator.reading(),
});
