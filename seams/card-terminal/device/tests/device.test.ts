import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { device } from '../index.ts';

const require = createRequire(import.meta.url);
const { compileModsAsync } = require('expo/config-plugins') as { compileModsAsync: (config: object, options: { projectRoot: string; platforms: string[] }) => Promise<object> };
const plugin = require('@makan/hardware-android/app.plugin.cjs') as (config: object) => object;

type Holder = { expo?: { modules?: Record<string, unknown> } };
type Cable = { readonly vendorId: number; readonly productId: number };

const roots: string[] = [];
afterEach(() => {
  delete (globalThis as Holder).expo;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** The station Android build's USB serial module (MakanUsbSerial, packages/hardware-android), noting each device a line is opened to. */
function nativeUsbSerial(): Cable[] {
  const opened: Cable[] = [];
  const module = {
    open(vendorId: number, productId: number) {
      opened.push({ vendorId, productId });
      return Promise.resolve('open');
    },
    write: () => Promise.resolve(0),
    close: () => undefined,
    addListener: () => ({ remove: () => undefined }),
  };
  (globalThis as Holder).expo = { modules: { MakanUsbSerial: module } };
  return opened;
}

/** The devices in the USB device filter `expo prebuild` writes into the station build (packages/hardware-android/app.plugin.cjs): those Android hands the station on a replug. */
async function stationClaims(): Promise<Cable[]> {
  const root = mkdtempSync(join(tmpdir(), 'station-usb-filter-'));
  roots.push(root);
  const main = join(root, 'android', 'app', 'src', 'main');
  mkdirSync(main, { recursive: true });
  writeFileSync(join(main, 'AndroidManifest.xml'), '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application><activity android:name=".MainActivity"/></application></manifest>');
  await compileModsAsync(plugin({ name: 'station', slug: 'station', android: { package: 'test.station' } }), { projectRoot: root, platforms: ['android'] });
  const filter = new DOMParser().parseFromString(readFileSync(join(main, 'res', 'xml', 'makan_usb_devices.xml'), 'utf8'), 'application/xml');
  return Array.from(filter.getElementsByTagName('usb-device'), (entry) => ({ vendorId: Number(entry.getAttribute('vendor-id')), productId: Number(entry.getAttribute('product-id')) }));
}

describe('ghl-x990 with no USB serial module (a laptop browser, Node)', () => {
  it('does not build, and says it needs the station Android build', () => {
    expect(device.real['ghl-x990']?.fromEnv({})).toEqual({ ok: false, problems: ['the card terminal runs ghl-x990, which needs the station Android build (no USB serial module here)'] });
  });
});

describe('ghl-x990 on the station Android build', () => {
  it('opens one USB device, the one the station build claims, so a replugged terminal opens with no dialog over a diner', async () => {
    const opened = nativeUsbSerial();
    expect(device.real['ghl-x990']?.fromEnv({}).ok).toBe(true);
    expect(opened).toEqual([{ vendorId: 0x33d9, productId: 0x9a05 }]);
    expect(await stationClaims()).toContainEqual(opened[0]);
  });
});
