import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { compileModsAsync } = require('expo/config-plugins') as { compileModsAsync: (config: object, options: { projectRoot: string; platforms: string[] }) => Promise<object> };
const plugin = require('@makan/hardware-android/app.plugin.cjs') as (config: object, env: Record<string, string | undefined>) => object;

const ACTIVITY = '<activity android:name=".MainActivity"><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter></activity>';
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function buildOf(env: Record<string, string | undefined>): Promise<{ readonly filter: string; readonly manifest: string }> {
  const root = mkdtempSync(join(tmpdir(), 'station-usb-filter-'));
  roots.push(root);
  const main = join(root, 'android', 'app', 'src', 'main');
  mkdirSync(main, { recursive: true });
  writeFileSync(join(main, 'AndroidManifest.xml'), `<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application>${ACTIVITY}</application></manifest>`);
  await compileModsAsync(plugin({ name: 'station', slug: 'station', android: { package: 'test.station' } }, env), { projectRoot: root, platforms: ['android'] });
  return { filter: readFileSync(join(main, 'res', 'xml', 'makan_usb_devices.xml'), 'utf8'), manifest: readFileSync(join(main, 'AndroidManifest.xml'), 'utf8') };
}

const SCALE = '<usb-device vendor-id="6790" product-id="29987" />';
const CARD_TERMINAL = '<usb-device vendor-id="13273" product-id="39429" />';

function expectUsbAttached(manifest: string) {
  expect(manifest).toContain('<action android:name="android.hardware.usb.action.USB_DEVICE_ATTACHED"/>');
  expect(manifest).toContain('<meta-data android:name="android.hardware.usb.action.USB_DEVICE_ATTACHED" android:resource="@xml/makan_usb_devices"/>');
}

const PRINTER_80 = '<usb-device vendor-id="1155" product-id="22339" />';

describe('the station USB device filter', () => {
  it('a build without the real printer claims the scale and the card terminal, no printer, so a kiosk whose own app drives it is never asked to open the station on a replug', async () => {
    const { filter, manifest } = await buildOf({});
    expect(filter).toContain(SCALE);
    expect(filter).toContain(CARD_TERMINAL);
    expect(filter).not.toContain(PRINTER_80);
    expectUsbAttached(manifest);
    expect((await buildOf({ EXPO_PUBLIC_STATION_PRINTER: '' })).filter).not.toContain(PRINTER_80);
  });

  it('a build made for the real printer (EXPO_PUBLIC_STATION_PRINTER=escpos-usb) claims the Printer-80 as well as the scale and the card terminal', async () => {
    const { filter, manifest } = await buildOf({ EXPO_PUBLIC_STATION_PRINTER: 'escpos-usb' });
    expect(filter).toContain(PRINTER_80);
    expect(filter).toContain(SCALE);
    expect(filter).toContain(CARD_TERMINAL);
    expectUsbAttached(manifest);
  });
});
