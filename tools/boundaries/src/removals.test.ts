import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { removals } from './removals.ts';

/**
 * V11, one deletion path per case (Joel 2026-11-07: "make sure the tests every
 * possible way of a potential deletion path"). Each case is one snippet in one
 * adapter file: `removes` cases must be flagged on their own, `keeps` cases are
 * look-alikes that remove no event and must stay clean. The paths no static
 * reading can see are the rule's named blind spots; the run-time invariant
 * (seams/station-event-store/port/tests/never-deletes.ts) holds those.
 */
type Where = 'ts' | 'kt-store' | 'java-store' | 'kt' | 'sql';
interface Case {
  readonly path: string;
  readonly where: Where;
  readonly code: string;
}

const FILES: Record<Where, string> = {
  ts: 'seams/station-event-store/device/case.ts',
  'kt-store': 'packages/hardware-android/src/main/kotlin/my/makan/eventstore/Case.kt',
  'java-store': 'packages/hardware-android/src/main/java/my/makan/eventstore/Case.java',
  kt: 'packages/hardware-android/src/main/kotlin/my/makan/printer/Case.kt',
  sql: 'seams/station-event-store/device/schema.sql',
};

const wrap = (where: Where, code: string): string => {
  switch (where) {
    case 'ts':
      return `import * as fs from 'node:fs';\nconst db = { run: (sql: string): void => void sql };\nconst held: unknown[] = [];\nconst byId = new Map<string, unknown>();\nconst table: string = 'events';\nconst path: string = '/data/station.db';\nexport const adapter = {\n  compact(): void {\n    ${code}\n  },\n};\nvoid fs; void db; void held; void byId; void table; void path;\n`;
    case 'kt-store':
    case 'kt':
      return `package my.makan\n\nclass Case(private val db: SQLiteDatabase, private val table: String) {\n  fun compact() {\n    ${code}\n  }\n}\n`;
    case 'java-store':
      return `package my.makan;\n\nclass Case {\n  void compact() {\n    ${code}\n  }\n}\n`;
    case 'sql':
      return `${code}\n`;
  }
};

