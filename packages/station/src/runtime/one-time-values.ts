import type { OneTimeValue } from '@makan/contracts';

/**
 * The station's one-time values (kit/one-time-value.ts), in memory only: an
 * effect gives one under a record id, another effect takes it and a screen
 * holds it while it is shown. An entry goes once it was taken and every
 * screen that held it let go, or `keepMs` after it was given, whichever comes
 * first; a restart loses them all. Nothing here is ever written down.
 */
export interface OneTimeValues {
  give<T>(value: OneTimeValue<T>, key: string, held: T | null): void;
  /** What was given under the key, or null when none was or `waitMs` of station time passes first; marks it taken. */
  take<T>(value: OneTimeValue<T>, key: string, waitMs: number): Promise<T | null>;
  /** What a screen shows: undefined while nothing was given, null when there is none. */
  peek<T>(value: OneTimeValue<T>, key: string): T | null | undefined;
  /** A screen holds the value while it is up; returns the call that lets go. */
  hold(value: OneTimeValue<unknown>, key: string): () => void;
  /** Called whenever a value is given or goes; returns the call that stops it. */
  watch(listener: () => void): () => void;
  /** How many values it keeps now (tests: none outlives its use). */
  size(): number;
}

interface Entry {
  held: unknown;
  taken: boolean;
  holders: number;
  wasHeld: boolean;
  expiry: ReturnType<typeof setTimeout> | undefined;
}

const entryKey = (value: OneTimeValue<unknown>, key: string) => `${value.name}\u0000${key}`;

/** `after`: resolves after `ms` of the station's time (the effects' own), for a take's wait. */
export function oneTimeValues(after: (ms: number) => Promise<void>): OneTimeValues {
  const entries = new Map<string, Entry>();
  const waiters = new Map<string, Set<(held: unknown) => void>>();
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const listener of listeners) listener();
  };
  const drop = (id: string) => {
    const entry = entries.get(id);
    if (entry === undefined) return;
    if (entry.expiry !== undefined) clearTimeout(entry.expiry);
    entries.delete(id);
    tell();
  };
  const settle = (id: string) => {
    const entry = entries.get(id);
    if (entry !== undefined && entry.held !== undefined && entry.taken && entry.wasHeld && entry.holders === 0) drop(id);
  };
  const entryOf = (id: string): Entry => {
    const found = entries.get(id);
    if (found !== undefined) return found;
    const fresh: Entry = { held: undefined, taken: false, holders: 0, wasHeld: false, expiry: undefined };
    entries.set(id, fresh);
    return fresh;
  };
  return {
    give(value, key, held) {
      const parsed = held === null ? null : value.value.parse(held);
      const id = entryKey(value, key);
      const entry = entryOf(id);
      if (entry.expiry !== undefined) clearTimeout(entry.expiry);
      entry.held = parsed;
      entry.taken = false;
      const timer = setTimeout(() => {
        if (entries.get(id) === entry) drop(id);
      }, value.keepMs);
      (timer as { unref?: () => void }).unref?.();
      entry.expiry = timer;
      for (const waiter of waiters.get(id) ?? []) waiter(parsed);
      waiters.delete(id);
      tell();
    },
    async take<T>(value: OneTimeValue<T>, key: string, waitMs: number): Promise<T | null> {
      const id = entryKey(value, key);
      const now = entries.get(id)?.held;
      const held =
        now !== undefined
          ? now
          : await new Promise<unknown>((resolve) => {
              let done = false;
              const waiter = (given: unknown) => {
                if (done) return;
                done = true;
                resolve(given);
              };
              const waiting = waiters.get(id) ?? new Set();
              waiting.add(waiter);
              waiters.set(id, waiting);
              void after(waitMs).then(() => {
                waiters.get(id)?.delete(waiter);
                if (waiters.get(id)?.size === 0) waiters.delete(id);
                waiter(null);
              });
            });
      const entry = entries.get(id);
      if (entry !== undefined && entry.held !== undefined) {
        entry.taken = true;
        settle(id);
      }
      return held as T | null;
    },
    peek<T>(value: OneTimeValue<T>, key: string) {
      return entries.get(entryKey(value, key))?.held as T | null | undefined;
    },
    hold(value, key) {
      const id = entryKey(value, key);
      const entry = entryOf(id);
      entry.holders += 1;
      entry.wasHeld = true;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const now = entries.get(id);
        if (now !== entry) return;
        entry.holders -= 1;
        if (entry.holders === 0 && entry.held === undefined) drop(id);
        else settle(id);
      };
    },
    watch(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    size: () => entries.size,
  };
}
