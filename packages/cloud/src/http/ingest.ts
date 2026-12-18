import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { GroupId, Instant, MOST_EVENTS_IN_AN_UPLOAD, Sequence, StationStream, StoredEventWire, deriveCommandId, marketOfTimezone, uploadRight, type Actor, type AnyEventKind, type EventId, type Registry, type StationUploadJoin, type UploadGrant, type UploadStreamState, type StoreRestoreNumber } from '@makan/contracts';
import { STATION_HEADER } from '../auth/actor.ts';
import { tradingAt } from '../trading.ts';
import { stationLoginOf, type StationLogin } from '../auth/station-login.ts';
import { MAX_ISSUES, type GroupRuntime } from '../runtime/group-runtime.ts';
import { EnvelopeRefused, type IngestAck, type KeptAside, type SequencedEvent, type Store } from '../store/store.ts';

/** The most envelopes one upload carries (station-stream-epoch.md 10.6); a station with more sends them in turn. */
export const MAX_INGEST_EVENTS = MOST_EVENTS_IN_AN_UPLOAD;

/** The largest upload body: 200 envelopes of a full bill each fit with room to spare. */
export const INGEST_BODY_MOST_BYTES = 2 * 1024 * 1024;

const INGEST_PATH = /^\/api\/g\/[^/]+\/station\/ingest$/;

/** Whether a request is an upload: its body may be larger than another command's. */
export function isStationIngest(method: string, path: string): boolean {
  return method === 'POST' && INGEST_PATH.test(path);
}

/** The system process the ingest route issues its records as. */
const SYSTEM: Actor = { kind: 'system', process: 'station ingest' };

const Cursor = z.union([Sequence, z.literal(0)]);

/**
 * The body of an upload, in the words of the station's `StreamBatch`
 * (kit/delivery.ts): a contiguous run of one stream after `after`, the
 * station's clock as it sent it, and how much it still holds unsent past it.
 */
const IngestWire = z.object({
  streamId: StationStream,
  after: Cursor,
  senderClock: Instant,
  unsent: z.number().int().min(0),
  oldestUnsentAt: Instant.nullable(),
  events: z.array(StoredEventWire.omit({ recordedTime: true })).max(MAX_INGEST_EVENTS),
});
export type Upload = z.infer<typeof IngestWire>;
type Sent = Upload['events'][number];

/** A command's answer as a log line names it: the outcome and the refusal, never a body that may hold personal values (E06). */
const answered = (outcome: { readonly outcome: string; readonly refusal?: string }): string => (outcome.refusal === undefined ? outcome.outcome : `${outcome.outcome} (${outcome.refusal})`);

export interface StationIngestDeps {
  readonly registry: Registry;
  readonly store: Pick<Store, 'ingest' | 'stationStream' | 'keepAside' | 'projections' | 'storeRestoreNumber'>;
  readonly runtime: Pick<GroupRuntime, 'execute'>;
  readonly clock: () => Instant;
  /** The group's stream took station events: its processes may react now (best effort; the dispatcher's poll catches a missed one). */
  readonly ingested?: (groupId: GroupId) => void;
}

type Held = { readonly cursor: Sequence | 0; readonly serverClock: Instant; readonly storeRestoreNumber: StoreRestoreNumber };

/** The ingest route's answer to an upload it let in, as the route sends it. */
export type UploadAnswer =
  | { readonly status: 200; readonly body: Held | (Held & { readonly gap: true }) }
  | { readonly status: 422; readonly body: { readonly refused: 'sequence held by another event'; readonly at: Sequence; readonly cursor: Sequence | 0 } | { readonly refused: 'held back' } };

/** An upload let in: the stream's group, the login's grant (`uploadRight` already let it send this stream) and the hash it is kept under. */
export interface LetIn {
  readonly groupId: GroupId;
  readonly grant: UploadGrant;
  readonly loginHash: string;
  readonly sent: Upload;
}

