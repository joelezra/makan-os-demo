import { strFromU8, unzipSync, unzlibSync } from 'fflate';
import jsqr from 'jsqr';
import { describe, expect, it } from 'vitest';
import { qrCode } from '../qr-files.ts';
import { STICKER_SIDES_MM, sheetLayout, stickerPdf, stickerPng, stickerZip, type Sticker } from '../stickers.ts';

/** The picture a PNG of one bit a pixel holds, as RGBA, for a QR reader. */
function pixelsOf(png: Uint8Array): { readonly width: number; readonly height: number; readonly rgba: Uint8ClampedArray } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: { type: string; data: Uint8Array }[] = [];
  for (let at = 8; at < png.length; ) {
    const length = view.getUint32(at);
    chunks.push({ type: String.fromCharCode(...png.subarray(at + 4, at + 8)), data: png.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  const header = chunks.find((chunk) => chunk.type === 'IHDR')?.data ?? new Uint8Array();
  const head = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const [width, height] = [head.getUint32(0), head.getUint32(4)];
  const rows = unzlibSync(chunks.find((chunk) => chunk.type === 'IDAT')?.data ?? new Uint8Array());
  const stride = 1 + Math.ceil(width / 8);
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const white = ((rows[y * stride + 1 + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
      rgba.set(white === 1 ? [255, 255, 255, 255] : [0, 0, 0, 255], (y * width + x) * 4);
    }
  return { width, height, rgba };
}

// jsqr is CommonJS: run from source its default import is module.exports, whose `default` is the decoder.
const decode = (jsqr as unknown as { readonly default?: typeof jsqr }).default ?? jsqr;
const scanned = (png: Uint8Array) => {
  const { width, height, rgba } = pixelsOf(png);
  return decode(rgba, width, height)?.data;
};

/** A token's QR text as token-pool makes it: the kind's prefix and 12 characters of Crockford base32, 18 in all. */
const code = (prefix: 'KM-BZ-' | 'KM-CL-', n: number) => `${prefix}7K2M9QX4T${String(n).padStart(3, '0')}`;
const clip = (n: number): Sticker => ({ label: 'CLIP', big: String(n), value: code('KM-CL-', n), file: `clip-${String(n)}` });
const buzzer = (n: number): Sticker => ({ label: 'BUZZER', big: String(n), value: code('KM-BZ-', n), file: `buzzer-${String(n)}` });
const clips = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, at) => clip(from + at));
const words = { headingOf: (page: readonly Sticker[]) => `KM Test - Clips ${page[0]?.big ?? ''} to ${page.at(-1)?.big ?? ''}`, printNote: 'Print at 100% (actual size)', checkLabel: '50 mm' };

/** Each page's content stream of a PDF this module wrote, inflated. */
function pagesOf(pdf: Uint8Array): readonly string[] {
  const text = strFromU8(pdf, true);
  const pages: string[] = [];
  const pattern = /\/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/g;
  for (let found = pattern.exec(text); found !== null; found = pattern.exec(text)) {
    const start = found.index + found[0].length;
    pages.push(strFromU8(unzlibSync(pdf.subarray(start, start + Number(found[1])))));
  }
  return pages;
}

describe('sheetLayout: stickers on A4 with 10 mm sides, 18 mm top, 4 mm gaps (token-pool-page.md section 3)', () => {
  it('fits the spec table', () => {
    expect(STICKER_SIDES_MM.map((side) => sheetLayout(side))).toEqual([
      { perRow: 6, rows: 9, perPage: 54 },
      { perRow: 5, rows: 8, perPage: 40 },
      { perRow: 4, rows: 6, perPage: 24 },
      { perRow: 3, rows: 5, perPage: 15 },
    ]);
  });
});

describe("qrCode: a token's QR text (token-pool-page.md section 3)", () => {
  it('is version 1 at error correction M, 21 modules and 29 with its white: 18 alphanumeric characters fit where 18 bytes would not (14 at most)', () => {
    for (const value of [code('KM-BZ-', 1), code('KM-CL-', 999), 'KM-BZ-ZZZZZZZZZZZZ']) {
      const qr = qrCode(value);
      expect(qr.version, value).toBe(1);
      expect(qr.size, value).toBe(29);
      // The format bits' two error-correction bits beside the top left finder, masked by 0x5412: M reads dark then light (L, Q and H read otherwise).
      expect([qr.data[12]?.[4], qr.data[12]?.[5]], value).toEqual([true, false]);
    }
  });
});

describe('stickerPng: one sticker at 300 dpi', () => {
  it('is 472 px across at 40 mm, and a scanner reads its code', () => {
    const png = stickerPng(clip(12), 40);
    expect(pixelsOf(png).width).toBe(472);
    expect(scanned(png)).toBe(code('KM-CL-', 12));
  });

  it('says 300 dpi in its pHYs chunk, 11811 pixels a metre each way, before its picture data, so it prints at its size', () => {
    const png = stickerPng(clip(12), 40);
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    const chunks: { readonly type: string; readonly at: number }[] = [];
    for (let at = 8; at < png.length; at += 12 + view.getUint32(at)) chunks.push({ type: String.fromCharCode(...png.subarray(at + 4, at + 8)), at });
    expect(chunks.map((each) => each.type)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND']);
    const phys = chunks[1]?.at ?? 0;
    expect([view.getUint32(phys), view.getUint32(phys + 8), view.getUint32(phys + 12), png[phys + 16]]).toEqual([9, 11811, 11811, 1]);
  });

  it('reads at every size, the widest label and number too', () => {
    for (const side of STICKER_SIDES_MM) expect(scanned(stickerPng(buzzer(999), side)), `${String(side)} mm`).toBe(code('KM-BZ-', 999));
  });

  it('draws the code at least 55% of the sticker wide at every size, so it reads from further away and through wear', () => {
    for (const side of STICKER_SIDES_MM) {
      const { width, rgba } = pixelsOf(stickerPng(clip(7), side));
      const black = (x: number, y: number) => rgba[(y * width + x) * 4] === 0;
      // The code is the top of the sticker: its first inked row runs across both top finder patterns.
      const top = Array.from({ length: width }, (_, y) => y).find((y) => Array.from({ length: width }, (_, x) => x).some((x) => black(x, y))) ?? 0;
      const inked = Array.from({ length: width }, (_, x) => x).filter((x) => black(x, top));
      expect(((inked.at(-1) ?? 0) - (inked[0] ?? 0) + 1) / width, `${String(side)} mm`).toBeGreaterThanOrEqual(0.55);
    }
  });

  it('keeps 1.5 mm of white inside every edge at every size: hand cutting and printer drift take about 1 mm', () => {
    for (const side of STICKER_SIDES_MM) {
      const { width, height, rgba } = pixelsOf(stickerPng(buzzer(888), side));
      const safe = Math.floor((1.5 / 25.4) * 300);
      for (let y = 0; y < height; y += 1)
        for (let x = 0; x < width; x += 1) {
          if (x >= safe && x < width - safe && y >= safe && y < height - safe) continue;
          if (rgba[(y * width + x) * 4] === 0) throw new Error(`${String(side)} mm: ink at ${String(x)}, ${String(y)}, inside the 1.5 mm margin`);
        }
    }
  });

  it('is the same bytes each time', () => {
    expect(stickerPng(clip(7), 30)).toEqual(stickerPng(clip(7), 30));
  });
  it('prints the number at least 15% of the sticker tall at every size, to read at arm\'s length', () => {
    for (const side of STICKER_SIDES_MM) {
      const { width, height, rgba } = pixelsOf(stickerPng(clip(88), side));
      const inkedRow = (y: number) => Array.from({ length: width }, (_, x) => x).some((x) => rgba[(y * width + x) * 4] === 0);
      // The line under the code, from the bottom up: the number's rows, the label's inside them.
      let bottom = height - 1;
      while (bottom > 0 && !inkedRow(bottom)) bottom -= 1;
      let top = bottom;
      while (top > 0 && inkedRow(top - 1)) top -= 1;
      expect((bottom - top + 1) / height, `${String(side)} mm`).toBeGreaterThanOrEqual(0.15);
      // Above the number, the code's white: at least 4 modules of blank rows before its last dark row.
      let white = 0;
      while (top - 1 - white > 0 && !inkedRow(top - 1 - white)) white += 1;
      expect(white, `${String(side)} mm`).toBeGreaterThanOrEqual(Math.floor((4 * 0.55 * width) / 21));
    }
  });
});

describe('stickerPdf: the A4 sheet', () => {
  it('puts 30 stickers at 40 mm on two pages, 24 and 6, each with its heading, the print note and the 50 mm check', () => {
    const pages = pagesOf(stickerPdf(clips(1, 30), 40, words));
    expect(pages).toHaveLength(2);
    expect(pages.map((page) => page.match(/ re S/g)?.length)).toEqual([24, 6]);
    expect(pages[0]).toContain('(KM Test - Clips 1 to 24) Tj');
    expect(pages[1]).toContain('(KM Test - Clips 25 to 30) Tj');
    for (const page of pages) {
      expect(page).toContain('(Print at 100% \\(actual size\\)) Tj');
      expect(page).toContain('(50 mm) Tj');
    }
  });

  it('draws the code at least 55% of the sticker wide at every size', () => {
    for (const side of STICKER_SIDES_MM) {
      const [page = ''] = pagesOf(stickerPdf(clips(7, 7), side, words));
      // The code's squares: a filled `re` each, its x and width in pt.
      const squares = [...page.matchAll(/^([\d.]+) [\d.]+ ([\d.]+) [\d.]+ re$/gm)].map((found) => ({ x: Number(found[1]), w: Number(found[2]) }));
      const span = Math.max(...squares.map((square) => square.x + square.w)) - Math.min(...squares.map((square) => square.x));
      expect(span / ((side * 72) / 25.4), `${String(side)} mm`).toBeGreaterThanOrEqual(0.55);
    }
  });

  it('prints the number at least 15% of the sticker tall at every size', () => {
    for (const side of STICKER_SIDES_MM) {
      const [page = ''] = pagesOf(stickerPdf(clips(88, 88), side, words));
      // The number is the largest bold type on a sticker; Helvetica-Bold's digits stand 718/1000 of the type size.
      const largest = Math.max(...[...page.matchAll(/\/F2 ([\d.]+) Tf/g)].map((found) => Number(found[1])));
      expect((largest * 0.718) / ((side * 72) / 25.4), `${String(side)} mm`).toBeGreaterThanOrEqual(0.15);
    }
  });

  it('keeps 1.5 mm of white inside the cut line at every size', () => {
    const PT = 72 / 25.4;
    for (const side of STICKER_SIDES_MM) {
      const [page = ''] = pagesOf(stickerPdf([buzzer(888)], side, words));
      const [, cx = '0', cy = '0', cw = '0'] = / w ([\d.]+) ([\d.]+) ([\d.]+) [\d.]+ re S/.exec(page) ?? [];
      const [left, bottom, size] = [Number(cx), Number(cy), Number(cw)];
      const safe = 1.5 * PT - 0.01;
      const squares = [...page.matchAll(/^([\d.]+) ([\d.]+) ([\d.]+) [\d.]+ re$/gm)].map((found) => ({ x: Number(found[1]), y: Number(found[2]), w: Number(found[3]) }));
      for (const square of squares) {
        expect(square.x - left, `${String(side)} mm`).toBeGreaterThanOrEqual(safe);
        expect(left + size - (square.x + square.w), `${String(side)} mm`).toBeGreaterThanOrEqual(safe);
        expect(square.y - bottom, `${String(side)} mm`).toBeGreaterThanOrEqual(safe);
        expect(bottom + size - (square.y + square.w), `${String(side)} mm`).toBeGreaterThanOrEqual(safe);
      }
      // The number and the label stand on their baseline: digits and capitals have nothing below it.
      for (const found of page.matchAll(/\/F2 [\d.]+ Tf ([\d.]+) ([\d.]+) Td/g)) expect(Number(found[2]) - bottom, `${String(side)} mm`).toBeGreaterThanOrEqual(safe);
    }
  });

  it('prints each sticker with its label and its number', () => {
    const [page] = pagesOf(stickerPdf(clips(7, 7), 40, words));
    expect(page).toContain('(CLIP) Tj');
    expect(page).toContain('(7) Tj');
  });

  it('is the same bytes each time, with no date in it', () => {
    const [a, b] = [stickerPdf(clips(1, 20), 30, words), stickerPdf(clips(1, 20), 30, words)];
    expect(a).toEqual(b);
    expect(strFromU8(a, true).startsWith('%PDF-1.4')).toBe(true);
    expect(strFromU8(a, true)).not.toContain('CreationDate');
  });

  it('writes letters Helvetica has no shape for as a question mark, never breaking the file', () => {
    const [page] = pagesOf(stickerPdf(clips(1, 1), 40, { ...words, headingOf: () => '甲 Outlet (TRX) \\ 1' }));
    expect(page).toContain('(? Outlet \\(TRX\\) \\\\ 1) Tj');
  });

  it('refuses a label or number it cannot centre', () => {
    expect(() => stickerPdf([{ ...clip(1), label: 'clip' }], 40, words)).toThrow(/cannot print/);
  });
});

describe('stickerZip: one PNG per sticker, named by its file', () => {
  it('holds each sticker, read as its own code', async () => {
    const files = unzipSync(await stickerZip(clips(1, 3), 40));
    expect(Object.keys(files)).toEqual(['clip-1.png', 'clip-2.png', 'clip-3.png']);
    expect(scanned(files['clip-3.png'] ?? new Uint8Array())).toBe(code('KM-CL-', 3));
  });

  it('stores each PNG as it is, the bytes stickerPng draws at the size asked', async () => {
    const methods: Record<string, number> = {};
    const stickers = [clip(1), buzzer(2)];
    const files = unzipSync(await stickerZip(stickers, 30), { filter: (file) => ((methods[file.name] = file.compression), true) });
    for (const sticker of stickers) expect(files[`${sticker.file}.png`]).toEqual(stickerPng(sticker, 30));
    // 0 is stored.
    expect(methods).toEqual({ 'clip-1.png': 0, 'buzzer-2.png': 0 });
  });

  it('refuses two stickers of one file: a file would be lost', async () => {
    await expect(stickerZip([...clips(1, 3), clip(2)], 40)).rejects.toThrow('stickerZip: clip-2.png is there twice');
  });
});
