import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, GroupId, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProcess, type AnySeam, type Instant } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { idMinter } from '../src/ids.ts';
import { dispatcher, type Dispatcher } from '../src/processes/dispatcher.ts';
import { groupRuntime, type GroupRuntime } from '../src/runtime/group-runtime.ts';
import { pgStore, pgliteSql, type Sql } from '../src/store/pg-store.ts';
import type { Store } from '../src/store/store.ts';
import { staffing } from './fixture-feature.ts';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

const Reader = z.enum(['mei ling', 'raju']);

const Post = defineCommand({ kind: 'post round', intent: 'Post a round of notes (toy).', actorKinds: ['staff'], schema: z.object({}) });
const Posted = defineEvent({ kind: 'round posted', version: 1, intent: 'A round of notes was posted (toy).', payload: z.object({}), traits: GROUP_KIND });
const Note = defineCommand({ kind: 'note reader', intent: 'Note one reader of the round (toy).', actorKinds: ['system'], schema: z.object({ reader: Reader }) });
const Noted = defineEvent({ kind: 'reader noted', version: 1, intent: 'One reader of the round was noted (toy).', payload: z.object({ reader: Reader }), traits: GROUP_KIND });

let readers: readonly z.infer<typeof Reader>[] = [];

const noteReaders = defineProcess({
  name: 'note-readers',
  intent: 'Note each current reader of a round, one command each, keyed by the reader.',
  on: [Posted],
  seam: null,
  issues: [Note],
  react: () => Promise.resolve(readers.map((reader) => ({ kind: 'note reader', body: { reader }, key: reader }) as const)),
  fallback: () => [],
});

const declared = declareFeature([Post, Note] as const, [Posted, Noted] as const)({
  name: 'rounds',
  pillar: 'WMS',
  intent: 'Fixture: a process whose answer depends on a list that can change between runs.',
  commands: { 'post round': { command: Post, emits: ['round posted'], refuses: [] }, 'note reader': { command: Note, emits: ['reader noted'], refuses: [] } },
  events: { 'round posted': Posted, 'reader noted': Noted },
});
const decider = deciderFor<typeof declared>();
const rounds = defineFeature(declared, {
  decider: decider.define({
    'post round': decider.on('post round', { load: () => ({}), decide: () => accept([Posted.emit({}, {})]) }),
    'note reader': decider.on('note reader', { load: () => ({}), decide: (_state, command) => accept([Noted.emit({ reader: command.body.reader }, {})]) }),
  }),
  records: [],
  projections: [],
  processes: [noteReaders],
  seams: [],
  consumes: [],
});

const registry = buildRegistry([rounds, ...staffing]);
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000003');
let sql: Sql;
let store: Store;
let runtime: GroupRuntime;
let processes: Dispatcher;

beforeEach(async () => {
  sql = await pgliteSql();
  const clock = () => '2026-12-14T02:00:00.000Z' as Instant;
  store = pgStore(sql, { clock, identityKeySecret: new TextEncoder().encode('process-keys-secret'), registry });
  await store.migrate();
  await store.groups.open(groupId, clock());
  runtime = groupRuntime({ store, registry, ids: idMinter(), clock, devOwner: { groupId, staffId: FIXTURE_OWNER } });
  processes = dispatcher({ store, registry, runtime, ids: idMinter(), clock, reactTimeoutMs: 500, warn: () => undefined, report: () => undefined, adapters: new Map<AnySeam['name'], unknown>() });
});
afterEach(async () => {
  await processes.stop();
  await sql.end();
});

describe('a keyed command takes its id from what it is for, not its place in the answer', () => {
  it('issues a reader who moved up the list after a repeat, though the first run issued another reader in that place', async () => {
    const start = await store.processCursors.get(groupId, noteReaders.name);
    await runtime.execute(groupId, { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' }, { kind: Post.kind, body: {} });
    readers = ['mei ling'];
    await processes.runOnce(groupId);
    await store.processCursors.set(groupId, noteReaders.name, start);
    readers = ['raju'];
    await processes.runOnce(groupId);
    const noted = (await store.readStream(groupId, 0, 50)).filter((event) => event.kind === Noted.kind);
    expect(noted.map((event) => event.payload)).toEqual([{ reader: 'mei ling' }, { reader: 'raju' }]);
  });

  it('issues a keyed command once when the repeat answers the same', async () => {
    const start = await store.processCursors.get(groupId, noteReaders.name);
    await runtime.execute(groupId, { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' }, { kind: Post.kind, body: {} });
    readers = ['mei ling', 'raju'];
    await processes.runOnce(groupId);
    await store.processCursors.set(groupId, noteReaders.name, start);
    readers = ['raju'];
    await processes.runOnce(groupId);
    const noted = (await store.readStream(groupId, 0, 50)).filter((event) => event.kind === Noted.kind);
    expect(noted.map((event) => event.payload)).toEqual([{ reader: 'mei ling' }, { reader: 'raju' }]);
  });
});
