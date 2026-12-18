import { defineSeam, type SeamTraits } from '@makan/contracts';

/** The port (docs/design/2026-11-06-pos-architecture/RATIONALE.md 3.6); its emulator is seams/station-login/emulator, its device adapter Android's keystore in seams/station-login/device. */

/**
 * The station login (fnb-pos docs/spec/station-sync.md 2): the secret a kiosk
 * makes for itself when it claims its binding. It never leaves the kiosk but
 * in the header of its own calls to the cloud, which keeps only its hash.
 *
 * Held so it cannot slip out by accident: JSON.stringify, String() and a
 * template show `[station login]`, never the secret, so a binding or a log
 * line that carries one by mistake carries no secret. Only `reveal()` reads
 * it, at the one exit that needs it.
 */
export class StationLogin {
  readonly #secret: string;

  constructor(secret: string) {
    if (!/^[A-Za-z0-9_-]{43,}$/.test(secret)) throw new Error('a station login is at least 32 random bytes, base64url');
    this.#secret = secret;
  }

  /** The secret itself: only the cloud call's header and the keystore read it. */
  reveal(): string {
    return this.#secret;
  }

  toJSON(): string {
    return '[station login]';
  }

  toString(): string {
    return '[station login]';
  }
}

/**
 * Where a station keeps its login: Android's keystore on the kiosk
 * (expo-secure-store), memory in the emulator. Never the station event store
 * (SQLite) and never a log.
 */
export interface StationLoginAdapter {
  /** The kept login, or null before the kiosk claimed a binding. Rejects when the keystore cannot be read. */
  read(): Promise<StationLogin | null>;
  /** Keeps `login` in place of any kept one: a kiosk bound again claims with a new login. */
  keep(login: StationLogin): Promise<void>;
}

export const STATION_LOGIN_SCENARIOS = ['healthy', 'locked'] as const;
export const stationLogin = defineSeam<StationLoginAdapter>()('station login', STATION_LOGIN_SCENARIOS);
export const stationLoginTraits = { pays: false, runsOn: 'device' } as const satisfies SeamTraits;
