import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, GroupId, RecordId, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, type OutletId } from '@makan/contracts';
import { buildCloud, type Cloud } from '../src/main.ts';
import { IMPORT_GUESTS_MOST_BYTES, registry, staffing } from './fixture-feature.ts';
import { ownedGroup, signedIn, type SignedInAccount } from './testing.ts';

/** Tests here boot a fresh PGlite, so tests and hooks get 15 s (vitest.config.ts). */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * A command that declares `maxBodyBytes` (the fixture's `import guests`,
 * 256 KB) takes a whole import file in one request; every other /api route
 * keeps the cloud's 64 KB. Its caller is signed in before a byte of the body
 * is read, the body is read no further than one chunk past the declared size,
 * and an over-size body is answered as the CLI's envelope, in words an
 * operator can act on.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const KB = 1024;
const CLOUD_LIMIT = 64 * KB;
const CHUNK = 16 * KB;
const IMPORT = `/api/g/${groupId}/guestbook/import-guests`;
const IMPORT_AT_COUNTER = `/api/g/${groupId}/guestbook/import-counter-guests`;
const REQUEST_VISIT = `/api/g/${groupId}/guestbook/request-visit`;
const TOO_LARGE = "this file is larger than 0.25 MB (262144 bytes), the most one 'import guests' takes in one go: split it into smaller files";