/**
 * POST /api/g/:groupId/station/ingest   header `Station: <login>`, alone
 * body { streamId, after, senderClock, unsent, oldestUnsentAt, events }
 *
 * The station outbox's destination (ADR 0012 D3, D4; fnb-pos
 * station-stream-epoch.md 10.2, 10.9). Each event of a stream lands once, in
 * order, whatever the kiosk resends:
 *
 * - 200 `{ cursor, serverClock, storeRestoreNumber }`: the cloud has dealt with the stream
 *   through `cursor` (booked, or kept aside); `gap: true` when the batch
 *   started past it, nothing taken: resend from `cursor`. While `unsent`
 *   says the station holds more, the append the batch ends on may go on past
 *   it, so `cursor` stops before it and the next batch brings it whole.
 * - 422 `{ refused: 'sequence held by another event', at, cursor }`: the
 *   cloud holds `at` under another event id (a copied store or a defect). The
 *   batch from `at` is kept aside as it came, never booked.
 * - 422 `{ refused: 'held back' }`: the safety stop holds the stream until the
 *   owner resumes it. 422 `{ refused }` with another reason: an envelope the
 *   cloud does not take (an unknown kind, an id held elsewhere).
 * - 401 `{ station: 'unknown' }` or `{ station: 'login expired' }`; 403
 *   `{ station: 'replaced' }` for an upload-only login on any stream but its
 *   own series', `{ station: 'not its stream' }` for another station's or a
 *   later series'. 400: the body is not an upload.
 *
 * An append that does not fit its stream (another station or outlet, or a
 * trading stamp its outlet does not trade in) is kept aside whole and the
 * cursor moves past it, so the kiosk's later sales land at once.
 */
export function mountStationIngestRoute(app: Hono, deps: StationIngestDeps): void {
  if (deps.registry.stationUpload() === undefined) throw new Error('the ingest route needs the feature that keeps uploads aside');
  app.post('/api/g/:groupId/station/ingest', async (c) => {
    const groupId = GroupId.safeParse(c.req.param('groupId'));
    const login = c.req.header(STATION_HEADER)?.trim();
    const alone = c.req.header('authorization') === undefined && c.req.header('cookie') === undefined;
    const found: StationLogin = groupId.success && login !== undefined && login !== '' && alone ? await stationLoginOf(deps, groupId.data, login) : { refused: 'unknown' };
    if (!groupId.success || 'refused' in found) return c.json({ station: 'unknown' }, 401);
    const parsed = IngestWire.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return issues(c, parsed.error.issues);
    const sent = parsed.data;
    if (!sent.events.every((event, index) => event.streamId === sent.streamId && event.sequence === sent.after + index + 1)) {
      return issues(c, [{ path: ['events'], message: `the events must be ${sent.streamId}'s, one after another from #${String(sent.after + 1)}` }]);
    }
    const right = uploadRight(found.grant, sent.streamId, deps.clock());
    if (!right.ok) {
      if (right.refused === 'login expired') return c.json({ station: 'login expired' }, 401);
      return c.json({ station: right.refused === 'replaced' ? 'replaced' : 'not its stream' }, 403);
    }
    try {
      const answer = await answerUpload(deps, { groupId: groupId.data, ...found, sent });
      return c.json(answer.body, answer.status);
    } catch (error) {
      if (error instanceof EnvelopeRefused) return c.json({ refused: error.message }, 422);
      throw error;
    }
  });
}

function issues(c: Context, found: readonly { readonly path: readonly PropertyKey[]; readonly message: string }[]): Response {
  return c.json({ issues: found.slice(0, MAX_ISSUES).map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message })) }, 400);
}

const NO_STATE: UploadStreamState = { held: false, keptAsideToday: 0, shelvedOn: null };

/** An event's payload as `kind` reads it: as sent at its version, else parsed by the version it was sent at before it is upcast; undefined when it does not parse there or no upcaster reads its version, so a body that does not read gives no money, never an error. */
function payloadAs(registry: Registry, kind: AnyEventKind, event: Sent): unknown {
  if (event.kindVersion === kind.kindVersion) return event.payload;
  const sent = registry.eventKind(event.kind, event.kindVersion)?.event.payload.safeParse(event.payload);
  return sent?.success === true ? kind.upcast[event.kindVersion]?.(sent.data) : undefined;
}

/** One command's events: the cloud keeps a misfit aside whole, never half an append. */
function appendsOf(events: readonly Sent[]): Sent[][] {
  const appends: Sent[][] = [];
  for (const event of events) {
    const last = appends.at(-1);
    if (last?.[0]?.commandId === event.commandId) last.push(event);
    else appends.push([event]);
  }
  return appends;
}

