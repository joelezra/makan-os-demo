import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';
import { ClaimAnswer, ClaimRequest, claimHashOf, pairingCodeText, pairingSecretOf, readPairingCode, stationLoginHash } from '../index.ts';

const random = Uint8Array.from({ length: 32 }, (_, at) => (at * 37 + 11) % 256);
const secret = pairingSecretOf(random);

describe('the pairing QR', () => {
  it('is MKP1: and base64url(sha256(secret)), 48 characters with no group, station or address', () => {
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const text = pairingCodeText(secret);
    expect(text).toMatch(/^MKP1:[A-Za-z0-9_-]{43}$/);
    expect(text).not.toContain(secret);
  });

  it('reads back as the claim hash the cloud finds the bind by: sha256 of the secret\'s bytes, as hex', () => {
    const hash = bytesToHex(sha256(random));
    expect(readPairingCode(pairingCodeText(secret))).toBe(hash);
    expect(claimHashOf(secret)).toBe(hash);
  });

  it('matches base64url and sha256 as Node computes them, on bytes that use - and _ and end in a 2-byte tail', () => {
    const known = [
      { random, secret: 'CzBVep_E6Q4zWH2ix-wRNluApcrvFDleg6jN8hc8YYY', code: 'MKP1:g7eo7YWQU8gdgYhw-rH4sa5E0GqYqWZdNpqP19KDje0', hash: '83b7a8ed859053c81d818870fab1f8b1ae44d06a98a9665d369a8fd7d2838ded' },
      { random: new Uint8Array(32).fill(0xff), secret: '__________________________________________8', code: 'MKP1:r5YTdg9yY1-9tEpaCmPDnxKvMPlQpu5clxvhiOicQFE', hash: 'af9613760f72635fbdb44a5a0a63c39f12af30f950a6ee5c971be188e89c4051' },
      { random: Uint8Array.from({ length: 32 }, (_, at) => at), secret: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8', code: 'MKP1:Yw3NKWbEM2aRElRIu7JbT_QSpJxzLbLIq8G4WBvXEN0', hash: '630dcd2966c4336691125448bbb25b4ff412a49c732db2c8abc1b8581bd710dd' },
    ];
    for (const { random: bytes, secret: text, code, hash } of known) {
      expect(pairingSecretOf(bytes)).toBe(text);
      expect(pairingCodeText(text)).toBe(code);
      expect(readPairingCode(code)).toBe(hash);
      expect(claimHashOf(text)).toBe(hash);
    }
  });

  it('a new secret makes a new QR', () => {
    expect(pairingCodeText(pairingSecretOf(random.map((byte) => byte ^ 1)))).not.toBe(pairingCodeText(secret));
  });

  it('is no pairing QR without its prefix, cut short, with a character too many or of another code', () => {
    const text = pairingCodeText(secret);
    for (const other of [text.slice(5), text.slice(0, -1), `${text}A`, `MKP2:${text.slice(5)}`, 'KMV-0000001234', 'MKP1:'])
      expect(readPairingCode(other)).toBeNull();
  });

  it('a secret is 32 random bytes, and only that', () => {
    expect(() => pairingSecretOf(new Uint8Array(31))).toThrow('32 random bytes');
    expect(claimHashOf(secret.slice(1))).toBeNull();
    expect(() => pairingCodeText('short')).toThrow('not a pairing secret');
  });
});

describe('a claim on the wire', () => {
  const binding = { groupId: '0192a1b2-0000-7000-8000-00000000e001', outletId: '0192a1b2-0000-7000-8000-0000000de301', outletName: 'KM TRX', stationId: 'k1', stationName: 'Kiosk 1', stationCode: 'A', kind: 'unattended', series: 2, trading: { mode: 'live' }, market: 'MY', reportingHour: 4 };

  it('asks with the secret and the hash of the login the device made, naming no group or station', () => {
    expect(ClaimRequest.parse({ secret, loginHash: stationLoginHash('l'.repeat(43)), holdsPrevious: 0, holdsSeries: 1 })).toEqual({ secret, loginHash: stationLoginHash('l'.repeat(43)), holdsPrevious: 0, holdsSeries: 1 });
    expect(ClaimRequest.safeParse({ secret, loginHash: 'not-a-hash' }).success).toBe(false);
    expect(ClaimRequest.safeParse({ secret: pairingCodeText(secret), loginHash: stationLoginHash('l') }).success).toBe(false);
  });

  it('answers waiting, the binding, pairing QR not valid or too many tries, and nothing else', () => {
    expect(ClaimAnswer.parse({ claim: 'waiting' })).toEqual({ claim: 'waiting' });
    expect(ClaimAnswer.parse({ claim: 'bound', binding })).toEqual({ claim: 'bound', binding });
    expect(ClaimAnswer.parse({ claim: 'bound', binding: { ...binding, stationCode: null, kind: 'kds', trading: { mode: 'test', epoch: 2 } } }).claim).toBe('bound');
    expect(ClaimAnswer.parse({ claim: 'pairing QR not valid' })).toEqual({ claim: 'pairing QR not valid' });
    expect(ClaimAnswer.parse({ claim: 'too many tries', retryAfterSeconds: 60 })).toEqual({ claim: 'too many tries', retryAfterSeconds: 60 });
    const stockPhone = { groupId: binding.groupId, stationId: 'w1', stationName: 'Warehouse phone', stationCode: null, kind: 'stock', series: 1, market: 'MY', stockLocationId: '0192a1b2-0000-7000-8000-0000000c0001', stockLocationName: 'Shah Alam warehouse' };
    expect(ClaimAnswer.parse({ claim: 'bound', binding: stockPhone })).toEqual({ claim: 'bound', binding: stockPhone });
    for (const answer of [{ claim: 'refused' }, { claim: 'bound', binding: { ...binding, kind: 'cashier' } }, { claim: 'bound', binding: { ...binding, kind: 'stock' } }, { claim: 'bound', binding: { ...stockPhone, kind: 'unattended' } }, { claim: 'bound', binding: { ...binding, market: 'TH' } }, { claim: 'bound', binding: { ...binding, trading: { mode: 'test', epoch: 0 } } }, { claim: 'too many tries' }])
      expect(ClaimAnswer.safeParse(answer).success).toBe(false);
  });
});