const PASSWORD = 'correct horse battery staple';
const config = { identityKeySecret: new TextEncoder().encode('command-body-size-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 } };
const outlets = registry.outlets();
if (outlets === undefined) throw new Error('the fixture registry sets up no outlets');

let cloud: Cloud;
let owner: SignedInAccount;
let outletId: OutletId;

beforeEach(async () => {
  cloud = await buildCloud({ registry, ...config });
  const group = await ownedGroup(cloud, { groupId, owner: { email: 'boss@ngj.example', password: PASSWORD }, brand: 'Guest House', outlets: ['Front'], commands: outlets });
  owner = group.owner;
  [outletId] = group.outletIds;
});
afterEach(async () => {
  await cloud.close();
});

/** The JSON of `body`, padded with whitespace (still the same JSON) to exactly `bytes` bytes. */
function sized(body: object, bytes: number): string {
  const json = JSON.stringify(body);
  if (json.length > bytes) throw new Error(`${json} is already past ${String(bytes)} bytes`);
  return json + ' '.repeat(bytes - json.length);
}

/**
 * A JSON body of `totalBytes` the route can only get by pulling it, chunk by
 * chunk (highWaterMark 0: nothing is pulled before a read), counting what it
 * pulled.
 */
function pulledBody(totalBytes: number) {
  const json = new TextEncoder().encode(JSON.stringify({ tags: ['poster-a'] }));
  let pulls = 0;
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        pulls += 1;
        if (pulled >= totalBytes) {
          controller.close();
          return;
        }
        const chunk = new Uint8Array(Math.min(CHUNK, totalBytes - pulled)).fill(0x20);
        if (pulled === 0) chunk.set(json);
        pulled += chunk.length;
        controller.enqueue(chunk);
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, pulls: () => pulls, pulledBytes: () => pulled };
}

/** An outlet manager of the group's one outlet: staff, whom an owner-only command does not admit. */
const outletManager = () => signedIn(cloud, { email: 'front@ngj.example', password: PASSWORD, groupId, role: 'outlet-manager', outletIds: [outletId], by: owner.actor });

const json = { 'content-type': 'application/json' };
const post = (path: string, body: string | ReadableStream<Uint8Array>, headers: Record<string, string>) => cloud.app.request(path, { method: 'POST', body, headers, duplex: 'half' });

/** The answer's body as JSON, or its text when it is not JSON (so a wrong answer fails the assertion, not the parse). */
async function answerOf(response: Response): Promise<{ readonly status: number; readonly body: unknown }> {
  const text = await response.text();
  try {
    return { status: response.status, body: JSON.parse(text) as unknown };
  } catch {
    return { status: response.status, body: text };
  }
}

const tooLarge = { ok: false, feature: 'guestbook', op: 'import-guests', result: { outcome: 'invalid', issues: [{ path: '', message: TOO_LARGE }] } };

async function loggedOutcomes(): Promise<readonly { readonly kind: string; readonly outcome: string }[]> {
  const log = await cloud.runtime.outcomes(groupId, owner.actor, { kind: 'import guests' });
  return log.outcome === 'rows' ? log.rows.map(({ kind, outcome }) => ({ kind, outcome })) : [];
}

describe('a command that declares the most bytes its body holds', () => {
  it('accepts from a signed-in owner a body past the cloud 64 KB, up to its declared size', async () => {
    for (const bytes of [CLOUD_LIMIT + 1, IMPORT_GUESTS_MOST_BYTES]) {
      const answer = await answerOf(await post(IMPORT, sized({ tags: ['poster-a', 'poster-b'] }, bytes), { ...json, ...owner.headers }));
      expect({ bytes, ...answer }).toMatchObject({ bytes, status: 200, body: { ok: true, result: { outcome: 'accepted', events: [{ kind: 'guests imported', payload: { count: 2 } }] } } });
    }
  });

  it('refuses a body one byte past its declared size with 413, the CLI envelope and words that name the limit, and logs the answer', async () => {
    const answer = await answerOf(await post(IMPORT, sized({ tags: ['poster-a'] }, IMPORT_GUESTS_MOST_BYTES + 1), { ...json, ...owner.headers }));
    expect(answer).toMatchObject({ status: 413, body: tooLarge });
    expect(await loggedOutcomes()).toEqual([{ kind: 'import guests', outcome: 'invalid' }]);
  });

  it('stops reading a body sent without a content-length one chunk past its declared size', async () => {
    const body = pulledBody(4 * 1024 * KB);
    const answer = await answerOf(await post(IMPORT, body.stream, { ...json, ...owner.headers }));
    expect(answer).toMatchObject({ status: 413, body: tooLarge });
    expect(body.pulledBytes()).toBeLessThanOrEqual(IMPORT_GUESTS_MOST_BYTES + CHUNK);
  });

  it('refuses a body whose content-length is past its declared size without reading a byte of it', async () => {
    const body = pulledBody(IMPORT_GUESTS_MOST_BYTES + 1);
    const answer = await answerOf(await post(IMPORT, body.stream, { ...json, ...owner.headers, 'content-length': String(IMPORT_GUESTS_MOST_BYTES + 1) }));
    expect(answer).toMatchObject({ status: 413, body: tooLarge });
    expect(body.pulls()).toBe(0);
  });

  it('answers a caller whose credential is refused 401 without reading a byte of the body, and logs the answer', async () => {
    const body = pulledBody(2 * CHUNK);
    const answer = await answerOf(await post(IMPORT, body.stream, { ...json, authorization: 'Bearer not-a-session-0000000000000000' }));
    expect(answer).toMatchObject({ status: 401, body: { ok: false, result: { outcome: 'unauthenticated', refusal: 'unknown session' } } });
    expect(body.pulls()).toBe(0);
    expect(await loggedOutcomes()).toEqual([{ kind: 'import guests', outcome: 'unauthenticated' }]);
  });

  it('answers a signed-out caller, who may not issue it, 403 without reading a byte of the body, and logs the answer', async () => {
    const body = pulledBody(2 * CHUNK);
    const answer = await answerOf(await post(IMPORT, body.stream, json));
    expect(answer).toMatchObject({ status: 403, body: { ok: false, result: { outcome: 'not allowed', actorKind: 'customer' } } });
    expect(body.pulls()).toBe(0);
    expect(await loggedOutcomes()).toEqual([{ kind: 'import guests', outcome: 'not allowed' }]);
  });

  it('answers a body whose upload fails part way, in a pull, 400 as not JSON, as a command that declares nothing does, and logs the answer', async () => {
    let pulls = 0;
    const dropped = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulls += 1;
          if (pulls === 1) controller.enqueue(new TextEncoder().encode('{"tags": ["poster-a"'));
          else controller.error(new Error('the connection dropped'));
        },
      },
      { highWaterMark: 0 },
    );
    const answer = await answerOf(await post(IMPORT, dropped, { ...json, ...owner.headers }));
    expect(answer).toMatchObject({ status: 400, body: { ok: false, result: { outcome: 'invalid', issues: [{ path: '', message: 'the body is not JSON' }] } } });
    expect(pulls).toBe(2);
    expect(await loggedOutcomes()).toEqual([{ kind: 'import guests', outcome: 'invalid' }]);
  });

  it('answers 413 for a body past its declared size even when stopping the upload fails', async () => {
    const endless = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          controller.enqueue(new Uint8Array(CHUNK).fill(0x20));
        },
        cancel() {
          return Promise.reject(new Error('the upload would not stop'));
        },
      },
      { highWaterMark: 0 },
    );
    const answer = await answerOf(await post(IMPORT, endless, { ...json, ...owner.headers }));
    expect(answer).toMatchObject({ status: 413, body: tooLarge });
  });

  it('answers a signed-in staff member whose role the command does not admit 403 without reading a byte of the body, and logs the answer', async () => {
    const manager = await outletManager();
    const body = pulledBody(2 * CHUNK);
    const answer = await answerOf(await post(IMPORT, body.stream, { ...json, ...manager.headers }));
    expect(answer).toMatchObject({ status: 403, body: { ok: false, result: { outcome: 'not allowed', actorKind: 'staff' } } });
    expect(body.pulls()).toBe(0);
    expect(await loggedOutcomes()).toEqual([{ kind: 'import guests', outcome: 'not allowed' }]);
  });

  it('answers an outlet manager outside the outlet the command acts on (a counter command sent from no station of theirs) 409 without reading a byte of the body', async () => {
    const manager = await outletManager();
    const body = pulledBody(2 * CHUNK);
    const answer = await answerOf(await post(IMPORT_AT_COUNTER, body.stream, { ...json, ...manager.headers }));
    expect(answer).toMatchObject({ status: 409, body: { ok: false, result: { outcome: 'refused', refusal: 'outside your outlets' } } });
    expect(body.pulls()).toBe(0);
  });

  it('reads the body of a caller it accepts only after the gate read what the caller may do, past the read that signed them in', async () => {
    const staffList = registry.staffAccounts()?.projection;
    const order: string[] = [];
    const get = cloud.store.projections.get.bind(cloud.store.projections);
    vi.spyOn(cloud.store.projections, 'get').mockImplementation((projection, ...rest) => {
      if (projection === staffList) order.push('staff list read');
      return get(projection, ...rest);
    });
    const body = pulledBody(CLOUD_LIMIT + 1);
    const counted = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          order.push('body pulled');
          const reader = body.stream.getReader();
          const { done, value } = await reader.read();
          reader.releaseLock();
          if (done) controller.close();
          else controller.enqueue(value);
        },
      },
      { highWaterMark: 0 },
    );
    const answer = await answerOf(await post(IMPORT, counted, { ...json, ...owner.headers }));
    expect(answer).toMatchObject({ status: 200, body: { ok: true, result: { outcome: 'accepted' } } });
    // The session's read signs the caller in; the gate's read, of the role and outlets, must come before the first pull too.
    expect(order.slice(0, order.indexOf('body pulled'))).toEqual(['staff list read', 'staff list read']);
  });
});