/** A run's first and last sequence and first event: every run holds one at least. */
function spanOf(run: readonly Sent[]): { readonly from: Sequence; readonly through: Sequence; readonly first: EventId } {
  const [first] = run;
  const last = run.at(-1);
  if (first === undefined || last === undefined) throw new Error('a run holds at least one event');
  return { from: first.sequence, through: last.sequence, first: first.eventId };
}

/**
 * One upload of one stream the login may send, dealt with append by append:
 * the route's own path after its checks, and the CLI's emulated cloud's.
 * Throws `EnvelopeRefused` for an envelope the store does not take.
 */
export async function answerUpload(deps: StationIngestDeps, upload: LetIn): Promise<UploadAnswer> {
  const join = deps.registry.stationUpload();
  if (join === undefined) throw new Error('the ingest route needs the feature that keeps uploads aside');
  const stranger = upload.sent.events.find((event) => event.groupId !== upload.groupId);
  if (stranger !== undefined) throw new EnvelopeRefused(`event ${stranger.eventId} names group ${stranger.groupId}, not the uploading station's`);
  const foreign = upload.sent.events.find((event) => deps.registry.eventKind(event.kind, event.kindVersion)?.event.traits.stationRaised !== true);
  if (foreign !== undefined) throw new EnvelopeRefused(`event ${foreign.eventId} is a '${foreign.kind}' v${String(foreign.kindVersion)}, which no station raises`);
  const answer = await streamIngest(deps, join, upload);
  deps.ingested?.(upload.groupId);
  return answer;
}

