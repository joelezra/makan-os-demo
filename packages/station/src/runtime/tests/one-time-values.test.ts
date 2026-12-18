import { defineOneTimeValue, ONE_TIME_VALUE_MAX_KEEP_MS } from '@makan/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { oneTimeValues } from '../one-time-values.ts';

const link = defineOneTimeValue({ name: 'a link', intent: 'x', value: z.object({ link: z.string() }), keepMs: 60_000 });

describe('one-time values', () => {
  let ticks: (() => void)[] = [];
  const after = () =>
    new Promise<void>((done) => {
      ticks.push(done);
    });
  const tick = () => {
    const due = ticks;
    ticks = [];
    for (const done of due) done();
  };
  beforeEach(() => {
    vi.useFakeTimers();
    ticks = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('refuses a keep longer than a few minutes', () => {
    expect(() => defineOneTimeValue({ name: 'long', intent: 'x', value: z.string(), keepMs: ONE_TIME_VALUE_MAX_KEEP_MS + 1 })).toThrow('keeps for');
    expect(() => defineOneTimeValue({ name: 'none', intent: 'x', value: z.string(), keepMs: 0 })).toThrow('keeps for');
  });

  it('a take waits for the give, and the value goes once taken and the screen let go', async () => {
    const values = oneTimeValues(after);
    const release = values.hold(link, 'bill-1');
    const taken = values.take(link, 'bill-1', 3000);
    values.give(link, 'bill-1', { link: 'https://m/join#C' });
    await expect(taken).resolves.toEqual({ link: 'https://m/join#C' });
    expect(values.peek(link, 'bill-1')).toEqual({ link: 'https://m/join#C' });
    release();
    expect(values.size()).toBe(0);
    expect(values.peek(link, 'bill-1')).toBeUndefined();
  });

  it('a take with nothing given answers null once its wait passes', async () => {
    const values = oneTimeValues(after);
    const taken = values.take(link, 'bill-1', 3000);
    tick();
    await expect(taken).resolves.toBeNull();
    expect(values.size()).toBe(0);
  });

  it('a give of none stops the wait at once', async () => {
    const values = oneTimeValues(after);
    const taken = values.take(link, 'bill-1', 3000);
    values.give(link, 'bill-1', null);
    await expect(taken).resolves.toBeNull();
  });

  it('a value nobody used goes after its keep', () => {
    const values = oneTimeValues(after);
    values.give(link, 'bill-1', { link: 'x' });
    vi.advanceTimersByTime(59_999);
    expect(values.size()).toBe(1);
    vi.advanceTimersByTime(1);
    expect(values.size()).toBe(0);
  });

  it('a screen that let go before the give does not keep it past its keep', async () => {
    const values = oneTimeValues(after);
    values.hold(link, 'bill-1')();
    expect(values.size()).toBe(0);
    values.give(link, 'bill-1', { link: 'x' });
    await values.take(link, 'bill-1', 3000);
    expect(values.size()).toBe(1);
    vi.advanceTimersByTime(60_000);
    expect(values.size()).toBe(0);
  });

  it('refuses a value that is not its shape', () => {
    const values = oneTimeValues(after);
    expect(() => {
      values.give(link, 'bill-1', { link: 3 } as never);
    }).toThrow();
  });

  it('tells its watchers on each give and drop', () => {
    const values = oneTimeValues(after);
    const told = vi.fn();
    const stop = values.watch(told);
    values.give(link, 'bill-1', { link: 'x' });
    vi.advanceTimersByTime(60_000);
    expect(told).toHaveBeenCalledTimes(2);
    stop();
  });
});
