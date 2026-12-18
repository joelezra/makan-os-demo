import { describe, expect, it } from 'vitest';
import { StationLogin } from '../../port/index.ts';
import type { Keystore } from '../keystore.web.ts';
import { device } from '../index.ts';
import { keystoreStationLogin, LOGIN_KEY } from '../store.ts';

const secret = 'q3Xv7mJ0aB4cD8eF2gH6iK1lM5nP9rS3tU7wY0zA2bC';

/** A keystore in memory, as expo-secure-store answers on the kiosk. */
function memoryKeystore(): Keystore & { readonly held: Map<string, string> } {
  const held = new Map<string, string>();
  return { held, get: (key) => Promise.resolve(held.get(key) ?? null), set: (key, value) => Promise.resolve(void held.set(key, value)) };
}

describe('the station login in the keystore', () => {
  it('keeps the secret under its one key and reads it back as a login', async () => {
    const keystore = memoryKeystore();
    const login = keystoreStationLogin(keystore);
    expect(await login.read()).toBeNull();
    await login.keep(new StationLogin(secret));
    expect([...keystore.held]).toEqual([[LOGIN_KEY, secret]]);
    expect((await login.read())?.reveal()).toBe(secret);
  });

  it('is a device adapter the kiosk composes; off the kiosk its keystore says it runs on the kiosk only', async () => {
    const built = device.real['keystore']?.fromEnv({});
    if (built?.ok !== true) throw new Error('the keystore adapter needs no settings');
    await expect(built.adapter.read()).rejects.toThrow('on the kiosk only');
  });
});
