import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RELEASE_ABIS, apkName, gradleArgs } from './apk.ts';

const app = JSON.parse(readFileSync(new URL('../../../packages/station/app.json', import.meta.url), 'utf8')) as { expo: { orientation?: string } };

describe('the station APK', () => {
  // The iMin Crane 1's panel is not portrait by nature: a portrait lock drew the app upside down on it (8 Nov 2026).
  it('follows the device orientation instead of locking one', () => {
    expect(app.expo.orientation ?? 'default').toBe('default');
  });

  it('builds only the ARM ABIs kiosks run, so the APK carries no x86 libraries', () => {
    expect(RELEASE_ABIS).toEqual(['arm64-v8a', 'armeabi-v7a']);
    expect(gradleArgs()).toContain('-PreactNativeArchitectures=arm64-v8a,armeabi-v7a');
  });

  it('names a demo relay build apart, so it never overwrites a normal build of the same commit', () => {
    const build = '803ab2dac7844021db350ad1fb982ead5fd0a941';
    expect(apkName(build, undefined)).toBe('station-803ab2da.apk');
    expect(apkName(build, '')).toBe('station-803ab2da.apk');
    expect(apkName(build, 'ws://127.0.0.1:8787')).toBe('station-803ab2da-demo-relay.apk');
    expect(apkName(`${build}-dirty`, 'ws://127.0.0.1:8787')).toBe('station-803ab2da-dirty-demo-relay.apk');
  });
});
