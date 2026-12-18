/**
 * The little of SQLite the device store uses, synchronous: expo-sqlite's sync
 * calls on the kiosk (expo.ts), node:sqlite in tests. Synchronous so a
 * projection fold reads the rows of its own open write (`ProjectionTable.get`)
 * and so no other call can run between a write's BEGIN and its COMMIT: each
 * write is one transaction, opened and closed within one turn of the event loop.
 */
export type SqlValue = string | number | null;

export interface SqlDatabase {
  /** Runs one or more statements with no parameters and no result (schema, pragmas, BEGIN, COMMIT). */
  exec(sql: string): void;
  /** Runs one statement with parameters; how many rows it changed. */
  run(sql: string, params?: readonly SqlValue[]): number;
  /** The first row a query answers, by column name, or undefined. */
  get(sql: string, params?: readonly SqlValue[]): unknown;
  /** Every row a query answers. */
  all(sql: string, params?: readonly SqlValue[]): unknown[];
  close(): void;
}

/** SQLITE_FULL, as either driver reports it: the disk (or the database's page limit) has no room for the write. */
export function isFull(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as { readonly errcode?: unknown }).errcode;
  return code === 13 || /SQLITE_FULL|database or disk is full/i.test(error.message);
}
