// Demo builds only. A kiosk APK bundled with EXPO_PUBLIC_STATION_LAN_RELAY (ws://<host>:8787) joins the laptop's
// relay (src/demo-link.ts) over plain ws://, which Android refuses a release app by default. This plugin lets the
// app speak plain text to that one host and to no other. With the variable unset, as in every normal build, it
// returns the config untouched: no network security config, no plain text anywhere.
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const CONFIG = 'makan_demo_relay';

/** The relay's host a demo build names, or null for a normal build. */
function relayHost(env) {
  const url = env.EXPO_PUBLIC_STATION_LAN_RELAY;
  if (url === undefined || url === '') return null;
  const parsed = new URL(url);
  if (parsed.protocol !== 'ws:') throw new Error(`EXPO_PUBLIC_STATION_LAN_RELAY must be a ws:// address, not ${url}`);
  return parsed.hostname;
}

/** Plain text to the relay's host only; every other host keeps Android's default (TLS only). */
function networkXml(host) {
  return ['<?xml version="1.0" encoding="utf-8"?>', '<network-security-config>', '  <domain-config cleartextTrafficPermitted="true">', `    <domain includeSubdomains="false">${host}</domain>`, '  </domain-config>', '</network-security-config>', ''].join('\n');
}

function withDemoRelay(config, env = process.env) {
  const host = relayHost(env);
  if (host === null) return config;
  const pointed = withAndroidManifest(config, (mod) => {
    AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults).$['android:networkSecurityConfig'] = `@xml/${CONFIG}`;
    return mod;
  });
  return withDangerousMod(pointed, [
    'android',
    (mod) => {
      const dir = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${CONFIG}.xml`), networkXml(host));
      return mod;
    },
  ]);
}

module.exports = withDemoRelay;
module.exports.relayHost = relayHost;
module.exports.networkXml = networkXml;
