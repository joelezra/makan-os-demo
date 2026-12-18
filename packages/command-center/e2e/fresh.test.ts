import { Worker } from 'node:worker_threads';
import { CommandId } from '@makan/contracts';
import * as crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fresh, freshId } from './fresh.ts';

const DRAWS = 10_000;
const FRESH = new URL('fresh.ts', import.meta.url).href;

/** What a Playwright worker of that index draws: a thread with its own copy of fresh.ts, as each worker process loads its own. */
function drawsOfWorker(index: number): Promise<readonly string[]> {
  const draw = `import(process.argv[2]).then((m) => require('node:worker_threads').parentPort.postMessage(Array.from({ length: Number(process.argv[3]) }, () => m.fresh('name'))))`;
  return new Promise((resolve, reject) => {
    const worker = new Worker(draw, { eval: true, argv: [FRESH, String(DRAWS)], env: { ...process.env, TEST_WORKER_INDEX: String(index) } });
    worker.once('message', (drawn: readonly string[]) => {
      resolve(drawn);
      void worker.terminate();
    });
    worker.once('error', reject);
  });
}

afterEach(() => {
  vi.doUnmock('node:crypto');
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('fresh', () => {
  it("B4: 4 workers each drawing fresh('name') 10,000 times get 40,000 distinct values", async () => {
    const drawn = (await Promise.all([0, 1, 2, 3].map(drawsOfWorker))).flat();
    expect(drawn).toHaveLength(40_000);
    expect(new Set(drawn).size).toBe(40_000);
    expect(drawn.every((value) => /^name [0-9a-z]{9}$/.test(value)), 'every tag nine characters long, so no value sits inside another').toBe(true);
  });

  it('B4: a retried worker (a new index) never meets the drawings of the worker it replaced', async () => {
    const [first, second] = await Promise.all([drawsOfWorker(35), drawsOfWorker(36)]);
    const seen = new Set(first);
    expect(second.filter((value) => seen.has(value))).toEqual([]);
  });

  it('B4: workers whose processes drew the same stamp still never meet: the worker field alone keeps them apart', async () => {
    vi.doMock('node:crypto', () => ({ ...crypto, randomInt: () => 0 }));
    const drawn: string[] = [];
    for (const index of ['0', '1', '2', '3', '36']) {
      vi.resetModules();
      vi.stubEnv('TEST_WORKER_INDEX', index);
      const { fresh: draw } = await import('./fresh.ts');
      drawn.push(...Array.from({ length: DRAWS }, () => draw('name')));
    }
    expect(new Set(drawn.map((value) => value.slice('name '.length, 'name '.length + 3)))).toEqual(new Set(['000']));
    expect(new Set(drawn).size).toBe(5 * DRAWS);
  });

  it('puts a space after a name that ends in a letter or digit, and none after one that ends in a mark', () => {
    expect(fresh('Card hold')).toMatch(/^Card hold [0-9a-z]{9}$/);
    expect(fresh('kiosk-')).toMatch(/^kiosk-[0-9a-z]{9}$/);
    expect(fresh('')).toMatch(/^[0-9a-z]{9}$/);
  });
});

describe('freshId', () => {
  it('B4: freshId() is a UUIDv7, stamped with the time it was made', () => {
    const id = freshId();
    expect(CommandId.safeParse(id).success).toBe(true);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const stamped = Number.parseInt(id.replace('-', '').slice(0, 12), 16);
    expect(Math.abs(stamped - Date.now())).toBeLessThan(60_000);
  });

  it('B4: 40,000 freshId() are distinct', () => {
    const ids = Array.from({ length: 40_000 }, freshId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
