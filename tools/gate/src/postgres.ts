import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { freePort } from './free-port.ts';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * `node tools/gate/src/postgres.ts <command...>`: run the command with
 * TEST_PG_URL naming a Postgres it may destroy (the store contract runs
 * `drop schema public cascade`).
 *
 *   TEST_PG_URL set    -> the command runs as is: a Postgres the developer
 *                         names. CI sets none.
 *   TEST_PG_URL unset  -> a throwaway Postgres 17 (embedded-postgres: server
 *   or empty              binaries from npm, no Docker) in a fresh temp dir on
 *                         a free port; stopped and its dir deleted afterwards.
 *
 * DATABASE_URL is never read: in a developer's shell it names a database
 * someone cares about. Every run owns a new dir and port, so a crashed
 * earlier run leaves nothing this one trips on. SIGINT and SIGTERM go to the
 * command; the exit code is the command's.
 */
export async function withPostgres(command: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const given = env['TEST_PG_URL'];
  if (given !== undefined && given !== '') return run(command, env);
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const dir = mkdtempSync(join(tmpdir(), 'makan-pg-'));
  const port = await freePort();
  const password = 'throwaway';
  const server = new EmbeddedPostgres({ databaseDir: dir, port, user: 'postgres', password, persistent: false, onLog: () => undefined, onError: () => undefined });
  try {
    await server.initialise();
    await server.start();
    return await run(command, { ...env, TEST_PG_URL: `postgres://postgres:${password}@localhost:${String(port)}/postgres` });
  } finally {
    await server.stop().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  }
}

function run(command: readonly string[], env: NodeJS.ProcessEnv): Promise<number> {
  const [file, ...args] = command;
  if (file === undefined) return Promise.reject(new Error('usage: postgres.ts <command...>'));
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env, stdio: 'inherit' });
    const forward = (signal: NodeJS.Signals) => {
      child.kill(signal);
    };
    process.on('SIGINT', forward).on('SIGTERM', forward);
    child.on('error', reject).on('exit', (code, signal) => {
      process.off('SIGINT', forward).off('SIGTERM', forward);
      resolve(code ?? 128 + (signal === null ? 0 : constants.signals[signal]));
    });
  });
}

if (import.meta.main) process.exit(await withPostgres(process.argv.slice(2)));
