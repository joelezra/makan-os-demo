import { describe, expect, it } from 'vitest';
import { cashCardSheet, readCashCardSheet, type CashRunCards } from '../values.ts';

const CODES = ['7K2M9QX4TB', 'P0D3HZ8W5N', '4RVA61JECY'];
const run: CashRunCards = { prefix: 'KM-CV-', digits: 4, lastDay: '2027-03-31', cards: [1, 2, 3].map((serial) => ({ serial, voided: false })) };
const sheet = cashCardSheet({ prefix: 'KM-CV-', digits: 4, first: 1, lastDay: '2027-03-31' }, CODES);

/** The sheet with line `line` (1 is the header) replaced. */
const withLine = (line: number, text: string) =>
  sheet
    .split('\n')
    .map((was, at) => (at === line - 1 ? text : was))
    .join('\n');

describe('readCashCardSheet: a codes file checked against its run', () => {
  it('reads the file the run was given: every card with its serial and the text of its QR code', () => {
    expect(readCashCardSheet(sheet, run)).toEqual({
      ok: true,
      voided: 0,
      cards: [
        { serial: 'KM-CV-0001', qrText: 'KMV-7K2M9QX4TB' },
        { serial: 'KM-CV-0002', qrText: 'KMV-P0D3HZ8W5N' },
        { serial: 'KM-CV-0003', qrText: 'KMV-4RVA61JECY' },
      ],
    });
  });

  it('reads a file a spreadsheet saved again: a byte order mark, Windows line ends, blank lines at the end', () => {
    const saved = `﻿${sheet.replaceAll('\n', '\r\n')}\r\n\r\n`;
    expect(readCashCardSheet(saved, run)).toEqual(readCashCardSheet(sheet, run));
  });

  it('refuses a file whose first line is not the header', () => {
    expect(readCashCardSheet(withLine(1, 'serial,code,link,voucher,label'), run)).toEqual({ ok: false, problem: { kind: 'header' } });
    expect(readCashCardSheet('', run)).toEqual({ ok: false, problem: { kind: 'header' } });
  });

  it('refuses a file with more or fewer cards than the run, saying both counts', () => {
    const short = sheet.split('\n').slice(0, 3).join('\n');
    expect(readCashCardSheet(short, run)).toEqual({ ok: false, problem: { kind: 'count', expected: 3, found: 2 } });
    expect(readCashCardSheet(`${sheet}KM-CV-0004,KMV-0000000000,2027-03-31\n`, run)).toEqual({ ok: false, problem: { kind: 'count', expected: 3, found: 4 } });
  });

  it.each([
    ['a line without three cells', 3, 'KM-CV-0002,KMV-P0D3HZ8W5N', 'shape'],
    ['a serial of another run', 3, 'KM-XX-0002,KMV-P0D3HZ8W5N,2027-03-31', 'serial'],
    ['a serial outside the run', 4, 'KM-CV-0009,KMV-4RVA61JECY,2027-03-31', 'serial'],
    ['a serial with other digits than the run prints', 2, 'KM-CV-1,KMV-7K2M9QX4TB,2027-03-31', 'serial'],
    ['text that is not a card code', 2, 'KM-CV-0001,KMV-7K2M9QX4T,2027-03-31', 'code'],
    ['a code without its prefix', 2, 'KM-CV-0001,7K2M9QX4TB,2027-03-31', 'code'],
    ['a code with a letter no code holds', 2, 'KM-CV-0001,KMV-7K2M9QX4TI,2027-03-31', 'code'],
    ['a serial a line above holds', 3, 'KM-CV-0001,KMV-P0D3HZ8W5N,2027-03-31', 'duplicate'],
    ['a code a line above holds', 4, 'KM-CV-0003,KMV-7K2M9QX4TB,2027-03-31', 'duplicate'],
    ['another last day than the run', 4, 'KM-CV-0003,KMV-4RVA61JECY,2027-04-30', 'last day'],
  ] as const)('refuses %s, naming the line', (_, line, text, why) => {
    expect(readCashCardSheet(withLine(line, text), run)).toEqual({ ok: false, problem: { kind: 'line', line, why } });
  });

  const withVoided: CashRunCards = { ...run, cards: run.cards.map((card) => ({ ...card, voided: card.serial === 2 })) };

  it('leaves a voided card out and counts it: the whole file is still the run\'s', () => {
    expect(readCashCardSheet(sheet, withVoided)).toEqual({
      ok: true,
      voided: 1,
      cards: [
        { serial: 'KM-CV-0001', qrText: 'KMV-7K2M9QX4TB' },
        { serial: 'KM-CV-0003', qrText: 'KMV-4RVA61JECY' },
      ],
    });
  });

  it('checks a voided card\'s line like any other when it is in the file', () => {
    expect(readCashCardSheet(withLine(3, 'KM-CV-0002,KMV-nope,2027-03-31'), withVoided)).toEqual({ ok: false, problem: { kind: 'line', line: 3, why: 'code' } });
    expect(readCashCardSheet(withLine(3, 'KM-CV-0002,KMV-P0D3HZ8W5N,2027-04-30'), withVoided)).toEqual({ ok: false, problem: { kind: 'line', line: 3, why: 'last day' } });
  });

  /** The sheet without the lines of the serials given. */
  const without = (...serials: number[]) =>
    sheet
      .split('\n')
      .filter((_, at) => !serials.includes(at))
      .join('\n');

  it('reads a file without a voided card\'s line, as the file made again holds, and still counts the voided card', () => {
    expect(readCashCardSheet(without(2), withVoided)).toEqual({
      ok: true,
      voided: 1,
      cards: [
        { serial: 'KM-CV-0001', qrText: 'KMV-7K2M9QX4TB' },
        { serial: 'KM-CV-0003', qrText: 'KMV-4RVA61JECY' },
      ],
    });
  });

  it('refuses a file that leaves out a card not voided, counting the lines it should hold', () => {
    expect(readCashCardSheet(without(2, 3), withVoided)).toEqual({ ok: false, problem: { kind: 'count', expected: 2, found: 1 } });
    expect(readCashCardSheet(without(3), withVoided)).toEqual({ ok: false, problem: { kind: 'count', expected: 3, found: 2 } });
    expect(readCashCardSheet(without(1, 2, 3), withVoided)).toEqual({ ok: false, problem: { kind: 'count', expected: 2, found: 0 } });
  });

  it('refuses a file with more lines than the run has cards, voided ones too', () => {
    expect(readCashCardSheet(`${sheet}KM-CV-0004,KMV-0000000000,2027-03-31\n`, withVoided)).toEqual({ ok: false, problem: { kind: 'count', expected: 3, found: 4 } });
  });

  it('names the first bad line of several', () => {
    const bad = withLine(4, 'KM-CV-0003,nope,2027-03-31')
      .split('\n')
      .map((was, at) => (at === 1 ? 'KM-CV-0001,KMV-7K2M9QX4TB,2020-01-01' : was))
      .join('\n');
    expect(readCashCardSheet(bad, run)).toEqual({ ok: false, problem: { kind: 'line', line: 2, why: 'last day' } });
  });

  it('never carries a code in what it refuses with', () => {
    for (const text of [withLine(3, 'KM-CV-0001,KMV-P0D3HZ8W5N,2027-03-31'), withLine(2, 'KM-CV-0001,KMV-7K2M9QX4TB,2020-01-01')]) {
      const read = readCashCardSheet(text, run);
      for (const code of CODES) expect(JSON.stringify(read)).not.toContain(code);
    }
  });

  it('reads cards in the file\'s order, whatever it is', () => {
    const [header, one, two, three] = sheet.trimEnd().split('\n');
    const read = readCashCardSheet([header, three, one, two].join('\n'), run);
    expect(read.ok && read.cards.map((card) => card.serial)).toEqual(['KM-CV-0003', 'KM-CV-0001', 'KM-CV-0002']);
  });
});
