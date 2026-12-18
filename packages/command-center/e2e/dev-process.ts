import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from '@playwright/test';

/**
 * `pnpm dev`, as a person starts it, for the `*.dev.spec.ts` journeys
 * (playwright.config.ts, project dev): one process per worker, on a
 * throwaway DEV_DATA_DIR, never .data/dev, with no PORT, so it takes the
 * first free port as a person's would. A journey reads only its banner:
 * AGENTS.md tells agents to paste run and login lines from that banner and
 * nothing else (J01), so a banner line that does not work fails a journey.
 */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

export interface Login {
  readonly url: string;
  readonly email: string;
  readonly password: string;
}

export interface DevBanner {
  /** The owner's login, the banner's last line. */
  readonly signIn: Login;
  /** The outlet manager's login, the line before it. */
  readonly outletManager: Login;
  /** Each `Public page:` line: its URL and the route id it was printed from. */
  readonly publicPages: readonly { readonly id: string; readonly url: string }[];
  /** The `Showroom:` line's URL. */
  readonly showroom: string | undefined;
  /** Every banner line, for a journey that reads an emulator's line (its `banner`). */
  readonly lines: readonly string[];
}

/** The banner once printed: it ends with the outlet manager's and the owner's sign-in lines. */
function parse(text: string): DevBanner | undefined {
  const start = text.indexOf('Makan OS local\n');
  const owner = /^Owner sign-in:\s+(\S+)\s+(\S+) \/ (\S+)\s*$/m.exec(text);
  const outletManager = /^Outlet manager sign-in:\s+(\S+)\s+(\S+) \/ (\S+)/m.exec(text);
  if (start === -1 || owner === null || outletManager === null) return undefined;
  const login = ([, url = '', email = '', password = '']: RegExpExecArray): Login => ({ url, email, password });
  const lines = text.slice(start, owner.index + owner[0].length).split('\n');
  const publicPages = [...text.matchAll(/^Public page:\s+(\S+)\s+\(([^)]+)\)/gm)].map(([, pageUrl = '', id = '']) => ({ id, url: pageUrl }));
  const showroom = /^Showroom:\s+(\S+)/m.exec(text)?.[1];
  return { signIn: login(owner), outletManager: login(outletManager), publicPages, showroom, lines };
}

/** Journeys against `pnpm dev`: the worker fixture `dev` is its banner. */
export const devTest = test.extend<object, { dev: DevBanner }>({
  dev: [
    async ({}, use) => {
      const dataDir = mkdtempSync(join(tmpdir(), 'makan-dev-'));
      const env: NodeJS.ProcessEnv = { ...process.env, DEV_DATA_DIR: dataDir, SHOWROOM_CHECKS: 'when asked' };
      delete env['PORT'];
      const child = spawn('pnpm', ['dev'], { cwd: ROOT, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
      try {
        const banner = await new Promise<DevBanner>((resolve, reject) => {
          let out = '';
          child.stdout.on('data', (chunk: Buffer) => {
            out += chunk.toString();
            const parsed = parse(out);
            if (parsed !== undefined) resolve(parsed);
          });
          child.stderr.on('data', (chunk: Buffer) => {
            out += chunk.toString();
          });
          child.on('exit', (code) => {
            reject(new Error(`pnpm dev exited ${String(code)} before its banner:\n${out}`));
          });
        });
        await use(banner);
      } finally {
        // pnpm dev's cloud may still be writing its data folder: let it exit before removing the folder.
        const exited = child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise((resolve) => child.once('exit', resolve));
        if (child.pid !== undefined) process.kill(-child.pid, 'SIGTERM');
        await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))]);
        for (const dir of [dataDir, `${dataDir}-showroom`]) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      }
    },
    { scope: 'worker', timeout: 120_000 },
  ],
});
