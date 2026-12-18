import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { GROUP_KIND, GroupId, Instant, OutletId, RecordId, StaffId, StationId, accept, buildRegistry, declareFeature, defineCommand, defineEvent, defineFeature, defineProjection, deciderFor, down, type Actor } from '@makan/contracts';
import { MOST_PER_PULL } from '../src/http/station-sync.ts';
import { buildCloud, type Cloud } from '../src/main.ts';
import { staffing } from './fixture-feature.ts';

/** A fresh PGlite per test (auth.test.ts): 15 s, not 5 s; at load 35 one took 5.7 s (2026-11-23). */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * POST /api/g/:groupId/station/sync (fnb-pos docs/spec/station-sync.md 1.3,
 * 1.4): a station pulls with its login alone; the cloud reads its outlet from
 * its own station row and answers that group's and that outlet's down events,
 * and nothing else. A refusal carries our own typed body, so a bare 401 from
 * a proxy is never taken for "set this kiosk up again".
 */
const groupA = GroupId.parse('0192a1b2-0000-7000-8000-00000000000a');
const groupB = GroupId.parse('0192a1b2-0000-7000-8000-00000000000b');
const here = OutletId.parse('0192a1b2-0000-7000-8000-0000000de301');
const there = OutletId.parse('0192a1b2-0000-7000-8000-0000000de302');
const u1 = StationId.parse('u1');
/** Group A's owner, the staff dev token's; group B's first owner is added in `beforeEach`. */
const ownerOfA: Actor = { kind: 'staff', staffId: StaffId.parse('0192a1b2-0000-7000-8000-0000000000aa'), role: 'owner' };
const owners = new Map<GroupId, Actor>();
const hashOf = (login: string) => createHash('sha256').update(`till login:${login}`).digest('hex');

