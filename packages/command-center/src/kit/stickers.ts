import { strToU8, zlibSync } from 'fflate';
import { LETTER_DOTS, Picture, QUIET_MODULES, inkQr, letteringWidth, pngOf, pngZip, qrCode } from './qr-files.ts';

/**
 * Square QR stickers for a printer: one sticker as a PNG at 300 dpi, many on
 * A4 sheets as a PDF, and a ZIP of the PNGs (fnb-pos
 * docs/spec/token-pool-page.md section 3). Every byte is computed here, with
 * no canvas and no date, so the same stickers at the same size give the same
 * files everywhere. The PDF draws the QR codes as shapes, not pictures: they
 * print sharp at any size the printer runs at.
 */

/** One sticker, top to bottom: `label` in small capitals, the QR code of `value`, and `big` in large type. `file` names its PNG (without .png). `label` and `big` hold capitals, digits, spaces and dashes only. */
export interface Sticker {
  readonly label: string;
  readonly big: string;
  readonly value: string;
  readonly file: string;
}

/** The sticker sides a manager picks from, in mm, and the one picked until they choose. */
export const STICKER_SIDES_MM = [25, 30, 40, 50] as const;
export type StickerSide = (typeof STICKER_SIDES_MM)[number];
export const DEFAULT_STICKER_SIDE: StickerSide = 40;

/** A4 portrait, and its margins and gaps, in mm. */
const PAGE = { width: 210, height: 297, side: 10, top: 18, bottom: 10, gap: 4 } as const;

/** White kept inside the cut line on every side, in mm: hand cutting and printer drift take about 1 mm. */
const SAFE_MM = 1.5;

/**
 * Where a sticker's parts sit, as parts of its side, from its top. The code
 * stands at the top: its own 4 modules of white keep its ink clear of the
 * edges. Under it, on one baseline SAFE_MM above the bottom edge, the label
 * small and the number, whose capitals stand `bigCap` of the side (just over
 * 15%, read at arm's length). The code's dark modules span `dark` of the side,
 * as much as fits above the number, up to just over 60%; never under 55%.
 */
function layoutOf(side: StickerSide) {
  const bigCap = 0.152;
  // A hair over the safe margin, so rounding to whole pixels never takes ink into it.
  const base = 1 - (SAFE_MM + 0.05) / side;
  const dark = Math.min(0.602, ((base - bigCap) * 21) / 29 - 0.002);
  return { top: 0, dark, bigCap, labelCap: 0.06, base, apart: 0.04 } as const;
}

/** How many stickers of `side` mm fit a row and a page. */
export function sheetLayout(side: StickerSide): { readonly perRow: number; readonly rows: number; readonly perPage: number } {
  const perRow = Math.floor((PAGE.width - 2 * PAGE.side + PAGE.gap) / (side + PAGE.gap));
  const rows = Math.floor((PAGE.height - PAGE.top - PAGE.bottom + PAGE.gap) / (side + PAGE.gap));
  return { perRow, rows, perPage: perRow * rows };
}

const DPI = 300;
const pixels = (mm: number) => Math.round((mm / 25.4) * DPI);

/** One sticker as a PNG at 300 dpi, `side` mm square, without its cut line. */
export function stickerPng(sticker: Sticker, side: StickerSide): Uint8Array {
  const size = pixels(side);
  const picture = new Picture(size, size);
  const qr = qrCode(sticker.value);
  // A module and a dot are as many pixels as the layout asks, whole or not: their edges fall on whole pixels.
  const LAYOUT = layoutOf(side);
  const module = (LAYOUT.dark * size) / (qr.size - 2 * QUIET_MODULES);
  inkQr(picture, qr, (size - qr.size * module) / 2, LAYOUT.top * size, module);
  // The number's top and baseline on whole pixels, so its height is the cap it asks for, not a pixel short.
  const base = Math.floor(LAYOUT.base * size);
  const bigDot = Math.ceil(LAYOUT.bigCap * size) / LETTER_DOTS.height;
  const labelDot = Math.ceil(LAYOUT.labelCap * size) / LETTER_DOTS.height;
  const gap = LAYOUT.apart * size;
  const left = Math.round((size - (letteringWidth(sticker.label, labelDot) + gap + letteringWidth(sticker.big, bigDot))) / 2);
  picture.letter(sticker.label, left, base - LETTER_DOTS.height * labelDot, labelDot);
  picture.letter(sticker.big, left + letteringWidth(sticker.label, labelDot) + gap, base - LETTER_DOTS.height * bigDot, bigDot);
  return pngOf(picture, DPI);
}

