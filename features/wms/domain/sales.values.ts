/** The most sold lines one day's sales at one location hold: a bound on what a request holds. */
export const MOST_SALES_LINES = 2_000;

/** The most characters an outside POS's item name holds, as its export gives it. */
export const MOST_OUTSIDE_NAME_CHARS = 120;

/** The most of one menu item sold in a day, in count or in grams: a bound on what a request holds. */
export const MOST_SOLD = 10_000_000;

/** The pages of sales coming in: each outlet's days of sales and the outside items no menu item holds yet. */
export const SALES_ROUTES = {
  salesIn: { path: '/stock/sales-in', access: 'staff', intent: "Each outlet's sales coming in from FeedMe or StoreHub: the owner reads one day's sales export, says which columns hold each item's id, its name and how much sold, and imports it for an outlet's stock location and day; every day imported, what it sold and what its recipes used; and the outside items that no menu item holds yet, to link on the menu item list." },
} as const;

/** A sales export as read: its header's cells and each line's cells below it, the export's own line number kept for what is said about a line. */
export interface SalesSheet {
  readonly header: readonly string[];
  readonly rows: readonly { readonly line: number; readonly cells: readonly string[] }[];
}

/** Why a sales export could not be read at all. */
export type SalesSheetProblem = 'empty' | 'unclosed quote';

const delimiterOf = (firstLine: string): string => {
  const counts = ['\t', ';', ','].map((mark) => ({ mark, count: firstLine.split(mark).length - 1 }));
  return counts.reduce((best, each) => (each.count > best.count ? each : best), { mark: ',', count: 0 }).mark;
};

/**
 * Reads a sales export saved as CSV (or copied from a spreadsheet, tab separated):
 * the separator is whichever of tab, semicolon and comma the header holds most of;
 * a cell in double quotes may hold the separator, a line end or a doubled quote;
 * a byte order mark, Windows line ends and blank lines are read past.
 */
export function readSalesSheet(text: string): { readonly ok: true; readonly sheet: SalesSheet } | { readonly ok: false; readonly problem: SalesSheetProblem } {
  const body = text.replace(/^﻿/, '');
  const mark = delimiterOf(body.split(/\r?\n/, 1)[0] ?? '');
  const lines: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let startedOn = 1;
  const endCell = () => {
    cells.push(cell.trim());
    cell = '';
  };
  const endLine = () => {
    endCell();
    if (cells.some((each) => each !== '')) lines.push({ line: startedOn, cells });
    cells = [];
    startedOn = line;
  };
  for (let at = 0; at < body.length; at += 1) {
    const char = body.charAt(at);
    if (quoted) {
      if (char === '"' && body.charAt(at + 1) === '"') {
        cell += '"';
        at += 1;
      } else if (char === '"') quoted = false;
      else {
        if (char === '\n') line += 1;
        cell += char;
      }
    } else if (char === '"' && cell.trim() === '') {
      cell = '';
      quoted = true;
    } else if (char === mark) endCell();
    else if (char === '\n') {
      line += 1;
      endLine();
    } else if (char !== '\r') cell += char;
  }
  if (quoted) return { ok: false, problem: 'unclosed quote' };
  endLine();
  const [header, ...rows] = lines;
  if (header === undefined || rows.length === 0) return { ok: false, problem: 'empty' };
  return { ok: true, sheet: { header: header.cells, rows } };
}

/** Which of the export's columns hold an item's id, its name (or none) and how much of it sold, by their place in the header. */
export interface SalesColumns {
  readonly id: number;
  readonly name: number | null;
  readonly quantity: number;
}

/** What is wrong with one line of the export: how much sold is missing, not a number, below zero, not whole when sold by count, or more than a day holds. */
export type SalesLineProblem = 'no quantity' | 'not a number' | 'below zero' | 'not whole' | 'too much';

/** One outside item's sales for the day as `import outlet sales` takes it. */
export interface SalesLineRead {
  readonly sourceId: string;
  readonly name: string | null;
  readonly sold: { readonly kind: 'count'; readonly count: number } | { readonly kind: 'grams'; readonly grams: number };
}

const amountOf = (typed: string): number | null => {
  const plain = typed.replace(/[\s,]/g, '');
  return /^-?\d+(\.\d+)?$/.test(plain) ? Number(plain) : null;
};

/**
 * The day's sales lines from a sales export, by the columns the owner named:
 * a line with no id is read past (a blank or a total line); the lines of one id
 * add up, in the order the id first appears (an export lists an item once per
 * variant); a sold quantity of zero leaves the item out. Grams are rounded half
 * up. Each line wrong in how much it sold is named, with its line in the export.
 */
export function salesLinesOf(sheet: SalesSheet, columns: SalesColumns, soldBy: 'count' | 'grams'): { readonly lines: readonly SalesLineRead[]; readonly problems: readonly { readonly line: number; readonly problem: SalesLineProblem }[] } {
  const totals = new Map<string, { name: string | null; amount: number }>();
  const problems: { line: number; problem: SalesLineProblem }[] = [];
  for (const row of sheet.rows) {
    const sourceId = (row.cells[columns.id] ?? '').trim();
    if (sourceId === '') continue;
    const typed = (row.cells[columns.quantity] ?? '').trim();
    const amount = amountOf(typed);
    const problem: SalesLineProblem | null = typed === '' ? 'no quantity' : amount === null ? 'not a number' : amount < 0 ? 'below zero' : soldBy === 'count' && !Number.isInteger(amount) ? 'not whole' : null;
    if (problem !== null || amount === null) {
      problems.push({ line: row.line, problem: problem ?? 'not a number' });
      continue;
    }
    const name = columns.name === null ? null : (row.cells[columns.name] ?? '').trim().slice(0, MOST_OUTSIDE_NAME_CHARS) || null;
    const held = totals.get(sourceId);
    totals.set(sourceId, { name: held?.name ?? name, amount: (held?.amount ?? 0) + amount });
  }
  const lines: SalesLineRead[] = [];
  for (const [sourceId, { name, amount }] of totals) {
    const whole = Math.round(amount);
    if (whole === 0) continue;
    if (whole > MOST_SOLD) {
      problems.push({ line: sheet.rows.find((row) => (row.cells[columns.id] ?? '').trim() === sourceId)?.line ?? 0, problem: 'too much' });
      continue;
    }
    lines.push({ sourceId, name, sold: soldBy === 'count' ? { kind: 'count', count: whole } : { kind: 'grams', grams: whole } });
  }
  return { lines, problems: [...problems].sort((a, b) => a.line - b.line) };
}