const LoginHash = z.string().regex(/^[0-9a-f]{64}$/).brand<'LoginHash'>();
const TillBound = defineEvent({ kind: 'till bound', version: 1, intent: 'A till bound, with the hash of its login.', payload: z.object({ stationId: StationId, outletId: OutletId, loginHash: LoginHash }), traits: GROUP_KIND });
const NoteSet = defineEvent({ kind: 'note set', version: 1, intent: 'A note for every outlet.', payload: z.object({ itemId: RecordId }), traits: GROUP_KIND });
const NoteSetV2 = defineEvent({ kind: 'note set', version: 2, intent: 'A note, with its colour.', payload: z.object({ itemId: RecordId, colour: z.enum(['red', 'green']) }), traits: GROUP_KIND });
const SignNamed = defineEvent({ kind: 'sign named', version: 1, intent: 'One outlet named.', payload: z.object({ outletId: OutletId }), traits: GROUP_KIND });
const Login = z.string().regex(/^[a-z0-9-]{8,64}$/).brand<'Login'>();
const BindTill = defineCommand({ kind: 'bind till', intent: 'Bind a till.', actorKinds: ['staff'], schema: z.object({ stationId: StationId, outletId: OutletId, login: Login }) });
const SetNote = defineCommand({ kind: 'set note', intent: 'Set a note.', actorKinds: ['staff'], schema: z.object({ itemId: RecordId }) });
const NameSign = defineCommand({ kind: 'name sign', intent: 'Name an outlet.', actorKinds: ['staff'], schema: z.object({ outletId: OutletId }) });
/** A till's login, by its hash: how the cloud finds the till a login signs in as. */
const tillLogins = defineProjection({
  name: 'till-logins',
  intent: 'Till logins.',
  consumes: [TillBound],
  row: z.object({ stationId: StationId, outletId: OutletId, loginHash: LoginHash }),
  query: z.object({ limit: z.number().int().min(1).max(500).default(100) }),
  keyOf: (event) => event.payload.loginHash,
  apply: (_row, event) => event.payload,
});
const tills = defineProjection({
  name: 'tills',
  intent: 'Bound tills.',
  consumes: [TillBound],
  row: z.object({ stationId: StationId, outletId: OutletId, loginHash: LoginHash }),
  query: z.object({ limit: z.number().int().min(1).max(500).default(100) }),
  keyOf: (event) => event.payload.stationId,
  apply: (_row, event) => event.payload,
});
const declared = declareFeature([BindTill, SetNote, NameSign] as const, [TillBound, NoteSet, SignNamed] as const)({
  name: 'shopfront',
  pillar: 'none',
  intent: 'A fixture.',
  commands: { 'bind till': { command: BindTill, emits: ['till bound'], refuses: [] }, 'set note': { command: SetNote, emits: ['note set'], refuses: [] }, 'name sign': { command: NameSign, emits: ['sign named'], refuses: [] } },
  events: { 'till bound': TillBound, 'note set': NoteSet, 'sign named': SignNamed },
});
const { on, define } = deciderFor<typeof declared>();
const shopfront = defineFeature(declared, {
  decider: define({
    'bind till': on('bind till', { load: () => ({}), decide: (_s, c) => accept([TillBound.emit({ stationId: c.body.stationId, outletId: c.body.outletId, loginHash: LoginHash.parse(hashOf(c.body.login)) }, {})]) }),
    'set note': on('set note', { load: () => ({}), decide: (_s, c) => accept([NoteSet.emit({ itemId: c.body.itemId }, {})]) }),
    'name sign': on('name sign', { load: () => ({}), decide: (_s, c) => accept([SignNamed.emit({ outletId: c.body.outletId }, {})]) }),
  }),
  records: [],
  projections: [tills, tillLogins],
  processes: [],
  seams: [],
  consumes: [],
  stationPass: {
    projection: tills,
    stationOf: (row) => (row as { stationId: StationId }).stationId,
    boundFilterOf: (stationId) => ({ stationId }),
    outletOf: (row) => (row as { outletId: OutletId }).outletId,
    stockLocationOf: () => null,
    seriesOf: () => 1,
    stationCodeOf: () => null,
    currentLoginOf: (row) => (row as { loginHash: string }).loginHash,
    logins: tillLogins,
    loginKeysOf: (login) => [{ key: hashOf(login), form: 'login' }],
    loginOf: (row) => ({ form: 'login', stationId: (row as { stationId: StationId }).stationId, series: 1 }),
    uploadOnlyOf: () => [],
  },
  toStations: [down(NoteSet), down(SignNamed, { outletOf: (payload) => payload.outletId })],
});
const registry = buildRegistry([shopfront, ...staffing]);

