import { emulators, emulatorsState, type EmulatorsState } from '@makan/emulators';
import type { StationAdapters } from './runtime/adapters.ts';

type Store = StationAdapters['station event store'];

/** The store's writes: after each, the whole store is saved. Reads save nothing. */
const WRITES: ReadonlySet<string> = new Set(['open', 'append', 'rebuildProjections', 'ingest', 'advance', 'markEffect', 'holdEffect', 'forget', 'holdCloud', 'switchCloud', 'keepBinding']);

const DATABASE = 'makan-demo-stations-v2';
const SHELF = 'stores';

/** Where a kept store lives between page loads: the browser's IndexedDB in the app, a map in a test. */
export interface Shelf {
  load(name: string): Promise<unknown>;
  save(name: string, state: unknown): Promise<void>;
}

/**
 * A laptop demo station's event store kept across a reload of its page:
 * the station event store's emulator, restored from what `shelf` holds under
 * `name` and saved there after every write, one save after another. A
 * reloaded kitchen display boots on its own events, rows and peer cursors,
 * so its tickets stay and the kiosk's next batch carries on where it left off.
 * The laptop only (demo-entry.tsx): the installed app keeps its store on its disk.
 */
export async function keptStore(name: string, shelf: Shelf = browserShelf()): Promise<Store> {
  const saved = (await shelf.load(name)) as EmulatorsState['station event store'];
  const store = emulators(saved === undefined ? {} : { 'station event store': saved })['station event store'];
  let saving: Promise<void> = Promise.resolve();
  const save = () => {
    const state = emulatorsState({ 'station event store': store } as Parameters<typeof emulatorsState>[0])['station event store'];
    saving = saving.then(() => shelf.save(name, state)).catch((error: unknown) => {
      console.warn(`the demo station's store was not saved: ${error instanceof Error ? error.message : String(error)}`);
    });
  };
  return new Proxy(store, {
    get: (target, property) => {
      const value = Reflect.get(target, property) as unknown;
      if (typeof value !== 'function') return value;
      const method = (value as (...args: unknown[]) => unknown).bind(target);
      if (typeof property !== 'string' || !WRITES.has(property)) return method;
      return async (...args: unknown[]) => {
        const result = await method(...args);
        save();
        return result;
      };
    },
  });
}

/** This browser's IndexedDB, one record per station. */
export function browserShelf(): Shelf {
  const opened = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(SHELF);
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('IndexedDB did not open'));
    };
  });
  const run = <T>(mode: IDBTransactionMode, step: (shelf: IDBObjectStore) => IDBRequest): Promise<T> =>
    opened.then(
      (database) =>
        new Promise<T>((resolve, reject) => {
          const request = step(database.transaction(SHELF, mode).objectStore(SHELF));
          request.onsuccess = () => {
            resolve(request.result as T);
          };
          request.onerror = () => {
            reject(request.error ?? new Error('IndexedDB refused the request'));
          };
        }),
    );
  return {
    load: (name) => run('readonly', (shelf) => shelf.get(name)),
    save: async (name, state) => {
      await run('readwrite', (shelf) => shelf.put(state, name));
    },
  };
}
