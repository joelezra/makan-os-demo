import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, GroupId, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProcess, type AnySeam, type Instant, type ProcessDeps } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { idMinter } from '../src/ids.ts';
import { dispatcher, type Dispatcher } from '../src/processes/dispatcher.ts';
import { groupRuntime, type GroupRuntime } from '../src/runtime/group-runtime.ts';
import { pgStore, pgliteSql, type Sql } from '../src/store/pg-store.ts';
import type { Store } from '../src/store/store.ts';
import { doorbell, staffing } from './fixture-feature.ts';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

const Count = defineCommand({ kind: 'count stock', intent: 'Count the stock (toy).', actorKinds: ['staff'], schema: z.object({ units: z.number().int().min(0) }) });
const Counted = defineEvent({ kind: 'stock counted', version: 1, intent: 'The stock was counted (toy).', payload: z.object({ units: z.number().int().min(0) }), traits: GROUP_KIND });
const Fold = defineCommand({ kind: 'fold count', intent: 'Fold a count into the day (toy).', actorKinds: ['system'], schema: z.object({ units: z.number().int().min(0) }) });
const Folded = defineEvent({ kind: 'count folded', version: 1, intent: 'A count was folded into the day (toy).', payload: z.object({ units: z.number().int().min(0) }), traits: GROUP_KIND });

const foldCounts = defineProcess({
  name: 'fold-counts',
  intent: 'Fold each count into the day, calling no seam.',
  on: [Counted],
  seam: null,
  issues: [Fold],
  react: (event) => Promise.resolve([{ kind: 'fold count', body: { units: event.payload.units } }] as const),
  fallback: () => [],
});

const declared = declareFeature([Count, Fold] as const, [Counted, Folded] as const)({
  name: 'tally',
  pillar: 'WMS',
  intent: 'Fixture: a feature whose process calls no seam.',
  commands: { 'count stock': { command: Count, emits: ['stock counted'], refuses: [] }, 'fold count': { command: Fold, emits: ['count folded'], refuses: [] } },
  events: { 'stock counted': Counted, 'count folded': Folded },
});
const decider = deciderFor<typeof declared>();
const tally = defineFeature(declared, {
  decider: decider.define({
    'count stock': decider.on('count stock', { load: () => ({}), decide: (_state, command) => accept([Counted.emit({ units: command.body.units }, {})]) }),
    'fold count': decider.on('fold count', { load: () => ({}), decide: (_state, command) => accept([Folded.emit({ units: command.body.units }, {})]) }),
  }),
  records: [],
  projections: [],
  processes: [foldCounts],
  seams: [],
  consumes: [],
});

const registry = buildRegistry([tally, ...staffing]);
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000002');
let sql: Sql;
let store: Store;
let runtime: GroupRuntime;
let processes: Dispatcher;

beforeEach(async () => {
  sql = await pgliteSql();
  const clock = () => '2026-12-12T02:00:00.000Z' as Instant;
  store = pgStore(sql, { clock, identityKeySecret: new TextEncoder().encode('seamless-process-secret'), registry });
  await store.migrate();
  await store.groups.open(groupId, clock());
  runtime = groupRuntime({ store, registry, ids: idMinter(), clock, devOwner: { groupId, staffId: FIXTURE_OWNER } });
  processes = dispatcher({ store, registry, runtime, ids: idMinter(), clock, reactTimeoutMs: 500, warn: () => undefined, report: () => undefined, adapters: new Map<AnySeam['name'], unknown>() });
});
afterEach(async () => {
  await processes.stop();
  await sql.end();
});

describe('a process that calls no seam', () => {
  it('runs with no adapter configured and issues its command once per event', async () => {
    await runtime.execute(groupId, { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' }, { kind: Count.kind, body: { units: 4 } });
    await processes.runOnce(groupId);
    await processes.runOnce(groupId);
    const folded = (await store.readStream(groupId, 0, 50)).filter((event) => event.kind === Folded.kind);
    expect(folded.map((event) => event.payload)).toEqual([{ units: 4 }]);
  });

  it('gets no adapter in its deps, while a process with a seam gets its adapter', () => {
    expectTypeOf<ProcessDeps<null>>().not.toHaveProperty('adapter');
    expectTypeOf<ProcessDeps<typeof doorbell>>().toHaveProperty('adapter');
  });
});
