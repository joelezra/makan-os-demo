import { describe, expect, it } from 'vitest';
import { GroupId, Instant, Sequence, StationStream, type StreamBatch } from '@makan/contracts';
import { httpsCloudLink } from '../index.ts';

/**
 * The kiosk's HTTPS link (fnb-pos docs/spec/station-sync.md 1.1, 1.4): only
 * the cloud's own typed refusal stops a kiosk; a bare 401 or 403 from a proxy,
 * a 5xx, a body that is not a pull or no answer at all is a failed pull, and
 * selling goes on.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const login = 'a'.repeat(43);
const asked = { after: 0 as const, copy: '', reads: { kind: 1 } };
type Sent = { url: string; init: RequestInit };
const answering = (status: number, body?: unknown, sent: Sent[] = []) =>
  ((url: string, init: RequestInit) => {
    sent.push({ url, init });
    return Promise.resolve(new Response(body === undefined ? 'nope' : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  }) as unknown as typeof globalThis.fetch;
const link = (fetch: typeof globalThis.fetch, timeoutMs?: number) => httpsCloudLink({ origin: 'https://admin.example.test', groupId, login, fetch, ...(timeoutMs !== undefined && { timeoutMs }) });
const answer = { copy: 'c', events: [], through: 4, more: false, blocked: null, binding: { stationId: 'u1', outletId: '0192a1b2-0000-7000-8000-0000000de301' } };

describe('the https cloud link', () => {
  it('posts the pull to its group with the login alone in the Station header, and answers what came back', async () => {
    const sent: Sent[] = [];
    expect(await link(answering(200, answer, sent)).pull(asked)).toEqual({ outcome: 'answered', answer });
    expect(sent[0]?.url).toBe(`https://admin.example.test/api/g/${groupId}/station/sync`);
    expect(new Headers(sent[0]?.init.headers).get('station')).toBe(login);
    expect(new Headers(sent[0]?.init.headers).get('authorization')).toBeNull();
  });

  it("stops the kiosk only on the cloud's own typed refusal", async () => {
    expect(await link(answering(401, { station: 'unknown' })).pull(asked)).toEqual({ outcome: 'unknown' });
    expect(await link(answering(403, { station: 'replaced' })).pull(asked)).toEqual({ outcome: 'replaced' });
  });

  it('takes a bare 401 or 403, a 5xx and a body that is not a pull for a failed pull', async () => {
    for (const [status, body] of [[401, undefined], [403, { message: 'Forbidden' }], [503, undefined], [200, { hello: 1 }], [200, { ...answer, events: [{}], through: 'x' }], [200, { events: [], through: 4 }], [200, { ...answer, binding: { stationId: 'u1' } }]] as const) {
      expect((await link(answering(status, body)).pull(asked)).outcome).toBe('failed');
    }
  });

  it('fails a pull the cloud does not answer in time, or one the network drops', async () => {
    const never = ((_url: string, init: RequestInit) => new Promise((_done, fail) => init.signal?.addEventListener('abort', () => { fail(new Error('aborted')); }))) as unknown as typeof globalThis.fetch;
    expect(await link(never, 5).pull(asked)).toMatchObject({ outcome: 'failed', cause: 'no answer in 5 ms' });
    const dropped = (() => Promise.reject(new TypeError('Network request failed'))) as unknown as typeof globalThis.fetch;
    expect(await link(dropped).pull(asked)).toEqual({ outcome: 'failed', cause: 'Network request failed' });
  });

  it("keeps a photo from its feature's public media route under its media id, and answers none when it cannot", async () => {
    const mediaId = '0192a1b2-0000-7000-8000-000000001801.jpg';
    const asked: [string, string][] = [];
    const keeps = httpsCloudLink({ origin: 'https://admin.example.test', groupId, login, keep: (url, name) => (asked.push([url, name]), Promise.resolve({ uri: `file:///photos/${name}` })) });
    expect(await keeps.photo({ feature: 'shopfront', slot: 'item-image', mediaId })).toEqual({ uri: `file:///photos/${mediaId}` });
    expect(asked).toEqual([[`https://admin.example.test/api/g/${groupId}/shopfront/media/item-image/${mediaId}`, mediaId]]);
    expect(await keeps.photo({ feature: 'shopfront', slot: 'item-image', mediaId: '../../secret' })).toBeNull();
    expect(asked).toHaveLength(1);
    const fails = httpsCloudLink({ origin: 'https://admin.example.test', groupId, login, keep: () => Promise.reject(new Error('no network')) });
    expect(await fails.photo({ feature: 'shopfront', slot: 'item-image', mediaId })).toBeNull();
  });

  it("runs a cloud command as this kiosk: its route, the command id and the login alone; the command's answer comes back, anything else is a failed command", async () => {
    const sent: Sent[] = [];
    const run = { feature: 'shopfront', kind: 'look up guest', body: { pass: 'x' }, commandId: '0192a1b2-0000-7000-8000-00000000c0de' };
    const accepted = { v: 1, ok: true, result: { outcome: 'accepted', events: [{ kind: 'guest looked up' }] } };
    expect(await link(answering(200, accepted, sent)).command(run)).toEqual({ outcome: 'accepted', events: [{ kind: 'guest looked up' }] });
    const minted = { v: 1, ok: true, result: { outcome: 'accepted', events: [{ kind: 'code made' }], minted: ['7K2M9QXR4T'] } };
    expect(await link(answering(200, minted)).command(run)).toEqual({ outcome: 'accepted', events: [{ kind: 'code made' }], minted: ['7K2M9QXR4T'] });
    expect(sent[0]?.url).toBe(`https://admin.example.test/api/g/${groupId}/shopfront/look-up-guest`);
    const headers = new Headers(sent[0]?.init.headers);
    expect([headers.get('station'), headers.get('command-id'), headers.get('authorization')]).toEqual([login, run.commandId, null]);
    expect(await link(answering(422, { v: 1, ok: false, result: { outcome: 'refused', refusal: 'unknown member pass' } })).command(run)).toEqual({ outcome: 'refused', refusal: 'unknown member pass' });
    expect((await link(answering(401, { v: 1, ok: false, result: { outcome: 'unauthenticated', refusal: 'unknown station' } })).command(run)).outcome).toBe('failed');
    expect((await link(answering(502)).command(run)).outcome).toBe('failed');
    const never = ((_url: string, init: RequestInit) => new Promise((_done, fail) => init.signal?.addEventListener('abort', () => { fail(new Error('aborted')); }))) as unknown as typeof globalThis.fetch;
    expect(await httpsCloudLink({ origin: 'https://admin.example.test', groupId, login, fetch: never, commandTimeoutMs: 5 }).command(run)).toMatchObject({ outcome: 'failed', cause: 'no answer in 5 ms' });
  });

  it("reads a projection as this kiosk: its show route, the query in the body and the login alone; rows come back, anything else is a failed read", async () => {
    const sent: Sent[] = [];
    const read = { feature: 'notebook', projection: 'notes', query: { noteId: '0192a1b2-0000-7000-8000-00000000a001' } };
    expect(await link(answering(200, { v: 1, ok: true, result: { outcome: 'rows', rows: [{ memberId: 'm1' }] } }, sent)).show(read)).toEqual({ outcome: 'rows', rows: [{ memberId: 'm1' }] });
    expect(sent[0]?.url).toBe(`https://admin.example.test/api/g/${groupId}/notebook/show/notes`);
    expect(sent[0]?.init.method).toBe('POST');
    expect(JSON.parse(sent[0]?.init.body as string)).toEqual(read.query);
    expect(new Headers(sent[0]?.init.headers).get('station')).toBe(login);
    expect((await link(answering(403, { v: 1, ok: false, result: { outcome: 'not allowed', actorKind: 'device' } })).show(read)).outcome).toBe('failed');
    expect((await link(answering(502)).show(read)).outcome).toBe('failed');
    const never = ((_url: string, init: RequestInit) => new Promise((_done, fail) => init.signal?.addEventListener('abort', () => { fail(new Error('aborted')); }))) as unknown as typeof globalThis.fetch;
    expect(await httpsCloudLink({ origin: 'https://admin.example.test', groupId, login, fetch: never, commandTimeoutMs: 5 }).show(read)).toMatchObject({ outcome: 'failed', cause: 'no answer in 5 ms' });
  });

  const batch: StreamBatch = {
    stream: StationStream.parse('u1@2'),
    after: Sequence.parse(4),
    forgotten: 0 as const,
    events: [{ eventId: 'e5', sequence: 5, recordedTime: '2026-11-19T01:00:00.000Z', trading: { mode: 'test', epoch: 1 } }] as unknown as StreamBatch['events'],
    senderClock: Instant.parse('2026-11-19T09:00:00+08:00'),
    unsent: 0,
    oldestUnsentAt: null,
  };

  it('posts an upload to its group\'s ingest route with the login alone, the events without a recorded time, and reads the cursor back', async () => {
    const sent: Sent[] = [];
    expect(await link(answering(200, { cursor: 5, serverClock: '2026-11-19T01:00:01.000Z' }, sent)).upload(batch)).toEqual({ status: 'held', cursor: 5 });
    expect(sent[0]?.url).toBe(`https://admin.example.test/api/g/${groupId}/station/ingest`);
    expect(new Headers(sent[0]?.init.headers).get('station')).toBe(login);
    expect(JSON.parse(sent[0]?.init.body as string)).toEqual({ streamId: 'u1@2', after: 4, senderClock: '2026-11-19T09:00:00+08:00', unsent: 0, oldestUnsentAt: null, events: [{ eventId: 'e5', sequence: 5, trading: { mode: 'test', epoch: 1 } }] });
    expect(await link(answering(200, { cursor: 4, serverClock: '2026-11-19T01:00:01.000Z', gap: true })).upload(batch)).toEqual({ status: 'held', cursor: 4 });
  });

  it("reads each of the ingest route's typed answers, and only those", async () => {
    expect(await link(answering(422, { refused: 'sequence held by another event', at: 5, cursor: 4 })).upload(batch)).toEqual({ status: 'conflict', at: 5, cursor: 4 });
    expect(await link(answering(422, { refused: 'held back' })).upload(batch)).toEqual({ status: 'refused', cause: 'held back' });
    expect(await link(answering(400, { issues: [{ path: 'events', message: 'too many' }] })).upload(batch)).toEqual({ status: 'refused', cause: 'events: too many' });
    expect(await link(answering(401, { station: 'unknown' })).upload(batch)).toEqual({ status: 'unknown' });
    expect(await link(answering(401, { station: 'login expired' })).upload(batch)).toEqual({ status: 'expired' });
    expect(await link(answering(403, { station: 'replaced' })).upload(batch)).toEqual({ status: 'replaced' });
    expect(await link(answering(403, { station: 'not its stream' })).upload(batch)).toEqual({ status: 'not its stream' });
    for (const [status, body] of [[401, undefined], [403, { message: 'Forbidden' }], [503, undefined], [200, { hello: 1 }], [422, { at: 5 }]] as const) {
      expect((await link(answering(status, body)).upload(batch)).status).toBe('unreachable');
    }
    const dropped = (() => Promise.reject(new TypeError('Network request failed'))) as unknown as typeof globalThis.fetch;
    expect(await link(dropped).upload(batch)).toEqual({ status: 'unreachable', cause: 'Network request failed' });
  });

  it('talks to its cloud over https only', () => {
    expect(() => httpsCloudLink({ origin: 'http://admin.example.test', groupId, login })).toThrow(/https only/);
  });
});