let cloud: Cloud;
let now = '2026-11-17T02:00:00.000Z';
const DEV_TOKEN = 'sync-status-dev-token';
const cloudOf = (withRegistry: typeof registry) =>
  buildCloud({ registry: withRegistry, identityKeySecret: new TextEncoder().encode('sync-test-secret'), clock: () => Instant.parse(now), staffDevToken: { token: DEV_TOKEN, staffId: ownerOfA.staffId, groupId: groupA }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
const runOn = async (target: Cloud, groupId: GroupId, kind: string, body: unknown) => {
  const owner = owners.get(groupId);
  if (owner === undefined) throw new Error(`group ${groupId} has no owner in this test`);
  const outcome = await target.runtime.execute(groupId, owner, { kind, body });
  expect(outcome).toMatchObject({ outcome: 'accepted' });
};
const run = (groupId: GroupId, kind: string, body: unknown) => runOn(cloud, groupId, kind, body);
const item = (n: number) => `0192a1b2-0000-7000-8000-00000000a00${String(n)}`;

let minted = 0;
const v7 = (prefix: string, n: number) => `0192a1b2-${prefix}-7000-8000-${n.toString(16).padStart(12, '0')}`;
/** `count` new events shaped like the group's last `kind` event, with `change` applied, appended straight to its stream. */
async function appendLike(target: Cloud, groupId: GroupId, kind: string, count: number, change: object = {}): Promise<void> {
  const like = (await target.store.readStream(groupId, 0, 1_000)).findLast((event) => event.kind === kind);
  if (like === undefined) throw new Error(`no ${kind} event`);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped so each copy is a new event the store sequences and times
  const { sequence, recordedTime, ...shape } = like;
  const copies = Array.from({ length: count }, () => {
    minted += 1;
    return { ...shape, ...change, eventId: v7('e000', minted) as typeof shape.eventId, commandId: v7('c000', minted) as typeof shape.commandId };
  });
  await target.store.withGroupStream(groupId, (tx) => tx.append(copies));
}

beforeEach(async () => {
  now = '2026-11-17T02:00:00.000Z';
  cloud = await cloudOf(registry);
  const ownerOfB = await cloud.staff.addFirstOwner({ email: 'owner@b.example', password: 'a-long-enough-password', groupId: groupB });
  if (ownerOfB.outcome !== 'added') throw new Error(`adding group B's owner was answered ${JSON.stringify(ownerOfB)}`);
  owners.set(groupA, ownerOfA);
  owners.set(groupB, { kind: 'staff', staffId: ownerOfB.staffId, role: 'owner' });
  // Both groups bind a station u1: a station id is unique only inside its group.
  await run(groupA, 'bind till', { stationId: u1, outletId: here, login: 'login-of-a-here' });
  await run(groupB, 'bind till', { stationId: u1, outletId: here, login: 'login-of-b-here' });
  await run(groupA, 'set note', { itemId: item(1) });
  await run(groupA, 'name sign', { outletId: here });
  await run(groupA, 'name sign', { outletId: there });
  await run(groupB, 'set note', { itemId: item(2) });
  await run(groupA, 'bind till', { stationId: StationId.parse('u2'), outletId: there, login: 'login-of-a-there' });
});
afterEach(async () => {
  await cloud.close();
});

const reads = { 'note set': 1, 'sign named': 1 };
const pullOn = (target: Cloud, groupId: GroupId, headers: Record<string, string>, body: unknown = { after: 0, copy: '', reads }) =>
  target.app.request(`/api/g/${groupId}/station/sync`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
const pull = (groupId: GroupId, headers: Record<string, string>, body?: unknown) => pullOn(cloud, groupId, headers, body);
type Pulled = { events: { kind: string; sequence: number; payload: { outletId?: string; itemId?: string } }[]; through: number; more: boolean; blocked: unknown; copy: string };
const pulledOn = async (target: Cloud, after: number, ask: Partial<{ reads: Record<string, number> }> = {}) =>
  (await (await pullOn(target, groupA, { station: 'login-of-a-here' }, { after, copy: '', reads, ...ask })).json()) as Pulled;
const pulled = (after: number, ask?: Partial<{ reads: Record<string, number> }>) => pulledOn(cloud, after, ask);
const headOf = (target: Cloud, groupId: GroupId) => target.store.withGroupStream(groupId, (tx) => tx.head());
const sequences = (answer: Pulled) => answer.events.map((event) => event.sequence);

describe('a station pulls the cloud', () => {
  it("answers the station's own group and outlet, and names the station and outlet the cloud holds for its login", async () => {
    const answer = await pull(groupA, { station: 'login-of-a-here' });
    expect(answer.status).toBe(200);
    const body = (await answer.json()) as { events: { kind: string; payload: { outletId?: string; itemId?: string } }[]; through: number; more: boolean; copy: string; binding: unknown };
    expect(body.events.map((event) => [event.kind, event.payload.outletId ?? event.payload.itemId])).toEqual([
      ['note set', item(1)],
      ['sign named', here],
    ]);
    expect(body).toMatchObject({ more: false, binding: { stationId: 'u1', outletId: here } });
    expect(body.through).toBe(await headOf(cloud, groupA));
    expect(body.copy).toMatch(/^[0-9a-f]{16}$/);
  });

  it("never answers another group's events, even to a station with the same id", async () => {
    const body = (await (await pull(groupB, { station: 'login-of-b-here' })).json()) as { events: { payload: { itemId?: string } }[] };
    expect(body.events.map((event) => event.payload.itemId)).toEqual([item(2)]);
  });

  it("refuses a login on another group's route, an unknown login and none, with our own typed body", async () => {
    for (const [groupId, headers] of [
      [groupB, { station: 'login-of-a-here' }],
      [groupA, { station: 'no-such-login' }],
      [groupA, {}],
    ] as const) {
      const answer = await pull(groupId, headers);
      expect(answer.status).toBe(401);
      expect(await answer.json()).toEqual({ station: 'unknown' });
    }
  });

  it('refuses a station login sent beside a staff credential: the route takes a station alone', async () => {
    const answer = await pull(groupA, { station: 'login-of-a-here', authorization: 'Bearer some-staff-token' });
    expect(answer.status).toBe(401);
    expect(await answer.json()).toEqual({ station: 'unknown' });
  });

  it('refuses a body that is not a pull', async () => {
    const answer = await pull(groupA, { station: 'login-of-a-here' }, { after: -1, reads: 'all' });
    expect(answer.status).toBe(400);
  });
});

describe("what a pull answers (station-sync.md 1.3)", () => {
  it('answers only what comes after the station\'s cursor', async () => {
    const all = await pulled(0);
    const note = all.events.find((event) => event.kind === 'note set');
    if (note === undefined) throw new Error('no note set event');
    const after = await pulled(note.sequence);
    expect(after.events.map((event) => [event.kind, event.payload.outletId])).toEqual([['sign named', here]]);
    expect(after).toMatchObject({ through: all.through, more: false, blocked: null });
  });

  it('moves `through` past a quiet stretch with no down event for the outlet, so it is not read again', async () => {
    const first = await pulled(0);
    await run(groupA, 'name sign', { outletId: there });
    await run(groupA, 'bind till', { stationId: StationId.parse('u3'), outletId: there, login: 'login-of-a-u3' });
    const quiet = await pulled(first.through);
    expect(quiet).toMatchObject({ events: [], more: false, blocked: null });
    expect(quiet.through).toBe(await headOf(cloud, groupA));
    expect(quiet.through).toBeGreaterThan(first.through);
  });

  it('answers nothing new and keeps the cursor when the stream has nothing after it', async () => {
    const head = await headOf(cloud, groupA);
    expect(await pulled(head)).toMatchObject({ events: [], through: head, more: false, blocked: null });
  });

  it('stops a full answer at its last event and says there is more; the next pull answers the rest, none twice', async () => {
    await appendLike(cloud, groupA, 'note set', MOST_PER_PULL + 2);
    const first = await pulled(0);
    expect(first.events).toHaveLength(MOST_PER_PULL);
    expect(first).toMatchObject({ through: first.events.at(-1)?.sequence, more: true, blocked: null });
    const rest = await pulled(first.through);
    expect(rest).toMatchObject({ through: await headOf(cloud, groupA), more: false, blocked: null });
    const both = [...sequences(first), ...sequences(rest)];
    expect(both).toHaveLength(MOST_PER_PULL + 4);
    expect(both).toEqual([...new Set(both)].sort((a, b) => a - b));
    expect([...first.events, ...rest.events].every((event) => event.kind === 'note set' || event.payload.outletId === here)).toBe(true);
  });

  it('sends only the kinds the app reads, and still reads through the end of the stream', async () => {
    const answer = await pulled(0, { reads: { 'note set': 1 } });
    expect(answer.events.map((event) => event.kind)).toEqual(['note set']);
    expect(answer.through).toBe(await headOf(cloud, groupA));
  });

  it('stops just before an event at a version the app cannot read, and says which', async () => {
    const newer = await cloudOf(buildRegistry([{ ...shopfront, events: { ...shopfront.events, 'note set': NoteSetV2 }, toStations: [down(NoteSetV2), down(SignNamed, { outletOf: (payload) => payload.outletId })] }, ...staffing]));
    try {
      await runOn(newer, groupA, 'bind till', { stationId: u1, outletId: here, login: 'login-of-a-here' });
      await runOn(newer, groupA, 'name sign', { outletId: here });
      await appendLike(newer, groupA, 'sign named', 1, { kind: 'note set', kindVersion: 2, payload: { itemId: item(1), colour: 'red' } });
      const at = await headOf(newer, groupA);
      await runOn(newer, groupA, 'name sign', { outletId: here });
      const answer = await pulledOn(newer, 0);
      expect(answer.events.map((event) => [event.kind, event.payload.outletId])).toEqual([['sign named', here]]);
      expect(answer).toMatchObject({ through: at - 1, more: false, blocked: { kind: 'note set', version: 2, at } });
    } finally {
      await newer.close();
    }
  });

  it('names the down set it answers from, the same on every cloud with the same down kinds and another when they change', async () => {
    const copyOn = async (target: Cloud) => {
      await runOn(target, groupA, 'bind till', { stationId: u1, outletId: here, login: 'login-of-a-here' });
      return (await pulledOn(target, 0)).copy;
    };
    const same = await cloudOf(buildRegistry([shopfront, ...staffing]));
    const fewer = await cloudOf(buildRegistry([{ ...shopfront, toStations: [down(NoteSet)] }, ...staffing]));
    try {
      const copy = (await pulled(0)).copy;
      expect(copy).toMatch(/^[0-9a-f]{16}$/);
      expect(await copyOn(same)).toBe(copy);
      expect(await copyOn(fewer)).not.toBe(copy);
    } finally {
      await same.close();
      await fewer.close();
    }
  });
});

const status = (groupId: GroupId, headers: Record<string, string>) => cloud.app.request(`/api/g/${groupId}/station/sync-status`, { headers });
type StatusRow = { stationId: string; outletId: string; state: string; lastPulledAt: string | null };
const rowsOf = async (response: Response) => ((await response.json()) as { stations: StatusRow[] }).stations;

describe("an owner sees whether each station holds its outlet's latest (station-sync.md 5)", () => {
  it('a station that never pulled is never synced; one that pulled everything is latest, with when; a later change makes it outdated until it pulls again', async () => {
    const owner = { authorization: `Bearer ${DEV_TOKEN}` };
    expect(await rowsOf(await status(groupA, owner))).toEqual([
      { stationId: 'u1', outletId: here, state: 'never synced', lastPulledAt: null },
      { stationId: 'u2', outletId: there, state: 'never synced', lastPulledAt: null },
    ]);
    const answer = (await (await pull(groupA, { station: 'login-of-a-here' })).json()) as { through: number };
    expect((await rowsOf(await status(groupA, owner)))[0]).toEqual({ stationId: 'u1', outletId: here, state: 'latest', lastPulledAt: now });
    now = '2026-11-17T02:05:00.000Z';
    await run(groupA, 'set note', { itemId: item(3) });
    expect((await rowsOf(await status(groupA, owner)))[0]).toMatchObject({ state: 'outdated', lastPulledAt: '2026-11-17T02:00:00.000Z' });
    await pull(groupA, { station: 'login-of-a-here' }, { after: answer.through, copy: '', reads });
    expect((await rowsOf(await status(groupA, owner)))[0]).toEqual({ stationId: 'u1', outletId: here, state: 'latest', lastPulledAt: now });
  });

  it('a change at another outlet leaves a station latest', async () => {
    const owner = { authorization: `Bearer ${DEV_TOKEN}` };
    await pull(groupA, { station: 'login-of-a-there' });
    await run(groupA, 'name sign', { outletId: here });
    expect((await rowsOf(await status(groupA, owner)))[1]).toMatchObject({ stationId: 'u2', state: 'latest' });
  });

  it('a change behind more of the stream than one pull reads makes a station outdated', async () => {
    const owner = { authorization: `Bearer ${DEV_TOKEN}` };
    await pull(groupA, { station: 'login-of-a-here' });
    await run(groupA, 'name sign', { outletId: there });
    await appendLike(cloud, groupA, 'sign named', 20_000);
    await run(groupA, 'set note', { itemId: item(4) });
    expect((await rowsOf(await status(groupA, owner)))[0]).toMatchObject({ stationId: 'u1', state: 'outdated' });
    // 20,000 events in and 20 pages read back: about 3 s alone, more under a full parallel run.
  }, 30_000);

  it('refuses a station login, and a request with no credential', async () => {
    expect((await status(groupA, { station: 'login-of-a-here' })).status).toBe(403);
    expect((await status(groupA, {})).status).toBe(401);
  });
});