const removes: readonly Case[] = [
  // SQL, in a TypeScript adapter
  { path: 'DELETE FROM events', where: 'ts', code: `db.run('DELETE FROM events WHERE sequence <= 100');` },
  { path: 'delete from, lower case, over lines', where: 'ts', code: 'db.run(`delete\n      from\n      events`);' },
  { path: 'DELETE FROM a quoted, schema-qualified table', where: 'ts', code: `db.run('DELETE FROM "main"."events"');` },
  { path: 'DELETE FROM [main].[events]', where: 'ts', code: `db.run('DELETE FROM [main].[events]');` },
  { path: 'DELETE FROM "events", quoted without a schema', where: 'ts', code: `db.run('DELETE FROM "events" WHERE sequence < 100');` },
  { path: 'DELETE behind a WITH clause', where: 'ts', code: `db.run('WITH old AS (SELECT id FROM events) DELETE FROM events WHERE id IN old');` },
  { path: 'TRUNCATE events', where: 'ts', code: `db.run('TRUNCATE events');` },
  { path: 'TRUNCATE TABLE events', where: 'ts', code: `db.run('TRUNCATE TABLE events');` },
  { path: 'DROP TABLE events', where: 'ts', code: `db.run('DROP TABLE events');` },
  { path: 'DROP TABLE IF EXISTS main.events', where: 'ts', code: `db.run('DROP TABLE IF EXISTS main.events');` },
  { path: 'ALTER TABLE events DROP COLUMN', where: 'ts', code: `db.run('ALTER TABLE events DROP COLUMN payload');` },
  { path: 'ALTER TABLE events RENAME (move it aside)', where: 'ts', code: `db.run('ALTER TABLE events RENAME TO events_old');` },
  { path: 'ALTER TABLE ... RENAME TO events (swap a copy in)', where: 'ts', code: `db.run('ALTER TABLE events_trimmed RENAME TO events');` },
  { path: 'REPLACE INTO events', where: 'ts', code: `db.run('REPLACE INTO events VALUES (?, ?)');` },
  { path: 'INSERT OR REPLACE INTO events', where: 'ts', code: `db.run('INSERT OR REPLACE INTO events VALUES (?, ?)');` },
  { path: 'INSERT OR REPLACE INTO main.events', where: 'ts', code: `db.run('INSERT OR REPLACE INTO main.events VALUES (?)');` },
  { path: 'UPDATE events', where: 'ts', code: `db.run('UPDATE events SET payload = NULL');` },
  { path: 'UPDATE a backtick-quoted, schema-qualified table, spaced around the dot', where: 'ts', code: "db.run('UPDATE `main` . `events` SET body = NULL');" },
  { path: 'UPDATE OR REPLACE events', where: 'ts', code: `db.run('UPDATE OR REPLACE events SET sequence = 1');` },
  { path: 'upsert: INSERT ... ON CONFLICT DO UPDATE', where: 'ts', code: `db.run('INSERT INTO events (id, body) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET body = excluded.body');` },
  { path: 'a trigger that deletes', where: 'ts', code: `db.run('CREATE TRIGGER trim AFTER INSERT ON events BEGIN DELETE FROM events WHERE sequence < NEW.sequence - 1000; END');` },
  { path: 'a foreign key that cascades a delete into events', where: 'ts', code: `db.run('CREATE TABLE events (id TEXT, day TEXT REFERENCES days (id) ON DELETE CASCADE)');` },
  { path: 'a foreign key added later that nulls events', where: 'ts', code: `db.run('ALTER TABLE events ADD COLUMN day TEXT REFERENCES days (id) ON DELETE SET NULL');` },
  { path: 'VACUUM INTO a copy (then swap the file)', where: 'ts', code: `db.run("VACUUM INTO '/data/station-trimmed.db'");` },
  { path: 'ATTACH another database (then copy and swap)', where: 'ts', code: `db.run("ATTACH DATABASE '/data/fresh.db' AS fresh");` },
  { path: 'PRAGMA writable_schema (edit the table definition by hand)', where: 'ts', code: `db.run('PRAGMA writable_schema = ON');` },
  { path: 'PRAGMA journal_mode = OFF (a crash mid-write loses events)', where: 'ts', code: `db.run('PRAGMA journal_mode = OFF');` },
  { path: 'PRAGMA journal_mode = MEMORY', where: 'ts', code: `db.run('PRAGMA journal_mode=MEMORY');` },
  { path: 'PRAGMA synchronous = OFF (a power cut loses committed events)', where: 'ts', code: `db.run('PRAGMA synchronous = OFF');` },
  { path: 'PRAGMA synchronous = 0', where: 'ts', code: `db.run('PRAGMA main.synchronous=0');` },
  { path: 'PRAGMA journal_mode(OFF) (the call form)', where: 'ts', code: `db.run('PRAGMA journal_mode(OFF)');` },
  { path: 'PRAGMA journal_mode(MEMORY) (the call form)', where: 'ts', code: `db.run("PRAGMA main.journal_mode( 'MEMORY' )");` },
  { path: 'PRAGMA synchronous(OFF) (the call form)', where: 'ts', code: `db.run('PRAGMA synchronous(OFF)');` },
  { path: 'PRAGMA synchronous(0) (the call form)', where: 'ts', code: `db.run('PRAGMA main.synchronous(0)');` },
  { path: 'PRAGMA synchronous = false (SQLite reads it as OFF)', where: 'ts', code: `db.run('PRAGMA synchronous = false');` },
  { path: 'PRAGMA synchronous(no) (SQLite reads it as OFF)', where: 'ts', code: `db.run('PRAGMA synchronous(no)');` },
  { path: 'PRAGMA on a double-quoted schema', where: 'ts', code: `db.run('PRAGMA "main".synchronous = OFF');` },
  { path: 'PRAGMA on a bracketed schema', where: 'ts', code: `db.run('PRAGMA [main].journal_mode = MEMORY');` },
  { path: 'PRAGMA writable_schema on a quoted schema', where: 'ts', code: `db.run('PRAGMA "main".writable_schema = 1');` },
  { path: 'PRAGMA with a quoted name', where: 'ts', code: `db.run('PRAGMA main."synchronous" = OFF');` },
  { path: 'table through a template substitution', where: 'ts', code: 'db.run(`DELETE FROM ${table}`);' },
  { path: 'table through a template substitution, more SQL after it', where: 'ts', code: 'db.run(`DELETE FROM ${table} WHERE sequence < 100`);' },
  { path: 'statement split by +', where: 'ts', code: `db.run('DELETE FROM ' + 'events');` },
  { path: 'statement split by + in three parts', where: 'ts', code: `db.run('DELETE FROM ' + 'events' + ' WHERE sequence < 100');` },
  { path: 'statement split by + inside parentheses', where: 'ts', code: `db.run(('TRUNCATE ' + ('events')));` },
  { path: 'table joined by + from a variable', where: 'ts', code: `db.run('DROP TABLE ' + table);` },
  // TypeScript collections
  { path: 'splice', where: 'ts', code: `held.splice(0, 5);` },
  { path: 'pop', where: 'ts', code: `held.pop();` },
  { path: 'shift', where: 'ts', code: `held.shift();` },
  { path: 'Map delete', where: 'ts', code: `byId.delete('x');` },
  { path: 'Map clear', where: 'ts', code: `byId.clear();` },
  { path: "splice by a string key, x['splice']", where: 'ts', code: `held['splice'](0, 1);` },
  { path: 'Array.prototype.splice.call', where: 'ts', code: `Array.prototype.splice.call(held, 0, 1);` },
  { path: 'splice.apply', where: 'ts', code: `held.splice.apply(held, [0, 1]);` },
  { path: 'Reflect.deleteProperty', where: 'ts', code: `Reflect.deleteProperty(held, 0);` },
  { path: 'the delete operator', where: 'ts', code: `delete held[0];` },
  { path: 'length = 0', where: 'ts', code: `held.length = 0;` },
  { path: 'length -= 1', where: 'ts', code: `held.length -= 1;` },
  { path: 'length--', where: 'ts', code: `held.length--;` },
  { path: '--length', where: 'ts', code: `--held.length;` },
  { path: 'fill (overwrites every slot)', where: 'ts', code: `held.fill(undefined);` },
  { path: 'copyWithin (overwrites slots)', where: 'ts', code: `held.copyWithin(0, 5);` },
  { path: 'overwrite a slot by index', where: 'ts', code: `held[0] = undefined;` },
  { path: 'overwrite a slot by a computed index', where: 'ts', code: `held[held.length - 1] = undefined;` },
  // Files, in a TypeScript adapter
  { path: 'unlink the store file', where: 'ts', code: `fs.unlinkSync(path);` },
  { path: 'rm the store file', where: 'ts', code: `fs.rmSync(path, { force: true });` },
  { path: 'rm through fs.promises', where: 'ts', code: `void fs.promises.rm(path);` },
  { path: 'truncate the store file', where: 'ts', code: `fs.truncateSync(path, 0);` },
  { path: 'write over the store file', where: 'ts', code: `fs.writeFileSync(path, '');` },
  { path: 'rename a file over the store', where: 'ts', code: `fs.renameSync('/data/trimmed.db', path);` },
  { path: 'copy a file over the store', where: 'ts', code: `fs.copyFileSync('/data/trimmed.db', path);` },
  { path: 'open the store file for writing (truncates)', where: 'ts', code: `fs.openSync(path, 'w');` },
  { path: 'open the store file read-write', where: 'ts', code: `fs.openSync(path, 'r+');` },
  { path: 'a write stream over the store file', where: 'ts', code: `fs.createWriteStream(path);` },
  { path: 'a bare, imported unlink', where: 'ts', code: `const { unlinkSync } = fs; unlinkSync(path);` },
  { path: "expo-file-system's deleteAsync", where: 'ts', code: `void (globalThis as unknown as { FileSystem: { deleteAsync(p: string): Promise<void> } }).FileSystem.deleteAsync(path);` },
  { path: "expo-file-system's moveAsync over the store", where: 'ts', code: `void (globalThis as unknown as { FileSystem: { moveAsync(o: object): Promise<void> } }).FileSystem.moveAsync({ from: '/x', to: path });` },
  { path: "expo-file-system's writeAsStringAsync", where: 'ts', code: `void (globalThis as unknown as { FileSystem: { writeAsStringAsync(p: string, s: string): Promise<void> } }).FileSystem.writeAsStringAsync(path, '');` },
  { path: "expo-sqlite's deleteDatabaseAsync", where: 'ts', code: `void (globalThis as unknown as { SQLite: { deleteDatabaseAsync(p: string): Promise<void> } }).SQLite.deleteDatabaseAsync('station.db');` },
  // Kotlin and Java in the event store
  { path: 'Kotlin execSQL DELETE', where: 'kt-store', code: `db.execSQL("DELETE FROM events WHERE sequence <= 100")` },
  { path: 'Kotlin raw string over lines', where: 'kt-store', code: `db.execSQL("""\n      DELETE\n      FROM events\n    """)` },
  { path: 'Kotlin $table template', where: 'kt-store', code: `db.execSQL("DELETE FROM $table")` },
  { path: 'Kotlin \${table} template', where: 'kt-store', code: `db.execSQL("TRUNCATE \${table}")` },
  { path: 'Kotlin statement split by +', where: 'kt-store', code: `db.execSQL("DELETE FROM " + "events")` },
  { path: 'Kotlin table joined by + from a value', where: 'kt-store', code: `db.execSQL("DROP TABLE " + table)` },
  { path: 'Android SQLiteDatabase.delete', where: 'kt-store', code: `db.delete("events", "sequence < ?", arrayOf("100"))` },
  { path: 'Android SQLiteDatabase.delete of a named table', where: 'kt-store', code: `db.delete(table, null, null)` },
  { path: 'Android SQLiteDatabase.update', where: 'kt-store', code: `db.update("events", values, null, null)` },
  { path: 'Android SQLiteDatabase.replace', where: 'kt-store', code: `db.replace("events", null, values)` },
  { path: 'Android insertWithOnConflict REPLACE', where: 'kt-store', code: `db.insertWithOnConflict("events", null, values, SQLiteDatabase.CONFLICT_REPLACE)` },
  { path: 'Android Context.deleteDatabase', where: 'kt-store', code: `context.deleteDatabase("station.db")` },
  { path: 'Kotlin File.delete', where: 'kt-store', code: `File(path).delete()` },
  { path: 'Kotlin deleteRecursively', where: 'kt-store', code: `File(dir).deleteRecursively()` },
  { path: 'Kotlin writeBytes over the store', where: 'kt-store', code: `File(path).writeBytes(ByteArray(0))` },
  { path: 'Kotlin writeText over the store', where: 'kt-store', code: `File(path).writeText("")` },
  { path: 'Kotlin renameTo over the store', where: 'kt-store', code: `File(tmp).renameTo(File(path))` },
  { path: 'Kotlin RandomAccessFile.setLength', where: 'kt-store', code: `RandomAccessFile(path, "rw").setLength(0)` },
  { path: 'Kotlin FileOutputStream over the store', where: 'kt-store', code: `FileOutputStream(path).close()` },
  { path: 'java.nio Files.delete', where: 'kt-store', code: `Files.delete(Paths.get(path))` },
  { path: 'java.nio Files.deleteIfExists', where: 'kt-store', code: `Files.deleteIfExists(Paths.get(path))` },
  { path: 'java.nio Files.move over the store', where: 'kt-store', code: `Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING)` },
  { path: 'Kotlin list remove', where: 'kt-store', code: `held.remove(event)` },
  { path: 'Kotlin list removeAt', where: 'kt-store', code: `held.removeAt(0)` },
  { path: 'Kotlin list removeAll', where: 'kt-store', code: `held.removeAll { it.sequence < 100 }` },
  { path: 'Kotlin list removeIf', where: 'kt-store', code: `held.removeIf { it.sequence < 100 }` },
  { path: 'Kotlin list removeFirst', where: 'kt-store', code: `held.removeFirst()` },
  { path: 'Kotlin list removeLast', where: 'kt-store', code: `held.removeLast()` },
  { path: 'Kotlin list retainAll', where: 'kt-store', code: `held.retainAll { it.live }` },
  { path: 'Kotlin list clear', where: 'kt-store', code: `held.clear()` },
  { path: 'Kotlin list subList clear', where: 'kt-store', code: `held.subList(0, 10).clear()` },
  { path: 'Kotlin overwrite by index', where: 'kt-store', code: `held[0] = event` },
  { path: 'Kotlin list set by index', where: 'kt-store', code: `held.set(0, event)` },
  { path: 'Kotlin list fill', where: 'kt-store', code: `held.fill(event)` },
  { path: 'Kotlin iterator remove', where: 'kt-store', code: `val it = held.iterator(); it.next(); it.remove()` },
  { path: 'Java collection remove', where: 'java-store', code: `held.remove(0);` },
  { path: 'Java SQL DELETE', where: 'java-store', code: `db.execSQL("DELETE FROM events");` },
  { path: 'Java File.delete', where: 'java-store', code: `new File(path).delete();` },
  // Native code outside the event store still may not touch the events table
  { path: 'Kotlin outside the store: DELETE FROM events', where: 'kt', code: `db.execSQL("DELETE FROM events")` },
  { path: 'Kotlin outside the store: SQLiteDatabase.delete("events")', where: 'kt', code: `db.delete("events", null, null)` },
  { path: 'Kotlin outside the store: deleteDatabase', where: 'kt', code: `context.deleteDatabase("station.db")` },
  // SQL files
  { path: 'SQL file: DELETE', where: 'sql', code: `DELETE FROM events WHERE sequence < 100;` },
  { path: 'SQL file: DROP TABLE', where: 'sql', code: `DROP TABLE events;` },
  { path: 'SQL file: upsert', where: 'sql', code: `INSERT INTO events (id) VALUES ('x') ON CONFLICT (id) DO UPDATE SET id = 'y';` },
  { path: 'SQL file: cascade', where: 'sql', code: `CREATE TABLE IF NOT EXISTS events (id TEXT, day TEXT REFERENCES days (id) ON UPDATE CASCADE);` },
  // The cloud's held copy (station-sync.md 1.5): switching it in may drop only the held copy, never reach the events table
  { path: 'a copy switch that drops the old copy from the events table', where: 'ts', code: `db.run("DELETE FROM events WHERE stream = 'cloud'");` },
  { path: 'a copy switch that moves the new copy into the events table', where: 'ts', code: `db.run("UPDATE events SET stream = 'cloud' WHERE stream = 'building'");` },
  { path: 'a copy switch that renames the built copy over the events table', where: 'ts', code: `db.run('ALTER TABLE cloud_building RENAME TO events');` },
  { path: 'a copy switch that drops the table it names, the events table included', where: 'ts', code: 'db.run(`DROP TABLE ${table}`);' },
];

