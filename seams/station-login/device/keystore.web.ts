/** The laptop browser's and the tests' stand-in for keystore.ts: they run the emulator, and a browser has no Android keystore. */
export interface Keystore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

const kioskOnly = (): Promise<never> => Promise.reject(new Error("the station login's keystore is on the kiosk only: the laptop browser and the tests run its emulator"));

export const keystore: Keystore = { get: kioskOnly, set: kioskOnly };