/** A ZIP of `stickers`, each as `<file>.png` (stickerPng). */
export const stickerZip = (stickers: readonly Sticker[], side: StickerSide) => pngZip('stickerZip', stickers, (sticker) => [`${sticker.file}.png`, stickerPng(sticker, side)]);

/** What a sheet says besides its stickers, in the page's language: the heading of each page from the stickers on it, the note to print at full size, and the label of the 50 mm check line. */
export interface SheetWords {
  readonly headingOf: (page: readonly Sticker[]) => string;
  readonly printNote: string;
  readonly checkLabel: string;
}

/** Helvetica-Bold's widths, per 1000 of the type size, of what a label or number holds (the font's AFM). */
const BOLD_WIDTHS: Readonly<Record<string, number>> = {
  ' ': 278, '-': 333,
  ...Object.fromEntries(Array.from('0123456789', (digit) => [digit, 556])),
  A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 556, K: 722, L: 611, M: 833,
  N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
};
/** Helvetica-Bold's capital height, per 1000 of the type size. */
const BOLD_CAP = 718;

const PT = 72 / 25.4;
/** A number for a PDF: at most three decimals, no trailing zeros. */
const num = (value: number) => String(Math.round(value * 1000) / 1000);
/** Text for a PDF string: printable ASCII only (anything else becomes ?), with its brackets and backslashes escaped. */
const pdfText = (text: string) => Array.from(text, (letter) => (/^[\x20-\x7e]$/.test(letter) ? letter : '?')).join('').replace(/[\\()]/g, (letter) => `\\${letter}`);

/** The width of `text` in Helvetica-Bold at `size` pt; throws on a letter it cannot centre, naming the letter only. */
function boldWidth(text: string, size: number): number {
  return Array.from(text).reduce((width, letter) => {
    const each = BOLD_WIDTHS[letter];
    if (each === undefined) throw new Error(`stickerPdf: cannot print '${letter}' on a sticker`);
    return width + (each * size) / 1000;
  }, 0);
}

