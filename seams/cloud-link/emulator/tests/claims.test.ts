import { describe, expect, it } from 'vitest';
import { pairingSecretOf, stationLoginHash, type ClaimRequest } from '@makan/contracts';
import { cloudLinkEmulator } from '../index.ts';

const request: ClaimRequest = { secret: pairingSecretOf(new Uint8Array(32).fill(3)), loginHash: stationLoginHash('l'.repeat(43)) };

describe('the cloud link emulator\'s claims', () => {
  it('waits, as before any scan, until a test says how the cloud answers', async () => {
    const link = cloudLinkEmulator();
    expect(await link.claim(request)).toEqual({ claim: 'waiting' });
    link.answerClaims((asked) => (asked.secret === request.secret ? { claim: 'pairing QR not valid' } : { claim: 'waiting' }));
    expect(await link.claim(request)).toEqual({ claim: 'pairing QR not valid' });
  });

  it('fails offline, and answers as the cloud would for a login it does not know: a claim carries none', async () => {
    const link = cloudLinkEmulator();
    link.answerClaims(() => ({ claim: 'pairing QR not valid' }));
    link.arm('offline');
    expect((await link.claim(request)).claim).toBe('failed');
    link.arm('unknown');
    expect(await link.claim(request)).toEqual({ claim: 'pairing QR not valid' });
  });

  it('reset forgets how the cloud answers', async () => {
    const link = cloudLinkEmulator();
    link.answerClaims(() => ({ claim: 'pairing QR not valid' }));
    link.reset();
    expect(await link.claim(request)).toEqual({ claim: 'waiting' });
  });
});
