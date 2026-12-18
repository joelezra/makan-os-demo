import { z } from 'zod';
import {
  Actor,
  COUNTER_GATE,
  CommandId,
  EventId,
  GROUP_KIND,
  GroupId,
  Instant,
  OutletId,
  PersonName,
  Phone,
  RecordId,
  SHARED_GATE,
  Sequence,
  FIRST_SERIES,
  StationId,
  stationStream,
  accept,
  buildRegistry,
  declareFeature,
  deciderFor,
  defineCommand,
  defineEvent,
  defineFeature,
  defineProcess,
  defineProjection,
  defineRecord,
  defineSeam,
  record,
  recordByIdentity,
  recordIdOf,
  refuse,
  row,
  write,
  type NewEvent,
} from '@makan/contracts';
import { registry as product } from '@makan/domain';
import type { SequencedEvent } from '../src/store/store.ts';

/**
 * Fixture features for the cloud's mechanism tests, declared here so the
 * shell and its tests name no real feature (rule F04): what the runtime,
 * the store, the routes, the limits and the identity join do is the same
 * for every feature.
 *
 *   guestbook  a phone asks for a visit (a record that expires a day after
 *              its last write, keyed by the phone's identity), a visit becomes
 *              a guest (a record kept until erased, which keeps its identity
 *              key), staff strike a guest or import a list of tags in one
 *              body past the cloud's 64 KB. Customer commands carry public
 *              limits; the guest record is the identity join of staff rows.
 *   bell       a process on a seam (`doorbell`): a ring is answered by the
 *              adapter, or the fallback reports it unanswered.
 *   till       a station feature: one outlet-scoped, station-raised event.
 */
export const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
export const otherGroupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000002');
export const outletId = OutletId.parse('0192a1b2-0000-7000-8000-0000000000a1');
export const stationId = StationId.parse('u1');
/** Station u1's stream in its first series: `u1@1`. */
export const stream = stationStream(stationId, FIRST_SERIES);

/** A valid UUIDv7, deterministic per (prefix, n). */
export const uuid7 = (prefix: number, n: number): string =>
  `0192a1b2-${prefix.toString(16).padStart(4, '0')}-7000-8000-${n.toString(16).padStart(12, '0')}`;

// --- guestbook ---------------------------------------------------------------

export const Tag = z.string().regex(/^[a-z0-9][a-z0-9-]{0,19}$/).brand<'Tag'>();

export const visitRecord = defineRecord({
  name: 'visit',
  intent: 'Phone (identity) of a visit asked for, its tag and the times it was asked. Swept a day after its last write.',
  schema: z.object({ phone: Phone, tag: Tag, requests: z.number().int().min(1) }),
  identity: ['phone'],
  retention: { kind: 'expires', hoursAfterLastWrite: 24 },
});

export const guestRecord = defineRecord({
  name: 'guest',
  intent: 'Phone (identity) and optional name of a guest. Kept until erased; erasure keeps the identity key.',
  schema: z.object({ phone: Phone, name: PersonName.optional() }),
  identity: ['phone'],
  retention: { kind: 'until erased', keepIdentityKeyOnErasure: true },
});

