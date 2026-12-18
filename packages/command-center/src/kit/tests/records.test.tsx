import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecordTable, type Column } from '../records.tsx';

interface Row {
  readonly name: string;
  readonly phone: string;
  readonly source: string;
  readonly joined: string;
}

const rows: readonly Row[] = [{ name: 'Tan Wei Ling', phone: '+60 12 *** *101', source: 'hoarding', joined: '15 Nov' }];
const columns = (lines: boolean): readonly [Column<Row>, ...Column<Row>[]] => [
  { label: 'Member', cell: (row) => row.name },
  { label: 'Phone', whole: true, ...(lines && { line: 'under' as const }), cell: (row) => row.phone },
  { label: 'Source', cell: (row) => row.source },
  { label: 'Date joined', ...(lines && { line: 'end' as const }), cell: (row) => row.joined },
];
const open = { label: (row: Row) => `Open ${row.name}`, onOpen: () => undefined };

/** The body row's cells as a phone lays them out: each cell's words and whether its classes hide it below a desk. */
function cellsOf(markup: string): readonly { readonly words: string; readonly hidden: boolean; readonly chevron: boolean }[] {
  const body = markup.slice(markup.indexOf('<tbody'));
  return [...body.matchAll(/<td([^>]*)>(.*?)<\/td>/g)].map(([, attributes = '', inner = '']) => {
    const classes = (/class="([^"]*)"/.exec(attributes)?.[1] ?? '').split(' ');
    return { words: inner.replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]+>/g, ''), hidden: classes.includes('hidden'), chevron: attributes.includes('aria-hidden="true"') };
  });
}

describe('RecordTable phone layout', () => {
  it('is a card by default: every column in the row, each under its label, and no chevron', () => {
    const cells = cellsOf(renderToStaticMarkup(<RecordTable columns={columns(false)} rows={rows} keyOf={(row) => row.name} open={open} />));
    expect(cells.map((cell) => cell.words)).toEqual(['Tan Wei Ling', 'Phone+60 12 *** *101', 'Sourcehoarding', 'Date joined15 Nov']);
    expect(cells.some((cell) => cell.hidden || cell.chevron)).toBe(false);
  });

  it('a column that says where it sits changes nothing in a list of cards', () => {
    const cards = renderToStaticMarkup(<RecordTable columns={columns(false)} rows={rows} keyOf={(row) => row.name} open={open} />);
    expect(renderToStaticMarkup(<RecordTable columns={columns(true)} rows={rows} keyOf={(row) => row.name} open={open} />)).toBe(cards);
    expect(renderToStaticMarkup(<RecordTable phone="cards" columns={columns(true)} rows={rows} keyOf={(row) => row.name} open={open} />)).toBe(cards);
  });

  it('`lines` keeps on a phone the first column and the columns that say where they sit, hides the rest and every label, and ends the row with a chevron; the desk header keeps every column', () => {
    const markup = renderToStaticMarkup(<RecordTable phone="lines" columns={columns(true)} rows={rows} keyOf={(row) => row.name} open={open} />);
    const cells = cellsOf(markup);
    // A hidden label is still in the markup (a desk never shows it either), so the words of a cell start with it.
    expect(cells.map(({ words, hidden, chevron }) => ({ words, hidden, chevron }))).toEqual([
      { words: 'Tan Wei Ling', hidden: false, chevron: false },
      { words: 'Phone+60 12 *** *101', hidden: false, chevron: false },
      { words: 'Sourcehoarding', hidden: true, chevron: false },
      { words: 'Date joined15 Nov', hidden: false, chevron: false },
      { words: '', hidden: false, chevron: true },
    ]);
    const labels = [...markup.slice(markup.indexOf('<tbody')).matchAll(/<span class="([^"]*)" aria-hidden="true">/g)].map(([, classes = '']) => classes.split(' ').includes('hidden'));
    expect(labels).toEqual([true, true, true]);
    expect([...markup.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map(([, label = '']) => label.replace(/<[^>]+>/g, ''))).toEqual(['Member', 'Phone', 'Source', 'Date joined']);
  });
});