/** One page's drawing: its heading lines, then each sticker's cut line, QR code, label and number. y counts from the page's top, in mm. */
function pageContent(stickers: readonly Sticker[], side: StickerSide, words: SheetWords): string {
  const { perRow } = sheetLayout(side);
  const x = (mm: number) => num(mm * PT);
  const y = (mmFromTop: number) => num((PAGE.height - mmFromTop) * PT);
  const out: string[] = [];
  out.push(`BT /F1 9 Tf ${x(PAGE.side)} ${y(10)} Td (${pdfText(words.headingOf(stickers))}) Tj ET`);
  out.push(`0.35 g BT /F1 7 Tf ${x(PAGE.side)} ${y(15)} Td (${pdfText(words.printNote)}) Tj ET 0 g`);
  // The check line: 50 mm with a tick at each end, its label under it.
  const [from, to] = [PAGE.width - PAGE.side - 50, PAGE.width - PAGE.side];
  out.push(`0.4 w ${x(from)} ${y(13)} m ${x(to)} ${y(13)} l ${x(from)} ${y(12.2)} m ${x(from)} ${y(13.8)} l ${x(to)} ${y(12.2)} m ${x(to)} ${y(13.8)} l S`);
  out.push(`BT /F1 6 Tf ${x(from)} ${y(16.5)} Td (${pdfText(words.checkLabel)}) Tj ET`);
  stickers.forEach((sticker, at) => {
    const left = PAGE.side + (at % perRow) * (side + PAGE.gap);
    const top = PAGE.top + Math.floor(at / perRow) * (side + PAGE.gap);
    out.push(`0.6 G 0.25 w ${x(left)} ${y(top + side)} ${num(side * PT)} ${num(side * PT)} re S 0 G`);
    const qr = qrCode(sticker.value);
    const LAYOUT = layoutOf(side);
    const module = (LAYOUT.dark * side) / (qr.size - 2 * QUIET_MODULES);
    const qrLeft = left + (side - qr.size * module) / 2;
    const qrTop = top + LAYOUT.top * side;
    const squares: string[] = [];
    qr.data.forEach((row, ry) => {
      row.forEach((dark, rx) => {
        if (dark) squares.push(`${x(qrLeft + rx * module)} ${y(qrTop + (ry + 1) * module)} ${num(module * PT)} ${num(module * PT)} re`);
      });
    });
    out.push(`${squares.join('\n')} f`);
    // The line under the code: the label small, the number large, on one baseline, centred together.
    const bigSize = ((LAYOUT.bigCap * side * PT) / BOLD_CAP) * 1000;
    const labelSize = ((LAYOUT.labelCap * side * PT) / BOLD_CAP) * 1000;
    const gap = LAYOUT.apart * side * PT;
    const labelWidth = boldWidth(sticker.label, labelSize);
    const start = left * PT + (side * PT - (labelWidth + gap + boldWidth(sticker.big, bigSize))) / 2;
    const base = y(top + LAYOUT.base * side);
    out.push(`BT /F2 ${num(labelSize)} Tf ${num(start)} ${base} Td (${pdfText(sticker.label)}) Tj ET`);
    out.push(`BT /F2 ${num(bigSize)} Tf ${num(start + labelWidth + gap)} ${base} Td (${pdfText(sticker.big)}) Tj ET`);
  });
  return out.join('\n');
}

/** `stickers` at `side` mm on as many A4 pages as they need, in their order, left to right and top to bottom. */
export function stickerPdf(stickers: readonly Sticker[], side: StickerSide, words: SheetWords): Uint8Array<ArrayBuffer> {
  const { perPage } = sheetLayout(side);
  const pages = Array.from({ length: Math.max(1, Math.ceil(stickers.length / perPage)) }, (_, at) => stickers.slice(at * perPage, (at + 1) * perPage));
  // Objects: 1 the catalog, 2 the pages, 3 and 4 the fonts, then a page and its content for each page.
  const objects: (string | Uint8Array)[] = [];
  const kids = pages.map((_, at) => `${String(5 + at * 2)} 0 R`).join(' ');
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${String(pages.length)} >>`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  pages.forEach((page, at) => {
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(PAGE.width * PT)} ${num(PAGE.height * PT)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${String(6 + at * 2)} 0 R >>`);
    const content = zlibSync(strToU8(pageContent(page, side, words)), { level: 9 });
    const head = strToU8(`<< /Length ${String(content.length)} /Filter /FlateDecode >>\nstream\n`);
    const tail = strToU8('\nendstream');
    const stream = new Uint8Array(head.length + content.length + tail.length);
    stream.set(head);
    stream.set(content, head.length);
    stream.set(tail, head.length + content.length);
    objects.push(stream);
  });

  const parts: Uint8Array[] = [strToU8('%PDF-1.4\n')];
  const offsets: number[] = [];
  let length = parts[0]?.length ?? 0;
  objects.forEach((object, at) => {
    offsets.push(length);
    const body = typeof object === 'string' ? strToU8(object) : object;
    for (const part of [strToU8(`${String(at + 1)} 0 obj\n`), body, strToU8('\nendobj\n')]) {
      parts.push(part);
      length += part.length;
    }
  });
  const xref = [`xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`, ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)].join('');
  parts.push(strToU8(`${xref}trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(length)}\n%%EOF\n`));
  const pdf = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    pdf.set(part, at);
    at += part.length;
  }
  return pdf;
}
