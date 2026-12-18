import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventId, GroupId, Instant, Sequence, StationStream, buildRegistry, defineEvent, type Registry } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, type Cloud } from '@makan/cloud';
import { uploadAsStation, type StationUpload } from '@makan/cloud/testing';
import { z } from 'zod';
import { BillIssued } from '../../../bill-and-receipt/domain/index.ts';
import { KdsItemNotComing, feature as kitchen, kitchenAlerts } from '../../../kitchen-display/domain/index.ts';
import { ORGANISATION } from '../../domain/values.ts';

/** Boots PGlite and drives the cloud through HTTP: 30 s, not 5 (vitest.config.ts). */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * The cloud's ingest route as a kiosk's outbox meets it (fnb-pos
 * station-stream-epoch.md 1.4, 3.1, 10.2, 10.9): every sale lands once and in
 * order however it is resent, an append that does not fit is kept aside and
 * passed, a clash is answered loudly and books nothing, the safety stop holds
 * a stream until the owner resumes it, a test outlet's sale never counts as
 * live trading, and only the logins of the station's own series upload.
 * Driven through `cloud.app.request`, signed in with the `Station` header as
 * the cloud link sends it. Every value is synthetic.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c1001');
const STAFF = 'station-ingest-staff-token-0000000000';
const OPS = 'station-ingest-ops-token-00000000000000';
const KIOSK = 'trx-kiosk-1-login-token-000000000000';
const KIOSK_AGAIN = 'trx-kiosk-1-login-token-rebound-0000';
const KIOSK_THIRD = 'trx-kiosk-1-login-token-third-000000';
const STATION = 'trx-kiosk-1';
const STREAM = StationStream.parse(`${STATION}@1`);
const DAY_MS = 24 * 60 * 60 * 1000;
const notComing = KdsItemNotComing;

let now = '2026-11-18T04:00:00.000Z';
let cloud: Cloud;
let outletId: string;
let elsewhere: string;

const id = (block: number, n: number) => `0192a1b2-0000-7000-8000-${String(block * 100_000 + n).padStart(12, '0')}`;
const later = (ms: number) => new Date(Date.parse(now) + ms).toISOString();