const keeps: readonly Case[] = [
  { path: 'an idempotent append (DO NOTHING)', where: 'ts', code: `db.run('INSERT INTO events (id) VALUES (?) ON CONFLICT (id) DO NOTHING');` },
  { path: 'a migration that adds a column', where: 'ts', code: `db.run('ALTER TABLE events ADD COLUMN station_epoch INTEGER');` },
  { path: 'clearing a projection table', where: 'ts', code: `db.run('DELETE FROM projection_rows WHERE projection = ?');` },
  { path: 'dropping a projection table', where: 'ts', code: `db.run('DROP TABLE IF EXISTS member_rows');` },
  { path: 'a projection upsert', where: 'ts', code: `db.run('INSERT INTO projection_rows (key, row) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET row = excluded.row');` },
  { path: 'a table that only starts with events', where: 'ts', code: `db.run('DELETE FROM events_by_kind_cache');` },
  { path: 'a read of a table that arrives through a substitution', where: 'ts', code: "const projection: string = 'member_rows'; db.run(`SELECT * FROM ${projection} WHERE key = ?`);" },
  { path: 'an insert into events with a substituted value', where: 'ts', code: "const projection: string = 'member_rows'; db.run(`INSERT INTO events (id) VALUES ('${projection}')`);" },
  { path: 'plain VACUUM (compacts, keeps every row)', where: 'ts', code: `db.run('VACUUM');` },
  { path: 'PRAGMA journal_mode = WAL', where: 'ts', code: `db.run('PRAGMA journal_mode = WAL');` },
  { path: 'PRAGMA synchronous = FULL', where: 'ts', code: `db.run('PRAGMA synchronous = FULL');` },
  { path: 'PRAGMA synchronous = NORMAL on a quoted schema', where: 'ts', code: `db.run('PRAGMA "main".synchronous = NORMAL');` },
  { path: 'PRAGMA journal_mode(WAL)', where: 'ts', code: `db.run('PRAGMA journal_mode(WAL)');` },
  { path: 'PRAGMA synchronous(FULL)', where: 'ts', code: `db.run('PRAGMA synchronous(FULL)');` },
  { path: 'a foreign key that refuses the delete', where: 'ts', code: `db.run('CREATE TABLE events (id TEXT, day TEXT REFERENCES days (id) ON DELETE RESTRICT)');` },
  { path: 'a projection table that cascades', where: 'ts', code: `db.run('CREATE TABLE member_rows (id TEXT REFERENCES members (id) ON DELETE CASCADE)');` },
  { path: 'a read, filter and slice', where: 'ts', code: `void held.filter(Boolean).slice(0, 5);` },
  { path: 'a push', where: 'ts', code: `held.push(1);` },
  { path: 'a Map set of a new key', where: 'ts', code: `byId.set('x', 1);` },
  { path: 'a record keyed by name', where: 'ts', code: `const rows: Record<string, unknown> = {}; rows['k'] = 1;` },
  { path: 'reading the length', where: 'ts', code: `void held.length;` },
  { path: 'reading the store file', where: 'ts', code: `fs.readFileSync(path);` },
  { path: 'opening the store file to read', where: 'ts', code: `fs.openSync(path, 'r');` },
  { path: 'opening a file to append', where: 'ts', code: `fs.openSync('/data/log.txt', 'a');` },
  { path: 'Kotlin insert', where: 'kt-store', code: `db.insertOrThrow("events", null, values)` },
  { path: 'Kotlin list add', where: 'kt-store', code: `held.add(event)` },
  { path: 'Kotlin read a slot', where: 'kt-store', code: `val first = held[0]` },
  { path: 'Kotlin compare with ==', where: 'kt-store', code: `val same = held[0] == event` },
  { path: 'Kotlin clearing a projection table', where: 'kt-store', code: `db.execSQL("DELETE FROM " + "member_rows")` },
  { path: 'printer code that clears its own queue', where: 'kt', code: `queue.clear(); lines.removeAt(0); File(spool).delete()` },
  { path: 'printer code that replaces text', where: 'kt', code: `val text = line.replace(old, new)` },
  { path: 'SQL file: a projection table', where: 'sql', code: `DELETE FROM member_rows;` },
  { path: "a copy switch within the held copy's own tables", where: 'ts', code: `db.run("DELETE FROM cloud_held WHERE slot = 'in use'"); db.run("UPDATE cloud_held SET slot = 'in use' WHERE slot = 'building'"); db.run("DELETE FROM cloud_copies WHERE slot = 'in use'"); db.run("UPDATE cloud_copies SET slot = 'in use' WHERE slot = 'building'");` },
  { path: 'a trigger that guards the events table', where: 'ts', code: `db.run("CREATE TRIGGER events_never_change BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'never'); END");` },
];