const RequestVisit = defineCommand({ kind: 'request visit', intent: 'Ask for a visit for a phone.', actorKinds: ['customer', 'staff'], staff: SHARED_GATE, schema: z.object({ phone: Phone, tag: Tag }) });
const AdmitGuest = defineCommand({ kind: 'admit guest', intent: 'Make the visit phone a guest.', actorKinds: ['customer', 'staff'], schema: z.object({ visitId: RecordId, name: PersonName.optional() }) });
const Wave = defineCommand({ kind: 'wave', intent: 'A passer-by waved at the door: a beacon, decided without the lock.', actorKinds: ['customer'], schema: z.object({ tag: Tag }) });
const StrikeGuest = defineCommand({ kind: 'strike guest', intent: 'Strike a guest from the book.', actorKinds: ['staff'], schema: z.object({ guestId: RecordId }) });
/** The most bytes one `import guests` body holds: past the cloud's 64 KB, as a takeover file's import. */
export const IMPORT_GUESTS_MOST_BYTES = 256 * 1024;
const ImportGuests = defineCommand({ kind: 'import guests', intent: 'Import a list of guest tags in one go.', actorKinds: ['staff'], maxBodyBytes: IMPORT_GUESTS_MOST_BYTES, schema: z.object({ tags: z.array(Tag) }) });
/** As `import guests`, at the counter: an outlet manager imports for the outlet of the station the request comes through. */
const ImportCounterGuests = defineCommand({ kind: 'import counter guests', intent: 'Import a list of guest tags at a counter.', actorKinds: ['staff'], staff: COUNTER_GATE, maxBodyBytes: IMPORT_GUESTS_MOST_BYTES, schema: z.object({ tags: z.array(Tag) }) });

export const VisitRequested = defineEvent({ kind: 'visit requested', version: 1, intent: 'A visit was asked for.', payload: z.object({ visitId: RecordId, tag: Tag }), traits: GROUP_KIND });
const GuestAdmitted = defineEvent({ kind: 'guest admitted', version: 1, intent: 'A visit phone became a guest.', payload: z.object({ guestId: RecordId, visitId: RecordId, tag: Tag, named: z.boolean() }), traits: GROUP_KIND });
export const Waved = defineEvent({ kind: 'waved', version: 1, intent: 'Someone waved, at most once per tag and minute.', payload: z.object({ tag: Tag }), traits: GROUP_KIND });
const GuestStruck = defineEvent({ kind: 'guest struck', version: 1, intent: 'A guest was struck.', payload: z.object({ guestId: RecordId }), traits: GROUP_KIND });
const GuestsImported = defineEvent({ kind: 'guests imported', version: 1, intent: 'A list of guest tags was imported.', payload: z.object({ count: z.number().int().min(0) }), traits: GROUP_KIND });