interface Answer {
  readonly result: { readonly outcome: string; readonly refusal?: string; readonly events?: readonly { readonly kind: string; readonly payload: Record<string, unknown> }[]; readonly rows?: readonly Record<string, unknown>[] };
}
const asOwner = async (feature: string, name: string, body: unknown): Promise<Answer> =>
  (await (await cloud.app.request(`/api/g/${groupId}/${feature}/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', authorization: `Bearer ${STAFF}` } })).json()) as Answer;
const show = async (feature: string, projection: string, query = ''): Promise<readonly Record<string, unknown>[]> =>
  ((await (await cloud.app.request(`/api/g/${groupId}/${feature}/show/${projection}${query}`, { headers: { authorization: `Bearer ${STAFF}` } })).json()) as Answer).result.rows ?? [];
const accepted = async (feature: string, name: string, body: unknown) => {
  const answer = await asOwner(feature, name, body);
  if (answer.result.outcome !== 'accepted') throw new Error(`${name}: ${JSON.stringify(answer.result)}`);
  return answer.result.events ?? [];
};
const bind = (token: string, at = outletId) => accepted(ORGANISATION.feature, ORGANISATION.bindStation, { stationId: STATION, outletId: at, name: 'Kiosk 1', role: 'unattended', token });

type Sent = StationUpload['events'][number];
/** The kiosk's own event at `sequence` of `stream`: a kitchen alert, its own command unless `command` names another. */
function alert(sequence: number, over: Partial<Sent> = {}, stream = STREAM): Sent {
  // Each series' events have ids of their own: an id is one event, whatever stream it is in.
  const block = 1 + 2 * (Number(stream.split('@')[1]) - 1);
  return {
    kind: notComing.kind,
    kindVersion: notComing.kindVersion,
    payload: { ticketId: id(5, sequence), callNumber: 12, unit: { part: 'bowl', position: 1 }, item: id(6, sequence), why: { reason: 'out of stock', note: null } },
    eventId: id(block, sequence),
    streamId: stream,
    sequence,
    commandId: id(block + 1, sequence),
    groupId,
    outletId,
    businessDay: { date: '2026-11-18', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 },
    stationId: STATION,
    actor: { kind: 'device', stationId: STATION },
    eventTime: now,
    trading: { mode: 'live' },
    ...over,
  } as Sent;
}
/** A bill the kiosk issued under another outlet's stamp, which the cloud keeps aside unread but for its total. */
const strayBill = (sequence: number, collected: number): Sent => alert(sequence, { kind: BillIssued.kind, outletId: elsewhere, payload: { totals: { collected } } } as Partial<Sent>);

const upload = (events: readonly Sent[], over: Partial<StationUpload> = {}, login = KIOSK) => uploadAsStation(cloud, groupId, login, { streamId: STREAM, senderClock: Instant.parse(now), events, ...over });
/** A pull of the station's outlet copy, as its sync link sends it. */
const pull = (login: string) => cloud.app.request(`/api/g/${groupId}/station/sync`, { method: 'POST', body: JSON.stringify({ after: 0, copy: '', reads: {} }), headers: { 'content-type': 'application/json', station: login } });
const answerOf = async (response: Response) => ({ status: response.status, body: (await response.json()) as Record<string, unknown> });
const held = async (stream = STREAM) => cloud.store.stationStream(groupId, stream, Array.from({ length: 12 }, (_, n) => ({ sequence: Sequence.parse(n + 1), eventId: EventId.parse(id(1, n + 1)) })));
const bookedOf = async (stream = STREAM) => [...(await held(stream)).booked].map((eventId) => Number(eventId.slice(-5))).sort((a, b) => a - b);

/** A cloud running `registry` (the product's when left out), with the TRX and Orchard outlets and the kiosk bound at TRX. */
async function open(registry?: Registry): Promise<void> {
  now = '2026-11-18T04:00:00.000Z';
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('station-ingest-test-secret'), staffDevToken: { token: STAFF, staffId: FIXTURE_OWNER, groupId }, opsToken: OPS, clock: () => Instant.parse(now), ...(registry !== undefined && { registry }), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  const [brand] = await accepted(ORGANISATION.feature, ORGANISATION.setBrand, { name: 'Kampong Mala' });
  const brandId = brand?.payload['brandId'];
  outletId = String((await accepted(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: 'TRX', reportingHour: 4 }))[0]?.payload['outletId']);
  elsewhere = String((await accepted(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: 'Orchard', reportingHour: 4 }))[0]?.payload['outletId']);
  await bind(KIOSK);
}

beforeEach(() => open());
afterEach(async () => {
  await cloud.close();
});

describe('the ingest route signs in only a station login, alone, on its own streams', () => {
  it('answers an unknown login, a missing one, or one sent beside a staff credential 401 unknown, and a body that is not an upload 400', async () => {
    const plain = (headers: Record<string, string>) => cloud.app.request(`/api/g/${groupId}/station/ingest`, { method: 'POST', body: JSON.stringify({ streamId: STREAM, after: 0, senderClock: now, unsent: 0, oldestUnsentAt: null, events: [] }), headers: { 'content-type': 'application/json', ...headers } });
    expect(await answerOf(await plain({}))).toEqual({ status: 401, body: { station: 'unknown' } });
    expect(await answerOf(await plain({ station: 'a-login-nobody-was-ever-given-0000000' }))).toEqual({ status: 401, body: { station: 'unknown' } });
    expect(await answerOf(await plain({ station: KIOSK, authorization: `Bearer ${STAFF}` }))).toEqual({ status: 401, body: { station: 'unknown' } });
    expect((await plain({ station: KIOSK })).status).toBe(200);
    expect((await upload([alert(1)], { after: 1 })).status).toBe(400);
    expect((await upload([alert(1), alert(3)])).status).toBe(400);
  });

  it('takes at most 200 envelopes an upload, and answers a bad upload at most 20 issues, booking nothing', async () => {
    expect(await answerOf(await upload(Array.from({ length: 201 }, (_, n) => alert(n + 1))))).toEqual({ status: 400, body: { issues: [{ path: 'events', message: expect.stringContaining('200') as unknown }] } });
    const allBad = await answerOf(await upload(Array.from({ length: 200 }, (_, n) => ({ ...alert(n + 1), sequence: 'three' }) as unknown as Sent)));
    expect(allBad.status).toBe(400);
    expect(allBad.body['issues']).toHaveLength(20);
    expect(await bookedOf()).toEqual([]);
  });

  it('the old route is gone, and an upload of another group is refused whole', async () => {
    expect((await cloud.app.request('/api/ingest', { method: 'POST', body: '{}' })).status).toBe(404);
    expect(await answerOf(await upload([alert(1, { groupId: GroupId.parse('0192a1b2-0000-7000-8000-0000000c1002') })]))).toMatchObject({ status: 422 });
    expect(await bookedOf()).toEqual([]);
  });

  it('refuses whole an upload that carries an event no station raises, booking and projecting nothing of it', async () => {
    const group = { outletId: undefined, businessDay: undefined, stationId: undefined, trading: undefined };
    const flip = alert(2, { ...group, kind: 'outlet set', kindVersion: 1, payload: { outletId, brandId: id(7, 1), name: 'TRX', reportingHour: 4, trading: 'test' } });
    const resume = alert(2, { ...group, kind: 'held stream resumed', kindVersion: 1, payload: { stationId: STATION, stream: STREAM, reason: 'A reason the owner never gave' } });
    const unknown = alert(2, { kind: 'a kind nobody declares', kindVersion: 1 });
    for (const forged of [flip, resume, unknown]) {
      const answer = await answerOf(await upload([alert(1), forged]));
      expect(answer.status).toBe(422);
      expect(answer.body['refused']).toMatch(/no station raises/);
    }
    expect(await bookedOf()).toEqual([]);
    expect((await held()).cursor).toBe(0);
    expect(await show(ORGANISATION.feature, 'kept-aside-events', `?stream=${STREAM}`)).toEqual([]);
    const trx = (await show(ORGANISATION.feature, 'outlets')).find((row) => row['outletId'] === outletId);
    expect(trx).toMatchObject({ name: 'TRX' });
    expect(trx).not.toHaveProperty('trading');
  });

  it("answers another station's stream, or a later series than its own, 403 not its stream", async () => {
    expect(await answerOf(await upload([], { streamId: StationStream.parse('trx-kiosk-2@1'), after: 0 }))).toEqual({ status: 403, body: { station: 'not its stream' } });
    expect(await answerOf(await upload([], { streamId: StationStream.parse(`${STATION}@2`), after: 0 }))).toEqual({ status: 403, body: { station: 'not its stream' } });
  });

  it("lets a replaced kiosk's login send its own series' stream for 7 days and nothing else, nor pull, then 401 login expired; a second reset keeps the first series' days", async () => {
    await bind(KIOSK_AGAIN);
    const second = StationStream.parse(`${STATION}@2`);
    now = later(6 * DAY_MS);
    expect(await answerOf(await upload([alert(1)]))).toMatchObject({ status: 200, body: { cursor: 1 } });
    expect(await answerOf(await upload([], { streamId: second, after: 0 }))).toEqual({ status: 403, body: { station: 'replaced' } });
    // It signs in as nothing: it can neither sell nor pull.
    expect(await answerOf(await pull(KIOSK))).toEqual({ status: 401, body: { station: 'unknown' } });
    expect((await pull(KIOSK_AGAIN)).status).toBe(200);
    expect(await answerOf(await upload([alert(1, {}, second)], { streamId: second }, KIOSK_AGAIN))).toMatchObject({ status: 200, body: { cursor: 1 } });
    await bind(KIOSK_THIRD);
    expect(await answerOf(await upload([alert(2)]))).toMatchObject({ status: 200, body: { cursor: 2 } });
    expect(await answerOf(await upload([alert(2, {}, second)], { streamId: second }, KIOSK_AGAIN))).toMatchObject({ status: 200, body: { cursor: 2 } });
    expect(await answerOf(await upload([], { streamId: StationStream.parse(`${STATION}@3`), after: 0 }, KIOSK_AGAIN))).toEqual({ status: 403, body: { station: 'replaced' } });
    // The first series' 7 days ended a second ago; the second series' go on.
    now = later(DAY_MS + 1000);
    expect(await answerOf(await upload([alert(3)]))).toEqual({ status: 401, body: { station: 'login expired' } });
    expect(await bookedOf()).toEqual([1, 2]);
    expect(await answerOf(await upload([alert(3, {}, second)], { streamId: second }, KIOSK_AGAIN))).toMatchObject({ status: 200, body: { cursor: 3 } });
  });

  it('an unbound kiosk sends nothing from that moment, with no 7 days, as a login that never existed', async () => {
    expect(await answerOf(await upload([alert(1)]))).toMatchObject({ status: 200, body: { cursor: 1 } });
    await accepted(ORGANISATION.feature, 'unbind-station', { stationId: STATION, outletId, reason: 'The kiosk was stolen overnight' });
    expect(await answerOf(await upload([alert(2)]))).toEqual({ status: 401, body: { station: 'unknown' } });
    expect(await bookedOf()).toEqual([1]);
  });
});

describe('every sale lands once and in order', () => {
  it('books a resend once and holds a gap until what comes before it lands', async () => {
    expect(await answerOf(await upload([alert(1), alert(2)]))).toEqual({ status: 200, body: { cursor: 2, serverClock: now, storeRestoreNumber: 0 } });
    expect(await answerOf(await upload([alert(1), alert(2)]))).toEqual({ status: 200, body: { cursor: 2, serverClock: now, storeRestoreNumber: 0 } });
    expect(await answerOf(await upload([alert(4)]))).toEqual({ status: 200, body: { cursor: 2, serverClock: now, storeRestoreNumber: 0, gap: true } });
    expect(await answerOf(await upload([alert(3), alert(4)]))).toEqual({ status: 200, body: { cursor: 4, serverClock: now, storeRestoreNumber: 0 } });
    expect(await bookedOf()).toEqual([1, 2, 3, 4]);
  });

  it('another event at a sequence the cloud holds is answered loudly, 422, and books nothing of its batch, however often it is sent', async () => {
    expect(await answerOf(await upload([alert(1), alert(2)]))).toMatchObject({ status: 200, body: { cursor: 2 } });
    // A copied store: its own events at 2 and 3.
    const copied = [alert(2, { eventId: EventId.parse(id(9, 2)) }), alert(3, { eventId: EventId.parse(id(9, 3)) })];
    expect(await answerOf(await upload(copied))).toEqual({ status: 422, body: { refused: 'sequence held by another event', at: 2, cursor: 2 } });
    expect(await answerOf(await upload(copied))).toEqual({ status: 422, body: { refused: 'sequence held by another event', at: 2, cursor: 2 } });
    expect(await bookedOf()).toEqual([1, 2]);
    expect((await held()).cursor).toBe(2);
  });
});

describe('an append that does not fit is kept aside, and the safety stop', () => {
  it("keeps aside whole an append of another outlet or another trading stamp, reads its bill's money and day, and passes it so the next sales land at once; a resend changes nothing", async () => {
    const test = alert(3, { trading: { mode: 'test', epoch: 1 } });
    const batch = [alert(1), strayBill(2, 1250), test, alert(4)];
    expect(await answerOf(await upload(batch))).toEqual({ status: 200, body: { cursor: 4, serverClock: now, storeRestoreNumber: 0 } });
    expect(await answerOf(await upload(batch))).toEqual({ status: 200, body: { cursor: 4, serverClock: now, storeRestoreNumber: 0 } });
    expect(await bookedOf()).toEqual([1, 4]);
    const kept = await show(ORGANISATION.feature, 'kept-aside-events', `?stream=${STREAM}`);
    expect(kept.map((row) => [row['fromSequence'], row['why'], row['money'], row['soldOn'], row['shelvedOn']]).sort()).toEqual([
      [2, 'does not fit', { sen: 1250, currency: 'MYR' }, '2026-11-18', '2026-11-18'],
      [3, 'does not fit', null, null, '2026-11-18'],
    ]);
    expect(await show(ORGANISATION.feature, 'held-streams')).toMatchObject([{ stream: STREAM, held: false, keptAsideToday: 2 }]);
  });

  it('holds the stream back at the fourth misfit of one business day, keeps its later sales waiting, and takes them once the owner resumes it; a new day counts again', async () => {
    const misfits = [2, 3, 4].map((n) => strayBill(n, 100 * n));
    expect(await answerOf(await upload([alert(1), ...misfits]))).toMatchObject({ status: 200, body: { cursor: 4 } });
    // The fourth: the stream waits behind it, with the sale after it.
    expect(await answerOf(await upload([strayBill(5, 500), alert(6)]))).toEqual({ status: 422, body: { refused: 'held back' } });
    expect(await answerOf(await upload([strayBill(5, 500), alert(6)]))).toEqual({ status: 422, body: { refused: 'held back' } });
    expect(await bookedOf()).toEqual([1]);
    expect(await show(ORGANISATION.feature, 'held-streams')).toMatchObject([{ stream: STREAM, held: true, heldAt: now, keptAsideToday: 3 }]);
    expect((await asOwner(ORGANISATION.feature, 'resume-held-stream', { stream: STREAM, reason: 'short' })).result).toMatchObject({ outcome: 'refused', refusal: 'reason missing' });
    expect((await asOwner(ORGANISATION.feature, 'resume-held-stream', { stream: STREAM, reason: '  The Orchard stamp was a set-up slip, fixed now  ' })).result.events).toMatchObject([{ kind: 'held stream resumed', payload: { reason: 'The Orchard stamp was a set-up slip, fixed now' } }]);
    expect((await asOwner(ORGANISATION.feature, 'resume-held-stream', { stream: STREAM, reason: 'The Orchard stamp was a set-up slip' })).result).toMatchObject({ outcome: 'refused', refusal: 'not held back' });
    expect(await answerOf(await upload([strayBill(5, 500), alert(6)]))).toMatchObject({ status: 200, body: { cursor: 6 } });
    expect(await bookedOf()).toEqual([1, 6]);
    // Three more the same day are kept; the next day starts its own count.
    expect(await answerOf(await upload([strayBill(7, 700), strayBill(8, 800)]))).toMatchObject({ status: 200, body: { cursor: 8 } });
    expect(await answerOf(await upload([strayBill(9, 900)]))).toEqual({ status: 422, body: { refused: 'held back' } });
    await accepted(ORGANISATION.feature, 'resume-held-stream', { stream: STREAM, reason: 'Checked with the outlet manager' });
    now = later(DAY_MS);
    expect(await answerOf(await upload([strayBill(9, 900), strayBill(10, 1000), strayBill(11, 1100)]))).toMatchObject({ status: 200, body: { cursor: 11 } });
    expect(await show(ORGANISATION.feature, 'held-streams')).toMatchObject([{ held: false, keptAsideToday: 3, shelvedOn: '2026-11-19' }]);
  });
});

describe('an append is kept aside whole, however the outbox cuts its uploads', () => {
  /** The kiosk's outbox: from where the cloud holds the stream, `size` events an upload, saying how many it still holds past them. */
  const sendAll = async (events: readonly Sent[], size: number) => {
    for (;;) {
      const { cursor } = await held();
      const unsent = events.filter((event) => event.sequence > cursor);
      if (unsent.length === 0) return;
      const answer = await answerOf(await upload(unsent.slice(0, size), { after: cursor, unsent: Math.max(0, unsent.length - size) }));
      if (answer.status !== 200 || Number(answer.body['cursor']) <= cursor) throw new Error(`the cloud took nothing past #${String(cursor)}: ${JSON.stringify(answer)}`);
    }
  };

  it('keeps aside once, and counts once toward the safety stop, an append an upload cuts in two', async () => {
    // One command's two events, a stray bill and its kitchen alert, the outbox's cut between them.
    const together = { commandId: alert(2).commandId, outletId: elsewhere } as Partial<Sent>;
    const stream = [alert(1), alert(2, { ...together, kind: BillIssued.kind, payload: { totals: { collected: 1250 } } }), alert(3, together), alert(4)];
    await sendAll(stream, 2);
    expect(await bookedOf()).toEqual([1, 4]);
    expect(await show(ORGANISATION.feature, 'kept-aside-events', `?stream=${STREAM}`)).toMatchObject([{ fromSequence: 2, throughSequence: 3, money: { sen: 1250, currency: 'MYR' } }]);
    expect(await show(ORGANISATION.feature, 'held-streams')).toMatchObject([{ stream: STREAM, held: false, keptAsideToday: 1 }]);
  });

  it('keeps aside, with no money, a bill of an older version whose body does not read, where the cloud reads only a newer one; a resend is answered the same', async () => {
    // A cloud that reads bills at a version 2, upcast from the kiosk's version 1.
    const Collected = z.object({ totals: z.object({ collected: z.number().int() }) });
    const BillIssuedV2 = defineEvent({ kind: BillIssued.kind, version: 2, intent: 'A bill, as a newer cloud reads it.', payload: Collected, traits: BillIssued.traits, upcast: { 1: (older) => ({ totals: { collected: (older as z.infer<typeof Collected>).totals.collected } }) } });
    const features = cloud.registry.features.map((feature) =>
      Object.values(feature.events).includes(BillIssued) ? { ...feature, events: { ...feature.events, [`${BillIssued.kind} 2`]: BillIssuedV2 }, uploadSales: [{ kind: BillIssuedV2, senOf: (payload: unknown) => Collected.parse(payload).totals.collected }] } : feature,
    );
    await cloud.close();
    await open(buildRegistry(features));
    const unreadable = alert(2, { kind: BillIssued.kind, outletId: elsewhere, payload: { receipt: 'not a bill' } } as Partial<Sent>);
    expect(await answerOf(await upload([alert(1), unreadable]))).toEqual({ status: 200, body: { cursor: 2, serverClock: now, storeRestoreNumber: 0 } });
    expect(await answerOf(await upload([alert(1), unreadable]))).toEqual({ status: 200, body: { cursor: 2, serverClock: now, storeRestoreNumber: 0 } });
    expect(await show(ORGANISATION.feature, 'kept-aside-events', `?stream=${STREAM}`)).toMatchObject([{ fromSequence: 2, throughSequence: 2, money: null, soldOn: null }]);
  });
});

