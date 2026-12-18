import { describe, expect, it } from 'vitest';
import type { PrintDocument } from '../../port/index.ts';
import { printerContract } from '../../port/tests/contract.ts';
import { emulator, printerEmulator } from '../index.ts';

printerContract('the emulator', () => {
  const printer = printerEmulator();
  return { printer, arm: (scenario) => { printer.arm(scenario); }, printed: () => printer.observed().map((p) => p.key) };
});

const feed = emulator.feed;
if (feed === undefined) throw new Error('the printer emulator takes paper from outside');

const receipt = (total: string): PrintDocument => ({ kind: 'receipt', trading: 'test', lines: [{ kind: 'pair', left: 'Total', right: total }] });

describe('printer emulator', () => {
  it('refuses a scenario the port does not declare', () => {
    expect(() => {
      printerEmulator().arm('jammed' as never);
    }).toThrow("no script for 'jammed'");
  });

  it('says what it shows now: its scenario, how many documents, and the last one', async () => {
    const paper = printerEmulator();
    await paper.print(receipt('RM 34.00'), 'e1');
    expect(paper.now()).toEqual({ scenario: 'printed', documents: 1, last: { kind: 'receipt', key: 'e1' } });
  });

  it('loading paper ends paper out, never offline', async () => {
    const paper = printerEmulator();
    paper.arm('paper-out');
    feed.give(paper, 'paper');
    expect(await paper.print(receipt('RM 4.00'), 'after')).toBe('printed');
    paper.arm('offline');
    paper.loadPaper();
    expect(await paper.probe()).toBe('offline');
    expect(() => {
      feed.give(paper, 'ink');
    }).toThrow("takes 'paper'");
  });

  it('continues from its state, and reset clears it', () => {
    const paper = printerEmulator();
    void paper.print(receipt('RM 5.00'), 'kept');
    paper.arm('paper-low');
    const again = printerEmulator(emulator.state(paper));
    expect(again.now()).toEqual({ scenario: 'paper-low', documents: 1, last: { kind: 'receipt', key: 'kept' } });
    again.reset();
    expect(again.now()).toEqual({ scenario: 'printed', documents: 0, last: null });
  });
});
