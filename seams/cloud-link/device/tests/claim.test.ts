import { describe, expect, it } from 'vitest';
import { GroupId, pairingSecretOf, stationLoginHash, type ClaimRequest } from '@makan/contracts';
import { httpsClaim, httpsCloudLink } from '../index.ts';

const request: ClaimRequest = { secret: pairingSecretOf(new Uint8Array(32).fill(7)), loginHash: stationLoginHash('l'.repeat(43)), holdsPrevious: 0 };
const binding = { groupId: '0192a1b2-0000-7000-8000-00000000e001', outletId: '0192a1b2-0000-7000-8000-0000000de301', outletName: 'KM TRX', stationId: 'k1', stationName: 'Kiosk 1', stationCode: 'A', kind: 'unattended', series: 1, trading: { mode: 'live' }, market: 'MY', reportingHour: 4 };
type Sent = { url: string; init: RequestInit };
const answering = (status: number, body?: unknown, sent: Sent[] = [], headers: Record<string, string> = {}) =>
  ((url: string, init: RequestInit) => {
    sent.push({ url, init });
    return Promise.resolve(new Response(body === undefined ? 'nope' : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } }));
  }) as unknown as typeof globalThis.fetch;
const claim = (fetch: typeof globalThis.fetch, timeoutMs?: number) => httpsClaim({ origin: 'https://admin.example.test', fetch, ...(timeoutMs !== undefined && { timeoutMs }) });

describe('a claim over https', () => {
  it('posts the secret and the login hash to the claim route with no Station header, naming no group', async () => {
    const sent: Sent[] = [];
    expect(await claim(answering(200, { claim: 'waiting' }, sent))(request)).toEqual({ claim: 'waiting' });
    expect(sent[0]?.url).toBe('https://admin.example.test/api/station/claim');
    expect(sent[0]?.init.method).toBe('POST');
    const headers = new Headers(sent[0]?.init.headers);
    expect(headers.get('station')).toBeNull();
    expect(headers.get('authorization')).toBeNull();
    expect(JSON.parse(typeof sent[0]?.init.body === 'string' ? sent[0].init.body : '')).toEqual(request);
  });

  it('answers the binding a scan gave, and pairing QR not valid, as the route says', async () => {
    expect(await claim(answering(200, { claim: 'bound', binding }))(request)).toEqual({ claim: 'bound', binding });
    expect(await claim(answering(200, { claim: 'pairing QR not valid' }))(request)).toEqual({ claim: 'pairing QR not valid' });
  });

  it('reads the rate limit\'s 429 as too many tries, with its Retry-After', async () => {
    expect(await claim(answering(429, { outcome: 'rate limited' }, [], { 'retry-after': '42' }))(request)).toEqual({ claim: 'too many tries', retryAfterSeconds: 42 });
    expect((await claim(answering(429, { outcome: 'rate limited' }))(request)).claim).toBe('failed');
  });

  it('is failed for any answer that is not the route\'s: a body it cannot read, a 5xx, a binding cut short, or none in time', async () => {
    for (const fetch of [answering(200), answering(502, { claim: 'waiting' }), answering(200, { claim: 'bound', binding: { ...binding, groupId: undefined } }), answering(200, { claim: 'refused' })])
      expect((await claim(fetch)(request)).claim).toBe('failed');
    const hanging = ((url: string, init: RequestInit) => new Promise((_, reject) => init.signal?.addEventListener('abort', () => { reject(new Error('aborted')); }))) as unknown as typeof globalThis.fetch;
    expect(await claim(hanging, 5)(request)).toEqual({ claim: 'failed', cause: 'no answer in 5 ms' });
  });

  it('talks to an https origin only, as the link does', () => {
    expect(() => httpsClaim({ origin: 'http://admin.example.test' })).toThrow('https only');
  });

  it('a bound link claims the same way, without its login', async () => {
    const sent: Sent[] = [];
    const link = httpsCloudLink({ origin: 'https://admin.example.test', groupId: GroupId.parse(binding.groupId), login: 'a'.repeat(43), fetch: answering(200, { claim: 'waiting' }, sent) });
    expect(await link.claim(request)).toEqual({ claim: 'waiting' });
    expect(new Headers(sent[0]?.init.headers).get('station')).toBeNull();
  });
});