describe('a command that declares no body size', () => {
  it('keeps the cloud 64 KB: accepts a body of exactly 64 KB and refuses one byte more with 413', async () => {
    const visit = { phone: '+60123456789', tag: 'poster-a' };
    const at = await answerOf(await post(REQUEST_VISIT, sized(visit, CLOUD_LIMIT), { ...json, ...owner.headers }));
    expect(at).toMatchObject({ status: 200, body: { ok: true, result: { outcome: 'accepted' } } });
    const past = await post(REQUEST_VISIT, sized(visit, CLOUD_LIMIT + 1), { ...json, ...owner.headers });
    expect(past.status).toBe(413);
  });
});

describe('a cloud whose routes would share the path of a command that declares a body size', () => {
  /** A feature `station` whose command `sync` declares a body size: its route is the station sync route's, /api/g/:groupId/station/sync. */
  const Synced = defineEvent({ kind: 'synced', version: 1, intent: 'x', payload: z.object({ syncId: RecordId }), traits: GROUP_KIND });
  const Sync = defineCommand({ kind: 'sync', intent: 'x', actorKinds: ['staff'], maxBodyBytes: IMPORT_GUESTS_MOST_BYTES, schema: z.object({ syncId: RecordId }) });
  const declared = declareFeature([Sync] as const, [Synced] as const)({ name: 'station', pillar: 'none', intent: 'x', commands: { sync: { command: Sync, emits: ['synced'], refuses: [] } }, events: { synced: Synced } });
  const { on, define } = deciderFor<typeof declared>();
  const station = defineFeature(declared, {
    decider: define({ sync: on('sync', { load: () => ({}), decide: (_state, issued) => accept([Synced.emit({ syncId: issued.body.syncId }, {})]) }) }),
    records: [],
    projections: [],
    processes: [],
    seams: [],
    consumes: [],
  });

  it('refuses to start: the other route would read a body past 64 KB, with no limit', async () => {
    const shared = buildRegistry([station, ...staffing]);
    await expect(buildCloud({ registry: shared, ...config })).rejects.toThrow("'sync' of station declares maxBodyBytes, but another route takes its path, POST /api/g/:groupId/station/sync");
  });
});