describe('a restored cloud tells its kiosks, so they send again what it lost (tools/tla/station-upload finding 2)', () => {
  const raise = (authorization: string) => cloud.app.request('/api/ops/store-restore-number', { method: 'POST', headers: { authorization } });
  const restoreNumberOf = (body: Record<string, unknown>) => body['storeRestoreNumber'];

  it("names the store restore number in every upload and pull answer, and only the ops token raises it, past every one it named before", async () => {
    const first = await answerOf(await upload([alert(1)]));
    expect(first).toMatchObject({ status: 200, body: { cursor: 1, storeRestoreNumber: 0 } });
    expect(restoreNumberOf((await answerOf(await pull(KIOSK))).body)).toBe(0);
    expect((await raise(`Bearer ${STAFF}`)).status).toBe(401);
    expect((await raise('Ops a-token-that-is-not-the-ops-token-000')).status).toBe(401);
    expect(restoreNumberOf((await answerOf(await pull(KIOSK))).body)).toBe(0);
    const raised = await answerOf(await raise(`Ops ${OPS}`));
    expect(raised).toEqual({ status: 200, body: { storeRestoreNumber: Date.parse(now) } });
    expect(await answerOf(await upload([alert(1), alert(2)]))).toMatchObject({ status: 200, body: { cursor: 2, storeRestoreNumber: Date.parse(now) } });
    expect(restoreNumberOf((await answerOf(await pull(KIOSK))).body)).toBe(Date.parse(now));
    const again = await answerOf(await raise(`Ops ${OPS}`));
    expect(again).toEqual({ status: 200, body: { storeRestoreNumber: Date.parse(now) + 1 } });
  });
});

