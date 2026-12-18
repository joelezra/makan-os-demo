import { APP_VERSION } from './version.ts';

const RELOADED = 'makan:reloaded-for';

/**
 * A page's file that will not load is most often one a deploy replaced while
 * the tab was open: the tab still runs the old build, whose chunks the new
 * one may no longer hold. Loads the address again, once per address and
 * build (APP_VERSION, set per deploy, with this module's own hashed URL for
 * a build that carries none), so the tab fetches
 * the new build; pages keep their state in the URL, so the person lands
 * where they were. Failing again, or with no
 * sessionStorage to remember the try (a reload loop), the error reaches the
 * page boundary.
 */
export function reloadOnFailure<T>(load: () => Promise<T>): () => Promise<T> {
  return () =>
    load().catch((error: unknown) => {
      const tried = `${APP_VERSION} ${import.meta.url} ${location.href}`;
      try {
        if (sessionStorage.getItem(RELOADED) === tried) throw error;
        sessionStorage.setItem(RELOADED, tried);
      } catch {
        throw error;
      }
      location.reload();
      return new Promise<T>(() => undefined);
    });
}
