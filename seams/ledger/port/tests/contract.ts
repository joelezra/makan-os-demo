import { describe, expect, it } from 'vitest';
import type { LEDGER_SCENARIOS, LedgerAdapter, LedgerDelivery, PostingBatch } from '../index.ts';

type Scenario = (typeof LEDGER_SCENARIOS)[number];

/** An adapter under test, with the controls the contract needs; the emulator and each real adapter build one their own way. */
export interface LedgerUnderTest {
  readonly adapter: LedgerAdapter;
  /** The scenarios this adapter can play: the emulator every one, `off` only not-configured, `import-file` only file-made. */
  readonly plays: readonly Scenario[];
  /** Make the book answer as the scenario says, for every batch that follows. */
  arm(scenario: Scenario): void;
  /** The document numbers the book holds, or the files made hold, oldest first. */
  held(): readonly string[];
}

/** A month's purchases from one supplier and its stock journal, balanced, for the contract's cases. */
export const SAMPLE_BATCH: PostingBatch = {
  name: 'TRX 2026-12 month-end pack',
  book: 'test',
  postings: [
    {
      kind: 'purchase invoice',
      documentNumber: 'WMS-TRX-202612-P01',
      date: '2026-12-31',
      description: 'Purchases from Sri Ternak, December 2026',
      creditorCode: '400-S001',
      lines: [
        { accountCode: '610-000', taxCode: null, description: 'Beef slices, 30,000 g', debitSen: 96_000, creditSen: 0 },
        { accountCode: '400-S001', taxCode: null, description: 'Sri Ternak', debitSen: 0, creditSen: 96_000 },
      ],
    },
    {
      kind: 'journal entry',
      documentNumber: 'WMS-TRX-202612-J',
      date: '2026-12-31',
      description: 'Closing stock, December 2026',
      creditorCode: null,
      lines: [
        { accountCode: '330-000', taxCode: null, description: 'Closing stock', debitSen: 64_000, creditSen: 0 },
        { accountCode: '615-000', taxCode: null, description: 'Closing stock', debitSen: 0, creditSen: 64_000 },
      ],
    },
  ],
};

const NUMBERS = SAMPLE_BATCH.postings.map((posting) => posting.documentNumber);

const ANSWERS: Readonly<Record<Scenario, LedgerDelivery>> = {
  'file-made': { status: 'file made', documentNumbers: NUMBERS },
  posted: { status: 'posted', documentNumbers: NUMBERS },
  refused: { status: 'not delivered', reason: 'book refused' },
  down: { status: 'not delivered', reason: 'book down' },
  'not-configured': { status: 'not delivered', reason: 'not configured' },
};

/**
 * The port's contract: the emulator (emulator/tests) and every real adapter
 * (adapters/tests) run these cases for each scenario it plays, so what holds
 * on the emulator holds on the book.
 */
export function ledgerContract(name: string, make: () => LedgerUnderTest): void {
  describe(`${name}: the port's contract`, () => {
    it('delivers a batch once under its key: a repeat answers as the first and holds nothing more', async () => {
      const subject = make();
      for (const scenario of subject.plays) {
        subject.arm(scenario);
        const first = await subject.adapter.deliver(SAMPLE_BATCH, `e-${scenario}`);
        expect(first).toEqual(ANSWERS[scenario]);
        expect(await subject.adapter.deliver(SAMPLE_BATCH, `e-${scenario}`)).toEqual(first);
      }
      const delivered = subject.plays.filter((scenario) => scenario === 'file-made' || scenario === 'posted').length;
      expect(subject.held()).toEqual(Array.from({ length: delivered }, () => NUMBERS).flat());
    });

    it('refuses a batch that does not balance, before anything reaches the book', async () => {
      const subject = make();
      const [invoice] = SAMPLE_BATCH.postings;
      if (invoice === undefined) throw new Error('the sample has an invoice');
      const unbalanced = { ...SAMPLE_BATCH, postings: [{ ...invoice, lines: invoice.lines.map((line) => (line.debitSen > 0 ? { ...line, debitSen: line.debitSen + 1 } : line)) }] };
      await expect(subject.adapter.deliver(unbalanced, 'e-unbalanced')).rejects.toThrow('does not balance');
      expect(subject.held()).toEqual([]);
    });
  });
}
