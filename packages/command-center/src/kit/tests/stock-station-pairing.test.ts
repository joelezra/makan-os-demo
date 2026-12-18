import { pairingCodeText, stationLoginHash } from '@makan/contracts';
import { describe, expect, it } from 'vitest';
import { loginHashOf, newPairingSecret, pairingCodeOf } from '../stock-station/pairing.ts';

describe('the stock station app pairs as the cloud reads it', () => {
  it('shows the pairing QR text the contract makes of its secret', async () => {
    for (let i = 0; i < 20; i += 1) {
      const secret = newPairingSecret();
      expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(await pairingCodeOf(secret)).toBe(pairingCodeText(secret));
    }
  });

  it('claims with the login hash the cloud keys its station logins by', async () => {
    const login = newPairingSecret();
    expect(await loginHashOf(login)).toBe(stationLoginHash(login));
  });

  it('refuses a text that is no pairing secret', async () => {
    await expect(pairingCodeOf('short')).rejects.toThrow('not a pairing secret');
  });
});
