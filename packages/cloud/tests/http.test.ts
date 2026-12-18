import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { GroupId, sen } from '@makan/contracts';
import { buildCloud, type Cloud } from '../src/main.ts';
import { GROUP_CURSOR_START } from '../src/store/store.ts';
import { pgliteSql } from '../src/store/pg-store.ts';
import { registry } from './fixture-feature.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

/**
 * Tests here boot a fresh PGlite (WebAssembly Postgres plus migrations: 0.6 s
 * alone, several times that on a busy machine), so tests and hooks in this
 * file get 15 s, not 5 s and 10 s; a hang still goes red (vitest.config.ts).
 */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * The HTTP surface as the public page, the command center and `pos --cloud`
 * see it: routes derived from the registry, the actor from the request, the
 * CLI's JSON envelope as every body. Driven through Hono's `app.request`,
 * which runs the same handler a socket would, on the fixture guestbook
 * (fixture-feature.ts) so the routes are what any feature gets.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const otherGroup = GroupId.parse('0192a1b2-0000-7000-8000-000000000002');
const staffId = FIXTURE_OWNER;
const TOKEN = 'dev-token-0123456789abcdef';
const PHONE = '+60123456789';

let cloud: Cloud;

beforeEach(async () => {
  cloud = await buildCloud({
    registry,
    identityKeySecret: new TextEncoder().encode('http-test-secret'),
    staffDevToken: { token: TOKEN, staffId, groupId },
    passwordCost: { N: 2 ** 10, r: 8, p: 1 },
  });
});
afterEach(async () => {
  await cloud.close();
});

interface Envelope {
  readonly v: 1;
  readonly ok: boolean;
  readonly target: { readonly kind: string };
  readonly feature: string;
  readonly op: string;
  readonly result: {
    readonly outcome: string;
    readonly events?: readonly { readonly kind: string; readonly payload: Record<string, unknown> }[];
    readonly rows?: readonly Record<string, unknown>[];
    readonly refusal?: string;
    readonly issues?: readonly { path: string }[];
  };
  readonly warnings: readonly string[];
}

const post = async (path: string, body: unknown, headers: Record<string, string> = {}) => {
  const response = await cloud.app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
  return { status: response.status, body: (await response.json()) as Envelope };
};
const get = async (path: string, headers: Record<string, string> = {}) => {
  const response = await cloud.app.request(path, { headers });
  return { status: response.status, body: (await response.json()) as Envelope };
};
const staff = { authorization: `Bearer ${TOKEN}` };
const command = (name: string, body: unknown, headers: Record<string, string> = {}) => post(`/api/g/${groupId}/guestbook/${name}`, body, headers);
const payload = (answer: { body: Envelope }, field: string) => answer.body.result.events?.[0]?.payload[field];

async function guest(phone = PHONE, tag = 'poster-a', name?: string): Promise<string> {
  const visitId = payload(await command('request-visit', { phone, tag }), 'visitId');
  return String(payload(await command('admit-guest', { visitId, ...(name !== undefined && { name }) }), 'guestId'));
}

