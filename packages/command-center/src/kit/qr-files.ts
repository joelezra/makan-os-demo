import { strToU8, zipSync, zlibSync, type Zippable } from 'fflate';
import { encode } from 'uqr';

/**
 * QR codes as files for a printer: each a PNG with its name printed under
 * it, and a ZIP of many; and the parts a sticker is drawn with (stickers.ts). Every byte is computed here, with no canvas: a
 * browser that blurs what a canvas hands back cannot change a code, the same
 * value gives the same file everywhere, and nothing is drawn on the page.
 */

/** One QR code of a ZIP: `name` is its file's name (without .png) and what is printed under it; `value` is what a scanner reads. */
export interface QrFile {
  readonly name: string;
  readonly value: string;
}

/** The picture's width: a printed card's QR at 300 dpi is about 5 cm wide. */
const WIDTH = 600;
/** The white a scanner needs round a code, in modules. */
export const QUIET_MODULES = 4;
/** The name's letters are GLYPH_W by GLYPH_H dots, each dot this many pixels at most, a dot apart; a long name gets smaller dots to keep a margin each side. */
const GLYPH_W = 5;
const GLYPH_H = 7;
const DOT = 6;
const NAME_MARGIN = 30;
/** White under the name. */
const FOOT = 48;

/** The letters a name is printed in, capitals, digits and the dash (what a serial is made of), each row of dots from the top, `#` a dot. A zero is struck through, an O is not. */
const GLYPHS: Readonly<Record<string, readonly number[]>> = Object.fromEntries(
  Object.entries({
    '0': '.###. #...# #..## #.#.# ##..# #...# .###.',
    '1': '..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.',
    '2': '.###. #...# ....# ...#. ..#.. .#... #####',
    '3': '.###. #...# ....# ..##. ....# #...# .###.',
    '4': '...#. ..##. .#.#. #..#. ##### ...#. ...#.',
    '5': '##### #.... ####. ....# ....# #...# .###.',
    '6': '..##. .#... #.... ####. #...# #...# .###.',
    '7': '##### ....# ...#. ..#.. .#... .#... .#...',
    '8': '.###. #...# #...# .###. #...# #...# .###.',
    '9': '.###. #...# #...# .#### ....# ...#. .##..',
    A: '.###. #...# #...# ##### #...# #...# #...#',
    B: '####. #...# #...# ####. #...# #...# ####.',
    C: '.###. #...# #.... #.... #.... #...# .###.',
    D: '####. #...# #...# #...# #...# #...# ####.',
    E: '##### #.... #.... ####. #.... #.... #####',
    F: '##### #.... #.... ####. #.... #.... #....',
    G: '.###. #...# #.... #.### #...# #...# .####',
    H: '#...# #...# #...# ##### #...# #...# #...#',
    I: '.###. ..#.. ..#.. ..#.. ..#.. ..#.. .###.',
    J: '..### ...#. ...#. ...#. ...#. #..#. .##..',
    K: '#...# #..#. #.#.. ##... #.#.. #..#. #...#',
    L: '#.... #.... #.... #.... #.... #.... #####',
    M: '#...# ##.## #.#.# #.#.# #...# #...# #...#',
    N: '#...# ##..# #.#.# #..## #...# #...# #...#',
    O: '.###. #...# #...# #...# #...# #...# .###.',
    P: '####. #...# #...# ####. #.... #.... #....',
    Q: '.###. #...# #...# #...# #.#.# #..#. .##.#',
    R: '####. #...# #...# ####. #.#.. #..#. #...#',
    S: '.#### #.... #.... .###. ....# ....# ####.',
    T: '##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..',
    U: '#...# #...# #...# #...# #...# #...# .###.',
    V: '#...# #...# #...# #...# #...# .#.#. ..#..',
    W: '#...# #...# #...# #.#.# #.#.# ##.## #...#',
    X: '#...# #...# .#.#. ..#.. .#.#. #...# #...#',
    Y: '#...# #...# .#.#. ..#.. ..#.. ..#.. ..#..',
    Z: '##### ....# ...#. ..#.. .#... #.... #####',
    '-': '..... ..... ..... ##### ..... ..... .....',
  }).map(([letter, rows]) => [letter, rows.split(' ').map((row) => Array.from(row).reduce((bits, dot) => (bits << 1) | (dot === '#' ? 1 : 0), 0))]),
);

