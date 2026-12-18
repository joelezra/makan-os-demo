import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandId, FIRST_SERIES, GroupId, RecordId, StaffId, StationId, stationStream, type Actor, type AnySeam, type Instant, type StoredEvent } from '@makan/contracts';
import { idMinter } from '../src/ids.ts';
import { dispatcher, type Dispatcher } from '../src/processes/dispatcher.ts';
import { groupRuntime, mayQuery, type GroupRuntime, type Outcome } from '../src/runtime/group-runtime.ts';
import { pgStore, pgliteSql, type Sql } from '../src/store/pg-store.ts';
import { GROUP_CURSOR_START, type Store } from '../src/store/store.ts';
import { doorbell, guestRecord, guests, outletSet, scanned, stream, visitAsks, visitRecord, visits, withBell as registry, type DoorbellAdapter } from './fixture-feature.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

/**
 * Tests here boot a fresh PGlite (WebAssembly Postgres plus migrations: 0.6 s
 * alone, several times that on a busy machine), so tests and hooks in this
 * file get 15 s, not 5 s and 10 s; a hang still goes red (vitest.config.ts).
 */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * The group runtime and the process dispatcher on fixture features (the
 * guestbook, and bell's process on the doorbell seam), the real store
 * (PGlite) and a doorbell adapter written here: what every caller of
 * `execute` and `query` relies on, end to end through one transaction.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const customer: Actor = { kind: 'customer' };
/** The group's owner (the runtime's `devOwner`). */
const staff: Actor = { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' };
const PHONE = '+60123456789';

/** Answers every ring, once per idempotency key (as an adapter that can dedupe does), until armed otherwise. */
function doorbellAdapter() {
  let armed: 'answered' | 'nobody-home' = 'answered';
  const answers = new Map<string, Awaited<ReturnType<DoorbellAdapter['answer']>>>();
  const adapter: DoorbellAdapter & { arm(scenario: typeof armed): void; readonly calls: string[] } = {
    calls: [],
    arm(scenario) {
      armed = scenario;
    },
    answer({ idempotencyKey }) {
      adapter.calls.push(idempotencyKey);
      const answer = answers.get(idempotencyKey) ?? (armed === 'answered' ? { status: 'answered' } : { status: 'unanswered', reason: 'nobody home' });
      answers.set(idempotencyKey, answer);
      return Promise.resolve(answer);
    },
  };
  return adapter;
}

let sql: Sql;
let store: Store;
let runtime: GroupRuntime;
let processes: Dispatcher;
let bell: ReturnType<typeof doorbellAdapter>;
let now: string;
let committed: string[];
const ids = idMinter();

async function compose(adapter?: DoorbellAdapter, reactTimeoutMs = 500): Promise<void> {
  const clock = () => now as Instant;
  store = pgStore(sql, { clock, identityKeySecret: new TextEncoder().encode('runtime-test-secret'), registry });
  await store.migrate();
  await store.groups.open(groupId, now as Instant);
  // The owner by configuration, as the dev token is: no staff event, so the log holds only what each test does.
  runtime = groupRuntime({ store, registry, ids, clock, devOwner: { groupId, staffId: FIXTURE_OWNER }, onCommitted: (g) => committed.push(g) });
  bell = doorbellAdapter();
  processes = dispatcher({ store, registry, runtime, ids, clock, reactTimeoutMs, warn: () => undefined, report: () => undefined, adapters: new Map<AnySeam['name'], unknown>([[doorbell.name, adapter ?? bell]]) });
}

beforeEach(async () => {
  sql = await pgliteSql();
  now = '2026-10-19T02:00:00.000Z';
  committed = [];
  await compose();
});
afterEach(async () => {
  await sql.end();
});

const accepted = (outcome: Outcome): readonly StoredEvent[] => {
  if (outcome.outcome !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(outcome)}`);
  return outcome.events;
};
const kinds = (outcome: Outcome) => accepted(outcome).map((e) => e.kind);
const payloadOf = (outcome: Outcome, kind: string) => accepted(outcome).find((e) => e.kind === kind)?.payload as Record<string, unknown>;

async function requestVisit(phone = PHONE, tag = 'poster-a'): Promise<string> {
  return String(payloadOf(await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone, tag } }), 'visit requested')['visitId']);
}
const admit = (visitId: string, name?: string) => runtime.execute(groupId, customer, { kind: 'admit guest', body: { visitId, ...(name !== undefined && { name }) } });
async function ring(): Promise<void> {
  await runtime.execute(groupId, customer, { kind: 'ring bell', body: {} });
  await processes.runOnce(groupId);
}

describe('GroupRuntime.execute', () => {
  it('one event naming the record, the phone only in the record, the projection row, and a wake', async () => {
    const outcome = await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' } });
    expect(kinds(outcome)).toEqual(['visit requested']);
    const [event] = accepted(outcome);
    expect(event).toMatchObject({ streamId: groupId, groupId, sequence: 1, actor: customer, eventTime: now, recordedTime: now });
    const visitId = RecordId.parse(payloadOf(outcome, 'visit requested')['visitId']);
    expect(visitId).toBe(event?.commandId);
    expect(await store.records.get(visitRecord, groupId, visitId)).toEqual({ phone: PHONE, tag: 'poster-a', requests: 1 });
    expect(await runtime.query(groupId, staff, 'guestbook', 'visits', { visitId })).toMatchObject({ outcome: 'rows', rows: [{ visitId, tag: 'poster-a', requests: 1 }] });
    expect(JSON.stringify(outcome)).not.toContain('123456789');
    expect(committed).toEqual([groupId]);
  });

  it('answers unknown command, invalid body, bad command id and actor not allowed without writing', async () => {
    expect(await runtime.execute(groupId, staff, { kind: 'promote guest', body: {} })).toEqual({ outcome: 'unknown command', kind: 'promote guest' });
    const invalid = await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: '12', tag: 'poster-a' } });
    expect(invalid).toMatchObject({ outcome: 'invalid', issues: [{ path: 'phone' }] });
    expect(await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' }, commandId: 'not-a-uuid' })).toMatchObject({
      outcome: 'invalid',
      issues: [{ path: 'commandId' }],
    });
    expect(await runtime.execute(groupId, customer, { kind: 'strike guest', body: { guestId: ids.commandId() } })).toEqual({ outcome: 'not allowed', actorKind: 'customer' });
    // Who may issue the kind is asked before its body is read: a body that fails the schema is still only `not allowed`.
    expect(await runtime.execute(groupId, customer, { kind: 'strike guest', body: { guestId: 1 } })).toEqual({ outcome: 'not allowed', actorKind: 'customer' });
    expect(await store.readStream(groupId, 0, 10)).toEqual([]);
    expect(committed).toEqual([]);
  });

  it('a group nobody opened takes no command: a public request there creates nothing and is only counted (R-022)', async () => {
    const madeUp = GroupId.parse('0192a1b2-0000-7000-8000-0000000000ee');
    expect(await runtime.execute(madeUp, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' } })).toEqual({ outcome: 'unknown group' });
    expect(await store.readStream(madeUp, 0, 10)).toEqual([]);
    expect(await store.groups.exists(madeUp)).toBe(false);
    expect(await store.records.holderOf(visitRecord, madeUp, { phone: PHONE })).toBeNull();
    expect(await runtime.outcomes(madeUp, { kind: 'system', process: 'audit' }, {})).toEqual({ outcome: 'rows', rows: [] });
    expect(await runtime.rejections(groupId, staff)).toEqual({ outcome: 'rows', rows: [{ reason: 'unknown group', route: 'guestbook/request-visit', windowStart: '2026-10-19T02:00:00.000Z', count: 1 }] });
    expect(committed).toEqual([]);
  });

  it('a station command sent to the cloud is refused, decided at the station, and writes nothing (RATIONALE 3.1)', async () => {
    const kiosk: Actor = { kind: 'device', stationId: StationId.parse('u1') };
    expect(await runtime.execute(groupId, kiosk, { kind: 'scan item', body: { grams: 120 } })).toEqual({ outcome: 'refused', refusal: 'decided at the station' });
    expect(await store.readStream(groupId, 0, 10)).toEqual([]);
    expect(await store.readStream(stationStream(StationId.parse('u1'), FIRST_SERIES), 0, 10)).toEqual([]);
    expect(await runtime.query(groupId, staff, 'till', 'scans', {})).toMatchObject({ outcome: 'rows', rows: [] });
    expect(committed).toEqual([]);
  });

  it('a refusal writes nothing and wakes nothing', async () => {
    expect(await admit(ids.commandId())).toEqual({ outcome: 'refused', refusal: 'unknown visit' });
    expect(await store.readStream(groupId, 0, 10)).toEqual([]);
    expect(committed).toEqual([]);
  });

  it('the same command id twice answers the same events and appends nothing (idempotent replay)', async () => {
    const commandId = ids.commandId();
    const first = await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' }, commandId });
    now = '2026-10-19T02:00:05.000Z';
    const again = await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' }, commandId });
    expect(again).toEqual(first);
    expect(await store.readStream(groupId, 0, 10)).toHaveLength(1);
  });

  it('the same command id with another body is answered invalid, not with the first answer', async () => {
    const commandId = ids.commandId();
    await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' }, commandId });
    const other = await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-b' }, commandId });
    expect(other).toEqual({ outcome: 'invalid', issues: [{ path: 'commandId', message: 'this command id names another command' }] });
    expect(await store.readStream(groupId, 0, 10)).toHaveLength(1);
  });

  describe('past its receipt (a command from before receipts, or swept after its day)', () => {
    const TAKEN = { outcome: 'invalid', issues: [{ path: 'commandId', message: 'this command id names another command' }] };
    const forget = () => store.receipts.sweep('2100-01-01T00:00:00.000Z' as Instant);

    it("a customer's command is never replayed: every anonymous customer is one issuer, and a member id is the id of its join", async () => {
      const commandId = ids.commandId();
      await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' }, commandId });
      expect(await forget()).toBe(1);
      expect(await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' }, commandId })).toEqual(TAKEN);
      expect(await store.readStream(groupId, 0, 10)).toHaveLength(1);
    });

    it("a staff member's retry replays their own events, but not under another kind", async () => {
      const commandId = ids.commandId();
      const first = await runtime.execute(groupId, staff, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' }, commandId });
      await forget();
      expect(await runtime.execute(groupId, staff, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' }, commandId })).toEqual(first);
      const visitId = String(payloadOf(first, 'visit requested')['visitId']);
      expect(await runtime.execute(groupId, staff, { kind: 'admit guest', body: { visitId }, commandId })).toEqual(TAKEN);
      expect(await store.readStream(groupId, 0, 10)).toHaveLength(1);
    });
  });

  it('records written by one decision are read by the next through the identity index; no phone reaches the log', async () => {
    const visitId = await requestVisit();
    now = '2026-10-19T02:01:00.000Z';
    expect(await requestVisit(PHONE, 'poster-b')).toBe(visitId); // one visit per phone, found by its identity
    expect(await store.records.get(visitRecord, groupId, RecordId.parse(visitId))).toEqual({ phone: PHONE, tag: 'poster-b', requests: 2 });

    const admitted = await admit(visitId, 'Aina');
    expect(kinds(admitted)).toEqual(['guest admitted']);
    const guestId = RecordId.parse(payloadOf(admitted, 'guest admitted')['guestId']);
    expect(await store.records.get(guestRecord, groupId, guestId)).toEqual({ phone: PHONE, name: 'Aina' });
    expect(await runtime.query(groupId, staff, 'guestbook', 'guests', { guestId })).toMatchObject({ outcome: 'rows', rows: [{ guestId, tag: 'poster-b', named: true, struck: false }] });
    expect(kinds(await runtime.execute(groupId, staff, { kind: 'strike guest', body: { guestId } }))).toEqual(['guest struck']);

    const digits = await sql.query<{ n: number }>("select count(*)::int as n from events where payload::text like '%123456789%' or actor::text like '%123456789%'");
    expect(digits[0]?.n).toBe(0);
  });
});

describe('GroupRuntime.query', () => {
  it('a member reads only a projection that names a member field, and only the rows holding its own id, whatever it asks for', async () => {
    const guest = async (phone: string) => RecordId.parse(payloadOf(await admit(await requestVisit(phone)), 'guest admitted')['guestId']);
    const mine = await guest('+60123456781');
    const theirs = await guest('+60123456782');
    const member = { kind: 'member', memberId: mine } as const;
    expect(mayQuery(member, guests)).toBe(true);
    expect(mayQuery(member, visits)).toBe(false);
    expect(await runtime.query(groupId, member, 'guestbook', 'guests', {})).toMatchObject({ outcome: 'rows', rows: [{ guestId: mine }] });
    expect(await runtime.query(groupId, member, 'guestbook', 'guests', { guestId: theirs })).toMatchObject({ outcome: 'rows', rows: [{ guestId: mine }] });
  });

  it('anyone reads one row of a projection read by key, naming its key; naming none, or another projection, is not allowed', async () => {
    const mine = await requestVisit('+60123456783');
    const theirs = await requestVisit('+60123456784');
    expect(mayQuery(customer, visitAsks)).toBe(false);
    expect(await runtime.query(groupId, customer, 'guestbook', 'visit-asks', { visitId: mine })).toEqual({ outcome: 'rows', rows: [{ visitId: mine, requests: 1 }], projection: visitAsks });
    expect(await runtime.query(groupId, customer, 'guestbook', 'visit-asks', { visitId: theirs })).toMatchObject({ outcome: 'rows', rows: [{ visitId: theirs }] });
    expect(await runtime.query(groupId, customer, 'guestbook', 'visit-asks', { visitId: RecordId.parse('0192a1b2-0000-7000-8000-0000000000ff') })).toMatchObject({ outcome: 'rows', rows: [] });
    expect(await runtime.query(groupId, customer, 'guestbook', 'visit-asks', {})).toMatchObject({ outcome: 'invalid' });
    expect(await runtime.query(groupId, customer, 'guestbook', 'visits', { visitId: mine })).toEqual({ outcome: 'not allowed', actorKind: 'customer' });
  });

  it('staff and system read, a customer does not; unknown projection and an invalid query are answered as such', async () => {
    expect(mayQuery(staff, guests)).toBe(true);
    expect(mayQuery({ kind: 'system', process: 'x' }, guests)).toBe(true);
    expect(mayQuery(customer, guests)).toBe(false);
    expect(await runtime.query(groupId, customer, 'guestbook', 'guests', {})).toEqual({ outcome: 'not allowed', actorKind: 'customer' });
    expect(await runtime.query(groupId, staff, 'guestbook', 'tables', {})).toEqual({ outcome: 'unknown projection', feature: 'guestbook', projection: 'tables' });
    expect(await runtime.query(groupId, staff, 'guestbook', 'guests', { limit: 0 })).toMatchObject({ outcome: 'invalid', issues: [{ path: 'limit' }] });
    expect(await runtime.query(groupId, staff, 'guestbook', 'guests', {})).toMatchObject({ outcome: 'rows', rows: [] });
  });

  it('query fields narrow the rows; limit and after page by key', async () => {
    for (const [phone, tag] of [
      ['+60123450001', 'poster-a'],
      ['+60123450002', 'poster-b'],
      ['+60123450003', 'poster-a'],
    ] as const) {
      await admit(await requestVisit(phone, tag));
    }
    const rowsOf = async (query: object) => {
      const result = await runtime.query(groupId, staff, 'guestbook', 'guests', query);
      if (result.outcome !== 'rows') throw new Error(result.outcome);
      return result.rows as readonly { guestId: string; tag: string }[];
    };
    expect((await rowsOf({ tag: 'poster-a' })).map((r) => r.tag)).toEqual(['poster-a', 'poster-a']);
    const [first, ...rest] = await rowsOf({ limit: 1 });
    expect(rest).toEqual([]);
    expect((await rowsOf({ after: first?.guestId })).length).toBe(2);
  });
});

describe('dispatcher', () => {
  const answers = async () => (await store.readStream(groupId, 0, 10)).filter((e) => e.kind === 'bell answered').map((e) => (e.payload as { answer: string }).answer);

  it('reacts once per event: a re-run from the start replays the derived command and the adapter answers nothing new', async () => {
    await ring();
    await processes.runOnce(groupId);
    expect(bell.calls).toHaveLength(1);
    await store.processCursors.set(groupId, 'answer-bell', GROUP_CURSOR_START);
    await processes.runOnce(groupId);
    expect((await store.readStream(groupId, 0, 10)).map((e) => e.kind)).toEqual(['bell rung', 'bell answered']);
    expect(new Set(bell.calls).size).toBe(1);
  });

  it('in a new group every process reacts to all of it, events recorded before its first run included', async () => {
    accepted(await runtime.execute(groupId, customer, { kind: 'ring bell', body: {} }));
    accepted(await runtime.execute(groupId, customer, { kind: 'ring bell', body: {} }));
    await processes.runOnce(groupId);
    expect(await answers()).toEqual(['answered', 'answered']);
  });

  it("a process new to a group with history starts at the group's last event: it reacts to what comes after, never to the past", async () => {
    await ring();
    await ring();
    expect(bell.calls).toHaveLength(2);
    await sql.query("delete from process_cursors where process = 'answer-bell'");
    const past = (await store.readStream(groupId, 0, 20)).length;
    processes = dispatcher({ store, registry, runtime, ids, clock: () => now as Instant, reactTimeoutMs: 500, warn: () => undefined, report: () => undefined, adapters: new Map<AnySeam['name'], unknown>([[doorbell.name, bell]]) });
    await processes.runOnce(groupId);
    expect(bell.calls).toHaveLength(2);
    expect(await store.readStream(groupId, 0, 20)).toHaveLength(past);
    await ring();
    expect(bell.calls).toHaveLength(3);
    expect(await answers()).toEqual(['answered', 'answered', 'answered']);
  });

  it('starting the processes again leaves every cursor where it is', async () => {
    await ring();
    const at = await store.processCursors.get(groupId, 'answer-bell');
    await store.processCursors.start(groupId, ['answer-bell', 'answer-scan']);
    expect(await store.processCursors.get(groupId, 'answer-bell')).toBe(at);
  });

  it('the issued command is the system actor of the process, with a command id derived from (process, event id)', async () => {
    await ring();
    const [rung, answered] = await store.readStream(groupId, 0, 10);
    expect(answered?.actor).toEqual({ kind: 'system', process: 'answer-bell' });
    expect(answered?.commandId).toBe(ids.derivedCommandId('answer-bell', rung?.eventId ?? ''));
    expect(CommandId.safeParse(answered?.commandId).success).toBe(true);
  });

  it("a customer who sends a command under the id a process will derive does not skip the process's command", async () => {
    const [rung] = accepted(await runtime.execute(groupId, customer, { kind: 'ring bell', body: {} }));
    const claimed = ids.derivedCommandId('answer-bell', rung?.eventId ?? '');
    accepted(await runtime.execute(groupId, customer, { kind: 'ring bell', body: {}, commandId: claimed }));
    await processes.runOnce(groupId);
    const answers = (await store.readStream(groupId, 0, 10)).filter((e) => e.kind === 'bell answered' && e.commandId === claimed);
    expect(answers.map((e) => e.actor)).toEqual([{ kind: 'system', process: 'answer-bell' }]);
    // The customer's retry answers only its own events under the shared id, never the process's.
    expect(kinds(await runtime.execute(groupId, customer, { kind: 'ring bell', body: {}, commandId: claimed }))).toEqual(['bell rung']);
  });

  it("an armed scenario is the adapter's answer for the next ring", async () => {
    bell.arm('nobody-home');
    await ring();
    bell.arm('answered');
    await ring();
    expect(await answers()).toEqual(['nobody home', 'answered']);
  });

  it('never blocks: an adapter that throws or outlives the timeout is answered by the fallback, and the cursor moves on', async () => {
    await sql.end();
    sql = await pgliteSql();
    let calls = 0;
    await compose(
      {
        answer: () => {
          calls += 1;
          return calls === 1 ? Promise.reject(new Error('socket hang up')) : new Promise(() => undefined);
        },
      },
      50,
    );
    await ring();
    await ring();
    expect(await answers()).toEqual(['timed out', 'timed out']);
    await processes.runOnce(groupId);
    expect(calls).toBe(2);
  });

  it("a process reads live trading only: it reacts to a station's live scan and never to a test outlet's (RATIONALE 3.4)", async () => {
    const live = { ...scanned(1), trading: { mode: 'live' } } as ReturnType<typeof scanned>;
    const test = { ...scanned(2), trading: { mode: 'test', epoch: 1 } } as ReturnType<typeof scanned>;
    expect(await store.ingest({ groupId, streamId: stream, senderClock: now as Instant, events: [live, test] })).toMatchObject({ outcome: 'accepted', cursor: 2 });
    await processes.runOnce(groupId);
    expect(bell.calls).toEqual([live.eventId]);
    expect(await answers()).toEqual(['answered']);
  });

  it("an outlet's event the cloud raises carries its outlet's trading, and a process reads what its `trading` says: `all` answers a test outlet's ring, live does not (RATIONALE 3.4)", async () => {
    const ringAt = async () => {
      const [event] = accepted(await runtime.execute(groupId, customer, { kind: 'ring at outlet', body: {} }));
      if (event === undefined) throw new Error('no ring');
      await processes.runOnce(groupId);
      return event;
    };
    const tradingOf = (event: StoredEvent) => (event as { readonly trading?: unknown }).trading;
    const live = await ringAt();
    expect(tradingOf(live)).toEqual({ mode: 'live' });
    await store.withGroupStream(groupId, async (tx) => tx.project(registry.projections(), await tx.append([{ ...outletSet('test'), groupId, streamId: groupId }])));
    const test = await ringAt();
    expect(tradingOf(test)).toEqual({ mode: 'test', epoch: 1 });
    expect((await store.readStream(groupId, 0, 10)).filter((event) => event.kind === 'outlet bell rung').map(tradingOf)).toEqual([{ mode: 'live' }, { mode: 'test', epoch: 1 }]);
    expect(bell.calls.sort()).toEqual([`all:${live.eventId}`, `all:${test.eventId}`, `live:${live.eventId}`].sort());
  });

  it('poll runs every group with events and sweeps records a day after their last write', async () => {
    const visitId = await requestVisit();
    await ring();
    await store.processCursors.set(groupId, 'answer-bell', GROUP_CURSOR_START);
    now = '2026-10-20T02:00:01.000Z';
    await processes.poll();
    expect(await store.records.get(visitRecord, groupId, RecordId.parse(visitId))).toBeNull();
    expect(new Set(bell.calls).size).toBe(1);
  });

  it('poll refreshes the heartbeat first, and a step that fails is reported while the steps after it still run', async () => {
    await requestVisit();
    const ran: string[] = [];
    const reported: string[] = [];
    const failing: Store = {
      ...store,
      heartbeat: () => (ran.push('heartbeat'), store.heartbeat()),
      groupsWithEvents: () => (ran.push('groups'), Promise.reject(new Error('groups down'))),
      outcomes: { ...store.outcomes, sweep: () => (ran.push('outcomes'), Promise.reject(new Error('outcomes down'))) },
      foldBacklog: () => (ran.push('backlog'), Promise.reject(new Error('backlog down'))),
      sweepStores: () => (ran.push('stores'), store.sweepStores()),
    };
    const polled = dispatcher({ store: failing, registry, runtime, ids, clock: () => now as Instant, reactTimeoutMs: 500, warn: () => undefined, report: (error, where) => reported.push(`${where}: ${error instanceof Error ? error.message : 'not an Error'}`), adapters: new Map<AnySeam['name'], unknown>([[doorbell.name, bell]]) });
    await sql.query("update cloud_revisions set last_seen = now() - interval '1 hour'");
    await polled.poll();
    expect(ran).toEqual(['heartbeat', 'groups', 'outcomes', 'backlog', 'stores']);
    expect(reported).toEqual([
      'dispatcher: the group runs failed and is retried on the next poll: groups down',
      'dispatcher: the outcome sweep failed and is retried on the next poll: outcomes down',
      'dispatcher: the backlog fold failed and is retried on the next poll: backlog down',
    ]);
    const [seen] = await sql.query<{ fresh: boolean }>("select bool_and(last_seen > now() - interval '1 minute') as fresh from cloud_revisions");
    expect(seen?.fresh).toBe(true);
  });
});

describe('a deferred command (R-022): a public beacon never takes the stream lock', () => {
  it('a flood of waves takes no lock and leaves one event per tag and minute, while a visit asked for in the middle of it is decided as usual', async () => {
    await requestVisit();
    const locks: string[] = [];
    const locked = store;
    store = { ...locked, withGroupStream: (g, work) => (locks.push(g), locked.withGroupStream(g, work)) };
    runtime = groupRuntime({ store, registry, ids, clock: () => now as Instant, devOwner: { groupId, staffId: FIXTURE_OWNER } });
    const wave = (tag: string) => runtime.execute(groupId, customer, { kind: 'wave', body: { tag } });
    const answers = await Promise.all([...Array.from({ length: 100 }, (_, i) => wave(i % 2 === 0 ? 'poster-a' : 'poster-b')), runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: '+60123450099', tag: 'poster-a' } })]);
    expect(answers.at(-1)).toMatchObject({ outcome: 'accepted', events: [{ kind: 'visit requested' }] });
    expect(answers.slice(0, -1).every((answer) => answer.outcome === 'accepted' && answer.events.length === 0)).toBe(true);
    expect(locks).toEqual([groupId]);
    expect(await runtime.drainInbox(groupId)).toBe(2);
    now = '2026-10-19T02:01:00.000Z';
    await wave('poster-a');
    expect(await runtime.drainInbox(groupId)).toBe(1);
    expect(await runtime.drainInbox(groupId)).toBe(0);
    const waved = (await store.readStream(groupId, 0, 100)).filter((event) => event.kind === 'waved');
    expect(waved.map((event) => [event.payload, event.eventTime])).toEqual([
      [{ tag: 'poster-a' }, '2026-10-19T02:00:00.000Z'],
      [{ tag: 'poster-b' }, '2026-10-19T02:00:00.000Z'],
      [{ tag: 'poster-a' }, '2026-10-19T02:01:00.000Z'],
    ]);
    const rows = await runtime.outcomes(groupId, staff, { kind: 'wave', limit: 500 });
    expect(rows.outcome === 'rows' && rows.rows.length).toBe(101);
    expect(rows.outcome === 'rows' && rows.rows.filter((row) => row.eventIds.length === 1).length).toBe(3);
  });

  it('a retry under the same command id adds nothing, across a minute boundary or minutes later; another command id in the same minute still dedupes', async () => {
    const wave = (commandId: string) => runtime.execute(groupId, customer, { kind: 'wave', body: { tag: 'poster-a' }, commandId });
    const tap = ids.commandId();
    now = '2026-10-19T02:00:59.000Z';
    await wave(tap);
    now = '2026-10-19T02:00:59.500Z';
    await wave(ids.commandId());
    now = '2026-10-19T02:01:20.000Z';
    await wave(tap);
    expect(await runtime.drainInbox(groupId)).toBe(1);
    now = '2026-10-19T02:02:59.000Z';
    await wave(tap);
    expect(await runtime.drainInbox(groupId)).toBe(0);
    const waved = (await store.readStream(groupId, 0, 100)).filter((event) => event.kind === 'waved');
    expect(waved.map((event) => event.eventTime)).toEqual(['2026-10-19T02:00:59.000Z']);
  });
});

describe('the command outcome log (R-002)', () => {
  const log = async (query: object = {}) => {
    const answer = await runtime.outcomes(groupId, staff, query);
    if (answer.outcome !== 'rows') throw new Error(`expected rows, got ${JSON.stringify(answer)}`);
    return answer.rows;
  };

  it('keeps every answer, newest first: accepted with its event ids and latency, refused with its refusal, and the ones decided before a decision', async () => {
    const visit = await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' } });
    now = '2026-10-19T02:00:03.000Z';
    const missing = ids.commandId();
    await admit(missing);
    await runtime.execute(groupId, staff, { kind: 'promote guest', body: {} });
    await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: '12', tag: 'poster-a' } });
    await runtime.execute(groupId, customer, { kind: 'strike guest', body: { guestId: missing } });
    const rows = await log();
    expect(rows.map((row) => row.outcome)).toEqual(['not allowed', 'invalid', 'unknown command', 'refused', 'accepted']);
    expect(rows[4]).toMatchObject({ kind: 'request visit', feature: 'guestbook', actor: customer, latencyMs: 0, eventIds: accepted(visit).map((e) => e.eventId), commandId: accepted(visit)[0]?.commandId, issuedAt: '2026-10-19T02:00:00.000Z', replayed: false });
    expect(rows[3]).toMatchObject({ kind: 'admit guest', refusal: 'unknown visit', refs: { visitId: missing }, fields: ['visitId'], decidedAt: '2026-10-19T02:00:03.000Z', eventIds: [] });
    expect(rows[2]).toMatchObject({ kind: 'unknown', feature: null, refs: {}, fields: [] });
    expect(rows[1]).toMatchObject({ invalid: ['phone'], fields: ['phone', 'tag'] });
    // Not allowed is decided before the body is read, so its row names the fields sent but holds no value of them.
    expect(rows[0]).toMatchObject({ actor: customer, fields: ['guestId'] });
    expect(rows[0]?.refs).toEqual({});
  });

  it('keeps no body: a phone or a free name never reaches a row, only the names of the fields given', async () => {
    await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a', stray: 'Siti binti Ahmad' } });
    await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: '+6012', tag: 'poster-a' } });
    const rows = await log();
    // Random ids are masked first: a UUID can hold "6012" by chance.
    expect(JSON.stringify(rows).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')).not.toMatch(/123456789|6012|Siti|poster-a/);
    expect(rows.map((row) => row.fields)).toEqual([['phone', 'tag'], ['phone', 'tag']]);
  });

  it('a retry of the same command id is logged again, marked replayed', async () => {
    const commandId = ids.commandId();
    await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' }, commandId });
    await runtime.execute(groupId, customer, { kind: 'request visit', body: { phone: PHONE, tag: 'poster-a' }, commandId });
    expect((await log()).map((row) => [row.commandId, row.replayed])).toEqual([
      [commandId, true],
      [commandId, false],
    ]);
  });

  it('a decider or database error is logged as an error with its kind, actor, refs and time, and thrown as before; no message or body reaches the row', async () => {
    await requestVisit();
    const visitId = ids.commandId();
    const failing: Store = { ...store, withGroupStream: () => Promise.reject(new Error(`connection lost while admitting ${PHONE}`)) };
    runtime = groupRuntime({ store: failing, registry, ids, clock: () => now as Instant, devOwner: { groupId, staffId: FIXTURE_OWNER } });
    now = '2026-10-19T02:00:05.000Z';
    await expect(admit(visitId, 'Siti')).rejects.toThrow('connection lost');
    const [row] = await log();
    expect(row).toMatchObject({ kind: 'admit guest', feature: 'guestbook', outcome: 'error', actor: customer, refs: { visitId }, fields: ['visitId', 'name'], refusal: null, detail: null, eventIds: [], decidedAt: '2026-10-19T02:00:05.000Z' });
    expect(JSON.stringify(row)).not.toMatch(/connection|123456789|Siti/);
  });

  it('a deferred command whose inbox write fails is logged as an error and thrown as before', async () => {
    const failing: Store = { ...store, inbox: { ...store.inbox, put: () => Promise.reject(new Error('connection lost')) } };
    runtime = groupRuntime({ store: failing, registry, ids, clock: () => now as Instant, devOwner: { groupId, staffId: FIXTURE_OWNER } });
    await expect(runtime.execute(groupId, customer, { kind: 'wave', body: { tag: 'poster-a' } })).rejects.toThrow('connection lost');
    const [row] = await log();
    expect(row).toMatchObject({ kind: 'wave', outcome: 'error', actor: customer, eventIds: [] });
  });

  it('a caller turned away before an actor existed is logged with no actor', async () => {
    await requestVisit();
    await runtime.turnAway(groupId, { kind: 'admit guest', body: { visitId: ids.commandId() } }, { outcome: 'unauthenticated', refusal: 'unknown member pass' });
    expect((await log())[0]).toMatchObject({ kind: 'admit guest', outcome: 'unauthenticated', refusal: 'unknown member pass', actor: null, fields: ['visitId'], refs: {} });
  });

  it('narrows by kind (as declared or as the CLI spells it), outcome and refusal, and pages newest first', async () => {
    await requestVisit();
    await admit(ids.commandId());
    await admit(ids.commandId());
    expect(await log({ kind: 'admit-guest' })).toHaveLength(2);
    expect(await log({ outcome: 'accepted' })).toMatchObject([{ kind: 'request visit' }]);
    expect(await log({ refusal: 'unknown visit' })).toHaveLength(2);
    const [newest] = await log({ limit: 1 });
    expect(await log({ after: newest?.position })).toMatchObject([{ kind: 'admit guest' }, { kind: 'request visit' }]);
  });

  it('an owner and the system read it (R8); an account the group never added, a member and a customer do not (an outlet manager: the staff feature recipes and tests)', async () => {
    expect(await runtime.outcomes(groupId, { kind: 'system', process: 'audit' }, {})).toMatchObject({ outcome: 'rows' });
    expect(await runtime.outcomes(groupId, staff, {})).toMatchObject({ outcome: 'rows' });
    expect(await runtime.outcomes(groupId, { kind: 'staff', staffId: StaffId.parse('01a20000-0000-7000-8000-00000000a0d2'), role: 'owner' }, {})).toEqual({ outcome: 'not allowed', actorKind: 'staff' });
    expect(await runtime.outcomes(groupId, customer, {})).toEqual({ outcome: 'not allowed', actorKind: 'customer' });
    expect(await runtime.outcomes(groupId, staff, { outcome: 'maybe' })).toMatchObject({ outcome: 'invalid' });
  });

  it('the poll deletes rows and rejection counts from more than 3 years ago, and keeps the rest', async () => {
    const fake = GroupId.parse('0192a1b2-0000-7000-8000-0000000000ff');
    await requestVisit();
    await runtime.execute(fake, staff, { kind: 'promote guest', body: {} });
    now = '2029-09-19T02:00:00.000Z';
    await admit(ids.commandId());
    now = '2029-10-19T01:59:59.000Z';
    await processes.poll();
    expect((await log()).map((row) => row.decidedAt)).toEqual(['2029-09-19T02:00:00.000Z', '2026-10-19T02:00:00.000Z']);
    expect(await runtime.rejections(groupId, staff)).toMatchObject({ rows: [{ windowStart: '2026-10-19T02:00:00.000Z' }] });
    now = '2029-10-19T02:00:01.000Z';
    await processes.poll();
    expect((await log()).map((row) => row.decidedAt)).toEqual(['2029-09-19T02:00:00.000Z']);
    expect(await runtime.rejections(groupId, staff)).toEqual({ outcome: 'rows', rows: [] });
  });

  it('a group id nobody holds writes no row (R-022): each answer for it is counted per route and hour, and the count is all a flood of made-up ids leaves', async () => {
    const fake = GroupId.parse('0192a1b2-0000-7000-8000-0000000000ff');
    for (let i = 0; i < 50; i += 1) expect(await runtime.execute(fake, staff, { kind: 'strike guest', body: { guestId: ids.commandId() } })).toEqual({ outcome: 'unknown group' });
    await runtime.execute(fake, staff, { kind: 'promote guest', body: {} });
    await runtime.turnAway(fake, { kind: 'admit guest', body: {} }, { outcome: 'unauthenticated', refusal: 'unknown session' });
    expect(await runtime.outcomes(fake, { kind: 'system', process: 'audit' }, {})).toEqual({ outcome: 'rows', rows: [] });
    expect(await runtime.rejections(groupId, staff)).toEqual({
      outcome: 'rows',
      rows: [
        { reason: 'unknown group', route: 'guestbook/admit-guest', windowStart: '2026-10-19T02:00:00.000Z', count: 1 },
        { reason: 'unknown group', route: 'guestbook/strike-guest', windowStart: '2026-10-19T02:00:00.000Z', count: 50 },
        { reason: 'unknown group', route: 'unknown', windowStart: '2026-10-19T02:00:00.000Z', count: 1 },
      ],
    });
    expect(await runtime.rejections(groupId, customer)).toEqual({ outcome: 'not allowed', actorKind: 'customer' });
  });
});
