// @vitest-environment node
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig } from 'expo/config';
import { describe, expect, it } from 'vitest';

/**
 * Android's backup must never clone the kiosk's store onto another device: a
 * copy would write the same station stream twice (fnb-pos
 * station-stream-epoch.md 10, sketch fix 7). Read from the config Expo
 * resolves (app.json and every plugin), so a refactor of app.json or a plugin
 * cannot turn backup back on unseen.
 */
const station = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('the kiosk app', () => {
  it('turns Android backup off in the config Expo resolves', () => {
    const { exp } = getConfig(station, { skipSDKVersionRequirement: true });
    expect(exp.android?.allowBackup).toBe(false);
  });
});