describe('command routes', () => {
  it('a customer issues the public commands; the envelope names the feature and op; a refusal is 409; the phone never comes back', async () => {
    const requested = await command('request-visit', { phone: PHONE, tag: 'poster-a' });
    expect(requested.status).toBe(200);
    expect(requested.body).toMatchObject({ v: 1, ok: true, target: { kind: 'cloud' }, feature: 'guestbook', op: 'request-visit', warnings: [] });
    expect(requested.body.result.events?.map((e) => e.kind)).toEqual(['visit requested']);

    const admitted = await command('admit-guest', { visitId: payload(requested, 'visitId'), name: 'Aina' });
    expect(admitted.body.result.events?.map((e) => e.kind)).toEqual(['guest admitted']);

    const refused = await command('admit-guest', { visitId: '0192a1b2-0000-7000-8000-00000000c009' });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ ok: false, result: { outcome: 'refused', refusal: 'unknown visit' } });
    expect(JSON.stringify([requested, admitted, refused])).not.toContain('123456789');
  });

  it('a retried request with the same command-id header gets the same answer and nothing new is appended', async () => {
    const headers = { 'command-id': '0192a1b2-0000-7000-8000-00000000c001' };
    const first = await command('request-visit', { phone: PHONE, tag: 'poster-a' }, headers);
    const second = await command('request-visit', { phone: PHONE, tag: 'poster-a' }, headers);
    expect(second.body).toEqual(first.body);
    expect(await cloud.store.readStream(groupId, 0, 10)).toHaveLength(1);
  });

  it('answers invalid 400, unknown 404, a group nobody opened 404, not allowed 403, an unknown session 401 and a session of another group 401', async () => {
    expect(await command('request-visit', { phone: '12', tag: 'poster-a' })).toMatchObject({ status: 400, body: { ok: false, result: { outcome: 'invalid', issues: [{ path: 'phone' }] } } });
    const malformed = await cloud.app.request(`/api/g/${groupId}/guestbook/request-visit`, { method: 'POST', body: '{not json', headers: { 'content-type': 'application/json' } });
    expect(malformed.status).toBe(400);
    expect(await command('promote-guest', {})).toMatchObject({ status: 404, body: { result: { outcome: 'unknown command' } } });
    expect(await post(`/api/g/${groupId}/till/request-visit`, {})).toMatchObject({ status: 404 });
    expect(await post('/api/g/not-a-group/guestbook/request-visit', {})).toMatchObject({ status: 400, body: { result: { outcome: 'invalid', issues: [{ path: 'groupId' }] } } });
    expect(await command('strike-guest', { guestId: '0192a1b2-0000-7000-8000-00000000d001' })).toMatchObject({
      status: 403,
      body: { result: { outcome: 'not allowed', actorKind: 'customer' } },
    });
    expect(await command('request-visit', { phone: PHONE, tag: 'poster-a' }, { authorization: 'Bearer nope' })).toMatchObject({
      status: 401,
      body: { ok: false, result: { outcome: 'unauthenticated', refusal: 'unknown session' } },
    });
    expect(await post(`/api/g/${otherGroup}/guestbook/request-visit`, { phone: PHONE, tag: 'poster-a' })).toMatchObject({ status: 404, body: { ok: false, result: { outcome: 'unknown group' } } });
    expect(await cloud.store.readStream(otherGroup, 0, 10)).toEqual([]);
    expect(await post(`/api/g/${otherGroup}/guestbook/request-visit`, { phone: PHONE, tag: 'poster-a' }, staff)).toMatchObject({
      status: 401,
      body: { result: { outcome: 'unauthenticated', refusal: 'wrong group' } },
    });
  });

  it('every answer, the turned-away ones included, lands in the outcome log, which a manager reads and a customer may not', async () => {
    await command('request-visit', { phone: PHONE, tag: 'poster-a' });
    await command('request-visit', { phone: '12', tag: 'poster-a' });
    await cloud.app.request(`/api/g/${groupId}/guestbook/request-visit`, { method: 'POST', body: '{not json', headers: { 'content-type': 'application/json' } });
    await command('promote-guest', {});
    await command('strike-guest', { guestId: '0192a1b2-0000-7000-8000-00000000d001' });
    await command('admit-guest', { visitId: '0192a1b2-0000-7000-8000-00000000d002' }, { authorization: 'Bearer nope' });
    const log = await get(`/api/g/${groupId}/outcomes`, staff);
    expect(log.status).toBe(200);
    const rows = (log.body as unknown as { result: { rows: readonly { kind: string; outcome: string; refusal: string | null; refs: object }[] } }).result.rows;
    expect(rows.map((row) => [row.kind, row.outcome, row.refusal])).toEqual([
      ['admit guest', 'unauthenticated', 'unknown session'],
      ['strike guest', 'not allowed', null],
      ['unknown', 'unknown command', null],
      ['request visit', 'invalid', null],
      ['request visit', 'invalid', null],
      ['request visit', 'accepted', null],
    ]);
    expect(rows[0]?.refs).toEqual({});
    expect(await get(`/api/g/${groupId}/outcomes?outcome=invalid&limit=1`, staff)).toMatchObject({ status: 200, body: { result: { rows: [{ outcome: 'invalid' }] } } });
    expect(await get(`/api/g/${groupId}/outcomes`)).toMatchObject({ status: 403, body: { result: { outcome: 'not allowed', actorKind: 'customer' } } });
  });

  it("a command id another actor used answers invalid and none of their events: a customer cannot read staff's answer, nor staff's command be swallowed as a replay", async () => {
    const id = { 'command-id': '0192a1b2-0000-7000-8000-00000000c002' };
    const staffVisit = await command('request-visit', { phone: PHONE, tag: 'poster-a' }, { ...staff, ...id });
    expect(staffVisit.body.result.outcome).toBe('accepted');
    const replayed = await command('request-visit', { phone: '+60123450000', tag: 'poster-b' }, id);
    expect(replayed).toMatchObject({ status: 400, body: { result: { outcome: 'invalid', issues: [{ path: 'commandId' }] } } });
    expect(replayed.body.result.events).toBeUndefined();

    const guestId = await guest('+60123450001');
    const taken = { 'command-id': '0192a1b2-0000-7000-8000-00000000c003' };
    await command('request-visit', { phone: '+60123450002', tag: 'poster-a' }, taken);
    expect(await command('strike-guest', { guestId }, { ...staff, ...taken })).toMatchObject({ status: 400, body: { result: { outcome: 'invalid', issues: [{ path: 'commandId' }] } } });
    expect((await cloud.store.readStream(groupId, 0, 20)).map((event) => event.kind)).toEqual(['visit requested', 'visit requested', 'guest admitted', 'visit requested']);
  });

  it("one customer cannot replay another's command by the id its answer published: invalid with none of their events; the sender's own retry still replays", async () => {
    const id = { 'command-id': '0192a1b2-0000-7000-8000-00000000c004' };
    const first = await command('request-visit', { phone: PHONE, tag: 'poster-a' }, id);
    const published = { 'command-id': String(payload(first, 'visitId')) };
    expect(published['command-id']).toBe(id['command-id']);
    const stranger = await command('request-visit', { phone: '+60123450004', tag: 'poster-a' }, published);
    expect(stranger).toMatchObject({ status: 400, body: { result: { outcome: 'invalid', issues: [{ path: 'commandId' }] } } });
    expect(stranger.body.result.events).toBeUndefined();
    expect(await command('admit-guest', { visitId: String(payload(first, 'visitId')) }, published)).toMatchObject({ status: 400, body: { result: { outcome: 'invalid' } } });
    expect((await command('request-visit', { phone: PHONE, tag: 'poster-a' }, id)).body).toEqual(first.body);
    expect(await cloud.store.readStream(groupId, 0, 10)).toHaveLength(1);
  });

  it('a staff session issues staff commands', async () => {
    const guestId = await guest();
    expect(await command('strike-guest', { guestId }, staff)).toMatchObject({ status: 200, body: { result: { outcome: 'accepted', events: [{ kind: 'guest struck' }] } } });
  });
});

