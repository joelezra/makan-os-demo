import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Instant } from '@makan/contracts';
import { pgStore, pgliteSql, type Sql } from '../src/store/pg-store.ts';
import { registry } from './fixture-feature.ts';

/** Each case boots a fresh PGlite and migrates it (store.contract.test.ts): 15 s, not 5 s. */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * `migrate` brings any database the cloud ever ran on to today's schema: the
 * live one, which applied the migrations of its day, and a fresh one alike.
 * A migration an upgrade skips, one recorded under another version, or one
 * that never records itself would each leave the two apart, or change a
 * database on a restart. The old databases are built from today's files, each
 * recorded under the number its name gives, never from MIGRATIONS, so an edit
 * to an already applied migration changes both alike: no case here sees it.
 */
const SECRET = new TextEncoder().encode('migrations-test-secret');
const clock = () => '2026-11-25T02:00:00.000Z' as Instant;
const STORE = fileURLToPath(new URL('../src/store/', import.meta.url));

/** The store's files as each version: schema.sql is 1, every other its name's number, in name order. */
const ON_DISK = [
  { version: 1, file: 'schema.sql' },
  ...readdirSync(STORE)
    .filter((file) => /^\d{4}-.*\.sql$/.test(file))
    .toSorted()
    .map((file) => ({ version: Number(file.slice(0, 4)), file })),
];
type Migration = (typeof ON_DISK)[number];

/** A database as a cloud left it that knew only these migrations. */
async function migratedWith(migrations: readonly Migration[]): Promise<Sql> {
  const sql = await pgliteSql();
  await sql.exec('create table if not exists schema_migrations (version int primary key, applied_at timestamptz not null default now())');
  try {
    for (const migration of migrations) {
      await sql.exec(readFileSync(`${STORE}${migration.file}`, 'utf8'));
      await sql.query('insert into schema_migrations (version) values ($1::int)', [migration.version]);
    }
  } catch (error) {
    await sql.end();
    throw error;
  }
  return sql;
}

const migrate = (sql: Sql) => pgStore(sql, { clock, identityKeySecret: SECRET, registry }).migrate();

/** The public schema: columns with their types and nullability, indexes, constraints, functions and triggers. */
async function schemaOf(sql: Sql) {
  return {
    columns: await sql.query(
      `select table_name, column_name, data_type, udt_name, is_nullable, column_default, is_identity, character_maximum_length, numeric_precision
        from information_schema.columns where table_schema = 'public' order by table_name, column_name`,
    ),
    indexes: await sql.query(`select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by tablename, indexname`),
    constraints: await sql.query(
      `select c.conrelid::regclass::text as on_table, c.conname, pg_get_constraintdef(c.oid) as definition
        from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public' order by on_table, c.conname`,
    ),
    functions: await sql.query(`select p.proname, pg_get_functiondef(p.oid) as definition from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' order by p.proname`),
    triggers: await sql.query(`select tgrelid::regclass::text as on_table, tgname, pg_get_triggerdef(oid) as definition from pg_trigger where not tgisinternal order by on_table, tgname`),
  };
}

const appliedOf = (sql: Sql) => sql.query<{ version: number; applied_at: string }>('select version, applied_at::text as applied_at from schema_migrations order by version');
const versionsOf = async (sql: Sql) => (await appliedOf(sql)).map((row) => row.version);

describe('migrate', () => {
  let fresh: Sql;
  let today: Awaited<ReturnType<typeof schemaOf>>;

  beforeAll(async () => {
    fresh = await pgliteSql();
    await migrate(fresh);
    today = await schemaOf(fresh);
  });
  afterAll(async () => {
    await fresh.end();
  });

  it.each(ON_DISK.slice(0, -1).map((migration, at) => [migration.version, at + 1] as const))(
    'brings a database last migrated at version %i to the schema a fresh database migrates to',
    async (_version, upTo) => {
      const live = await migratedWith(ON_DISK.slice(0, upTo));
      try {
        await migrate(live);
        expect(await schemaOf(live)).toEqual(today);
        expect(await versionsOf(live)).toEqual(await versionsOf(fresh));
      } finally {
        await live.end();
      }
    },
  );

  /** Live applied 16 while 11, 14 and 15 were still on their way to main: a migration can arrive below the highest version a database holds. */
  it('applies a migration that arrives after a later-numbered one, and ends at the same schema', async () => {
    let tried = 0;
    for (const late of ON_DISK.slice(1, -1).toReversed()) {
      const live = await migratedWith(ON_DISK.filter((migration) => migration !== late)).catch(() => null);
      if (live === null) continue;
      try {
        await migrate(live);
        const schema = await schemaOf(live);
        if (!isDeepStrictEqual(schema, today)) continue;
        expect(schema).toEqual(today);
        expect(await versionsOf(live)).toEqual(await versionsOf(fresh));
        tried += 1;
        break;
      } finally {
        await live.end();
      }
    }
    expect(tried).toBe(1);
  });

  it('applies nothing and changes nothing when run again', async () => {
    const before = await appliedOf(fresh);
    await migrate(fresh);
    expect(await appliedOf(fresh)).toEqual(before);
    expect(await schemaOf(fresh)).toEqual(today);
  });

  it('applies the base schema and every numbered SQL file of the store, each as the version its name gives, so none is written and never run', async () => {
    expect(new Set(ON_DISK.map((migration) => migration.version)).size).toBe(ON_DISK.length);
    const files = await migratedWith(ON_DISK);
    try {
      const versions = await versionsOf(files);
      await migrate(files);
      expect(await schemaOf(files)).toEqual(today);
      expect(await versionsOf(files)).toEqual(versions);
      expect(await versionsOf(fresh)).toEqual(versions);
    } finally {
      await files.end();
    }
  });
});
