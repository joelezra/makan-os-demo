import { defineEmulator, type EmulatorControls, type MediaStoreAdapter } from '@makan/contracts';
import { MEDIA_STORE_SCENARIOS, mediaStore } from '../port/index.ts';

type Scenario = (typeof MEDIA_STORE_SCENARIOS)[number];

/** An object the emulator holds, as `observed()` lists it: its key, type and size, not its bytes. */
interface StoredMedium {
  readonly key: string;
  readonly contentType: string;
  readonly bytes: number;
}

export interface MediaStoreEmulator extends MediaStoreAdapter, EmulatorControls<Scenario, StoredMedium> {
  state(): MediaStoreEmulatorState;
}

/** The scenario only: the bytes stay in memory and are gone after a restart, as an emulator's should be. */
export interface MediaStoreEmulatorState {
  readonly scenario: Scenario;
}

/**
 * In memory. `stored` keeps what is put and reads it back as bytes (no
 * link, so the cloud streams it), and copies inside itself; `store-down` throws on every put, read and copy,
 * as a store that cannot be reached does.
 */
export function mediaStoreEmulator(restored?: MediaStoreEmulatorState): MediaStoreEmulator {
  let scenario: Scenario = restored?.scenario ?? 'stored';
  let objects = new Map<string, { readonly contentType: string; readonly data: Uint8Array }>();
  const down = () => Promise.reject(new Error('the media store is down'));
  return {
    async put({ key, contentType, body }) {
      if (scenario === 'store-down') return down();
      const chunks: Uint8Array[] = [];
      for await (const chunk of body) chunks.push(chunk);
      const data = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
      let at = 0;
      for (const chunk of chunks) {
        data.set(chunk, at);
        at += chunk.length;
      }
      objects.set(key, { contentType, data });
      return { bytes: data.length };
    },
    read(key) {
      if (scenario === 'store-down') return down();
      const found = objects.get(key);
      if (found === undefined) return Promise.resolve(null);
      return Promise.resolve({ kind: 'bytes', contentType: found.contentType, bytes: found.data.length, body: once(found.data) });
    },
    copy({ from, to }) {
      if (scenario === 'store-down') return down();
      const found = objects.get(from);
      if (found === undefined) return Promise.resolve(null);
      objects.set(to, found);
      return Promise.resolve({ bytes: found.data.length });
    },
    putJson({ key, value }) {
      if (scenario === 'store-down') return down();
      const data = new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
      objects.set(key, { contentType: 'application/json', data });
      return Promise.resolve({ bytes: data.length });
    },
    arm(armed) {
      if (!(MEDIA_STORE_SCENARIOS as readonly string[]).includes(armed)) throw new Error(`the media store emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => [...objects].map(([key, { contentType, data }]) => ({ key, contentType, bytes: data.length })),
    state: () => ({ scenario }),
    reset() {
      scenario = 'stored';
      objects = new Map();
    },
  };
}

async function* once(data: Uint8Array): AsyncIterable<Uint8Array> {
  await Promise.resolve();
  yield data;
}

export const emulator = defineEmulator({
  seam: mediaStore,
  create: (restored?: MediaStoreEmulatorState) => mediaStoreEmulator(restored),
  state: (emulator: MediaStoreEmulator) => emulator.state(),
});
