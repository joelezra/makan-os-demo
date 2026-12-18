import { describe, expect, it } from 'vitest';
import type { PRINTER_SCENARIOS, PrintDocument, PrinterAdapter, PrintOutcome } from '../index.ts';

type Scenario = (typeof PRINTER_SCENARIOS)[number];

/** A printer under test, with the controls the contract needs; the emulator and each device adapter build one their own way. */
export interface PrinterUnderTest {
  readonly printer: PrinterAdapter;
  /** Make the printer answer as the scenario says, for every call that follows. */
  arm(scenario: Scenario): void;
  /** The keys of the documents that reached paper, oldest first. */
  printed(): readonly string[];
}

const receipt = (total: string): PrintDocument => ({ kind: 'receipt', trading: 'test', lines: [{ kind: 'pair', left: 'Total', right: total }] });

const ANSWER: Readonly<Record<Scenario, PrintOutcome>> = { printed: 'printed', 'paper-low': 'paper low', 'paper-out': 'paper out', offline: 'offline' };

/**
 * The port's contract: the emulator (emulator/tests) and every device
 * adapter (device/tests) run these cases, so a receipt a recipe proves on the
 * emulator prints the same way on the kiosk. Each case runs against what the
 * printer says it can tell (`PrinterAdapter.answers`): a paper case for a printer
 * that cannot tell paper states is skipped under a name that says so, and the
 * retry case runs from offline instead. The port's test entry
 * (tools/features/layout.json).
 */
export function printerContract(name: string, make: () => PrinterUnderTest): void {
  const { answers } = make().printer;
  const told = (scenario: Scenario) => answers.includes(ANSWER[scenario]);
  const paperCase = (scenario: 'paper-low' | 'paper-out', title: string, body: () => Promise<void>) => {
    if (told(scenario)) it(title, body);
    else it.skip(`${scenario}: not run, this printer cannot tell '${ANSWER[scenario]}' (it answers offline there)`, body);
  };
  describe(`${name}: the port's contract`, () => {
    it('answers printed and offline at least, and only answers the port declares', () => {
      expect(answers).toEqual(expect.arrayContaining(['printed', 'offline']));
      expect(answers.every((answer) => Object.values(ANSWER).includes(answer))).toBe(true);
    });

    it('printed: each document once under its key, and a repeat of the key in the same run answers printed and prints nothing more', async () => {
      const subject = make();
      expect(await subject.printer.print(receipt('RM 34.00'), 'e1')).toBe('printed');
      expect(await subject.printer.print(receipt('RM 34.00'), 'e1')).toBe('printed');
      expect(await subject.printer.print(receipt('RM 12.50'), 'e2')).toBe('printed');
      expect(subject.printed()).toEqual(['e1', 'e2']);
      expect(await subject.printer.probe()).toBe('printed');
    });

    paperCase('paper-low', 'paper-low: prints, and says the paper is low', async () => {
      const subject = make();
      subject.arm('paper-low');
      expect(await subject.printer.print(receipt('RM 1.00'), 'low')).toBe('paper low');
      expect(await subject.printer.probe()).toBe('paper low');
      expect(subject.printed()).toEqual(['low']);
    });

    paperCase('paper-out', 'paper-out: prints nothing, and says why', async () => {
      const subject = make();
      subject.arm('paper-out');
      expect(await subject.printer.print(receipt('RM 2.00'), 'out')).toBe('paper out');
      expect(await subject.printer.probe()).toBe('paper out');
      expect(subject.printed()).toEqual([]);
    });

    it('offline: prints nothing, and says why', async () => {
      const subject = make();
      subject.arm('offline');
      expect(await subject.printer.print(receipt('RM 3.00'), 'off')).toBe('offline');
      expect(await subject.printer.probe()).toBe('offline');
      expect(subject.printed()).toEqual([]);
    });

    const down: Scenario = told('paper-out') ? 'paper-out' : 'offline';
    it(down === 'paper-out' ? 'a key that found no paper prints once the printer is back' : "a key that found the printer offline prints once it is back (run from offline: this printer cannot tell 'paper out')", async () => {
      const subject = make();
      subject.arm(down);
      expect(await subject.printer.print(receipt('RM 4.00'), 'retry')).toBe(ANSWER[down]);
      subject.arm('printed');
      expect(await subject.printer.print(receipt('RM 4.00'), 'retry')).toBe('printed');
      expect(subject.printed()).toEqual(['retry']);
    });
  });
}
