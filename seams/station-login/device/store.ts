import { StationLogin, type StationLoginAdapter } from '../port/index.ts';
import type { Keystore } from './keystore.web.ts';

/** The keystore entry the login is kept under. */
export const LOGIN_KEY = 'station-login';

/**
 * The station login in a keystore: kept as its secret, read back as a
 * StationLogin. Nothing here logs or throws with the value in its message.
 */
export function keystoreStationLogin(keystore: Keystore): StationLoginAdapter {
  return {
    async read() {
      const secret = await keystore.get(LOGIN_KEY);
      return secret === null ? null : new StationLogin(secret);
    },
    keep: (login) => keystore.set(LOGIN_KEY, login.reveal()),
  };
}
