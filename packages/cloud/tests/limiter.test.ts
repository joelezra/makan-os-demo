import { describe, expect, it } from 'vitest';
import { limiter } from '../src/limiter.ts';

describe('limiter', () => {
  it('runs at most its cap at once, the rest in the order they came, frees a place when a work throws, and counts the ones waiting', async () => {
    const limit = limiter(3);
    let inside = 0;
    let most = 0;
    const started: number[] = [];
    const work = (index: number) =>
      limit(async () => {
        started.push(index);
        inside += 1;
        most = Math.max(most, inside);
        await new Promise((resolve) => setTimeout(resolve, 10));
        inside -= 1;
        if (index === 0) throw new Error('failed');
        return index;
      });
    const runs = Array.from({ length: 10 }, (_, index) => work(index));
    expect(limit.waiting).toBe(7);
    const results = await Promise.allSettled(runs);
    expect(limit.waiting).toBe(0);
    expect(most).toBe(3);
    expect(started).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(results[0]?.status).toBe('rejected');
    expect(results.slice(1).map((result) => (result.status === 'fulfilled' ? result.value : undefined))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});
