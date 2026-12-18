import { describe, expect, it } from 'vitest';
import { IMPORT_COLUMNS, importSheets, postingFault, type Posting, type PostingLine } from '../index.ts';
import { SAMPLE_BATCH } from './contract.ts';

const [invoice, journal] = SAMPLE_BATCH.postings as readonly [Posting, Posting];
const [debit, credit] = journal.lines as readonly [PostingLine, PostingLine];

describe('ledger port: postingFault', () => {
  it('passes a balanced posting', () => {
    expect(postingFault(invoice)).toBeNull();
    expect(postingFault(journal)).toBeNull();
  });

  it('names what is wrong', () => {
    expect(postingFault({ ...journal, lines: [] })).toBe('WMS-TRX-202612-J has no lines');
    expect(postingFault({ ...journal, lines: [{ ...debit, debitSen: 0.5 }, credit] })).toBe('WMS-TRX-202612-J has a line not in whole sen');
    expect(postingFault({ ...journal, lines: [{ ...debit, creditSen: 1 }, credit] })).toBe('WMS-TRX-202612-J has a line that is not one debit or one credit');
    expect(postingFault({ ...journal, lines: [{ ...debit, accountCode: '' }, credit] })).toBe('WMS-TRX-202612-J has a line with no account code');
    expect(postingFault({ ...journal, lines: [debit, { ...credit, creditSen: 63_999 }] })).toBe('WMS-TRX-202612-J does not balance: debits 64000 sen, credits 63999 sen');
    expect(postingFault({ ...invoice, creditorCode: null })).toBe('WMS-TRX-202612-P01 is a purchase invoice with no creditor');
  });
});

describe('ledger port: importSheets', () => {
  it("lays a batch out as AutoCount's master and detail sheets per kind, the creditor taking a purchase invoice's credit", () => {
    expect(importSheets(SAMPLE_BATCH)).toEqual([
      { name: 'AP Invoice Master', rows: [IMPORT_COLUMNS['purchase invoice'].master, ['WMS-TRX-202612-P01', '2026-12-31', '400-S001', 'Purchases from Sri Ternak, December 2026', 'MYR']] },
      { name: 'AP Invoice Detail', rows: [IMPORT_COLUMNS['purchase invoice'].detail, ['WMS-TRX-202612-P01', '610-000', 'Beef slices, 30,000 g', '', { sen: 96_000 }]] },
      { name: 'Journal Entry Master', rows: [IMPORT_COLUMNS['journal entry'].master, ['WMS-TRX-202612-J', '2026-12-31', 'Closing stock, December 2026']] },
      {
        name: 'Journal Entry Detail',
        rows: [IMPORT_COLUMNS['journal entry'].detail, ['WMS-TRX-202612-J', '330-000', 'Closing stock', '', { sen: 64_000 }, { sen: 0 }], ['WMS-TRX-202612-J', '615-000', 'Closing stock', '', { sen: 0 }, { sen: 64_000 }]],
      },
    ]);
  });

  it('leaves out a kind the batch does not hold, and makes nothing of a posting that would not import', () => {
    expect(importSheets({ ...SAMPLE_BATCH, postings: [journal] }).map((sheet) => sheet.name)).toEqual(['Journal Entry Master', 'Journal Entry Detail']);
    expect(() => importSheets({ ...SAMPLE_BATCH, postings: [{ ...invoice, creditorCode: null }] })).toThrow('ledger: WMS-TRX-202612-P01 is a purchase invoice with no creditor');
  });
});
