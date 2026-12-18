import { afterEach, describe, expect, it, vi } from 'vitest';

/** 50,000 phones as the Playwright worker of that index draws them, in a module of its own, as each worker process loads one. */
async function drawsOfWorker(workerIndex: string): Promise<readonly string[]> {
  vi.resetModules();
  vi.stubEnv('TEST_WORKER_INDEX', workerIndex);
  const { freshPhone } = await import('./fixture.ts');
  return Array.from({ length: 50_000 }, () => freshPhone().e164);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

// A journey that starts 55 sign-ups drew one phone twice about 1 run in 7,000, and the second shared the first's challenge (main run 47579043502).
describe('freshPhone', () => {
  it('never gives one process the same phone twice', async () => {
    const drawn = await drawsOfWorker('0');
    expect(new Set(drawn).size).toBe(drawn.length);
  });

  it("never gives one worker of a run a phone another worker drew: the drill's 55 meet every other journey's phones on one server", async () => {
    const first = new Set(await drawsOfWorker('0'));
    const second = await drawsOfWorker('1');
    expect(second.filter((phone) => first.has(phone))).toEqual([]);
  });
});
