import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventId, Instant } from '@makan/contracts';
import { DEMO_SHOP } from '../../demo-shop.ts';
import { bootStation } from '../boot.ts';
import { NoSecureRandom, stationIds } from '../ids.ts';

const u1 = DEMO_SHOP['u1'];
if (u1 === undefined) throw new Error('the demo shop has u1');
const at = () => Instant.parse('2026-11-07T03:00:00+08:00');
// Node's own secure source, taken before a test removes the global.
const nodeCrypto = globalThis.crypto;
const nodeRandom = (bytes: Uint8Array): Uint8Array => nodeCrypto.getRandomValues(bytes);

/** Android's JS engine (Hermes) has no Web Crypto: the station runs there with no global `crypto`. */
function withoutGlobalCrypto(): void {
  vi.stubGlobal('crypto', undefined);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the station's ids", () => {
  it('mints UUIDv7 ids from the secure random source it is handed, with no global crypto', () => {
    withoutGlobalCrypto();
    const ids = stationIds(() => Date.parse('2026-11-07T00:00:00Z'), nodeRandom);
    const first = ids.eventId();
    const second = ids.eventId();
    expect(EventId.parse(first)).toBe(first);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(first).not.toBe(second);
    expect(ids.commandId()).not.toBe(first);
  });

  it('refuses to mint without a secure random source: it never falls back to Math.random', () => {
    withoutGlobalCrypto();
    const random = vi.spyOn(Math, 'random');
    expect(() => stationIds(() => 0, undefined)).toThrow(NoSecureRandom);
    expect(() => stationIds(() => 0, () => { throw new Error('native module missing'); })).toThrow(NoSecureRandom);
    expect(random).not.toHaveBeenCalled();
  });

  it('a station with no secure random source refuses to boot, and says why', async () => {
    withoutGlobalCrypto();
    const refused = bootStation(u1, { clock: at });
    await expect(refused).rejects.toBeInstanceOf(NoSecureRandom);
    await expect(refused).rejects.toThrow('no secure random source');
  });

  it('boots with no global crypto when the app hands it a secure random source', async () => {
    withoutGlobalCrypto();
    const station = await bootStation(u1, { clock: at, random: nodeRandom });
    expect(station.context().stationId).toBe(u1.stationId);
  });
});
