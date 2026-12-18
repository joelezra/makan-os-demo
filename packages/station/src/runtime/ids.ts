import { CommandId, EventId, deriveCommandId, uuidV7, type IdMinter } from '@makan/contracts';

/**
 * A cryptographically secure source of random bytes: it fills `bytes` and
 * returns them (Web Crypto's `getRandomValues` shape). On the web it is the
 * browser's; on Android, whose JS engine (Hermes) has no Web Crypto, the app
 * hands Expo's native one (cloud-station.tsx, demo-entry.tsx).
 */
export type SecureRandom = (bytes: Uint8Array) => Uint8Array;

/** The station has no secure random source, so it cannot mint ids: it refuses to boot rather than fall back to a guessable one. */
export class NoSecureRandom extends Error {
  constructor(cause?: unknown) {
    super('no secure random source: this station cannot mint ids, so it does not start', cause === undefined ? undefined : { cause });
    this.name = 'NoSecureRandom';
  }
}

/** The runtime's own Web Crypto, when it has one (browsers and Node do; Hermes does not). */
export function webCryptoRandom(): SecureRandom | undefined {
  const crypto = (globalThis as { readonly crypto?: { readonly getRandomValues?: unknown } }).crypto;
  const fill = crypto?.getRandomValues;
  return typeof fill === 'function' ? (bytes) => fill.call(crypto, bytes) as Uint8Array : undefined;
}

/**
 * The station's id minter: UUIDv7 from its clock and `random`.
 * `derivedCommandId` is contracts' `deriveCommandId`, the cloud's too.
 * It draws from `random` once before it mints, so a missing or broken source
 * throws NoSecureRandom here, at boot, never at a sale.
 */
export function stationIds(now: () => number, random: SecureRandom | undefined): IdMinter {
  if (random === undefined) throw new NoSecureRandom();
  const draw = (): Uint8Array => random(new Uint8Array(16));
  try {
    draw();
  } catch (error) {
    throw new NoSecureRandom(error);
  }
  const v7 = (): string => uuidV7(draw(), now());
  return {
    eventId: () => EventId.parse(v7()),
    commandId: () => CommandId.parse(v7()),
    derivedCommandId: deriveCommandId,
  };
}
