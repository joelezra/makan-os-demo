import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { GROUP_KIND, GroupId, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProjection, row } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, type Cloud } from '../src/main.ts';
import { guestbook, staffing } from './fixture-feature.ts';

/**
 * A command whose load names more entries than Postgres allows columns in
 * one select list (1,664), sent as a staff member sends it, through the
 * routes and the pg store on PGlite. A stock list import loads three
 * projection rows a line, so a takeover file of 2,100 items is such a load.
 */
vi.setConfig({ testTimeout: 60_000, hookTimeout: 15_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const TOKEN = 'dev-token-0123456789abcdef';
const SLOTS = 1_700;

const StockShelves = defineCommand({ kind: 'stock shelves', intent: 'Stock the first `count` shelves once each.', actorKinds: ['staff'], schema: z.object({ count: z.number().int().min(1).max(5_000) }) });
const ShelfStocked = defineEvent({
  kind: 'shelf stocked',
  version: 1,
  intent: 'A shelf was stocked; `seen` is how often the decision saw it stocked before.',
  payload: z.object({ slot: z.number().int().min(0), seen: z.number().int().min(0) }),
  traits: GROUP_KIND,
});
const shelves = defineProjection({
  name: 'shelves',
  intent: 'How often each shelf was stocked.',
  consumes: [ShelfStocked],
  row: z.object({ slot: z.number().int().min(0), stocked: z.number().int().min(1) }),
  keyOf: (event) => String(event.payload.slot),
  apply: (current, event) => ({ slot: event.payload.slot, stocked: (current?.stocked ?? 0) + 1 }),
});
const LookAtShelf = defineCommand({ kind: 'look at shelf', intent: 'Stock shelf 0, after reading the shelf `label` names.', actorKinds: ['staff'], schema: z.object({ label: z.string().max(40).brand<'ShelfLabel'>() }) });
const declared = declareFeature([StockShelves, LookAtShelf] as const, [ShelfStocked] as const)({
  name: 'shelf',
  pillar: 'none',
  intent: 'Fixture: a load of one projection row per shelf.',
  commands: { 'stock shelves': { command: StockShelves, emits: ['shelf stocked'], refuses: [] }, 'look at shelf': { command: LookAtShelf, emits: ['shelf stocked'], refuses: [] } },
  events: { 'shelf stocked': ShelfStocked },
});
const decider = deciderFor<typeof declared>();
const slotsOf = (count: number) => Array.from({ length: count }, (_, at) => at);
const shelf = defineFeature(declared, {
  decider: decider.define({
    'stock shelves': decider.on('stock shelves', {
      load: (command) => Object.fromEntries(slotsOf(command.body.count).map((slot) => [String(slot), row(shelves, String(slot))])),
      decide: (state, command) => accept(slotsOf(command.body.count).map((slot) => ShelfStocked.emit({ slot, seen: state[String(slot)]?.stocked ?? 0 }, {}))),
    }),
    'look at shelf': decider.on('look at shelf', {
      load: (command) => ({ named: row(shelves, command.body.label) }),
      decide: (state) => accept([ShelfStocked.emit({ slot: 0, seen: state.named?.stocked ?? 0 }, {})]),
    }),
  }),
  records: [],
  projections: [shelves],
  processes: [],
  seams: [],
  consumes: [],
});

let cloud: Cloud;
beforeEach(async () => {
  cloud = await buildCloud({
    registry: buildRegistry([guestbook, shelf, ...staffing]),
    identityKeySecret: new TextEncoder().encode('load-many-rows-secret'),
    staffDevToken: { token: TOKEN, staffId: FIXTURE_OWNER, groupId },
    passwordCost: { N: 2 ** 10, r: 8, p: 1 },
  });
});
afterEach(async () => {
  await cloud.close();
});

const send = (command: string, body: string) =>
  cloud.app.request(`/api/g/${groupId}/shelf/${command}`, { method: 'POST', body, headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` } });

const stock = async (count: number) => {
  const answer = await send('stock-shelves', JSON.stringify({ count }));
  if (answer.status !== 200) return { status: answer.status, seen: await answer.text() };
  const body = (await answer.json()) as { result: { events: readonly { payload: { slot: number; seen: number } }[] } };
  return { status: answer.status, seen: body.result.events.map((event) => event.payload.seen) };
};

it(`a command loading ${String(SLOTS)} projection rows, more than one select list holds, is decided on every row as stored`, async () => {
  const half = await stock(SLOTS / 2);
  expect(half).toEqual({ status: 200, seen: Array.from({ length: SLOTS / 2 }, () => 0) });
  const all = await stock(SLOTS);
  expect(all).toEqual({ status: 200, seen: Array.from({ length: SLOTS }, (_, at) => (at < SLOTS / 2 ? 1 : 0)) });
});

it('a key no row can hold, a lone surrogate sent as JSON, loads as missing: the command is decided, not answered 500', async () => {
  const answer = await send('look-at-shelf', String.raw`{"label":"\ud800"}`);
  expect(answer.status, await answer.clone().text()).toBe(200);
  const body = (await answer.json()) as { result: { events: readonly { payload: { seen: number } }[] } };
  expect(body.result.events.map((event) => event.payload.seen)).toEqual([0]);
});
