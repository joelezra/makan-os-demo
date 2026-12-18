import type { OneTimeCodeAdapter } from '../port/index.ts';

/** The code every staging send answers with. */
const STAGING_CODE = '123456';

/**
 * Staging's stand-in for a gateway while none is chosen: sends nothing and
 * answers `{ sent, code: 123456 }` on every channel, so a tester signs up with
 * any phone number. index.ts refuses it outside local, test and staging.
 * Unlike the emulator it mounts no /__emulator route and plays no scenario.
 */
export function stagingAdapter(): OneTimeCodeAdapter {
  return {
    send: () => Promise.resolve({ status: 'sent', code: STAGING_CODE }),
  };
}
