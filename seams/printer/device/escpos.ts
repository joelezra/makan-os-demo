import type { PrintDocument, PrintLine } from '../port/index.ts';

/** The paper's width in characters of the printer's normal font: 48 on an 80 mm roll, 32 on a 58 mm one. */
export interface EscposPaper {
  readonly columns: number;
}

const ESC = 0x1b;
const GS = 0x1d;
const INIT = [ESC, 0x40];
const LEFT = [ESC, 0x61, 0];
const CENTRE = [ESC, 0x61, 1];
const SIZE = { normal: 0x00, large: 0x11, huge: 0x33 } as const;
const FEED_AND_CUT = [GS, 0x56, 0x42, 4];
const TEST_BANNER = 'TEST - NOT A RECEIPT';

const JOINS_BEFORE: readonly (readonly [number, number])[] = [
  [0x0300, 0x036f],
  [0x0610, 0x061a],
  [0x064b, 0x065f],
  [0x0670, 0x0670],
  [0x06d6, 0x06dc],
  [0x06df, 0x06e4],
  [0x06e7, 0x06e8],
  [0x06ea, 0x06ed],
  [0x0900, 0x0903],
  [0x093a, 0x093c],
  [0x093e, 0x094f],
  [0x0951, 0x0957],
  [0x0962, 0x0963],
  [0x0a01, 0x0a03],
  [0x0a3c, 0x0a3c],
  [0x0a3e, 0x0a42],
  [0x0a47, 0x0a48],
  [0x0a4b, 0x0a4d],
  [0x0a51, 0x0a51],
  [0x0a70, 0x0a71],
  [0x0a75, 0x0a75],
  [0x0b82, 0x0b82],
  [0x0bbe, 0x0bc2],
  [0x0bc6, 0x0bc8],
  [0x0bca, 0x0bcd],
  [0x0bd7, 0x0bd7],
  [0x0d00, 0x0d03],
  [0x0d3b, 0x0d3c],
  [0x0d3e, 0x0d44],
  [0x0d46, 0x0d48],
  [0x0d4a, 0x0d4d],
  [0x0d57, 0x0d57],
  [0x0e31, 0x0e31],
  [0x0e33, 0x0e3a],
  [0x0e47, 0x0e4e],
  [0x1ab0, 0x1aff],
  [0x1dc0, 0x1dff],
  [0x200c, 0x200c],
  [0x20d0, 0x20ff],
  [0xfe00, 0xfe0f],
  [0xfe20, 0xfe2f],
  [0x1f3fb, 0x1f3ff],
  [0xe0020, 0xe007f],
  [0xe0100, 0xe01ef],
];
const ZWJ = 0x200d;
const PICTOGRAPHIC: readonly (readonly [number, number])[] = [
  [0x00a9, 0x00a9],
  [0x00ae, 0x00ae],
  [0x203c, 0x203c],
  [0x2049, 0x2049],
  [0x2122, 0x2122],
  [0x2139, 0x2139],
  [0x2194, 0x21aa],
  [0x231a, 0x23ff],
  [0x24c2, 0x24c2],
  [0x25aa, 0x27bf],
  [0x2934, 0x2935],
  [0x2b05, 0x2b55],
  [0x3030, 0x3030],
  [0x303d, 0x303d],
  [0x3297, 0x3297],
  [0x3299, 0x3299],
  [0x1f000, 0x1faff],
];
const LINKS_CONSONANTS = new Map<number, readonly (readonly [number, number])[]>([
  [0x094d, [[0x0915, 0x0939], [0x0958, 0x095f], [0x0978, 0x097f]]],
  [0x0d4d, [[0x0d15, 0x0d3a]]],
]);
const within = (code: number, ranges: readonly (readonly [number, number])[]): boolean => ranges.some(([low, high]) => code >= low && code <= high);
const isRegional = (code: number): boolean => code >= 0x1f1e6 && code <= 0x1f1ff;

function characters(words: string): string[] {
  const out: string[] = [];
  let afterZwj = false;
  let linked: readonly (readonly [number, number])[] | undefined;
  for (const char of words.normalize('NFC')) {
    const code = char.codePointAt(0) ?? 0;
    const before = out.at(-1);
    const flag = before !== undefined && isRegional(code) && Array.from(before).length === 1 && isRegional(before.codePointAt(0) ?? 0);
    const conjunct = linked !== undefined && within(code, linked);
    if (before !== undefined && ((afterZwj && within(code, PICTOGRAPHIC)) || conjunct || code === ZWJ || flag || within(code, JOINS_BEFORE))) out[out.length - 1] = before + char;
    else out.push(char);
    afterZwj = code === ZWJ && within(out.at(-1)?.codePointAt(0) ?? 0, PICTOGRAPHIC);
    linked = code === ZWJ ? linked : LINKS_CONSONANTS.get(code);
  }
  return out;
}

function ascii(words: string): number[] {
  return characters(words).map((char) => {
    const code = char.codePointAt(0) ?? 0x3f;
    return char.length === 1 && code >= 0x20 && code < 0x7f ? code : 0x3f;
  });
}

const line = (words: string): number[] => [...ascii(words), 0x0a];

const width = (words: string): number => characters(words).length;

function wrap(words: string, columns: number): string[] {
  const chars = characters(words);
  const lines: string[] = [];
  for (let at = 0; at < chars.length; at += columns) lines.push(chars.slice(at, at + columns).join(''));
  return lines.length === 0 ? [''] : lines;
}

const flushRight = (words: string, columns: number): string[] => wrap(words, columns).map((part) => `${' '.repeat(columns - width(part))}${part}`);

function qr(data: string): number[] {
  const stored = ascii(data);
  const length = stored.length + 3;
  return [
    ...[GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0],
    ...[GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, 6],
    ...[GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31],
    ...[GS, 0x28, 0x6b, length % 256, Math.floor(length / 256), 0x31, 0x50, 0x30, ...stored],
    ...[GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30],
    0x0a,
  ];
}

function bytesOf(printLine: PrintLine, paper: EscposPaper): number[] {
  switch (printLine.kind) {
    case 'text':
      return printLine.size === 'normal' ? [...LEFT, GS, 0x21, SIZE.normal, ...line(printLine.text)] : [...CENTRE, GS, 0x21, SIZE[printLine.size], ...line(printLine.text), ...LEFT, GS, 0x21, SIZE.normal];
    case 'pair': {
      const gap = paper.columns - width(printLine.left) - width(printLine.right);
      if (gap >= 1) return line(`${printLine.left}${' '.repeat(gap)}${printLine.right}`);
      return [...wrap(printLine.left, paper.columns), ...flushRight(printLine.right, paper.columns)].flatMap(line);
    }
    case 'rule':
      return line('-'.repeat(paper.columns));
    case 'qr':
      return [...CENTRE, ...qr(printLine.data), ...LEFT];
  }
}

/**
 * A print document as ESC/POS bytes: start fresh, each line, then feed past
 * the cutter and cut. Normal text and pairs run left in the normal font; large
 * and huge text print centred at double and quadruple size. A test outlet's
 * document carries TEST - NOT A RECEIPT at its top and its bottom (RATIONALE
 * 3.4), whatever it holds. Pure.
 */
export function escpos(document: PrintDocument, paper: EscposPaper): Uint8Array {
  const banner: PrintLine[] = document.trading === 'test' ? [{ kind: 'text', text: TEST_BANNER, size: 'large' }] : [];
  const lines = [...banner, ...document.lines, ...banner];
  return Uint8Array.from([...INIT, ...lines.flatMap((printLine) => bytesOf(printLine, paper)), ...FEED_AND_CUT]);
}
