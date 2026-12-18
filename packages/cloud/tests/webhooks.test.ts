import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  ACROSS_GROUPS,
  GROUP_KIND,
  GroupId,
  RecordId,
  accept,
  buildRegistry,
  declareFeature,
  deciderFor,
  defineCommand,
  defineEvent,
  defineFeature,
  defineProjection,
  defineSeam,
  defineWebhook,
  deriveCommandId,
  refuse,
  type AnySeam,
  type Instant,
  type WebhookRequest,
} from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { idMinter } from '../src/ids.ts';
import { mountRateLimits } from '../src/http/rate-limit.ts';
import { WEBHOOK_BODY_MOST_BYTES, mountWebhookRoutes, webhookLimits } from '../src/http/webhooks.ts';
import { groupRuntime, type GroupRuntime } from '../src/runtime/group-runtime.ts';
import { pgStore, pgliteSql, type Sql } from '../src/store/pg-store.ts';
import type { Store } from '../src/store/store.ts';
import { doorbell, staffing } from './fixture-feature.ts';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

interface ChimeAdapter {
  hear(request: WebhookRequest): { readonly ref: string; readonly ok: boolean } | null;
}
const chime = defineSeam<ChimeAdapter>()('chime party', ['rung']);
const chimeAdapter: ChimeAdapter = {
  hear(request) {
    if (request.headers.get('x-chime-signature') !== 'good') return null;
    const [ref = '', ok = ''] = request.rawBody.split(' ');
    return { ref, ok: ok === 'ok' };
  },
};

const RegisterChime = defineCommand({ kind: 'register chime', intent: 'A group takes a chime reference.', actorKinds: ['staff'], schema: z.object({ ref: RecordId }) });
const RecordChime = defineCommand({ kind: 'record chime', intent: 'The chime party rang a reference.', actorKinds: ['system'], schema: z.object({ ref: RecordId, ok: z.boolean() }) });
const ChimeRegistered = defineEvent({ kind: 'chime registered', version: 1, intent: 'A group took a reference.', payload: z.object({ ref: RecordId }), traits: GROUP_KIND });
const ChimeRecorded = defineEvent({ kind: 'chime recorded', version: 1, intent: 'A reference rang.', payload: z.object({ ref: RecordId }), traits: GROUP_KIND });

const chimeRefs = defineProjection({
  name: 'chime-refs',
  intent: 'Which group took each chime reference.',
  acrossGroups: true,
  consumes: [ChimeRegistered],
  row: z.object({ ref: RecordId, groupId: GroupId }),
  keyOf: (event) => event.payload.ref,
  apply: (_row, event) => ({ ref: event.payload.ref, groupId: event.groupId }),
});

const chimePartyWebhook = defineWebhook({
  name: 'chime-party',
  intent: 'Record what the chime party rang, in the group that took the reference.',
  seam: chime,
  issues: [RecordChime],
  async hear(request, { adapter, projections }) {
    const heard = adapter.hear(request);
    if (heard === null) return { heard: 'refused' };
    const ref = RecordId.safeParse(heard.ref);
    if (!ref.success) return { heard: 'nothing to do', why: 'not a reference' };
    const held = await projections.get(chimeRefs, ACROSS_GROUPS, ref.data);
    if (held === undefined) return { heard: 'nothing to do', why: 'no group took the reference' };
    return { heard: 'heard', groupId: held.groupId, commands: [{ kind: RecordChime.kind, body: { ref: ref.data, ok: heard.ok }, key: `${ref.data} ${String(heard.ok)}` }] };
  },
});

const chimesDeclared = declareFeature([RegisterChime, RecordChime] as const, [ChimeRegistered, ChimeRecorded] as const)({
  name: 'chimes',
  pillar: 'none',
  intent: 'Fixture: a webhook on a seam.',
  commands: {
    'register chime': { command: RegisterChime, emits: ['chime registered'], refuses: [] },
    'record chime': { command: RecordChime, emits: ['chime recorded'], refuses: ['chime not ok'] },
  },
  events: { 'chime registered': ChimeRegistered, 'chime recorded': ChimeRecorded },
});
const { on, define } = deciderFor<typeof chimesDeclared>();
const chimes = defineFeature(chimesDeclared, {
  decider: define({
    'register chime': on('register chime', { load: () => ({}), decide: (_state, command) => accept([ChimeRegistered.emit({ ref: command.body.ref }, {})]) }),
    'record chime': on('record chime', { load: () => ({}), decide: (_state, command) => (command.body.ok ? accept([ChimeRecorded.emit({ ref: command.body.ref }, {})]) : refuse('chime not ok')) }),
  }),
  records: [],
  projections: [chimeRefs],
  processes: [],
  seams: [chime, doorbell],
  webhooks: [chimePartyWebhook],
  consumes: [],
});

const registry = buildRegistry([chimes, ...staffing]);
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const ref = RecordId.parse('0192a1b2-0000-7000-8000-0000000c0001');
const unheldRef = RecordId.parse('0192a1b2-0000-7000-8000-0000000c0002');
const running = new Map<AnySeam['name'], { name: string; adapter: unknown }>([
  [chime.name, { name: 'bellhop', adapter: chimeAdapter }],
  [doorbell.name, { name: 'emulator', adapter: {} }],
]);

let sql: Sql;
let store: Store;
let runtime: GroupRuntime;
let app: Hono;
let warned: string[];

