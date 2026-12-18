import type { Personal } from './personal.ts';

/** The one exit from `Personal<T>`. Importable only by adapters, emulators, the cloud store and tests (dependency-cruiser). */
export function reveal<T>(value: Personal<T>): T {
  return value as unknown as T;
}
