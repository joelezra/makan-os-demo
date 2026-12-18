import { defineEmulator, type EmulatorControls } from '@makan/contracts';
import { STATION_LOGIN_SCENARIOS, StationLogin, stationLogin, stationLoginTraits, type StationLoginAdapter } from '../port/index.ts';

type Scenario = (typeof STATION_LOGIN_SCENARIOS)[number];

/** What the emulator saves: whether a login is kept, never the login itself (a saved state is written to disk and printed by `pos seam read`). */
export interface StationLoginEmulatorState {
  readonly scenario: Scenario;
  readonly kept: boolean;
}

export interface StationLoginEmulator extends StationLoginAdapter, EmulatorControls<Scenario, { readonly kept: true }> {
  state(): StationLoginEmulatorState;
}

/**
 * The station's keystore with no device.
 *
 *  healthy  -> read answers the kept login (null before one), keep keeps it
 *  locked   -> read and keep reject, as a keystore that cannot be unlocked does
 *
 * The login lives in memory only: a saved state records that one was kept,
 * and a restored emulator holds none, as a kiosk whose storage was cleared.
 */
export function stationLoginEmulator(restored?: StationLoginEmulatorState): StationLoginEmulator {
  let scenario: Scenario = restored?.scenario ?? 'healthy';
  let login: StationLogin | null = null;
  const refuseWhenLocked = () => {
    if (scenario === 'locked') throw new Error('station login: the keystore is locked');
  };
  return {
    read() {
      try {
        refuseWhenLocked();
        return Promise.resolve(login);
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    keep(next) {
      try {
        refuseWhenLocked();
        login = new StationLogin(next.reveal());
        return Promise.resolve();
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    },
    arm(armed) {
      if (!(STATION_LOGIN_SCENARIOS as readonly string[]).includes(armed)) throw new Error(`the station login emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => (login === null ? [] : [{ kept: true as const }]),
    state: () => ({ scenario, kept: login !== null }),
    reset() {
      scenario = 'healthy';
      login = null;
    },
  };
}

export const emulator = defineEmulator({
  seam: stationLogin,
  traits: stationLoginTraits,
  create: (restored?: StationLoginEmulatorState) => stationLoginEmulator(restored),
  state: (emulator: StationLoginEmulator) => emulator.state(),
});