beforeEach(async () => {
  sql = await pgliteSql();
  const clock = () => '2026-12-12T02:00:00.000Z' as Instant;
  store = pgStore(sql, { clock, identityKeySecret: new TextEncoder().encode('webhooks-test-secret'), registry });
  await store.migrate();
  await store.groups.open(groupId, clock());
  runtime = groupRuntime({ store, registry, ids: idMinter(), clock, devOwner: { groupId, staffId: FIXTURE_OWNER } });
  warned = [];
  app = new Hono();
  mountRateLimits(app, { routes: webhookLimits({ max: 8, windowMs: 60_000 }), trust: { hops: 0, addresses: new Set() }, counters: store.rateLimits, clock });
  mountWebhookRoutes(app, { webhooks: registry.webhooks(), adapterOf: (seam) => running.get(seam.name), runtime, projections: store.projections, commandIdOf: deriveCommandId, warn: (line) => warned.push(line) });
  const registered = await runtime.execute(groupId, { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' }, { kind: RegisterChime.kind, body: { ref } });
  if (registered.outcome !== 'accepted') throw new Error(`registering the chime was answered ${registered.outcome}`);
});
afterEach(async () => {
  await sql.end();
});

const post = (path: string, rawBody: string, signature = 'good') => app.request(path, { method: 'POST', body: rawBody, headers: { 'x-chime-signature': signature, 'content-type': 'text/plain' } });
const deliver = (rawBody: string, signature?: string) => post('/webhooks/chime-party/bellhop', rawBody, signature);
const recorded = async () => (await store.readStream(groupId, 0, 50)).filter((event) => event.kind === ChimeRecorded.kind);

describe('the inbound webhook route, on a fixture chime party whose deliveries name a reference a group took', () => {
  it("issues the heard command in the group that holds the reference, as the system actor named by the webhook, and answers 200", async () => {
    const answer = await deliver(`${ref} ok`);
    expect({ status: answer.status, body: await answer.json() }).toEqual({ status: 200, body: { heard: 'heard' } });
    const events = await recorded();
    expect(events.map((event) => ({ payload: event.payload, actor: event.actor }))).toEqual([{ payload: { ref }, actor: { kind: 'system', process: 'chime-party' } }]);
    expect(warned).toEqual([]);
  });

  it('records nothing new for a repeated delivery: the command id comes from the webhook, the kind and the key', async () => {
    expect((await deliver(`${ref} ok`)).status).toBe(200);
    expect((await deliver(`${ref} ok`)).status).toBe(200);
    expect(await recorded()).toHaveLength(1);
  });

  it('answers 404 for a seam no webhook hears, a seam unknown to the cloud, and an adapter the cloud does not run for the seam', async () => {
    expect((await post('/webhooks/doorbell/emulator', `${ref} ok`)).status).toBe(404);
    expect((await post('/webhooks/no-such-seam/bellhop', `${ref} ok`)).status).toBe(404);
    expect((await post('/webhooks/chime-party/emulator', `${ref} ok`)).status).toBe(404);
    expect((await post('/webhooks/chime-party/curlec', `${ref} ok`)).status).toBe(404);
    expect(await recorded()).toEqual([]);
  });

  it('answers 401 for a delivery whose signature does not hold, and writes nothing', async () => {
    const before = (await store.readStream(groupId, 0, 50)).length;
    expect((await deliver(`${ref} ok`, 'forged')).status).toBe(401);
    expect((await store.readStream(groupId, 0, 50)).length).toBe(before);
    expect(warned).toEqual(['webhook chime-party: a delivery to bellhop was refused, its signature does not hold']);
  });

  it('answers 200 and logs why for a delivery with nothing to do, a reference no group holds', async () => {
    const answer = await deliver(`${unheldRef} ok`);
    expect({ status: answer.status, body: await answer.json() }).toEqual({ status: 200, body: { heard: 'nothing to do' } });
    expect(await recorded()).toEqual([]);
    expect(warned).toEqual(['webhook chime-party: nothing to do, no group took the reference']);
  });

  it("answers 200 and logs the refusal when the decider refuses the heard command", async () => {
    expect((await deliver(`${ref} late`)).status).toBe(200);
    expect(await recorded()).toEqual([]);
    expect(warned).toEqual(["webhook chime-party: 'record chime' was refused (chime not ok)"]);
  });

  it('refuses a body over 64 KB before reading it, and writes nothing', async () => {
    const answer = await deliver(`${ref} ok ${'x'.repeat(WEBHOOK_BODY_MOST_BYTES)}`);
    expect(answer.status).toBe(413);
    expect(await recorded()).toEqual([]);
  });

  it('answers 500 for our own error: a delivery the webhook cannot hear', async () => {
    running.set(chime.name, { name: 'bellhop', adapter: { hear: () => { throw new Error('the adapter broke'); } } });
    try {
      expect((await deliver(`${ref} ok`)).status).toBe(500);
    } finally {
      running.set(chime.name, { name: 'bellhop', adapter: chimeAdapter });
    }
    expect(await recorded()).toEqual([]);
  });

  it('answers 404 while the cloud runs the seam off, and mounts no route at all when every webhook\'s seam runs off', async () => {
    running.set(chime.name, { name: 'off', adapter: chimeAdapter });
    try {
      expect((await post('/webhooks/chime-party/off', `${ref} ok`)).status).toBe(404);
      const offOnly = new Hono();
      mountWebhookRoutes(offOnly, { webhooks: registry.webhooks(), adapterOf: (seam) => running.get(seam.name), runtime, projections: store.projections, commandIdOf: deriveCommandId, warn: () => undefined });
      expect(offOnly.routes).toEqual([]);
    } finally {
      running.set(chime.name, { name: 'bellhop', adapter: chimeAdapter });
    }
    expect(await recorded()).toEqual([]);
  });

  it('puts the per-address limiter in front of the route', async () => {
    const statuses: number[] = [];
    for (let n = 0; n < 9; n += 1) statuses.push((await deliver(`${unheldRef} ok`)).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 200, 200, 429]);
  });
});
