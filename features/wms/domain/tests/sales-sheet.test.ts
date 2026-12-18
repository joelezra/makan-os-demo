import { describe, expect, it } from 'vitest';
import { readSalesSheet, salesLinesOf } from '../sales.values.ts';

const sheetOf = (text: string) => {
  const read = readSalesSheet(text);
  if (!read.ok) throw new Error(read.problem);
  return read.sheet;
};

describe('reading a sales export', () => {
  it('reads a CSV with a byte order mark, Windows line ends, quoted cells and blank lines', () => {
    const sheet = sheetOf('﻿SKU,Item,Qty\r\nFM-MALA,"Mala bowl, large",12\r\n\r\nFM-TEA,"Tea ""iced""",3\r\n\r\n');
    expect(sheet.header).toEqual(['SKU', 'Item', 'Qty']);
    expect(sheet.rows).toEqual([
      { line: 2, cells: ['FM-MALA', 'Mala bowl, large', '12'] },
      { line: 4, cells: ['FM-TEA', 'Tea "iced"', '3'] },
    ]);
  });

  it('reads lines copied from a spreadsheet, tab separated, and a semicolon export', () => {
    expect(sheetOf('Code\tName\tSold\nA1\tSoya cup\t4\n').rows).toEqual([{ line: 2, cells: ['A1', 'Soya cup', '4'] }]);
    expect(sheetOf('Code;Name;Sold\nA1;Soya cup;4\n').rows).toEqual([{ line: 2, cells: ['A1', 'Soya cup', '4'] }]);
  });

  it('a quoted cell holding a line end keeps the line numbers of the lines after it', () => {
    expect(sheetOf('Code,Name,Sold\nA1,"Two\nlines",1\nA2,Tea,2\n').rows.map((row) => row.line)).toEqual([2, 4]);
  });

  it('an export with no line under its header, or a quote never closed, is not read', () => {
    expect(readSalesSheet('Code,Name,Sold\n')).toEqual({ ok: false, problem: 'empty' });
    expect(readSalesSheet('')).toEqual({ ok: false, problem: 'empty' });
    expect(readSalesSheet('Code,Name,Sold\nA1,"Tea,2\n')).toEqual({ ok: false, problem: 'unclosed quote' });
  });
});

describe("the day's sales lines from an export", () => {
  const sheet = sheetOf(['Id,Name,Qty', 'FM-MALA,Mala bowl,12', 'FM-TEA,Iced tea,1,200', 'FM-MALA,Mala bowl (spicy),3', ',Total,15', 'FM-ZERO,Nothing sold,0', 'FM-BAD,Odd,abc', 'FM-HALF,Half,1.5', 'FM-NEG,Back,-1', 'FM-NONE,Blank,'].join('\n'));

  it('adds up the lines of one id in the order it first appears, reads past a line with no id and leaves out what sold none', () => {
    const { lines } = salesLinesOf(sheet, { id: 0, name: 1, quantity: 2 }, 'count');
    expect(lines).toEqual([
      { sourceId: 'FM-MALA', name: 'Mala bowl', sold: { kind: 'count', count: 15 } },
      { sourceId: 'FM-TEA', name: 'Iced tea', sold: { kind: 'count', count: 1 } },
    ]);
  });

  it('names each line wrong in how much it sold, with its line in the export', () => {
    const { problems } = salesLinesOf(sheet, { id: 0, name: 1, quantity: 2 }, 'count');
    expect(problems).toEqual([
      { line: 7, problem: 'not a number' },
      { line: 8, problem: 'not whole' },
      { line: 9, problem: 'below zero' },
      { line: 10, problem: 'no quantity' },
    ]);
  });

  it('sold by grams rounds half up and takes a fraction; with no name column each line has none', () => {
    const grams = sheetOf('Id,Grams\nW1,486.5\nW2,1,250\n');
    expect(salesLinesOf(grams, { id: 0, name: null, quantity: 1 }, 'grams').lines).toEqual([
      { sourceId: 'W1', name: null, sold: { kind: 'grams', grams: 487 } },
      { sourceId: 'W2', name: null, sold: { kind: 'grams', grams: 1 } },
    ]);
  });

  it('more than a day holds of one item is named', () => {
    const big = sheetOf('Id,Qty\nX,10000001\n');
    expect(salesLinesOf(big, { id: 0, name: null, quantity: 1 }, 'count')).toEqual({ lines: [], problems: [{ line: 2, problem: 'too much' }] });
  });
});
