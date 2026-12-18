import { defineEmulator, type EmulatorControls } from '@makan/contracts';
import { SCANNER_SCENARIOS, keyReader, scanner, scannerTraits, type ScannerAdapter } from '../port/index.ts';

type Scenario = (typeof SCANNER_SCENARIOS)[number];

export interface ScannerEmulatorState {
  readonly scenario: Scenario;
  readonly scanned: readonly string[];
}

export interface ScannerEmulator extends ScannerAdapter, EmulatorControls<Scenario, { readonly code: string }> {
  /** Hold a code under the scanner: iMin types it, then Enter, so every watcher gets it without the blanks around it; unless it cannot be read or no scanner is attached. */
  scan(code: string): void;
  /** Keys as iMin's service types them into the app (Enter as "\n"), for replaying a recorded scan key by key: the keys up to Enter are one code. */
  type(text: string): void;
  state(): ScannerEmulatorState;
}

/**
 * The station's code scanner with no hardware, as the outlet's iMin Crane 1
 * behaves (port/tests/imin-crane-1.ts, recorded 6 Dec 2026): a scan arrives
 * as the code's keys and one Enter, read once; a read that fails sends
 * nothing.
 *
 *  scan        -> each `scan(code)` reaches every watcher, once
 *  unreadable  -> the reader cannot read what is held (a QR on a dim phone): nothing arrives; probe still answers connected
 *  no-scanner  -> scans reach no one; probe answers disconnected
 *
 * `type` replays a recording key by key, under the armed scenario as `scan`
 * does, through the port's `keyReader`, as the key-wedge adapter reads keys
 * on the kiosk; a key while the scenario is not `scan` is one no one read.
 * `now` times the keys (a test passes its own clock).
 * `observed()` lists the codes read, last one last.
 */
export function scannerEmulator(restored?: ScannerEmulatorState, { now = () => Date.now() }: { readonly now?: () => number } = {}): ScannerEmulator {
  let scenario: Scenario = restored?.scenario ?? 'scan';
  let scanned: string[] = [...(restored?.scanned ?? [])];
  const reader = keyReader({ now, isReading: () => scenario === 'scan', onRead: (code) => scanned.push(code) });
  return {
    watch: reader.watch,
    probe: () => Promise.resolve(scenario === 'no-scanner' ? 'disconnected' : 'connected'),
    scan(shown) {
      const code = shown.trim();
      if (code.length === 0) throw new Error('the scanner emulator scans a code, not an empty string');
      if (scenario !== 'scan') return;
      reader.read(code);
    },
    type: reader.keys,
    arm(armed) {
      // A drill reaches here with any string the CLI was given.
      if (!(SCANNER_SCENARIOS as readonly string[]).includes(armed)) throw new Error(`the scanner emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => scanned.map((code) => ({ code })),
    state: () => ({ scenario, scanned: [...scanned] }),
    reset() {
      scenario = 'scan';
      scanned = [];
      reader.reset();
    },
  };
}

export const emulator = defineEmulator({
  seam: scanner,
  traits: scannerTraits,
  create: (restored?: ScannerEmulatorState) => scannerEmulator(restored),
  state: (emulator: ScannerEmulator) => emulator.state(),
  feed: {
    value: 'the code held under the scanner',
    give: (emulator: ScannerEmulator, value: string) => {
      emulator.scan(value);
    },
  },
  now: (emulator: ScannerEmulator) => emulator.observed().at(-1),
});
