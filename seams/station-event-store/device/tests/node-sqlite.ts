import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SqlDatabase, SqlValue } from '../sql.ts';

/**
 * node:sqlite behind the device store's driver, on a real file, so a restart
 * is a new connection to the same file. `full` makes every write statement
 * fail as SQLite does on a full disk (SQLITE_FULL, errcode 13): the shared
 * cases arm a full disk on any adapter; device.test.ts also fills a real one
 * (max_page_count).
 */
export interface NodeSqlite extends SqlDatabase {
  readonly raw: DatabaseSync;
  full: boolean;
}

const WRITES = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;

export function nodeSqlite(file: string): NodeSqlite {
  const raw = new DatabaseSync(file);
  const refuseWhenFull = (sql: string) => {
    if (driver.full && WRITES.test(sql)) throw Object.assign(new Error('database or disk is full'), { errcode: 13 });
  };
  const driver: NodeSqlite = {
    raw,
    full: false,
    exec(sql) {
      refuseWhenFull(sql);
      raw.exec(sql);
    },
    run(sql, params = []) {
      refuseWhenFull(sql);
      return Number(raw.prepare(sql).run(...(params as SqlValue[])).changes);
    },
    get: (sql, params = []) => raw.prepare(sql).get(...(params as SqlValue[])),
    all: (sql, params = []) => raw.prepare(sql).all(...(params as SqlValue[])),
    close() {
      if (raw.isOpen) raw.close();
    },
  };
  return driver;
}

/** A fresh folder per test file; `cleanUp` removes it after the file's tests. */
export function scratch(): { file(name: string): string; cleanUp(): void } {
  const dir = mkdtempSync(join(tmpdir(), 'station-store-'));
  let n = 0;
  return {
    file: (name) => join(dir, `${name}-${String(++n)}.db`),
    cleanUp: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
