import { useLayoutEffect, useSyncExternalStore } from 'react';

/**
 * Whether the page in front is one where staff configure something (Screen's
 * `configures`), for what floats over it (glass.tsx tucks the dock away
 * there): the visit, a new one each time such a page (or another view it names) comes in front, null on
 * every other page. Kept outside React, as the layers are drawn beside the page, not under it.
 */
export type Visit = object;

let current: Visit | null = null;
const readers = new Set<() => void>();

function become(next: Visit | null): void {
  current = next;
  for (const read of readers) read();
}

export function useConfigures(configures: boolean | string): void {
  useLayoutEffect(() => {
    if (configures === false) return;
    const visit: Visit = {};
    become(visit);
    return () => {
      if (current === visit) become(null);
    };
  }, [configures]);
}

export function useConfiguringVisit(): Visit | null {
  return useSyncExternalStore(
    (read) => {
      readers.add(read);
      return () => {
        readers.delete(read);
      };
    },
    () => current,
  );
}