describe('query routes', () => {
  it('staff reads projections with query fields from the query string; a customer may not', async () => {
    await guest('+60123450001', 'poster-a');
    await guest('+60123450002', 'poster-b');
    expect(await get(`/api/g/${groupId}/guestbook/show/guests`)).toMatchObject({ status: 403, body: { result: { outcome: 'not allowed' } } });
    const all = await get(`/api/g/${groupId}/guestbook/show/guests`, staff);
    expect(all).toMatchObject({ status: 200, body: { ok: true, op: 'show guests', result: { outcome: 'rows' } } });
    expect(all.body.result.rows).toHaveLength(2);
    const narrowed = await get(`/api/g/${groupId}/guestbook/show/guests?tag=poster-b&limit=5`, staff);
    expect(narrowed.body.result.rows?.map((r) => r['tag'])).toEqual(['poster-b']);
    expect(await get(`/api/g/${groupId}/guestbook/show/guests?limit=0`, staff)).toMatchObject({ status: 400, body: { result: { outcome: 'invalid' } } });
    expect(await get(`/api/g/${groupId}/guestbook/show/tables`, staff)).toMatchObject({ status: 404, body: { result: { outcome: 'unknown projection' } } });
  });

  it("the identity join: a staff reader gets each row of the feature's identity record with the masked phone and the name; the full phone never leaves", async () => {
    await guest(PHONE, 'poster-a', 'Aina');
    const guests = await get(`/api/g/${groupId}/guestbook/show/guests`, staff);
    expect(guests.body.result.rows).toMatchObject([{ tag: 'poster-a', identity: { phone: '+6012****789', name: 'Aina' } }]);
    const visits = await get(`/api/g/${groupId}/guestbook/show/visits`, staff);
    expect(visits.body.result.rows?.[0]).not.toHaveProperty('identity');
    expect(JSON.stringify([guests, visits])).not.toContain('3456789');
  });

  it("a projection's own identity joins only by key: a bulk staff read reads no record and its rows carry none; a read naming the row field gets the masked phone", async () => {
    const visitId = String(payload(await command('request-visit', { phone: PHONE, tag: 'poster-a' }), 'visitId'));
    await command('request-visit', { phone: '+60123450002', tag: 'poster-b' });
    const reads = vi.spyOn(cloud.store.records, 'get');
    const bulk = await get(`/api/g/${groupId}/guestbook/show/visits`, staff);
    expect(bulk.body.result.rows).toHaveLength(2);
    for (const row of bulk.body.result.rows ?? []) expect(row).not.toHaveProperty('identity');
    expect(reads).not.toHaveBeenCalled();
    const one = await get(`/api/g/${groupId}/guestbook/show/visits?visitId=${visitId}`, staff);
    expect(one.body.result.rows).toEqual([{ visitId, tag: 'poster-a', requests: 1, identity: { phone: '+6012****789', name: null } }]);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(JSON.stringify([bulk, one])).not.toContain('3456789');
  });

  it('a read sent as a POST takes its query from the JSON body, so no field rides in the URL, and is answered private, no-store', async () => {
    const visitId = String(payload(await command('request-visit', { phone: PHONE, tag: 'poster-a' }), 'visitId'));
    await guest('+60123450002', 'poster-b');
    const read = (projection: string, body: string) => cloud.app.request(`/api/g/${groupId}/guestbook/show/${projection}`, { method: 'POST', body, headers: { 'content-type': 'application/json', ...staff } });
    const narrowed = await read('guests', JSON.stringify({ tag: 'poster-b', limit: '5' }));
    expect(narrowed.status).toBe(200);
    expect(narrowed.headers.get('cache-control')).toBe('private, no-store');
    expect(((await narrowed.json()) as Envelope).result.rows?.map((r) => r['tag'])).toEqual(['poster-b']);
    expect(((await (await read('visits', JSON.stringify({ visitId }))).json()) as Envelope).result.rows).toEqual([{ visitId, tag: 'poster-a', requests: 1, identity: { phone: '+6012****789', name: null } }]);
    expect(((await (await read('guests', JSON.stringify({ limit: 0 }))).json()) as Envelope).result.outcome).toBe('invalid');
    expect(((await (await read('guests', 'tag=poster-b')).json()) as Envelope).result.outcome).toBe('invalid');
    expect(((await (await read('guests', '')).json()) as Envelope).result.rows, 'an empty body is no field: every row').toEqual((await get(`/api/g/${groupId}/guestbook/show/guests`, staff)).body.result.rows);
    const form = await cloud.app.request(`/api/g/${groupId}/guestbook/show/guests`, { method: 'POST', body: JSON.stringify({ tag: 'poster-b' }), headers: { 'content-type': 'text/plain', ...staff } });
    expect(((await form.json()) as Envelope).result.outcome, 'a body not sent as application/json').toBe('invalid');
    expect(((await (await read('guests', '[]')).json()) as Envelope).result.outcome, 'a JSON array is no query').toBe('invalid');
    expect(((await (await read('guests', 'null')).json()) as Envelope).result.outcome, 'a JSON null is no query').toBe('invalid');
  });

  it('a read sent as a GET is answered private, no-store too', async () => {
    await guest();
    const response = await cloud.app.request(`/api/g/${groupId}/guestbook/show/guests`, { headers: staff });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('the outcome log and the rejection counts are answered private, no-store', async () => {
    for (const path of ['outcomes', 'rejections']) {
      const response = await cloud.app.request(`/api/g/${groupId}/${path}`, { headers: staff });
      expect(response.headers.get('cache-control'), path).toBe('private, no-store');
    }
  });

  it('a row whose record has no name gets the masked phone and a null name', async () => {
    await guest();
    expect((await get(`/api/g/${groupId}/guestbook/show/guests`, staff)).body.result.rows).toMatchObject([{ identity: { phone: '+6012****789', name: null } }]);
  });
});

describe('emulator and health routes', () => {
  it("health answers; the emulator routes arm a scenario of every registry seam's emulator and show what it observed", async () => {
    expect(await (await cloud.app.request('/api/health')).json()).toEqual({ ok: true, database: 'up', revision: 'current', status: 'ok' });
    // The features registry, for its seams; the routes are keyed by seam, never by feature.
    await cloud.close();
    cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('http-test-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    expect((await cloud.app.request('/__emulator/one-time-code/+60100000000')).status).toBe(404);
    const armed = await cloud.app.request('/__emulator/one-time-code/arm', { method: 'POST', body: JSON.stringify({ scenario: 'gateway-down' }) });
    expect(armed.status).toBe(200);
    const unscripted = await cloud.app.request('/__emulator/one-time-code/arm', { method: 'POST', body: JSON.stringify({ scenario: 'power-cut' }) });
    expect(unscripted.status).toBe(400);
    expect((await cloud.app.request('/__emulator/printer/arm', { method: 'POST', body: '{}' })).status).toBe(404);
  });

  it('the emulated hosted checkout shows the four taps while the payer has not finished, takes one, and sends the payer back', async () => {
    await cloud.close();
    cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('http-test-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    const payments = cloud.emulators?.['online payment'];
    if (payments === undefined) throw new Error('the cloud runs no online payment emulator');
    expect((await cloud.app.request('/__emulator/online-payment/arm', { method: 'POST', body: JSON.stringify({ scenario: 'late-answer' }) })).status).toBe(200);
    const opened = await payments.open({ paymentId: 'pay-1', amount: sen(2345), idempotencyKey: 'started-1' });
    if (opened.status !== 'opened') throw new Error(`the emulator answered ${opened.status}`);
    const page = `/__emulator/online-payment/checkout/${opened.railRef}`;

    const shown = await cloud.app.request(page, { headers: { referer: 'http://localhost/order/abc?step=pay' } });
    expect(shown.status).toBe(200);
    const html = await shown.text();
    expect(html).toContain('RM23.45');
    for (const label of ['Pay by card', 'Pay by e-wallet', 'Decline', 'Cancel']) expect(html).toContain(label);
    expect(html).toContain('value="/order/abc?step=pay"');
    expect(await (await cloud.app.request(page, { headers: { referer: 'https://elsewhere.example/steal' } })).text()).toContain('value="/"');
    expect(await (await cloud.app.request(`${page}?back=${encodeURIComponent('/order/abc?outlet=o1')}`)).text()).toContain('value="/order/abc?outlet=o1"');
    for (const back of ['//elsewhere.example', '/\\elsewhere.example', 'https://elsewhere.example', '/\t/elsewhere.example', '/\n/elsewhere.example', '/order\\..\\elsewhere']) expect(await (await cloud.app.request(`${page}?back=${encodeURIComponent(back)}`)).text()).toContain('value="/"');

    const form = (fields: Record<string, string>) => ({ method: 'POST', body: new URLSearchParams(fields), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect((await cloud.app.request(page, form({ choice: 'refund everything', back: '/order/abc' }))).status).toBe(400);
    const tapped = await cloud.app.request(page, form({ choice: 'card', back: '/order/abc' }));
    expect(tapped.status).toBe(303);
    expect(tapped.headers.get('location')).toBe('/order/abc');
    expect(payments.state().payments.find((payment) => payment.railRef === opened.railRef)?.stage.is).toBe('held');
    expect(await (await cloud.app.request(page)).text()).toContain('already finished this checkout: held');
    expect((await cloud.app.request(page, form({ choice: 'card', back: '/order/abc' }))).status).toBe(409);

    for (const [n, back] of ['//elsewhere.example', '/\\elsewhere.example', 'https://elsewhere.example', '/\t/elsewhere.example', '/\r\n/elsewhere.example'].entries()) {
      const another = await payments.open({ paymentId: `pay-back-${String(n)}`, amount: sen(100), idempotencyKey: `started-back-${String(n)}` });
      if (another.status !== 'opened') throw new Error(`the emulator answered ${another.status}`);
      const sent = await cloud.app.request(`/__emulator/online-payment/checkout/${another.railRef}`, form({ choice: 'cancelled', back }));
      expect(sent.headers.get('location')).toBe('/');
    }

    expect((await cloud.app.request('/__emulator/online-payment/checkout/emu-order-999')).status).toBe(404);
    expect((await cloud.app.request('/__emulator/online-payment/checkout/not-a-ref')).status).toBe(404);
  });

  it('health answers degraded on a revision a newer one migrated after (a traffic shift back), and says so on stderr once', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'makan-health-'));
    const secret = new TextEncoder().encode('http-test-secret');
    const write = vi.spyOn(process.stderr, 'write');
    const lines = () => write.mock.calls.map(([line]) => String(line));
    try {
      await cloud.close();
      for (const revision of ['r1', 'r2']) await (await buildCloud({ registry, identityKeySecret: secret, dataDir, revision, passwordCost: { N: 2 ** 10, r: 8, p: 1 } })).close();
      cloud = await buildCloud({ registry, identityKeySecret: secret, dataDir, revision: 'r1', passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
      const health = async () => {
        const response = await cloud.app.request('/api/health');
        return { status: response.status, body: await response.json() };
      };
      expect(await health()).toEqual({ status: 200, body: { ok: true, database: 'up', revision: 'older', status: 'degraded' } });
      expect(await health()).toMatchObject({ status: 200 });
      expect(lines().filter((line) => line.startsWith('older revision serving'))).toEqual(['older revision serving: r1, newest r2\n']);
      await cloud.close();
      cloud = await buildCloud({ registry, identityKeySecret: secret, dataDir, revision: 'r3', passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
      expect(await health()).toEqual({ status: 200, body: { ok: true, database: 'up', revision: 'current', status: 'ok' } });
    } finally {
      write.mockRestore();
      await cloud.close();
      cloud = await buildCloud({ registry, identityKeySecret: secret, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
      rmSync(dataDir, { recursive: true, force: true });
    }
  }, 60_000); // five disk-backed clouds boot and migrate in turn: under the full parallel run that alone passes 15 s

  it('a command an older revision runs, loading a projection a newer revision rebuilt, is answered 503 with no envelope and nothing written; one loading none is answered', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'makan-superseded-'));
    const secret = new TextEncoder().encode('http-test-secret');
    try {
      await cloud.close();
      cloud = await buildCloud({ registry, identityKeySecret: secret, dataDir, revision: 'r1', staffDevToken: { token: TOKEN, staffId, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
      const guestId = await guest();
      await cloud.close();
      // A newer revision registered and swapped in its rebuild of guests.
      const sql = await pgliteSql(dataDir);
      await sql.query("insert into cloud_revisions (revision) values ('r2')");
      await sql.query("update projection_builds set fingerprint = 'the newer definition' where projection = 'guests'");
      await sql.end();
      cloud = await buildCloud({ registry, identityKeySecret: secret, dataDir, revision: 'r1', staffDevToken: { token: TOKEN, staffId, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
      const struck = await cloud.app.request(`/api/g/${groupId}/guestbook/strike-guest`, { method: 'POST', body: JSON.stringify({ guestId }), headers: { 'content-type': 'application/json', ...staff } });
      expect(struck.status).toBe(503);
      expect(struck.headers.get('retry-after')).toBe('1');
      expect(await struck.json()).not.toHaveProperty('result');
      expect((await cloud.store.readGroup(groupId, GROUP_CURSOR_START, 100)).events.map((event) => event.kind)).toEqual(['visit requested', 'guest admitted']);
      expect((await command('request-visit', { phone: PHONE, tag: 'poster-a' })).status).toBe(200);
    } finally {
      await cloud.close();
      cloud = await buildCloud({ registry, identityKeySecret: secret, staffDevToken: { token: TOKEN, staffId, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('health answers 503 with the database down, and the process stays up to answer it', async () => {
    const down = await buildCloud({ registry, identityKeySecret: new TextEncoder().encode('http-test-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    await down.close();
    const answer = await down.app.request('/api/health');
    expect(answer.status).toBe(503);
    expect(await answer.json()).toEqual({ ok: false, database: 'down' });
  });

  it('concurrent health calls share one database query', async () => {
    const query = vi.spyOn(PGlite.prototype, 'query');
    try {
      const answers = await Promise.all(Array.from({ length: 5 }, async () => cloud.app.request('/api/health')));
      expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200, 200]);
      expect(query.mock.calls.filter(([text]) => text === 'select 1')).toHaveLength(1);
    } finally {
      query.mockRestore();
    }
  });

  it('concurrent health calls share one revision query', async () => {
    const query = vi.spyOn(PGlite.prototype, 'query');
    try {
      const answers = await Promise.all(Array.from({ length: 5 }, async () => (await cloud.app.request('/api/health')).json()));
      expect(answers).toEqual(Array.from({ length: 5 }, () => ({ ok: true, database: 'up', revision: 'current', status: 'ok' })));
      expect(query.mock.calls.filter(([text]) => typeof text === 'string' && text.includes('from cloud_revisions'))).toHaveLength(1);
    } finally {
      query.mockRestore();
    }
  });

  it('a cloud on real adapters mounts no emulator routes, and lists the seams it runs off', async () => {
    const real = await buildCloud({
      adapters: { 'one-time code': 'sms', personalise: 'rules', 'issue tracker': 'off', 'media store': 'disk', 'landlord endpoint': 'off', 'online payment': 'curlec', ledger: 'import-file', 'outbound message': 'off' },
      adapterEnv: {
        SMS_GATEWAY_URL: 'https://sms.invalid/send',
        SMS_GATEWAY_API_KEY: 'k',
        SMS_SENDER_ID: 'NGJ',
        SMS_TEMPLATE: 'code {code}',
        CURLEC_KEY_ID: 'rzp_test_MadeUpKeyId0001',
        CURLEC_KEY_SECRET: 'made-up-curlec-key-secret',
        CURLEC_WEBHOOK_SECRET: 'made-up-curlec-webhook-secret',
        MAKAN_ENV: 'test',
      },
      identityKeySecret: new TextEncoder().encode('x'),
      passwordCost: { N: 2 ** 10, r: 8, p: 1 },
    });
    expect((await real.app.request('/__emulator/one-time-code/+60123456789')).status).toBe(404);
    expect(real.emulators).toBeUndefined();
    expect(await (await real.app.request('/api/seams-off')).json()).toEqual({ seams: ['issue tracker', 'landlord endpoint', 'outbound message'] });
    await real.close();
  });
});

describe('ingest route', () => {
  it('the old route is gone: a station uploads to its group, POST /api/g/:groupId/station/ingest', async () => {
    const response = await cloud.app.request('/api/ingest', { method: 'POST', body: JSON.stringify({ streamId: 'u1@1', senderClock: '2026-10-19T01:00:02.500Z', events: [] }) });
    expect(response.status).toBe(404);
  });
});