export const visits = defineProjection({
  name: 'visits',
  intent: 'Per visit: its tag and how often it was asked for.',
  consumes: [VisitRequested],
  row: z.object({ visitId: RecordId, tag: Tag, requests: z.number().int().min(1) }),
  query: z.object({ visitId: RecordId.optional(), tag: Tag.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  identity: { record: visitRecord, rowField: 'visitId' },
  keyOf: (event) => event.payload.visitId,
  apply: (current, event) => ({ visitId: event.payload.visitId, tag: event.payload.tag, requests: (current?.requests ?? 0) + 1 }),
});

/** Read by key: the visit's asks, for whoever holds its id (the `request visit` answer), one row at a time. */
export const visitAsks = defineProjection({
  name: 'visit-asks',
  intent: 'Per visit: how often it was asked for, read by its id.',
  consumes: [VisitRequested],
  row: z.object({ visitId: RecordId, requests: z.number().int().min(1) }),
  query: z.object({ visitId: RecordId }),
  publicByKey: { field: 'visitId', limit: { max: 90, windowMs: 600_000 } },
  keyOf: (event) => event.payload.visitId,
  apply: (current, event) => ({ visitId: event.payload.visitId, requests: (current?.requests ?? 0) + 1 }),
});

export const guests = defineProjection({
  name: 'guests',
  intent: 'One row per guest: tag, named or not, struck or not.',
  consumes: [GuestAdmitted, GuestStruck],
  row: z.object({ guestId: RecordId, tag: Tag, named: z.boolean(), struck: z.boolean() }),
  query: z.object({ guestId: RecordId.optional(), tag: Tag.optional(), limit: z.number().int().min(1).max(500).default(100), after: RecordId.optional() }),
  memberField: 'guestId',
  keyOf: (event) => event.payload.guestId,
  apply: (current, event) => {
    if (event.kind === 'guest admitted') return { guestId: event.payload.guestId, tag: event.payload.tag, named: event.payload.named, struck: false };
    if (current === undefined) throw new Error(`guests: '${event.kind}' for ${event.payload.guestId}, who was never admitted`);
    return { ...current, struck: true };
  },
});

const guestbookDeclared = declareFeature([RequestVisit, AdmitGuest, StrikeGuest, ImportGuests, ImportCounterGuests, Wave] as const, [VisitRequested, GuestAdmitted, GuestStruck, GuestsImported, Waved] as const)({
  name: 'guestbook',
  pillar: 'none',
  intent: 'Fixture: visits and guests.',
  commands: {
    'request visit': { command: RequestVisit, emits: ['visit requested'], refuses: [], publicLimit: { max: 30, windowMs: 600_000 } },
    'admit guest': { command: AdmitGuest, emits: ['guest admitted'], refuses: ['unknown visit'], publicLimit: { max: 60, windowMs: 600_000 } },
    'strike guest': { command: StrikeGuest, emits: ['guest struck'], refuses: ['not a guest'] },
    'import guests': { command: ImportGuests, emits: ['guests imported'], refuses: [] },
    'import counter guests': { command: ImportCounterGuests, emits: ['guests imported'], refuses: [] },
    wave: { command: Wave, emits: ['waved'], refuses: [], publicLimit: { max: 600, windowMs: 600_000 }, deferred: true },
  },
  events: { 'visit requested': VisitRequested, 'guest admitted': GuestAdmitted, 'guest struck': GuestStruck, 'guests imported': GuestsImported, waved: Waved },
});

const guestbookDecider = deciderFor<typeof guestbookDeclared, typeof visitRecord | typeof guestRecord>();

export const guestbook = defineFeature(guestbookDeclared, {
  decider: guestbookDecider.define({
    'request visit': guestbookDecider.on('request visit', {
      load: (command) => ({ visit: recordByIdentity(visitRecord, { phone: command.body.phone }) }),
      decide(state, command) {
        const visitId = state.visit?.id ?? recordIdOf(command.commandId);
        const { phone, tag } = command.body;
        return accept([VisitRequested.emit({ visitId, tag }, {})], [write(visitRecord, visitId, { phone, tag, requests: (state.visit?.data.requests ?? 0) + 1 })]);
      },
    }),
    'admit guest': guestbookDecider.on('admit guest', {
      load: (command) => ({ visit: record(visitRecord, command.body.visitId) }),
      decide(state, command) {
        const { visitId, name } = command.body;
        if (!state.visit) return refuse('unknown visit');
        const guestId = recordIdOf(command.commandId);
        return accept([GuestAdmitted.emit({ guestId, visitId, tag: state.visit.tag, named: name !== undefined }, {})], [write(guestRecord, guestId, { phone: state.visit.phone, ...(name !== undefined && { name }) })]);
      },
    }),
    'strike guest': guestbookDecider.on('strike guest', {
      load: (command) => ({ guest: row(guests, command.body.guestId) }),
      decide: (state, command) => (state.guest ? accept([GuestStruck.emit({ guestId: command.body.guestId }, {})]) : refuse('not a guest')),
    }),
    'import guests': guestbookDecider.on('import guests', {
      load: () => ({}),
      decide: (_state, command) => accept([GuestsImported.emit({ count: command.body.tags.length }, {})]),
    }),
    'import counter guests': guestbookDecider.on('import counter guests', {
      load: () => ({}),
      decide: (_state, command) => accept([GuestsImported.emit({ count: command.body.tags.length }, {})]),
    }),
    wave: guestbookDecider.on('wave', {
      load: () => ({}),
      decide: (_state, command) => accept([Waved.emit({ tag: command.body.tag }, {})]),
    }),
  }),
  records: [visitRecord, guestRecord],
  projections: [visits, visitAsks, guests],
  processes: [],
  seams: [],
  identity: { record: guestRecord, rowField: 'guestId' },
  consumes: [],
});

// --- bell: a process on a seam ------------------------------------------------

export interface DoorbellAdapter {
  answer(request: { readonly ringId: RecordId; readonly idempotencyKey: string }): Promise<{ readonly status: 'answered' } | { readonly status: 'unanswered'; readonly reason: 'nobody home' }>;
}
export const doorbell = defineSeam<DoorbellAdapter>()('doorbell', ['answered', 'nobody-home']);

const RingBell = defineCommand({ kind: 'ring bell', intent: 'Ring.', actorKinds: ['customer'], schema: z.object({}) });
const RecordAnswer = defineCommand({
  kind: 'record answer',
  intent: 'The answer-bell process reports what the doorbell adapter did.',
  actorKinds: ['system'],
  schema: z.object({ ringId: RecordId, answer: z.enum(['answered', 'nobody home', 'timed out']) }),
});
const BellRung = defineEvent({ kind: 'bell rung', version: 1, intent: 'A ring.', payload: z.object({ ringId: RecordId }), traits: GROUP_KIND });
const RingAtOutlet = defineCommand({ kind: 'ring at outlet', intent: 'Ring at the fixture outlet.', actorKinds: ['customer'], schema: z.object({}) });
const OutletBellRung = defineEvent({ kind: 'outlet bell rung', version: 1, intent: 'A ring at an outlet.', payload: z.object({ ringId: RecordId }), traits: { scope: 'outlet', stationRaised: false, salePath: false, money: false } });
const BellAnswered = defineEvent({ kind: 'bell answered', version: 1, intent: 'How a ring was answered.', payload: z.object({ ringId: RecordId, answer: z.enum(['answered', 'nobody home', 'timed out']) }), traits: GROUP_KIND });

const STATION_KIND = { scope: 'outlet', stationRaised: true, salePath: false, money: false } as const;

export const ItemScanned = defineEvent({
  kind: 'item scanned',
  version: 1,
  intent: 'A station scanned an item (toy station kind for the store contract).',
  payload: z.object({ grams: z.number().int().positive() }),
  traits: STATION_KIND,
});

export const answerBell = defineProcess({
  name: 'answer-bell',
  intent: 'Ask the doorbell adapter to answer the ring, and report how it went.',
  on: [BellRung],
  seam: doorbell,
  issues: [RecordAnswer],
  async react(event, { adapter }) {
    const { ringId } = event.payload;
    const answered = await adapter.answer({ ringId, idempotencyKey: event.eventId });
    return [{ kind: 'record answer', body: { ringId, answer: answered.status === 'answered' ? 'answered' : answered.reason } }] as const;
  },
  fallback: (event) => [{ kind: 'record answer', body: { ringId: event.payload.ringId, answer: 'timed out' } }] as const,
});

/** Rings for each scan a station uploads: a process on a station-raised kind, which reads live trading only. */
const answerScan = defineProcess({
  name: 'answer-scan',
  intent: 'Ask the doorbell adapter to answer a scan, and report how it went.',
  on: [ItemScanned],
  seam: doorbell,
  issues: [RecordAnswer],
  async react(event, { adapter }) {
    const ringId = recordIdOf(event.commandId);
    const answered = await adapter.answer({ ringId, idempotencyKey: event.eventId });
    return [{ kind: 'record answer', body: { ringId, answer: answered.status === 'answered' ? 'answered' : answered.reason } }] as const;
  },
  fallback: (event) => [{ kind: 'record answer', body: { ringId: recordIdOf(event.commandId), answer: 'timed out' } }] as const,
});

const answerOutletRing = defineProcess({
  name: 'answer-outlet-ring',
  intent: 'Ask the doorbell adapter to answer a ring at an outlet, test outlets included.',
  on: [OutletBellRung],
  seam: doorbell,
  issues: [RecordAnswer],
  trading: 'all',
  async react(event, { adapter }) {
    const { ringId } = event.payload;
    const answered = await adapter.answer({ ringId, idempotencyKey: `all:${event.eventId}` });
    return [{ kind: 'record answer', body: { ringId, answer: answered.status === 'answered' ? 'answered' : answered.reason } }] as const;
  },
  fallback: (event) => [{ kind: 'record answer', body: { ringId: event.payload.ringId, answer: 'timed out' } }] as const,
});

const answerLiveOutletRing = defineProcess({
  name: 'answer-live-outlet-ring',
  intent: 'Ask the doorbell adapter to answer a ring at a live outlet.',
  on: [OutletBellRung],
  seam: doorbell,
  issues: [RecordAnswer],
  async react(event, { adapter }) {
    const { ringId } = event.payload;
    const answered = await adapter.answer({ ringId, idempotencyKey: `live:${event.eventId}` });
    return [{ kind: 'record answer', body: { ringId, answer: answered.status === 'answered' ? 'answered' : answered.reason } }] as const;
  },
  fallback: (event) => [{ kind: 'record answer', body: { ringId: event.payload.ringId, answer: 'timed out' } }] as const,
});

const bellDeclared = declareFeature([RingBell, RingAtOutlet, RecordAnswer] as const, [BellRung, OutletBellRung, BellAnswered] as const)({
  name: 'bell',
  pillar: 'none',
  intent: 'Fixture: a process on a seam.',
  commands: {
    'ring bell': { command: RingBell, emits: ['bell rung'], refuses: [], publicLimit: { max: 30, windowMs: 600_000 } },
    'ring at outlet': { command: RingAtOutlet, emits: ['outlet bell rung'], refuses: [], publicLimit: { max: 30, windowMs: 600_000 } },
    'record answer': { command: RecordAnswer, emits: ['bell answered'], refuses: [] },
  },
  events: { 'bell rung': BellRung, 'outlet bell rung': OutletBellRung, 'bell answered': BellAnswered },
});
const bellDecider = deciderFor<typeof bellDeclared>();
export const bell = defineFeature(bellDeclared, {
  decider: bellDecider.define({
    'ring bell': bellDecider.on('ring bell', { load: () => ({}), decide: (_state, command) => accept([BellRung.emit({ ringId: recordIdOf(command.commandId) }, {})]) }),
    'ring at outlet': bellDecider.on('ring at outlet', {
      load: () => ({}),
      decide: (_state, command) => accept([OutletBellRung.emit({ ringId: recordIdOf(command.commandId) }, { outletId, businessDay: { date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } })]),
    }),
    'record answer': bellDecider.on('record answer', { load: () => ({}), decide: (_state, command) => accept([BellAnswered.emit(command.body, {})]) }),
  }),
  records: [],
  projections: [],
  processes: [answerBell, answerScan, answerOutletRing, answerLiveOutletRing],
  seams: [doorbell],
  consumes: [ItemScanned],
});

// --- till: a station feature ----------------------------------------------------

/** Decided on the station that scans (`authority: 'station'`): the cloud refuses it. */
const ScanItem = {
  ...defineCommand({ kind: 'scan item', intent: 'Scan an item (toy).', actorKinds: ['device'], schema: z.object({ grams: z.number().int().positive() }) }),
  authority: 'station',
} as const;

export const scans = defineProjection({
  name: 'scans',
  intent: 'Items and grams per station (toy).',
  consumes: [ItemScanned],
  row: z.object({ items: z.number().int().min(0), grams: z.number().int().min(0) }),
  keyOf: (event) => event.stationId,
  apply: (current, event) => ({ items: (current?.items ?? 0) + 1, grams: (current?.grams ?? 0) + event.payload.grams }),
});

const tillDeclared = declareFeature([ScanItem] as const, [ItemScanned] as const)({
  name: 'till',
  pillar: 'none',
  intent: 'Toy station feature for the store contract.',
  commands: { 'scan item': { command: ScanItem, emits: ['item scanned'], refuses: [] } },
  events: { 'item scanned': ItemScanned },
});
const tillDecider = deciderFor<typeof tillDeclared>();
export const till = defineFeature(tillDeclared, {
  decider: tillDecider.define({
    'scan item': tillDecider.on('scan item', {
      load: () => ({}),
      decide: (_state, command) =>
        accept([ItemScanned.emit({ grams: command.body.grams }, { outletId, businessDay: { date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } })]),
    }),
  }),
  records: [],
  projections: [scans],
  processes: [],
  seams: [],
  consumes: [],
});

/**
 * The product's staff feature and the organisation it reads outlets from:
 * every cloud signs staff in through them (auth/staff-accounts.ts), so each
 * fixture registry holds them. Organisation's media store runs on its
 * emulator in a test cloud.
 */
export const staffing = (() => {
  // The staff list, and the stations and outlets an outlet manager's gate reads: the two joins sign-in runs on.
  const held = product.features.filter((feature) => feature.staffAccounts !== undefined || feature.stationPass !== undefined);
  if (held.length !== 2) throw new Error(`the product registry should hold the staff list and the station pass in two features, not ${String(held.length)}`);
  return held;
})();
/** guestbook and till, with staffing. */
export const registry = buildRegistry([guestbook, till, ...staffing]);
/** With bell, whose process drives the doorbell seam: for the runtime and the dispatcher, given an adapter by hand. */
export const withBell = buildRegistry([guestbook, bell, till, ...staffing]);

const cloudActor = Actor.parse({ kind: 'system', process: 'store-contract' });

/** A group-stream `visit requested`, ready for `tx.append`. */
export function requested(n: number, visitId: string, at: string, commandId = uuid7(2, n)): NewEvent {
  return {
    kind: 'visit requested',
    kindVersion: 1,
    payload: { visitId, tag: 'poster-a' },
    eventId: EventId.parse(uuid7(1, n)),
    streamId: groupId,
    commandId: CommandId.parse(commandId),
    groupId,
    actor: cloudActor,
    eventTime: Instant.parse(at),
  };
}

const outletSetKind = (() => {
  const [kind] = product.stationUpload()?.outlets.consumes ?? [];
  if (kind === undefined) throw new Error("the product registry should fold its outlets from one kind");
  return kind;
})();

/** Organisation's group-stream event that sets the fixture outlet, a test outlet unless `trading` says live, ready for `tx.append`. */
export function outletSet(trading: 'live' | 'test' = 'test'): NewEvent {
  return {
    kind: outletSetKind.kind,
    kindVersion: outletSetKind.kindVersion,
    payload: { outletId, brandId: uuid7(6, 1), name: trading === 'test' ? 'KM Test' : 'KM TRX', reportingHour: 4, ...(trading === 'test' && { trading }) },
    eventId: EventId.parse(uuid7(6, 2)),
    streamId: groupId,
    commandId: CommandId.parse(uuid7(6, 3)),
    groupId,
    actor: cloudActor,
    eventTime: Instant.parse('2026-10-19T00:00:00.000Z'),
  };
}

/** Station `u1`'s event at `sequence`, as its outbox would upload it. */
export function scanned(sequence: number, grams = 100, at = '2026-10-19T09:00:00+08:00'): SequencedEvent {
  return {
    kind: 'item scanned',
    kindVersion: 1,
    payload: { grams },
    eventId: EventId.parse(uuid7(3, sequence)),
    streamId: stream,
    sequence: Sequence.parse(sequence),
    commandId: CommandId.parse(uuid7(4, sequence)),
    groupId,
    outletId,
    businessDay: { date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 },
    stationId,
    actor: Actor.parse({ kind: 'device', stationId }),
    eventTime: Instant.parse(at),
  } as SequencedEvent;
}