async function streamIngest(deps: StationIngestDeps, join: StationUploadJoin, upload: LetIn): Promise<UploadAnswer> {
  const { groupId, grant, loginHash, sent } = upload;
  const stream = sent.streamId;
  const sales = deps.registry.uploadSales();
  // The wire schema parsed every envelope field; the kind's traits are checked by the store.
  const sequenced = (events: readonly Sent[]) => events as unknown as readonly SequencedEvent[];

  const stateOf = async (): Promise<UploadStreamState> => {
    const row = await deps.store.projections.get(join.streams, groupId, stream);
    return row === undefined ? NO_STATE : join.stateOf(row);
  };

  /** What a run is worth (station-stream-epoch.md 10.9): its bills' amounts in the currency of their zone, and the business day they were sold on; no money when a bill does not read. */
  const worthOf = (run: readonly Sent[]): { readonly money: { readonly sen: number; readonly currency: string } | null; readonly soldOn: string | null } => {
    let sen: number | null = null;
    let currency: string | null = null;
    let soldOn: string | null = null;
    for (const event of run) {
      const sale = sales.find((one) => one.kind.kind === event.kind);
      if (sale === undefined) continue;
      const payload = payloadAs(deps.registry, sale.kind, event);
      const amount = payload === undefined ? null : sale.senOf(payload);
      if (amount === null || event.businessDay === undefined) return { money: null, soldOn: null };
      const code = marketOfTimezone(event.businessDay.timezone).currency.code;
      if (currency !== null && code !== currency) return { money: null, soldOn: null };
      sen = (sen ?? 0) + amount;
      currency = code;
      soldOn ??= event.businessDay.date;
    }
    return { money: sen === null || currency === null ? null : { sen, currency }, soldOn };
  };

  /** Record a misfit kept aside: once per kept-aside id and safety-stop count, so a resend replays it and a resumed stream decides it again. Answers whether it was kept aside, or held back by the safety stop instead. */
  const recordKept = async (run: readonly Sent[], state: UploadStreamState): Promise<boolean> => {
    const { from, through, first } = spanOf(run);
    const { money, soldOn } = worthOf(run);
    const body = { stream, fromSequence: from, throughSequence: through, eventIds: run.map((event) => event.eventId), why: 'does not fit', money, soldOn };
    const keptAsideId = join.keptAsideIdOf(stream, from, first);
    const kind = join.keepAside.kind;
    const outcome = await deps.runtime.execute(groupId, SYSTEM, { kind, body, commandId: deriveCommandId(kind, `${keptAsideId}\n${String(state.keptAsideToday)}\n${state.shelvedOn ?? ''}`) });
    // Decided against the stream's own rows, so anything but an acceptance is a defect: thrown, and the kiosk's resend tries again.
    if (outcome.outcome !== 'accepted') throw new Error(`station ingest: '${kind}' for ${stream} was answered ${answered(outcome)}`);
    return (await deps.store.projections.get(join.keptAside, groupId, keptAsideId)) !== undefined;
  };

  const keepBodies = (run: readonly Sent[], why: KeptAside['why'], cursorTo?: Sequence) =>
    deps.store.keepAside({ groupId, streamId: stream, why, events: sequenced(run), senderClock: sent.senderClock, loginHash, ...(cursorTo !== undefined && { cursorTo }) });

  /** Whether an event fits its stream's binding: its own station and outlet, and a trading stamp the outlet trades in (an outlet event carries one always). */
  const fitting = async (): Promise<(event: Sent) => boolean> => {
    const trades = grant.outletId === null ? undefined : await tradingAt(deps, groupId, grant.outletId);
    return (event) => {
      if (event.stationId !== grant.stationId) return false;
      if (event.outletId !== undefined && event.outletId !== grant.outletId) return false;
      const { trading } = event;
      if (trading === undefined) return event.outletId === undefined;
      if (trades === undefined || trading.mode !== trades.mode) return false;
      return trading.mode === 'live' || (trades.mode === 'test' && trading.epoch === trades.epoch);
    };
  };

  /** A clash at `at`: the batch from there kept aside as it came, never booked; the cursor stays, since the cloud holds `at` under another event. */
  const clash = async (ack: Extract<IngestAck, { outcome: 'conflict' }>): Promise<UploadAnswer> => {
    const { booked } = await deps.store.stationStream(groupId, stream, sent.events);
    const rest = sent.events.filter((event) => event.sequence >= ack.at && !booked.has(event.eventId));
    if (rest.length > 0) await keepBodies(rest, 'sequence conflict');
    return { status: 422, body: { refused: 'sequence held by another event', at: ack.at, cursor: ack.cursor } };
  };

  /** An append that does not fit, at the cursor: kept aside and passed, or, at the safety stop, where the stream waits. */
  const misfit = async (append: readonly Sent[]): Promise<Sequence | 'held'> => {
    if (!(await recordKept(append, await stateOf()))) return 'held';
    return (await keepBodies(append, 'does not fit', spanOf(append).through)) as Sequence;
  };

  if ((await stateOf()).held) return { status: 422, body: { refused: 'held back' } };
  const storeRestoreNumber = await deps.store.storeRestoreNumber();
  const fits = await fitting();
  let cursor = (await deps.store.stationStream(groupId, stream, [])).cursor;
  let serverClock = deps.clock();
  const appends = appendsOf(sent.events);
  // The last append may go on past the batch while the station still holds more: it is dealt with whole, from the next batch.
  if (sent.unsent > 0 && appends.length > 1) appends.pop();
  for (let index = 0; index < appends.length; ) {
    // The longest run that fits, then the append that does not.
    const run: Sent[] = [];
    for (let next = appends[index]; next !== undefined && next.every(fits); next = appends[++index]) run.push(...next);
    if (run.length > 0) {
      const ack = await deps.store.ingest({ groupId, streamId: stream, senderClock: sent.senderClock, events: sequenced(run) });
      if (ack.outcome === 'conflict') return clash(ack);
      if (ack.outcome === 'gap') return { status: 200, body: { cursor: ack.cursor, serverClock: ack.serverClock, storeRestoreNumber, gap: true } };
      ({ cursor, serverClock } = ack);
    }
    const append = appends[index++];
    if (append === undefined) break;
    // What the cloud dealt with already is a repeat only when it holds these very ids there, booked or kept aside.
    const dealt = append.filter((event) => event.sequence <= cursor);
    if (dealt.length > 0) {
      const ack = await deps.store.ingest({ groupId, streamId: stream, senderClock: sent.senderClock, events: sequenced(dealt) });
      if (ack.outcome === 'conflict') return clash(ack);
    }
    const rest = append.filter((event) => event.sequence > cursor);
    if (rest.length === 0) continue;
    if (spanOf(rest).from > cursor + 1) return { status: 200, body: { cursor, serverClock, storeRestoreNumber, gap: true } };
    const passed = await misfit(rest);
    // The safety stop: the stream waits behind this append until the owner resumes it.
    if (passed === 'held') return cursor > sent.after ? { status: 200, body: { cursor, serverClock, storeRestoreNumber } } : { status: 422, body: { refused: 'held back' } };
    cursor = passed;
    serverClock = deps.clock();
  }
  return { status: 200, body: { cursor, serverClock, storeRestoreNumber } };
}