/** A picture of one bit a pixel, white where nothing is inked: its rows as a PNG holds them, each led by its filter byte (none). */
export class Picture {
  readonly rows: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly #stride: number;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.#stride = 1 + Math.ceil(width / 8);
    this.rows = new Uint8Array(height * this.#stride).fill(0xff);
    for (let y = 0; y < height; y += 1) this.rows[y * this.#stride] = 0;
  }

  /** Inks the rectangle black. */
  ink(left: number, top: number, width: number, height: number): void {
    for (let y = top; y < top + height; y += 1) {
      const row = y * this.#stride + 1;
      for (let x = left; x < left + width; x += 1) {
        const at = row + (x >> 3);
        this.rows[at] = (this.rows[at] ?? 0) & ~(0x80 >> (x & 7));
      }
    }
  }

  /** Inks the cell of a grid `size` pixels a cell (whole or not) whose top left is (`left`, `top`): column `x`, row `y`, its edges on whole pixels, so cells of a fractional size stay edge to edge. */
  cell(left: number, top: number, size: number, x: number, y: number): void {
    const [x0, x1] = [Math.round(left + x * size), Math.round(left + (x + 1) * size)];
    const [y0, y1] = [Math.round(top + y * size), Math.round(top + (y + 1) * size)];
    this.ink(x0, y0, x1 - x0, y1 - y0);
  }

  /** Inks `text` in the dot letters, `dot` pixels a dot (whole or not), its top left at (`left`, `top`). Throws on a letter it has no shape for, naming the letter only: what a scanner reads is not for an error's text. */
  letter(text: string, left: number, top: number, dot: number): void {
    Array.from(text).forEach((letter, at) => {
      const glyph = GLYPHS[letter];
      if (glyph === undefined) throw new Error(`cannot print '${letter}'`);
      glyph.forEach((bits, y) => {
        for (let x = 0; x < GLYPH_W; x += 1) if (bits & (1 << (GLYPH_W - 1 - x))) this.cell(left, top, dot, at * (GLYPH_W + 1) + x, y);
      });
    });
  }
}

/** How wide `text` prints in the dot letters at `dot` pixels a dot. */
export const letteringWidth = (text: string, dot: number): number => Math.max(0, text.length * (GLYPH_W + 1) - 1) * dot;
/** The dot letters' width and height, in dots. */
export const LETTER_DOTS = { width: GLYPH_W, height: GLYPH_H } as const;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

/** A PNG chunk: its length, its type, its data, and the check of the type and data. */
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(strToU8(type), 4);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (const byte of out.subarray(4, 8 + data.length)) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  view.setUint32(8 + data.length, ~crc >>> 0);
  return out;
}

const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

/** The QR code of `value` as a scanner at the outlet reads it: error correction M, with its white all round (4 modules). */
export const qrCode = (value: string) => encode(value, { ecc: 'M', border: QUIET_MODULES });
export type QrCode = ReturnType<typeof qrCode>;

/** The modules of `qr` inked with their top left at (`left`, `top`), `module` pixels each (whole or not). */
export function inkQr(picture: Picture, qr: QrCode, left: number, top: number, module: number): void {
  qr.data.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) picture.cell(left, top, module, x, y);
    });
  });
}

/** The pHYs chunk's data: `dpi` as pixels a metre on both axes (300 dpi is 11811), unit metre, so a printer or an editor prints it at its size. */
function physOf(dpi: number): Uint8Array {
  const data = new Uint8Array(9);
  const view = new DataView(data.buffer);
  const perMetre = Math.round(dpi / 0.0254);
  view.setUint32(0, perMetre);
  view.setUint32(4, perMetre);
  data[8] = 1;
  return data;
}

/** `picture` as PNG bytes: one bit a pixel, greyscale, as a QR code is black and white and its file small; with `dpi`, it says its print size too. */
export function pngOf(picture: Picture, dpi?: number): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, picture.width);
  view.setUint32(4, picture.height);
  header[8] = 1;
  const parts = [PNG_SIGNATURE, chunk('IHDR', header), ...(dpi === undefined ? [] : [chunk('pHYs', physOf(dpi))]), chunk('IDAT', zlibSync(picture.rows, { level: 9 })), chunk('IEND', new Uint8Array())];
  const png = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    png.set(part, at);
    at += part.length;
  }
  return png;
}

/**
 * The QR code of `value` as a PNG for a printer, 600 px wide: black on
 * white with the white a scanner needs all round, and `name` printed under
 * it in plain capitals. A name holds capitals, digits and dashes only.
 */
export function qrPng(value: string, name: string): Uint8Array {
  const qr = qrCode(value);
  const module = Math.max(1, Math.floor(WIDTH / qr.size));
  const side = qr.size * module;
  const edge = Math.floor((WIDTH - side) / 2);
  const dot = Math.max(1, Math.min(DOT, Math.floor((WIDTH - 2 * NAME_MARGIN) / (Math.max(1, name.length) * (GLYPH_W + 1)))));
  const picture = new Picture(WIDTH, edge + side + GLYPH_H * dot + FOOT);
  inkQr(picture, qr, edge, edge, module);
  try {
    picture.letter(name, Math.floor((WIDTH - letteringWidth(name, dot)) / 2), edge + side, dot);
  } catch (error) {
    throw new Error(`qrPng: ${error instanceof Error ? error.message : 'cannot print'} in a name`);
  }
  return pngOf(picture);
}

/** How many pictures are made between two pauses for the page: a run of thousands leaves the tab answering. */
const PER_BREATH = 50;

/**
 * A ZIP of `items`, each the PNG `draw` answers with its file's name, then
 * `also`, the files that go with them by name, as text. A name twice is
 * refused, the error led by `who`. Made in memory, here: no value leaves this
 * function but in the bytes it answers.
 */
export async function pngZip<T>(who: string, items: readonly T[], draw: (item: T) => readonly [file: string, png: Uint8Array], also: Readonly<Record<string, string>> = {}): Promise<Uint8Array<ArrayBuffer>> {
  const files = new Map<string, Zippable[string]>();
  const add = (file: string, bytes: Zippable[string]) => {
    if (files.has(file)) throw new Error(`${who}: ${file} is there twice`);
    files.set(file, bytes);
  };
  for (const [at, item] of items.entries()) {
    const [file, png] = draw(item);
    // A PNG is deflated already: stored as it is.
    add(file, [png, { level: 0 }]);
    if (at % PER_BREATH === PER_BREATH - 1) await new Promise((resume) => setTimeout(resume, 0));
  }
  for (const [name, text] of Object.entries(also)) add(name, strToU8(text));
  return zipSync(Object.fromEntries(files)).slice();
}

/** A ZIP of `cards`, each its QR code as `<name>.png` (qrPng), then `also` (pngZip). */
export const qrZip = (cards: readonly QrFile[], also: Readonly<Record<string, string>>) => pngZip('qrZip', cards, (card) => [`${card.name}.png`, qrPng(card.value, card.name)], also);
