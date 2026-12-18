import type { ReactNode } from 'react';
import { NumberField, SiteAction, SiteChoices, SiteHeading, SiteNotice, SiteTextField } from '@makan/command-center/kit/stock-station';
import { lineFor, matching, type KeyedLine, type StockItemRow } from './shared.ts';
import { s } from './strings.ts';

const BASE_UNITS_CHOICE = 'base units';

/** Finding a stock item by name or code, and adding it as a line. */
export function FindStockItem({ items, typed, onType, onAdd }: { readonly items: readonly StockItemRow[]; readonly typed: string; readonly onType: (typed: string) => void; readonly onAdd: (line: KeyedLine) => void }) {
  const found = matching(items, typed);
  return (
    <>
      <SiteTextField label={s.common.findStockItem} value={typed} onChange={onType} autoComplete="off" />
      {typed.trim() !== '' && found.length === 0 ? <SiteNotice tone="note" text={s.common.noMatch} /> : null}
      {found.length > 0 ? (
        <SiteChoices
          label={s.common.findStockItem}
          tone="ink"
          columns={2}
          choices={found.map((item) => ({ id: item.stockItemId, label: item.name, state: 'off' }))}
          onPick={(id) => {
            const item = found.find((row) => row.stockItemId === id);
            if (item === undefined) return;
            onAdd(lineFor(item));
            onType('');
          }}
        />
      ) : null}
    </>
  );
}

/**
 * One keyed line: the stock item, what it is counted in (one of its packs,
 * or its base unit) and the count, with what else the page asks of it
 * (`more`: a delivery's cost, lot and expiry) and its removal.
 */
export function LineEditor({ line, aside, onChange, onRemove, more }: { readonly line: KeyedLine; readonly aside?: string; readonly onChange: (line: KeyedLine) => void; readonly onRemove: () => void; readonly more?: ReactNode }) {
  const unit = s.common.baseUnit[line.item.baseUnit];
  const packs = line.item.packSizes;
  return (
    <>
      <SiteHeading title={line.item.name} {...(aside === undefined ? {} : { aside })} />
      {packs.length > 0 ? (
        <SiteChoices
          label={s.common.packs}
          columns={3}
          choices={[...packs.map((pack) => ({ id: pack.name, label: pack.name, state: line.pack === pack.name ? ('on' as const) : ('off' as const) })), { id: BASE_UNITS_CHOICE, label: unit, state: line.pack === null ? 'on' : 'off' }]}
          onPick={(id) => {
            onChange({ ...line, pack: id === BASE_UNITS_CHOICE ? null : id });
          }}
        />
      ) : null}
      <NumberField
        label={s.common.quantity}
        unit={line.pack ?? unit}
        value={line.count}
        onChange={(count) => {
          onChange({ ...line, count });
        }}
      />
      {more}
      <SiteAction action={{ label: s.common.remove, onClick: onRemove }} size="small" tone="quiet" arrow={false} />
    </>
  );
}

/** The lines keyed so far, each with its editor; a word when there are none yet. */
export function KeyedLines({ lines, children }: { readonly lines: readonly KeyedLine[]; readonly children: (line: KeyedLine) => ReactNode }) {
  return (
    <>
      <SiteHeading title={s.common.linesTitle} />
      {lines.length === 0 ? <SiteNotice tone="note" text={s.common.noLines} /> : lines.map((line) => children(line))}
    </>
  );
}
