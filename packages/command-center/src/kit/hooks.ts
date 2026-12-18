import { useEffect, useRef, useSyncExternalStore, type EffectCallback } from 'react';

/**
 * The hatch: `effect` runs once, after the page first draws, and what it
 * returns runs when the page goes. For what no kit hook covers yet (focusing a
 * field, a third-party widget); a second use of the same shape belongs in the kit.
 */
export function useMountEffect(effect: EffectCallback): void {
  const first = useRef(effect);
  useEffect(() => first.current(), []);
}

/**
 * A value held outside React (a browser API, a module's store), read again
 * whenever `subscribe` calls back. `subscribe` must keep its identity across
 * draws (declare it at module level), or it subscribes again on each.
 */
export function useExternal<T>(subscribe: (changed: () => void) => () => void, read: () => T): T {
  return useSyncExternalStore(subscribe, read, read);
}

interface Tick {
  now: number;
  readonly listeners: Set<() => void>;
  timer: ReturnType<typeof setInterval> | undefined;
}

const ticks = new Map<number, Tick>();

const tickOf = (everyMs: number): Tick => {
  const held = ticks.get(everyMs);
  if (held !== undefined) return held;
  const tick: Tick = { now: Date.now(), listeners: new Set(), timer: undefined };
  ticks.set(everyMs, tick);
  return tick;
};

const subscribers = new Map<number, (changed: () => void) => () => void>();

const subscribeTo = (everyMs: number): ((changed: () => void) => () => void) => {
  const held = subscribers.get(everyMs);
  if (held !== undefined) return held;
  const subscribe = (changed: () => void) => {
    const tick = tickOf(everyMs);
    tick.listeners.add(changed);
    if (tick.timer === undefined) {
      tick.now = Date.now();
      tick.timer = setInterval(() => {
        tick.now = Date.now();
        for (const listener of tick.listeners) listener();
      }, everyMs);
    }
    return () => {
      tick.listeners.delete(changed);
      if (tick.listeners.size > 0) return;
      clearInterval(tick.timer);
      ticks.delete(everyMs);
    };
  };
  subscribers.set(everyMs, subscribe);
  return subscribe;
};

/** The time now, in epoch milliseconds, drawn again every `everyMs` (a second by default) on one clock shared by every page on that period. */
export function useNow(everyMs = 1_000): number {
  return useSyncExternalStore(
    subscribeTo(everyMs),
    () => tickOf(everyMs).now,
    () => tickOf(everyMs).now,
  );
}

/**
 * `act` once, `ms` after the page draws with this `ms` (null: never), unless
 * the page goes first. A new `ms` or `key` starts it again, cancelling the one
 * that waits; `act` may change from draw to draw, and the newest runs.
 */
export function useAfter(ms: number | null, act: () => void, key?: string | number): void {
  const latest = useRef(act);
  useEffect(() => {
    latest.current = act;
  });
  useEffect(() => {
    if (ms === null) return;
    const timer = setTimeout(() => {
      latest.current();
    }, ms);
    return () => {
      clearTimeout(timer);
    };
  }, [ms, key]);
}
