import { strFromU8, unzipSync, unzlibSync } from 'fflate';
import jsqr from 'jsqr';
import { describe, expect, it } from 'vitest';
import { qrPng, qrZip } from '../qr-files.ts';

const sameBytes = (a: Uint8ClampedArray, b: Uint8ClampedArray): boolean => a.length === b.length && a.every((byte, at) => byte === b[at]);

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A PNG's chunks, each with its type and data. */
function chunksOf(png: Uint8Array): { readonly type: string; readonly data: Uint8Array }[] {
  expect([...png.subarray(0, 8)]).toEqual(SIGNATURE);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks = [];
  for (let at = 8; at < png.length; ) {
    const length = view.getUint32(at);
    chunks.push({ type: String.fromCharCode(...png.subarray(at + 4, at + 8)), data: png.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  return chunks;
}

/** The picture a PNG of one bit a pixel holds, as a reader of pixels takes it: RGBA, white or black. */
function pixelsOf(png: Uint8Array): { readonly width: number; readonly height: number; readonly rgba: Uint8ClampedArray } {
  const chunks = chunksOf(png);
  expect(chunks.map((chunk) => chunk.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
  const header = chunks[0]?.data ?? new Uint8Array();
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const [width, height] = [view.getUint32(0), view.getUint32(4)];
  // One bit a pixel, greyscale, no interlace.
  expect([...header.subarray(8)]).toEqual([1, 0, 0, 0, 0]);
  const rows = unzlibSync(chunks[1]?.data ?? new Uint8Array());
  const stride = 1 + Math.ceil(width / 8);
  expect(rows.length).toBe(stride * height);
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    expect(rows[y * stride]).toBe(0);
    for (let x = 0; x < width; x += 1) {
      const white = ((rows[y * stride + 1 + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
      rgba.set(white === 1 ? [255, 255, 255, 255] : [0, 0, 0, 255], (y * width + x) * 4);
    }
  }
  return { width, height, rgba };
}

// jsqr is CommonJS: run from source its default import is module.exports, whose `default` is the decoder; its types say the decoder itself.
const decode = (jsqr as unknown as { readonly default?: typeof jsqr }).default ?? jsqr;

/** What a scanner reads from the picture. */
const scanned = (png: Uint8Array) => {
  const { width, height, rgba } = pixelsOf(png);
  return decode(rgba, width, height)?.data;
};

/** Whether any pixel of the rows from `top` down is black. */
const inkBelow = (png: Uint8Array, top: number) => {
  const { width, rgba } = pixelsOf(png);
  return rgba.subarray(top * width * 4).some((value, at) => at % 4 === 0 && value === 0);
};

describe('qrPng: a QR code with its name printed under it', () => {
  it('is 600 px wide, with white all round the code', () => {
    const { width, height, rgba } = pixelsOf(qrPng('KMV-7K2M9QX4TB', 'KM-CV-0001'));
    expect(width).toBe(600);
    expect(height).toBeGreaterThan(600);
    const black = (x: number, y: number) => rgba[(y * width + x) * 4] === 0;
    // A scanner needs four modules of white: a version 1 code at this width has modules of 20 px.
    for (let at = 0; at < 600; at += 1) for (let edge = 0; edge < 80; edge += 1) expect(black(edge, at) || black(599 - edge, at) || black(at, edge)).toBe(false);
  });

  it('prints the name under the code: another name changes the picture below it and nothing of the code', () => {
    const [one, two, none] = [qrPng('KMV-7K2M9QX4TB', 'KM-CV-0001'), qrPng('KMV-7K2M9QX4TB', 'KM-CV-0002'), qrPng('KMV-7K2M9QX4TB', '')];
    const [a, b] = [pixelsOf(one), pixelsOf(two)];
    // The code and its white end 590 px down: 10 px of edge, then 29 modules of 20 px.
    // A byte loop, not toEqual: a deep compare of 1.4 million bytes takes seconds.
    expect(sameBytes(a.rgba.subarray(0, 590 * 600 * 4), b.rgba.subarray(0, 590 * 600 * 4))).toBe(true);
    expect(sameBytes(a.rgba, b.rgba)).toBe(false);
    expect(inkBelow(one, 590)).toBe(true);
    expect(inkBelow(none, 590)).toBe(false);
    expect(scanned(two)).toBe('KMV-7K2M9QX4TB');
  });

  it('fits the longest serial a run can print', () => {
    const long = `${'W'.repeat(16)}${'8'.repeat(8)}`;
    const { width, rgba } = pixelsOf(qrPng('KMV-7K2M9QX4TB', long));
    const black = (x: number, y: number) => rgba[(y * width + x) * 4] === 0;
    for (let y = 590; y * width * 4 < rgba.length; y += 1) expect(black(0, y) || black(599, y)).toBe(false);
    expect(scanned(qrPng('KMV-7K2M9QX4TB', long))).toBe('KMV-7K2M9QX4TB');
  });

  it('refuses a name with a letter it cannot print, without saying the value', () => {
    expect(() => qrPng('KMV-7K2M9QX4TB', 'km_1')).toThrow(/cannot print/);
    try {
      qrPng('KMV-7K2M9QX4TB', 'km_1');
    } catch (error) {
      expect(String(error)).not.toContain('7K2M9QX4TB');
    }
  });

  it('is the same bytes each time', () => {
    expect(qrPng('KMV-7K2M9QX4TB', 'KM-CV-0001')).toEqual(qrPng('KMV-7K2M9QX4TB', 'KM-CV-0001'));
  });
});

describe('qrZip: a ZIP of QR codes, one PNG per name, with the files that go with them', () => {
  const cards = [
    { name: 'KM-CV-0001', value: 'KMV-7K2M9QX4TB' },
    { name: 'KM-CV-0002', value: 'KMV-P0D3HZ8W5N' },
    { name: 'KM-CV-0003', value: 'KMV-4RVA61JECY' },
  ];
  const sheet = 'serial,qr_text,last_day\nKM-CV-0001,KMV-7K2M9QX4TB,2027-03-31\n';

  it('holds one PNG per card, named by it, each read as its own value, and the other files as given', async () => {
    const files = unzipSync(await qrZip(cards, { 'codes.csv': sheet }));
    expect(Object.keys(files)).toEqual(['KM-CV-0001.png', 'KM-CV-0002.png', 'KM-CV-0003.png', 'codes.csv']);
    for (const card of cards) expect(scanned(files[`${card.name}.png`] ?? new Uint8Array())).toBe(card.value);
    expect(strFromU8(files['codes.csv'] ?? new Uint8Array())).toBe(sheet);
  });

  it('stores each PNG as it is, the bytes qrPng draws, and deflates the other files', async () => {
    const methods: Record<string, number> = {};
    const files = unzipSync(await qrZip(cards, { 'codes.csv': sheet }), { filter: (file) => ((methods[file.name] = file.compression), true) });
    for (const card of cards) expect(files[`${card.name}.png`]).toEqual(qrPng(card.value, card.name));
    // 0 is stored, 8 deflated.
    expect(methods).toEqual({ 'KM-CV-0001.png': 0, 'KM-CV-0002.png': 0, 'KM-CV-0003.png': 0, 'codes.csv': 8 });
  });

  it('holds a whole run: 500 cards, 501 files', async () => {
    const many = Array.from({ length: 500 }, (_, at) => ({ name: `KM-CV-${String(at + 1).padStart(4, '0')}`, value: `KMV-${String(at).padStart(10, '0')}` }));
    const files = unzipSync(await qrZip(many, { 'codes.csv': sheet }));
    expect(Object.keys(files)).toHaveLength(501);
    expect(scanned(files['KM-CV-0500.png'] ?? new Uint8Array())).toBe('KMV-0000000499');
  });

  it('refuses two cards of one name: a file would be lost', async () => {
    await expect(qrZip([...cards, { name: 'KM-CV-0001', value: 'KMV-0000000000' }], {})).rejects.toThrow('qrZip: KM-CV-0001.png is there twice');
  });

  it('refuses a file of the same name as a card', async () => {
    await expect(qrZip(cards, { 'KM-CV-0002.png': 'x' })).rejects.toThrow('qrZip: KM-CV-0002.png is there twice');
  });
});
