// The station's Expo config plugin for packages/hardware-android (station app.json `plugins`).
// It makes the station the app Android offers for its USB devices: an
// USB_DEVICE_ATTACHED intent filter on the main activity, matched by
// res/xml/makan_usb_devices.xml (vendor and product only, never a USB path).
// With "use by default" ticked once at set-up, Android grants the station the
// cable on every replug, so nobody is asked mid-order (docs/station-android.md).
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const DEVICES = [
  { vendorId: 0x1a86, productId: 0x7523 },
  { vendorId: 0x33d9, productId: 0x9a05 },
];
const PRINTER_80 = { vendorId: 0x0483, productId: 0x5743 };

const devicesOf = (env) => (env.EXPO_PUBLIC_STATION_PRINTER === 'escpos-usb' ? [...DEVICES, PRINTER_80] : DEVICES);
const FILTER = 'makan_usb_devices';
const ATTACHED = 'android.hardware.usb.action.USB_DEVICE_ATTACHED';

function filterXml(env) {
  const lines = devicesOf(env).map(({ vendorId, productId }) => `  <usb-device vendor-id="${String(vendorId)}" product-id="${String(productId)}" />`);
  return ['<?xml version="1.0" encoding="utf-8"?>', '<resources>', ...lines, '</resources>', ''].join('\n');
}

/** Adds the intent filter and its device-filter meta-data to the main activity, once. */
function withUsbAttached(config) {
  return withAndroidManifest(config, (mod) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults);
    const filters = (activity['intent-filter'] = activity['intent-filter'] ?? []);
    if (!filters.some((filter) => (filter.action ?? []).some((action) => action.$['android:name'] === ATTACHED))) {
      filters.push({ action: [{ $: { 'android:name': ATTACHED } }] });
    }
    const meta = (activity['meta-data'] = activity['meta-data'] ?? []);
    if (!meta.some((entry) => entry.$['android:name'] === ATTACHED)) {
      meta.push({ $: { 'android:name': ATTACHED, 'android:resource': `@xml/${FILTER}` } });
    }
    return mod;
  });
}

function withUsbDeviceFilter(config, env) {
  return withDangerousMod(config, [
    'android',
    (mod) => {
      const dir = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${FILTER}.xml`), filterXml(env));
      return mod;
    },
  ]);
}

module.exports = function withMakanHardware(config, env = process.env) {
  return withUsbDeviceFilter(withUsbAttached(config), env);
};
