import { openDatabaseSync } from 'expo-sqlite';
import { STATION_DATABASE } from './file.ts';
import type { SqlDatabase } from './sql.ts';

/** expo-sqlite's synchronous calls behind the device store's driver (sql.ts). */
export function expoSqlite(name: string = STATION_DATABASE): SqlDatabase {
  const db = openDatabaseSync(name);
  return {
    exec(sql) {
      db.execSync(sql);
    },
    run: (sql, params = []) => db.runSync(sql, [...params]).changes,
    get: (sql, params = []) => db.getFirstSync<unknown>(sql, [...params]) ?? undefined,
    all: (sql, params = []) => db.getAllSync<unknown>(sql, [...params]),
    close() {
      db.closeSync();
    },
  };
}
