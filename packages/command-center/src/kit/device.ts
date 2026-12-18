import { useEffect, useSyncExternalStore } from 'react';

export interface Device {
  readonly narrow: boolean;
  readonly coarse: boolean;
  readonly anyFine: boolean;
}

export function isPhone(device: Device): boolean {
  return device.narrow || (device.coarse && !device.anyFine);
}

const QUERIES = { narrow: '(max-width: 767px)', coarse: '(pointer: coarse)', anyFine: '(any-pointer: fine)' } as const satisfies Record<keyof Device, string>;

const read = () => isPhone({ narrow: matchMedia(QUERIES.narrow).matches, coarse: matchMedia(QUERIES.coarse).matches, anyFine: matchMedia(QUERIES.anyFine).matches });

function subscribe(update: () => void): () => void {
  const lists = Object.values(QUERIES).map((query) => matchMedia(query));
  for (const list of lists) list.addEventListener('change', update);
  return () => {
    for (const list of lists) list.removeEventListener('change', update);
  };
}

/** isPhone of this device, read again when the window is resized, the screen turned or a pointer attached. */
export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, read);
}

/** kit.css `--breakpoint-desk`: change both together. */
const DESK = '(min-width: 760px)';

function subscribeDesk(update: () => void): () => void {
  const list = matchMedia(DESK);
  list.addEventListener('change', update);
  return () => {
    list.removeEventListener('change', update);
  };
}

/**
 * Whether the page is at a desk's width, where the kit's `desk:` layouts
 * apply (a RecordTable is a table with every column), read again when the
 * window is resized. For a page that asks the cloud only for what is on
 * screen: what a phone's row leaves to the sheet is not asked for.
 */
export function useDesk(): boolean {
  return useSyncExternalStore(subscribeDesk, () => matchMedia(DESK).matches);
}

/**
 * Keeps the screen from dimming or locking while `on` (Screen Wake Lock,
 * where the browser has it; elsewhere, and when it refuses, nothing). The
 * browser drops the lock when the page is hidden, so it is taken again when
 * the page is shown, and every lock it was given is let go when `on` turns
 * false, one that comes after that included: a page hidden and shown again
 * before the first lock came holds two.
 */
export function useScreenAwake(on: boolean): void {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    const held: WakeLockSentinel[] = [];
    let done = false;
    const take = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then(
        (lock) => {
          if (done) lock.release().catch(() => undefined);
          else held.push(lock);
        },
        () => undefined,
      );
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', take);
      for (const lock of held) lock.release().catch(() => undefined);
    };
  }, [on]);
}
