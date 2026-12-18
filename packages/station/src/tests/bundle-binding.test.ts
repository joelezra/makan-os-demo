import { describe, expect, it } from 'vitest';
import { bundleBinding, bundleCloud, bundledStation, type BundleCloudEnv } from '../bundle-binding.ts';
import { DEMO_SHOP } from '../demo-shop.ts';

const u1 = DEMO_SHOP['u1'];
if (u1 === undefined) throw new Error('the demo shop has u1');

describe('the bundle binding', () => {
  it('runs every seam on its emulator when no device adapter is chosen', () => {
    expect(bundleBinding(u1, { scale: undefined, scanner: '' }, null).adapters).toEqual({ scale: 'emulator', scanner: 'emulator', 'station event store': 'emulator', 'station login': 'emulator', 'card terminal': 'emulator', printer: 'emulator', 'cloud link': 'emulator', 'peer transport': 'emulator' });
  });

  it('puts the device adapters chosen at bundle time in place of the emulator', () => {
    expect(bundleBinding(u1, { scale: 'aclas-os2', scanner: 'key-wedge' }, null).adapters).toEqual({ scale: 'aclas-os2', scanner: 'key-wedge', 'station event store': 'emulator', 'station login': 'emulator', 'card terminal': 'emulator', printer: 'emulator', 'cloud link': 'emulator', 'peer transport': 'emulator' });
  });

  it('puts the receipt printer chosen at bundle time in place of its emulator', () => {
    expect(bundleBinding(u1, { scale: undefined, scanner: undefined, printer: 'escpos-usb' }, null).adapters.printer).toBe('escpos-usb');
  });

  it('?no-adapter drops the seam even when a device adapter was chosen for it at bundle time, so the adapter check fails (F16)', () => {
    expect(bundleBinding(u1, { scale: 'aclas-os2', scanner: 'key-wedge' }, 'scanner').adapters).toEqual({ scale: 'aclas-os2', 'station event store': 'emulator', 'station login': 'emulator', 'card terminal': 'emulator', printer: 'emulator', 'cloud link': 'emulator', 'peer transport': 'emulator' });
  });
});

const unset: BundleCloudEnv = { EXPO_PUBLIC_STATION_CLOUD_ORIGIN: undefined, EXPO_PUBLIC_STATION_GROUP: undefined, EXPO_PUBLIC_STATION_OUTLET: undefined, EXPO_PUBLIC_STATION_ID: undefined, EXPO_PUBLIC_STATION_LOGIN: undefined, EXPO_PUBLIC_STATION_CODE: undefined };
const login = 'made-up-station-login-for-a-test-0000';
const set: BundleCloudEnv = {
  EXPO_PUBLIC_STATION_CLOUD_ORIGIN: 'https://cloud.example',
  EXPO_PUBLIC_STATION_GROUP: '0192d7a0-5e1a-7000-8000-000000000001',
  EXPO_PUBLIC_STATION_OUTLET: '0192d7a0-5e1a-7000-8000-000000000002',
  EXPO_PUBLIC_STATION_ID: 'u7',
  EXPO_PUBLIC_STATION_LOGIN: login,
  EXPO_PUBLIC_STATION_CODE: 'K',
};

