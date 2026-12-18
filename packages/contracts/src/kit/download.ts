import type { AnyProjection } from './projection.ts';
import type { AdapterOf, AnySeam } from './seam.ts';

/**
 * A download: a file a staff member takes from the cloud, made from one row of
 * the feature's own projection (a closed stock month's month-end pack). The
 * cloud's route, GET /api/g/<group>/<feature>/download/<download>, reads the
 * row the way a read of that projection does (the query's fields, who may
 * list it, the stock locations they hold), hands it to `render` with the
 * adapter the cloud runs for the seam and a reader of the feature's own
 * projections, and sends the sheets back as a workbook.
 *
 * Every amount and quantity comes from the row; `read` supplies only what
 * names them (a code, an account), never a number. A refusal names what is
 * missing, so a file never goes out with a blank where its reader expects a
 * code.
 */
export interface Download<Name extends string, P extends AnyProjection, S extends AnySeam | null> {
  readonly name: Name;
  readonly intent: string;
  readonly projection: P;
  /** The seam whose adapter makes the file, or null for a file made from the row alone (the adapter is then null too). */
  readonly seam: S;
  /** What `render` may refuse, each a refusal word the feature's glossary holds. */
  readonly refuses: readonly string[];
  render(row: ReturnType<P['apply']>, deps: DownloadDeps<S>): Promise<DownloadAnswer>;
}

/** A cell of a download's sheet: text, a number, an amount in sen the workbook writes in ringgit with two decimals, or nothing. */
export type DownloadCell = string | number | { readonly sen: number } | null;

export interface DownloadSheet {
  readonly name: string;
  readonly rows: readonly (readonly DownloadCell[])[];
}

/** What `render` reads: when the file is being made (an ISO instant), one row of the feature's own projections by key, and, for a download that names a seam, the adapter the cloud runs for it. Never a write. */
export type DownloadDeps<S extends AnySeam | null> = {
  readonly madeAt: string;
  readonly read: <P extends AnyProjection>(projection: P, key: string) => Promise<ReturnType<P['apply']> | undefined>;
} & (S extends AnySeam ? { readonly adapter: AdapterOf<S> } : unknown);

/**
 * What a download came to.
 *
 *  file         the workbook's name and sheets: 200, an attachment
 *  refused      the row cannot make a file yet (the month is open, a code is missing), with what is missing: 409
 *  unavailable  the seam's adapter could not make it (not configured, or the book is down): 503
 */
export type DownloadAnswer =
  | { readonly fileName: string; readonly sheets: readonly DownloadSheet[] }
  | { readonly refused: string; readonly detail?: Readonly<Record<string, string | number | boolean>> }
  | { readonly unavailable: string };

export function defineDownload<Name extends string, P extends AnyProjection, S extends AnySeam | null>(spec: {
  name: Name;
  intent: string;
  projection: P;
  seam: S;
  refuses: readonly string[];
  render(row: ReturnType<P['apply']>, deps: DownloadDeps<S>): Promise<DownloadAnswer>;
}): Download<Name, P, S> {
  return Object.freeze({ ...spec });
}

export type AnyDownload = Download<string, AnyProjection, AnySeam | null>;
