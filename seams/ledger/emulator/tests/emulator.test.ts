import { describe, expect, it } from 'vitest';
import { LEDGER_SCENARIOS } from '../../port/index.ts';
import { ledgerContract, SAMPLE_BATCH } from '../../port/tests/contract.ts';
import { emulator, ledgerEmulator } from '../index.ts';

ledgerContract('ledger emulator', () => {
  const book = ledgerEmulator();
  return { adapter: book, plays: LEDGER_SCENARIOS, arm: (scenario) => { book.arm(scenario); }, held: () => book.observed().flatMap((kept) => kept.batch.postings.map((posting) => posting.documentNumber)) };
});

describe('ledger emulator', () => {
  it('has no script for an unknown scenario', () => {
    expect(() => {
      ledgerEmulator().arm('flood' as 'posted');
    }).toThrow("no script for 'flood'");
  });

  it('continues from its state through JSON, and reset forgets', async () => {
    const first = emulator.create();
    await first.deliver(SAMPLE_BATCH, 'e1');
    first.arm('down');
    const again = emulator.create(JSON.parse(JSON.stringify(emulator.state(first))) as ReturnType<typeof emulator.state>);
    expect(await again.deliver(SAMPLE_BATCH, 'e2')).toEqual({ status: 'not delivered', reason: 'book down' });
    expect(await again.deliver(SAMPLE_BATCH, 'e1')).toMatchObject({ status: 'file made' });
    again.reset();
    expect(again.observed()).toEqual([]);
  });
});
