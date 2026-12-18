import { defineEmulator, type EmulatorControls } from '@makan/contracts';
import { PRINT_OUTCOMES, printer, printerTraits, type PRINTER_SCENARIOS, type PrintDocument, type PrinterAdapter, type PrintOutcome } from '../port/index.ts';

type Scenario = (typeof PRINTER_SCENARIOS)[number];

/** A document the emulator put on paper, under the key it was asked with. */
export interface Printed {
  readonly key: string;
  readonly document: PrintDocument;
}

export interface PrinterEmulatorState {
  readonly scenario: Scenario;
  readonly printed: readonly Printed[];
}

export interface PrinterEmulator extends PrinterAdapter, EmulatorControls<Scenario, Printed> {
  /** Load a fresh roll: paper out and paper low print again. */
  loadPaper(): void;
  /** What the printer shows now: its scenario, how many documents it printed, and the last one's kind and key. */
  now(): { readonly scenario: Scenario; readonly documents: number; readonly last: { readonly kind: PrintDocument['kind']; readonly key: string } | null };
  state(): PrinterEmulatorState;
}

/** What each scenario answers, and whether it puts the document on paper. */
const SCRIPTS: Readonly<Record<Scenario, { readonly outcome: PrintOutcome; readonly prints: boolean }>> = {
  printed: { outcome: 'printed', prints: true },
  'paper-low': { outcome: 'paper low', prints: true },
  'paper-out': { outcome: 'paper out', prints: false },
  offline: { outcome: 'offline', prints: false },
};

/** What `pos seam printer feed` takes. */
export const PRINTER_FEED = 'paper';

/**
 * The station's receipt printer with no hardware (RATIONALE 3.6): it keeps
 * every document it prints, as given, under its idempotency key.
 *
 *  printed    -> prints, answers printed
 *  paper-low  -> prints, answers paper low
 *  paper-out  -> prints nothing, answers paper out, until paper is loaded
 *  offline    -> prints nothing, answers offline
 *
 * A key it has printed under prints nothing more and answers as a print
 * would: a station that retries after a crash never gets a second receipt
 * (the device adapter does the same where the printer can tell). `observed()`
 * lists what it printed, oldest first.
 */
export function printerEmulator(restored?: PrinterEmulatorState): PrinterEmulator {
  let scenario: Scenario = restored?.scenario ?? 'printed';
  let printed: Printed[] = [...(restored?.printed ?? [])];
  return {
    answers: PRINT_OUTCOMES,
    print(document, idempotencyKey) {
      const script = SCRIPTS[scenario];
      if (script.prints && !printed.some((p) => p.key === idempotencyKey)) printed.push({ key: idempotencyKey, document });
      return Promise.resolve(script.outcome);
    },
    probe: () => Promise.resolve(SCRIPTS[scenario].outcome),
    loadPaper() {
      if (scenario === 'paper-out' || scenario === 'paper-low') scenario = 'printed';
    },
    now() {
      const last = printed.at(-1);
      return { scenario, documents: printed.length, last: last === undefined ? null : { kind: last.document.kind, key: last.key } };
    },
    arm(armed) {
      if (!Object.hasOwn(SCRIPTS, armed)) throw new Error(`the printer emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => [...printed],
    state: () => ({ scenario, printed: [...printed] }),
    reset() {
      scenario = 'printed';
      printed = [];
    },
  };
}

export const emulator = defineEmulator({
  seam: printer,
  traits: printerTraits,
  create: (restored?: PrinterEmulatorState) => printerEmulator(restored),
  state: (emulator: PrinterEmulator) => emulator.state(),
  feed: {
    value: `'${PRINTER_FEED}': load a fresh roll`,
    give: (emulator: PrinterEmulator, value: string) => {
      if (value !== PRINTER_FEED) throw new Error(`the printer emulator takes '${PRINTER_FEED}', not '${value}'`);
      emulator.loadPaper();
    },
  },
  now: (emulator: PrinterEmulator) => emulator.now(),
});
