import { getItemAsync, setItemAsync } from 'expo-secure-store';

/**
 * Android's keystore through expo-secure-store: the value is encrypted with a
 * key the keystore holds and the app's own storage keeps only the cipher text.
 * Node (the CLI), the tests and the laptop browser take keystore.web.ts
 * instead (seams/package.json `imports`).
 */
export interface Keystore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export const keystore: Keystore = {
  get: (key) => getItemAsync(key),
  set: (key, value) => setItemAsync(key, value),
};
