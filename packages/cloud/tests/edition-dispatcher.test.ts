import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, GroupId, OPS_PROCESS, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProcess, recordIdOf, type AnySeam, type Instant, type Pillar, type Schedule } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { idMinter } from '../src/ids.ts';
import { dispatcher, type Dispatcher } from '../src/processes/dispatcher.ts';
import { groupRuntime, type GroupRuntime } from '../src/runtime/group-runtime.ts';
import { pgStore, pgliteSql, type Sql } from '../src/store/pg-store.ts';
import type { Store } from '../src/store/store.ts';
import { doorbell, staffing, type DoorbellAdapter } from './fixture-feature.ts';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

const Count = defineCommand({ kind: 'count stock', intent: 'Count the stock (toy).', actorKinds: ['staff'], schema: z.object({ units: z.number().int().min(0) }) });
const Counted = defineEvent({ kind: 'stock counted', version: 1, intent: 'The stock was counted (toy).', payload: z.object({ units: z.number().int().min(0) }), traits: GROUP_KIND });
const depotDeclared = declareFeature([Count] as const, [Counted] as const)({
  name: 'depot',
  pillar: 'WMS',
  intent: 'Fixture: a WMS feature.',
  commands: { 'count stock': { command: Count, emits: ['stock counted'], refuses: [] } },
  events: { 'stock counted': Counted },
});
const depotDecider = deciderFor<typeof depotDeclared>();
const depot = defineFeature(depotDeclared, {
  decider: depotDecider.define({ 'count stock': depotDecider.on('count stock', { load: () => ({}), decide: (_state, command) => accept([Counted.emit({ units: command.body.units }, {})]) }) }),
  records: [],
  projections: [],
  processes: [],
  seams: [],
  consumes: [],
});

const Note = defineCommand({ kind: 'note count', intent: 'Note a count for the members (toy).', actorKinds: ['system'], schema: z.object({}) });
const Noted = defineEvent({ kind: 'count noted', version: 1, intent: 'A count was noted (toy).', payload: z.object({}), traits: GROUP_KIND });
const noteCounts = defineProcess({
  name: 'note-counts',
  intent: 'Ask the doorbell adapter about each count, then note it.',
  on: [Counted],
  seam: doorbell,
  issues: [Note],
  async react(event, { adapter }) {
    await adapter.answer({ ringId: recordIdOf(event.commandId), idempotencyKey: event.eventId });
    return [{ kind: 'note count', body: {} }] as const;
  },
  fallback: () => [{ kind: 'note count', body: {} }] as const,
});
const nightly: Schedule = { name: 'nightly-note', intent: 'Note the counts each night (toy).', everyMinutes: 60, commands: () => [{ kind: Note.kind, body: {}, key: 'night' }] };
const loyaltyDeclared = declareFeature([Note] as const, [Noted] as const)({
  name: 'loyalty',
  pillar: 'CRM',
  intent: 'Fixture: a CRM feature with a process and a schedule.',
  commands: { 'note count': { command: Note, emits: ['count noted'], refuses: [] } },
  events: { 'count noted': Noted },
});
const loyaltyDecider = deciderFor<typeof loyaltyDeclared>();
const loyalty = defineFeature(loyaltyDeclared, {
  decider: loyaltyDecider.define({ 'note count': loyaltyDecider.on('note count', { load: () => ({}), decide: () => accept([Noted.emit({}, {})]) }) }),
  records: [],
  projections: [],
  processes: [noteCounts],
  seams: [doorbell],
  schedules: [nightly],
  consumes: [Counted],
});

const registry = buildRegistry([depot, loyalty, ...staffing]);
const join = registry.edition();
if (join === undefined) throw new Error('the product registry keeps no edition');
const editionOf = (pillars: readonly Pillar[]): string => {
  const found = Object.entries(join.editions).find(([, on]) => on.length === pillars.length && pillars.every((pillar) => on.includes(pillar)));
  if (found === undefined) throw new Error(`no edition turns on exactly ${pillars.join(', ')}`);
  return found[0];
};
const WMS_ALONE = editionOf(['WMS']);
const SUITE = editionOf(['POS', 'KDS', 'CRM', 'WMS']);

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const ids = idMinter();
let sql: Sql;
let store: Store;
let runtime: GroupRuntime;
let processes: Dispatcher;
let asked: string[];
let warned: string[];

beforeEach(async () => {
  sql = await pgliteSql();
  const clock = () => '2026-12-12T02:00:00.000Z' as Instant;
  store = pgStore(sql, { clock, identityKeySecret: new TextEncoder().encode('edition-dispatcher-secret'), registry });
  await store.migrate();
  await store.groups.open(groupId, clock());
  runtime = groupRuntime({ store, registry, ids, clock, devOwner: { groupId, staffId: FIXTURE_OWNER } });
  asked = [];
  warned = [];
  const adapter: DoorbellAdapter = {
    answer: ({ idempotencyKey }) => {
      asked.push(idempotencyKey);
      return Promise.resolve({ status: 'answered' });
    },
  };
  processes = dispatcher({ store, registry, runtime, ids, clock, reactTimeoutMs: 500, warn: (line) => warned.push(line), report: () => undefined, adapters: new Map<AnySeam['name'], unknown>([[doorbell.name, adapter]]) });
});
afterEach(async () => {
  await processes.stop();
  await sql.end();
});

const setEdition = (edition: string) => runtime.execute(groupId, { kind: 'system', process: OPS_PROCESS }, { kind: join.set.kind, body: { edition } });
const countStock = () => runtime.execute(groupId, { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' }, { kind: Count.kind, body: { units: 3 } });
const noted = async () => (await store.readStream(groupId, 0, 50)).filter((event) => event.kind === Noted.kind).length;

describe("a group's edition, in the dispatcher", () => {
  it('a group nobody has set runs the CRM process on a WMS count, and its schedule', async () => {
    await countStock();
    await processes.runOnce(groupId);
    await processes.tick(groupId, nightly.name);
    expect(asked).toHaveLength(1);
    expect(await noted()).toBe(2);
    expect(warned).toEqual([]);
  });

  it("a WMS-only group's CRM process never asks its seam or issues a command, and its schedule issues none: nothing is refused, the cursor moves on", async () => {
    await setEdition(WMS_ALONE);
    await countStock();
    await processes.runOnce(groupId);
    await processes.tick(groupId, nightly.name);
    expect(asked).toEqual([]);
    expect(await noted()).toBe(0);
    expect(warned).toEqual([]);
    const outcomes = await runtime.outcomes(groupId, { kind: 'system', process: 'reader' }, {});
    if (outcomes.outcome !== 'rows') throw new Error(`expected the log, got ${outcomes.outcome}`);
    expect(outcomes.rows.filter((row) => row.kind === Note.kind)).toEqual([]);
  });

  it('set to the suite again, the process reacts to counts from then on, never to the one before', async () => {
    await setEdition(WMS_ALONE);
    await countStock();
    await processes.runOnce(groupId);
    await setEdition(SUITE);
    await countStock();
    await processes.runOnce(groupId);
    await processes.tick(groupId, nightly.name);
    expect(asked).toHaveLength(1);
    expect(await noted()).toBe(2);
  });
});
