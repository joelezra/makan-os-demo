import { defineSeam } from '@makan/contracts';

/** One line of a posting: whole sen, a debit or a credit and never both. */
export interface PostingLine {
  readonly accountCode: string;
  readonly taxCode: string | null;
  readonly description: string;
  readonly debitSen: number;
  readonly creditSen: number;
}

/** Which AutoCount document a posting becomes. */
export type PostingKind = 'purchase invoice' | 'journal entry';

/**
 * What makan-os sends the books for one thing: its document number (ours,
 * the same on every render, so a repeat is found and never posted twice, A8),
 * its date, the supplier's creditor code for a purchase invoice (its source id
 * for AutoCount) and balanced lines. A purchase invoice's debits are what was
 * bought and its credits the creditor's.
 */
export interface Posting {
  readonly kind: PostingKind;
  readonly documentNumber: string;
  readonly date: string;
  readonly description: string;
  readonly creditorCode: string | null;
  readonly lines: readonly PostingLine[];
}

/** Postings sent together, for one legal entity's book, marked test or live as that book is (A9). */
export interface PostingBatch {
  readonly name: string;
  readonly book: 'live' | 'test';
  readonly postings: readonly Posting[];
}

/** What the adapter did: made the import file for a person to import (A11a), posted to the book, or nothing, and why. */
export type LedgerDelivery =
  | { readonly status: 'file made'; readonly documentNumbers: readonly string[] }
  | { readonly status: 'posted'; readonly documentNumbers: readonly string[] }
  | { readonly status: 'not delivered'; readonly reason: 'not configured' | 'book refused' | 'book down' };

export interface LedgerAdapter {
  /** `idempotencyKey` is the event id that asked: a repeat posts nothing more and answers as the first did. */
  deliver(batch: PostingBatch, idempotencyKey: string): Promise<LedgerDelivery>;
}

export const LEDGER_SCENARIOS = ['file-made', 'posted', 'refused', 'down', 'not-configured'] as const;

/**
 * The ledger seam (fnb-pos docs/spec/autocount.md A11): the one way makan-os
 * hands the books a posting, whatever the book's edition. A posting is a
 * list of balanced lines in sen, each with an account code, an optional tax
 * code and a debit or a credit; its kind says which AutoCount document it
 * becomes (a purchase invoice to a supplier, or a journal entry). WMS's
 * month-end pack (wms.md 7.8) is its first caller; the daily sales posting of
 * the accounts journeys comes later on the same port.
 *
 * Adapters: the emulator (../emulator) and `import-file` and `off`
 * (../adapters), picked by LEDGER; AutoCount Cloud and desktop come once the
 * client's edition is known, on this port unchanged. Whatever the adapter,
 * `importSheets` renders a batch into AutoCount's own Excel import layout,
 * the day-one guarantee every edition accepts (A11, A11a).
 */
export const ledger = defineSeam<LedgerAdapter>()('ledger', LEDGER_SCENARIOS);

const sum = (lines: readonly PostingLine[], side: 'debitSen' | 'creditSen') => lines.reduce((total, line) => total + line[side], 0);

/** Why a posting cannot go to a book, or null: lines in whole sen, one side each, at least one line, debits equal to credits, and a creditor on a purchase invoice. */
export function postingFault(posting: Posting): string | null {
  if (posting.lines.length === 0) return `${posting.documentNumber} has no lines`;
  for (const line of posting.lines) {
    if (!Number.isInteger(line.debitSen) || !Number.isInteger(line.creditSen) || line.debitSen < 0 || line.creditSen < 0) return `${posting.documentNumber} has a line not in whole sen`;
    if ((line.debitSen > 0) === (line.creditSen > 0)) return `${posting.documentNumber} has a line that is not one debit or one credit`;
    if (line.accountCode.length === 0) return `${posting.documentNumber} has a line with no account code`;
  }
  const debits = sum(posting.lines, 'debitSen');
  const credits = sum(posting.lines, 'creditSen');
  if (debits !== credits) return `${posting.documentNumber} does not balance: debits ${String(debits)} sen, credits ${String(credits)} sen`;
  if (posting.kind === 'purchase invoice' && (posting.creditorCode === null || posting.creditorCode.length === 0)) return `${posting.documentNumber} is a purchase invoice with no creditor`;
  return null;
}

type SheetCell = string | number | { readonly sen: number };

export interface ImportSheet {
  readonly name: string;
  readonly rows: readonly (readonly SheetCell[])[];
}

/**
 * The columns of AutoCount's Excel import templates, master and detail apart,
 * joined by DocNo (https://wiki.autocountsoft.com/wiki/Import_From_Excel: the
 * templates ship on the installer under Import Excel Templates). UNVERIFIED
 * against the client's own template: the accountant's copy decides, and only
 * these lists change when it does.
 */
export const IMPORT_COLUMNS = {
  'purchase invoice': { master: ['DocNo', 'DocDate', 'CreditorCode', 'Description', 'CurrencyCode'], detail: ['DocNo', 'AccNo', 'Description', 'TaxType', 'Amount'] },
  'journal entry': { master: ['DocNo', 'DocDate', 'Description'], detail: ['DocNo', 'AccNo', 'Description', 'TaxType', 'DR', 'CR'] },
} as const satisfies Record<PostingKind, { readonly master: readonly string[]; readonly detail: readonly string[] }>;

const SHEET_NAMES = { 'purchase invoice': 'AP Invoice', 'journal entry': 'Journal Entry' } as const satisfies Record<PostingKind, string>;

/**
 * A batch in AutoCount's Excel import layout: for each kind it holds, a
 * master sheet (one row per posting) and a detail sheet (one row per line),
 * in the batch's order. A purchase invoice's detail holds its debits, the
 * creditor taking the credit. Throws on a posting `postingFault` refuses, so
 * no file that would not import is made.
 */
export function importSheets(batch: PostingBatch): readonly ImportSheet[] {
  for (const posting of batch.postings) {
    const fault = postingFault(posting);
    if (fault !== null) throw new Error(`ledger: ${fault}`);
  }
  return (['purchase invoice', 'journal entry'] as const).flatMap((kind) => {
    const postings = batch.postings.filter((posting) => posting.kind === kind);
    if (postings.length === 0) return [];
    const columns = IMPORT_COLUMNS[kind];
    const master = postings.map((posting): readonly SheetCell[] => (kind === 'purchase invoice' ? [posting.documentNumber, posting.date, posting.creditorCode ?? '', posting.description, 'MYR'] : [posting.documentNumber, posting.date, posting.description]));
    const detail = postings.flatMap((posting) =>
      kind === 'purchase invoice'
        ? posting.lines.filter((line) => line.debitSen > 0).map((line): readonly SheetCell[] => [posting.documentNumber, line.accountCode, line.description, line.taxCode ?? '', { sen: line.debitSen }])
        : posting.lines.map((line): readonly SheetCell[] => [posting.documentNumber, line.accountCode, line.description, line.taxCode ?? '', { sen: line.debitSen }, { sen: line.creditSen }]),
    );
    return [
      { name: `${SHEET_NAMES[kind]} Master`, rows: [columns.master, ...master] },
      { name: `${SHEET_NAMES[kind]} Detail`, rows: [columns.detail, ...detail] },
    ];
  });
}
