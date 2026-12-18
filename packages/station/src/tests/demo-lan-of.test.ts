import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { demoLanOf } from '../demo-link.ts';

const require = createRequire(import.meta.url);
const plugin = require('../../demo-relay.plugin.cjs') as ((config: object, env: Record<string, string | undefined>) => object) & { readonly relayHost: (env: Record<string, string | undefined>) => string | null; readonly networkXml: (host: string) => string };

const app = { installedApp: true, testOutlet: true, emulated: false, asked: null, bundled: undefined, key: null } as const;
const laptop = { ...app, installedApp: false, emulated: true } as const;

describe('which demo LAN a station joins', () => {
  it('a normal installed build, with no relay bundled, joins none', () => {
    expect(demoLanOf(app)).toBeNull();
    expect(demoLanOf({ ...app, bundled: '' })).toBeNull();
  });

  it('a demo build joins the relay its bundle names, whatever the page asks', () => {
    expect(demoLanOf({ ...app, bundled: 'ws://127.0.0.1:8787', asked: 'tab' })).toEqual({ over: 'relay', url: 'ws://127.0.0.1:8787' });
  });

  it('a live outlet never joins one, demo build or laptop', () => {
    expect(demoLanOf({ ...app, testOutlet: false, bundled: 'ws://127.0.0.1:8787' })).toBeNull();
    expect(demoLanOf({ ...laptop, testOutlet: false, asked: 'relay' })).toBeNull();
  });

  it('the laptop browser joins the other tabs, or this laptop\'s relay with its key, only when asked, and only with every seam emulated', () => {
    expect(demoLanOf(laptop)).toBeNull();
    expect(demoLanOf({ ...laptop, asked: 'tab' })).toEqual({ over: 'tab' });
    expect(demoLanOf({ ...laptop, asked: 'relay', key: 'k1' })).toEqual({ over: 'relay', url: 'ws://127.0.0.1:8787/?key=k1' });
    expect(demoLanOf({ ...laptop, asked: 'relay' })).toBeNull();
    expect(demoLanOf({ ...laptop, asked: 'relay', emulated: false })).toBeNull();
    expect(demoLanOf({ ...laptop, asked: 'relay', key: 'k1', bundled: 'ws://10.0.0.1:8787' })).toEqual({ over: 'relay', url: 'ws://127.0.0.1:8787/?key=k1' });
  });
});

describe('the demo relay config plugin', () => {
  it('leaves a normal build untouched: no plain text allowed anywhere', () => {
    const config = { name: 'Kampong Mala', slug: 'makan-station' };
    expect(plugin(config, {})).toBe(config);
    expect(plugin(config, { EXPO_PUBLIC_STATION_LAN_RELAY: '' })).toBe(config);
  });

  it('lets a demo build speak plain text to the relay host only', () => {
    expect(plugin.relayHost({ EXPO_PUBLIC_STATION_LAN_RELAY: 'ws://127.0.0.1:8787' })).toBe('127.0.0.1');
    expect(plugin.networkXml('127.0.0.1')).toContain('<domain includeSubdomains="false">127.0.0.1</domain>');
    expect(plugin.networkXml('127.0.0.1')).not.toContain('base-config');
    expect(() => plugin.relayHost({ EXPO_PUBLIC_STATION_LAN_RELAY: 'http://127.0.0.1:8787' })).toThrow('ws://');
  });
});
