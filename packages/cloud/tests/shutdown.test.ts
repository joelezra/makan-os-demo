import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { connect, createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const MAIN = fileURLToPath(new URL('../src/main.ts', import.meta.url));
const BUDGET_MS = 1_500;

/**
 * makan-cloud as Cloud Run stops it: SIGTERM, then SIGKILL 10 s later. The
 * HTTP drain and the dispatcher stop share one budget from the signal
 * (SHUTDOWN_BUDGET_MS); a request still open at its end is cut, the database
 * ends, and the process exits.
 */
describe('makan-cloud shutdown', () => {
  it('exits within its budget after SIGTERM while a slow request is still in flight, and says it cut it', async () => {
    const free = createServer();
    await new Promise<void>((resolve) => free.listen(0, '127.0.0.1', resolve));
    const address = free.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    await new Promise((resolve) => free.close(resolve));
    const child = spawn(process.execPath, [MAIN], {
      env: { PATH: process.env['PATH'], MAKAN_ENV: 'test', IDENTITY_KEY_SECRET: 'shutdown-test-secret-of-32-characters', PGLITE_DIR: 'memory', PORT: String(port), STATIC_DIR: 'none', SHUTDOWN_BUDGET_MS: String(BUDGET_MS) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));
    try {
      await new Promise<void>((resolve, reject) => {
        const listening = setInterval(() => {
          if (stdout.includes('makan-cloud on http://localhost:')) {
            clearInterval(listening);
            resolve();
          }
        }, 20);
        void exited.then(() => {
          clearInterval(listening);
          reject(new Error(`makan-cloud exited before listening: ${stderr}`));
        });
      });

      // A client that sends its headers and part of its body, then stalls: the request is in flight.
      const socket = connect(port, '127.0.0.1');
      await new Promise<void>((resolve) => socket.once('connect', resolve));
      socket.on('error', () => undefined);
      socket.write('POST /api/auth/sign-in HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{"email":');
      await new Promise((resolve) => setTimeout(resolve, 200));

      const at = performance.now();
      child.kill('SIGTERM');
      const code = await Promise.race([exited, new Promise<'still running'>((resolve) => setTimeout(() => { resolve('still running'); }, BUDGET_MS + 5_000))]);
      expect(performance.now() - at).toBeLessThan(BUDGET_MS + 1_000);
      expect(code).toBe(0);
      expect(stderr).toContain(`shutdown: ${String(BUDGET_MS)} ms after the signal, requests still open are cut`);
      socket.destroy();
    } finally {
      child.kill('SIGKILL');
    }
  }, 20_000);
});
