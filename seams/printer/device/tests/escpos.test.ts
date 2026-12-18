import { describe, expect, it } from 'vitest';
import type { PrintDocument } from '../../port/index.ts';
import { escpos } from '../escpos.ts';

const ESC = '\x1b';
const GS = '\x1d';
const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);

const live = (lines: PrintDocument['lines']): PrintDocument => ({ kind: 'receipt', trading: 'live', lines });

describe('escpos: a print document as ESC/POS bytes', () => {
  it('starts the printer fresh, and feeds and cuts at the end', () => {
    const out = text(escpos(live([{ kind: 'text', text: 'Thank you', size: 'normal' }]), { columns: 48 }));
    expect(out.startsWith(`${ESC}@`)).toBe(true);
    expect(out).toContain('Thank you\n');
    expect(out.endsWith(`${GS}V\x42\x04`)).toBe(true);
  });

  it('a pair puts the right side flush with the paper edge', () => {
    const out = text(escpos(live([{ kind: 'pair', left: 'Total', right: 'RM34.00' }]), { columns: 32 }));
    expect(out).toContain(`Total${' '.repeat(32 - 5 - 7)}RM34.00\n`);
  });

  it('a pair too long for one line keeps the whole left side and puts the amount under it, flush right', () => {
    const left = 'Mala soup with extra beef slices 512 g';
    const out = text(escpos(live([{ kind: 'pair', left, right: 'RM18.40' }]), { columns: 32 }));
    expect(out).toContain(`${left.slice(0, 32)}\n${left.slice(32)}\n${' '.repeat(32 - 7)}RM18.40\n`);
  });

  it('one character on paper prints as one ? in one column, whatever it is made of: the right side stays flush with the edge', () => {
    const one = (left: string) => text(escpos(live([{ kind: 'pair', left, right: 'RM5.00' }]), { columns: 32 }));
    const flush = (left: string) => `${left}${' '.repeat(32 - left.length - 6)}RM5.00\n`;
    expect(one('Teh ais \u{1F9CB}')).toContain(flush('Teh ais ?'));
    expect(one('Good \u{1F44D}\u{1F3FD}')).toContain(flush('Good ?'));
    expect(one('Chef \u{1F469}\u200D\u{1F373}')).toContain(flush('Chef ?'));
    expect(one('Made in \u{1F1F2}\u{1F1FE}')).toContain(flush('Made in ?'));
    expect(one('Cafe\u0301 latte')).toContain(flush('Caf? latte'));
    expect(one('Flags \u{1F1F2}\u{1F1FE}\u{1F1F8}\u{1F1EC}')).toContain(flush('Flags ??'));
  });

  it('a word in Tamil, Thai, Jawi, Devanagari or Malayalam prints one ? per character a reader sees, as Unicode counts them', () => {
    const one = (left: string) => text(escpos(live([{ kind: 'pair', left, right: 'RM5.00' }]), { columns: 32 }));
    const seen = (words: string) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(words.normalize('NFC'))].length;
    for (const word of ['\u0BA4\u0BCB\u0B9A\u0BC8', '\u0B95\u0BCD\u0BB7', '\u0E19\u0E49\u0E33', '\u0E01\u0E38\u0E49\u0E07', '\u0646\u064E\u0627\u0633\u0650\u064A', '\u0915\u094D\u0937', '\u0D15\u0D4D\u0D37']) {
      const marks = '?'.repeat(seen(word));
      expect(one(`Menu ${word}`)).toContain(`Menu ${marks}${' '.repeat(32 - 5 - marks.length - 6)}RM5.00\n`);
    }
    expect(seen('\u0BA4\u0BCB\u0B9A\u0BC8')).toBe(2);
    expect(seen('\u0B95\u0BCD\u0BB7')).toBe(2);
    expect(seen('\u0915\u094D\u0937')).toBe(1);
    expect(seen('\u0D15\u0D4D\u0D37')).toBe(1);
  });

  it('a zero-width joiner joins two emoji only: a space or a letter after it stays its own character, as Unicode counts them', () => {
    const one = (left: string) => text(escpos(live([{ kind: 'pair', left, right: 'RM5.00' }]), { columns: 32 }));
    const seen = (words: string) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(words.normalize('NFC'))].length;
    expect(seen('\u0D28\u0D4D\u200D Rice')).toBe(6);
    expect(one('\u0D28\u0D4D\u200D Rice')).toContain(`? Rice${' '.repeat(32 - 6 - 6)}RM5.00\n`);
    expect(seen('Teh\u200D ais')).toBe(7);
    expect(one('Teh\u200D ais')).toContain(`Te? ais${' '.repeat(32 - 7 - 6)}RM5.00\n`);
    expect(seen('Teh\u200Dais')).toBe(6);
    expect(one('Teh\u200Dais')).toContain(`Te?ais${' '.repeat(32 - 6 - 6)}RM5.00\n`);
    expect(seen('a\u200D\u{1F600}')).toBe(2);
    expect(one('a\u200D\u{1F600}')).toContain(`??${' '.repeat(32 - 2 - 6)}RM5.00\n`);
    expect(seen('\u{1F469}\u200D\u{1F373}')).toBe(1);
    expect(one('\u{1F469}\u200D\u{1F373}')).toContain(`?${' '.repeat(32 - 1 - 6)}RM5.00\n`);
  });

  it('a virama, a zero-width joiner and a consonant stay one conjunct, as Unicode counts them', () => {
    const one = (left: string) => text(escpos(live([{ kind: 'pair', left, right: 'RM5.00' }]), { columns: 32 }));
    const seen = (words: string) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(words.normalize('NFC'))].length;
    expect(seen('\u0D0E\u0D28\u0D4D\u200D\u0D31\u0D46')).toBe(2);
    expect(one('\u0D0E\u0D28\u0D4D\u200D\u0D31\u0D46')).toContain(`??${' '.repeat(32 - 2 - 6)}RM5.00\n`);
    expect(seen('\u0915\u094D\u200D\u0937')).toBe(1);
    expect(one('\u0915\u094D\u200D\u0937')).toContain(`?${' '.repeat(32 - 1 - 6)}RM5.00\n`);
    expect(seen('\u0915\u094D\u200C\u0937')).toBe(2);
    expect(one('\u0915\u094D\u200C\u0937')).toContain(`??${' '.repeat(32 - 2 - 6)}RM5.00\n`);
    expect(seen('\u0D28\u0D4D\u200C\u0D31')).toBe(2);
    expect(one('\u0D28\u0D4D\u200C\u0D31')).toContain(`??${' '.repeat(32 - 2 - 6)}RM5.00\n`);
  });

  it('a wrapped left side never splits a character in two: an emoji on the wrap prints as one ?', () => {
    const left = `${'a'.repeat(31)}\u{1F469}\u200D\u{1F373}bc and more words`;
    const out = text(escpos(live([{ kind: 'pair', left, right: 'RM1.00' }]), { columns: 32 }));
    expect(out).toContain(`${'a'.repeat(31)}?\nbc and more words\n`);
    expect(out.split('?').length - 1).toBe(1);
  });

  it('a right side wider than the paper is wrapped, never printed past the edge', () => {
    const right = 'RM1.00 after the member voucher and the promo';
    const out = text(escpos(live([{ kind: 'pair', left: 'Total', right }]), { columns: 32 }));
    const printed = out.slice(out.indexOf('Total')).split('\n').filter((row) => !row.includes(GS));
    expect(printed.every((row) => row.length <= 32)).toBe(true);
    expect(printed.join('')).toContain('member voucher');
  });

  it('a rule spans the paper', () => {
    expect(text(escpos(live([{ kind: 'rule' }]), { columns: 48 }))).toContain(`${'-'.repeat(48)}\n`);
  });

  it('large and huge text print centred at double and quadruple size, then go back to normal', () => {
    const out = text(escpos(live([{ kind: 'text', text: 'Buzzer 12', size: 'huge' }, { kind: 'text', text: 'Receipt no.', size: 'large' }, { kind: 'text', text: 'small', size: 'normal' }]), { columns: 48 }));
    expect(out).toContain(`${ESC}a\x01${GS}!\x33Buzzer 12\n`);
    expect(out).toContain(`${ESC}a\x01${GS}!\x11Receipt no.\n`);
    expect(out).toContain(`${ESC}a\x00${GS}!\x00small\n`);
  });

  it('a QR code is stored and printed with the printer’s own QR command', () => {
    const out = text(escpos(live([{ kind: 'qr', data: 'https://example.com/r/1' }]), { columns: 48 }));
    const stored = `${GS}(k${String.fromCharCode(23 + 3, 0)}1P0https://example.com/r/1`;
    expect(out).toContain(stored);
    expect(out.indexOf(`${GS}(k\x03\x001Q0`)).toBeGreaterThan(out.indexOf(stored));
  });

  it('a test outlet’s document says TEST - NOT A RECEIPT at the top and the bottom, whatever it holds', () => {
    const out = text(escpos({ kind: 'kitchen slip', trading: 'test', lines: [{ kind: 'text', text: 'Bowl 1', size: 'normal' }] }, { columns: 48 }));
    const first = out.indexOf('TEST - NOT A RECEIPT');
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeLessThan(out.indexOf('Bowl 1'));
    expect(out.lastIndexOf('TEST - NOT A RECEIPT')).toBeGreaterThan(out.indexOf('Bowl 1'));
    expect(text(escpos(live([{ kind: 'rule' }]), { columns: 48 }))).not.toContain('TEST');
  });

  it('a character the printer’s code page lacks prints as ?, never as stray bytes', () => {
    const bytes = escpos(live([{ kind: 'text', text: 'Teh ais 冰 é', size: 'normal' }]), { columns: 48 });
    expect(text(bytes)).toContain('Teh ais ? ?\n');
    expect([...bytes].every((byte) => byte < 0x80)).toBe(true);
  });
});