describe("a test outlet's sales never count as live trading", () => {
  it('books a test sale at a test outlet for the views that read test trading, and none that reads live; a live stamp there is kept aside', async () => {
    const [brand] = await accepted(ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KM Test brand' });
    const testOutlet = String((await accepted(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId: brand?.payload['brandId'], name: 'KM Test', reportingHour: 4, trading: 'test' }))[0]?.payload['outletId']);
    const kiosk = StationStream.parse('km-test-kiosk@1');
    await accepted(ORGANISATION.feature, ORGANISATION.bindStation, { stationId: 'km-test-kiosk', outletId: testOutlet, name: 'Test kiosk', role: 'unattended', token: 'km-test-kiosk-login-token-0000000000' });
    const at = (sequence: number, trading: Sent['trading']) => alert(sequence, { streamId: kiosk, stationId: 'km-test-kiosk', actor: { kind: 'device', stationId: 'km-test-kiosk' }, outletId: testOutlet, trading } as Partial<Sent>, kiosk);
    const sent = await uploadAsStation(cloud, groupId, 'km-test-kiosk-login-token-0000000000', { streamId: kiosk, senderClock: Instant.parse(now), events: [at(1, { mode: 'test', epoch: 1 }), at(2, { mode: 'live' })] });
    expect(await answerOf(sent)).toMatchObject({ status: 200, body: { cursor: 2 } });
    expect(await show(ORGANISATION.feature, 'kept-aside-events', `?stream=${kiosk}`)).toMatchObject([{ fromSequence: 2, why: 'does not fit' }]);
    // The kitchen alerts read the test outlet's current test trading too: a station's working view (the store's contract proves a live-only view never folds it).
    expect((await show(kitchen.name, kitchenAlerts.name)).map((row) => row['ticketId'])).toContain(id(5, 1));
  });
});
