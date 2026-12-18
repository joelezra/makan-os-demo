// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAfter, useExternal, useMountEffect, useNow } from '../index.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-10T01:00:00Z'));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.useRealTimers();
});

const render = async (node: React.ReactNode): Promise<void> => {
  await act(async () => {
    root.render(node);
    await Promise.resolve();
  });
};

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('useNow', () => {
  function Clock({ seen, every }: { readonly seen: number[]; readonly every?: number }) {
    seen.push(useNow(every));
    return null;
  }

  it('one clock per period, shared by every page on it, stopped with the last', async () => {
    const intervals = vi.spyOn(globalThis, 'setInterval');
    const one: number[] = [];
    const two: number[] = [];
    await render(
      <>
        <Clock seen={one} />
        <Clock seen={two} />
      </>,
    );
    expect(intervals).toHaveBeenCalledTimes(1);
    await pass(1_000);
    expect(one.at(-1)).toBe(Date.parse('2026-12-10T01:00:01Z'));
    expect(two.at(-1)).toBe(one.at(-1));
    await render(null);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('useAfter', () => {
  function Later({ ms, act: done, keyed }: { readonly ms: number | null; readonly act: () => void; readonly keyed?: number }) {
    useAfter(ms, done, keyed);
    return null;
  }

  it('acts once, ms after drawing, and not at all once the page has gone', async () => {
    const done = vi.fn();
    await render(<Later ms={3_000} act={done} />);
    await pass(2_999);
    expect(done).not.toHaveBeenCalled();
    await pass(1);
    expect(done).toHaveBeenCalledTimes(1);
    await pass(10_000);
    expect(done).toHaveBeenCalledTimes(1);

    const gone = vi.fn();
    await render(<Later ms={3_000} act={gone} keyed={2} />);
    await render(null);
    await pass(10_000);
    expect(gone).not.toHaveBeenCalled();
  });

  it('null waits for nothing; a new key starts again; the newest act runs', async () => {
    const first = vi.fn();
    const newest = vi.fn();
    await render(<Later ms={null} act={first} />);
    await pass(10_000);
    expect(first).not.toHaveBeenCalled();
    await render(<Later ms={1_000} act={first} keyed={1} />);
    await pass(600);
    await render(<Later ms={1_000} act={newest} keyed={2} />);
    await pass(600);
    expect(first).not.toHaveBeenCalled();
    await pass(400);
    expect(newest).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});

describe('useMountEffect', () => {
  it('runs once after the first draw and cleans up when the page goes', async () => {
    const gone = vi.fn();
    const ran = vi.fn(() => gone);
    function Page({ n }: { readonly n: number }) {
      useMountEffect(ran);
      return <>{n}</>;
    }
    await render(<Page n={1} />);
    await render(<Page n={2} />);
    expect(ran).toHaveBeenCalledTimes(1);
    expect(gone).not.toHaveBeenCalled();
    await render(null);
    expect(gone).toHaveBeenCalledTimes(1);
  });
});

describe('useExternal', () => {
  it('draws the store again when it says it changed', async () => {
    let value = 'one';
    const listeners = new Set<() => void>();
    const subscribe = (changed: () => void) => {
      listeners.add(changed);
      return () => {
        listeners.delete(changed);
      };
    };
    const seen: string[] = [];
    function Page() {
      seen.push(useExternal(subscribe, () => value));
      return null;
    }
    await render(<Page />);
    act(() => {
      value = 'two';
      for (const listener of listeners) listener();
    });
    expect(seen.at(-1)).toBe('two');
    await render(null);
    expect(listeners.size).toBe(0);
  });
});
