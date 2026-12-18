import { useCallback, useEffect, useState } from 'react';
import { Unanswered, newCommandId, reader, rowsOf, stockStationIssuer, type BoundStockStation, type Issued, type ShownRow } from '@makan/command-center/kit/stock-station';
import type { feature } from '../../domain/index.ts';
import { s, type StockStationRefusal } from './strings.ts';

const FEATURE = 'wms';

export const wms = reader<typeof feature>(FEATURE);
export const wmsAsStation = stockStationIssuer<typeof feature>(FEATURE);

export type StockItemRow = ShownRow<typeof feature, 'stock-items'>;

/** Rows a page reads at a time: a stock location's lists stay well under it. */
export const PAGE = 500;

/** What a page loaded: undefined while it loads, null when it failed (with `failure`), and `reload` to read it again. */
export function useLoaded<T>(read: () => Promise<T>): { readonly loaded: T | null | undefined; readonly failure: string | undefined; readonly reload: () => void } {
  const [loaded, setLoaded] = useState<T | null>();
  const [failure, setFailure] = useState<string>();
  const reload = useCallback(() => {
    setLoaded(undefined);
    read().then(
      (data) => {
        setLoaded(data);
        setFailure(undefined);
      },
      (error: unknown) => {
        setLoaded(null);
        setFailure(error instanceof Unanswered ? s.common.noConnection : s.common.loadFailed);
      },
    );
  }, [read]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { loaded, failure, reload };
}

/** The stock items in use, by name: what a line is keyed against. */
export async function stockItemsInUse(station: BoundStockStation): Promise<readonly StockItemRow[]> {
  const rows = rowsOf(await wms.show(station.binding.groupId, 'stock-items', { limit: PAGE }, station.as));
  return rows.filter((row) => row.endedAt === null).sort((a, b) => a.name.localeCompare(b.name));
}

/** The stock items whose name or code holds what was typed, at most `most`. */
export function matching<R extends { readonly name: string; readonly code: string }>(rows: readonly R[], typed: string, most = 8): readonly R[] {
  const folded = typed.trim().toLowerCase();
  if (folded === '') return [];
  return rows.filter((row) => row.name.toLowerCase().includes(folded) || row.code.toLowerCase().includes(folded)).slice(0, most);
}

/** A whole count typed on the keypad, or null for anything else. */
export function wholeOf(typed: string): number | null {
  const trimmed = typed.trim();
  return /^\d{1,9}$/.test(trimmed) ? Number(trimmed) : null;
}

/** An amount typed as ringgit (12, 12.5, 12.50) in sen, or null for anything else. */
export function senOf(typed: string): number | null {
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(typed.trim());
  if (match === null) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '0').padEnd(2, '0'));
}

/** A line as the phone keys it: the stock item, the pack it is counted in (null for its base units) and the count typed. */
export interface KeyedLine {
  readonly key: string;
  readonly item: StockItemRow;
  readonly pack: string | null;
  readonly count: string;
}

/** A new line for a stock item, counted in its first pack when it has one. */
export const lineFor = (item: StockItemRow): KeyedLine => ({ key: newCommandId(), item, pack: item.packSizes[0]?.name ?? null, count: '' });

/** A keyed line's quantity in base units and the pack as a command takes it, or null when the count is not a whole number above zero. */
export function quantityOf(line: KeyedLine): { readonly baseUnits: number; readonly pack: { readonly name: string; readonly count: number } | null } | null {
  const count = wholeOf(line.count);
  if (count === null || count === 0) return null;
  if (line.pack === null) return { baseUnits: count, pack: null };
  const size = line.item.packSizes.find((pack) => pack.name === line.pack);
  return size === undefined ? null : { baseUnits: count * size.baseUnits, pack: { name: size.name, count } };
}

/** What recording came to, as a page shows it. */
export type Recorded = { readonly kind: 'done' } | { readonly kind: 'refused'; readonly words: string } | { readonly kind: 'unbound' } | { readonly kind: 'failed'; readonly words: string; readonly retrySameId: boolean };

const isRefusal = (refusal: string): refusal is StockStationRefusal => refusal in s.refused;

/** A command's answer as the page says it; a station the cloud no longer knows was unbound, so the phone pairs again. */
export function recordedOf<K extends Parameters<typeof wmsAsStation.issue>[1]>(answer: Issued<typeof feature, K>): Recorded {
  if (answer instanceof Unanswered) return { kind: 'failed', words: s.common.noConnection, retrySameId: true };
  if (answer.outcome === 'accepted') return { kind: 'done' };
  if (answer.outcome === 'unauthenticated') return { kind: 'unbound' };
  if (answer.outcome === 'refused' && isRefusal(answer.refusal)) return { kind: 'refused', words: s.refused[answer.refusal] };
  return { kind: 'failed', words: s.common.failed, retrySameId: false };
}

/**
 * The command id a record goes under: one per record, kept while an answer
 * never came (the retry is the same record), a new one after any answer.
 */
export function useCommandId(): { readonly id: () => string; readonly settle: (recorded: Recorded) => void } {
  const [held, setHeld] = useState(newCommandId);
  return {
    id: () => held,
    settle: (recorded) => {
      if (recorded.kind !== 'failed' || !recorded.retrySameId) setHeld(newCommandId());
    },
  };
}