const root = mkdtempSync(join(tmpdir(), 'v11-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});
let n = 0;
/** Writes the snippet into its own adapter file under a scratch repo and reads it with V11. */
function found(where: Where, code: string): readonly string[] {
  const file = FILES[where].replace(/(\.\w+)$/, `${String(n++)}$1`);
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), wrap(where, code));
  return removals(root, [file]).map((r) => r.what);
}

describe('V11 flags every deletion path on its own', () => {
  it.each(removes.map((c) => [c.path, c] as const))('%s', (_path, { where, code }) => {
    expect(found(where, code)).not.toEqual([]);
  });
});

describe('V11 leaves look-alikes that remove no event alone', () => {
  it.each(keeps.map((c) => [c.path, c] as const))('%s', (_path, { where, code }) => {
    expect(found(where, code)).toEqual([]);
  });
});

describe('V11 keeps the forget exemption narrow', () => {
  it('lets forget remove test events, in TypeScript only', () => {
    const file = 'seams/station-event-store/device/forget.ts';
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), `const db = { run: (sql: string): void => void sql };\nexport const a = {\n  forget(): void {\n    db.run("DELETE FROM events WHERE trading_mode = 'test'");\n  },\n};\n`);
    expect(removals(root, [file])).toEqual([]);
  });

  it('gives Kotlin no forget exemption', () => {
    expect(found('kt-store', `fun forget() { db.execSQL("DELETE FROM events WHERE trading_mode = 'test'") }`)).not.toEqual([]);
  });

  it('gives a device adapter no reset exemption', () => {
    const file = 'seams/station-event-store/device/reset.ts';
    writeFileSync(join(root, file), `const held: unknown[] = [];\nexport const a = {\n  reset(): void {\n    held.length = 0;\n  },\n};\n`);
    expect(removals(root, [file])).not.toEqual([]);
  });

  it('gives a device adapter no reset exemption for SQL either', () => {
    const file = 'seams/station-event-store/device/reset-sql.ts';
    writeFileSync(join(root, file), `const db = { run: (sql: string): void => void sql };\nexport const a = {\n  reset(): void {\n    db.run('DELETE FROM events');\n  },\n};\n`);
    expect(removals(root, [file])).not.toEqual([]);
  });
});