/** A bundle built for a station bound in a cloud: the six EXPO_PUBLIC_STATION_* values, all or none. */
describe('the bundled cloud station', () => {
  it('with none of the six set, the bundle names no cloud station: the installed app shows its set-up screen', () => {
    expect(bundleCloud(unset)).toBeNull();
    expect(bundleCloud({ ...unset, EXPO_PUBLIC_STATION_LOGIN: '', EXPO_PUBLIC_STATION_ID: '' })).toBeNull();
  });

  it('with all six set, the station is the cloud one, built from the six values and never the demo shop: its own ids and receipt letters, the HTTPS cloud link, the bundle\'s device adapters', () => {
    const cloud = bundleCloud(set);
    if (cloud === null) throw new Error('all six are set');
    const booted = bundledStation(cloud, { scale: 'aclas-os2', scanner: 'key-wedge' }, true);
    expect(booted).toStrictEqual({
      groupId: set.EXPO_PUBLIC_STATION_GROUP,
      outletId: set.EXPO_PUBLIC_STATION_OUTLET,
      outletName: set.EXPO_PUBLIC_STATION_OUTLET,
      stationId: 'u7',
      stationName: 'u7',
      stationCode: 'K',
      series: 1,
      kind: 'unattended',
      trading: { mode: 'test', epoch: 1 },
      market: 'MY',
      reportingHour: 0,
      adapters: { scale: 'aclas-os2', scanner: 'key-wedge', 'station event store': 'sqlite', 'station login': 'keystore', 'card terminal': 'emulator', printer: 'emulator', 'cloud link': 'https', 'peer transport': 'emulator' },
      settings: { 'cloud link': { STATION_CLOUD_ORIGIN: 'https://cloud.example', STATION_GROUP: set.EXPO_PUBLIC_STATION_GROUP, STATION_LOGIN: login } },
    });
    expect(Object.values(booted)).not.toContain(u1.outletName);
  });

  it('in the laptop browser the cloud station keeps its store and login on their emulators, and its scale and scanner too unless the bundle chose them', () => {
    const cloud = bundleCloud(set);
    if (cloud === null) throw new Error('all six are set');
    expect(bundledStation(cloud, { scale: undefined, scanner: '' }, false).adapters).toEqual({ scale: 'emulator', scanner: 'emulator', 'station event store': 'emulator', 'station login': 'emulator', 'card terminal': 'emulator', printer: 'emulator', 'cloud link': 'https', 'peer transport': 'emulator' });
  });

  it('refuses a cloud origin that is not https, and a login shorter than 32 characters, never saying the login', () => {
    expect(() => bundleCloud({ ...set, EXPO_PUBLIC_STATION_CLOUD_ORIGIN: 'http://cloud.example' })).toThrow('is not an https origin');
    expect(() => bundleCloud({ ...set, EXPO_PUBLIC_STATION_CLOUD_ORIGIN: 'cloud.example' })).toThrow('is not an https origin');
    expect(bundleCloud({ ...set, EXPO_PUBLIC_STATION_CLOUD_ORIGIN: 'http://localhost:4391' })).not.toBeNull();
    const short = login.slice(0, 31);
    expect(() => bundleCloud({ ...set, EXPO_PUBLIC_STATION_LOGIN: short })).toThrow('shorter than 32 characters');
    try {
      bundleCloud({ ...set, EXPO_PUBLIC_STATION_LOGIN: short });
    } catch (error) {
      expect(String(error)).not.toContain(short);
    }
  });

  it('two kiosks of one outlet, bundled as k1 with A and k2 with B, each carry their own receipt letters, never the demo u1\'s', () => {
    const bound = (id: string, code: string) => {
      const cloud = bundleCloud({ ...set, EXPO_PUBLIC_STATION_ID: id, EXPO_PUBLIC_STATION_CODE: code });
      if (cloud === null) throw new Error('all six are set');
      return bundledStation(cloud, { scale: undefined, scanner: undefined }, true);
    };
    const k1 = bound('k1', 'A');
    const k2 = bound('k2', 'B');
    expect([k1.stationId, k1.stationCode]).toEqual(['k1', 'A']);
    expect([k2.stationId, k2.stationCode]).toEqual(['k2', 'B']);
  });

  it('refuses receipt letters that are not one to three capital letters at build, naming the value and never the login', () => {
    for (const code of ['K1', 'a', 'ABCD']) {
      expect(() => bundleCloud({ ...set, EXPO_PUBLIC_STATION_CODE: code })).toThrow('EXPO_PUBLIC_STATION_CODE is not one to three capital letters');
      try {
        bundleCloud({ ...set, EXPO_PUBLIC_STATION_CODE: code });
      } catch (error) {
        expect(String(error)).not.toContain(login);
      }
    }
    expect(bundleCloud({ ...set, EXPO_PUBLIC_STATION_CODE: 'ABC' })?.stationCode).toBe('ABC');
  });

  it('with only some set, the bundle refuses to boot, naming what is missing and never the login', () => {
    expect(() => bundleCloud({ ...set, EXPO_PUBLIC_STATION_OUTLET: '' })).toThrow('without EXPO_PUBLIC_STATION_OUTLET: set all six or none');
    expect(() => bundleCloud({ ...set, EXPO_PUBLIC_STATION_CODE: undefined })).toThrow('without EXPO_PUBLIC_STATION_CODE: set all six or none');
    for (const env of [{ ...set, EXPO_PUBLIC_STATION_ID: undefined }, { ...set, EXPO_PUBLIC_STATION_GROUP: 'not-a-group' }]) {
      const refused = (() => {
        try {
          bundleCloud(env);
        } catch (error) {
          return String(error);
        }
        return 'booted';
      })();
      expect(refused).not.toBe('booted');
      expect(refused).not.toContain(login);
    }
  });
});
