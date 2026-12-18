import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  type EventOf,
  ACROSS_GROUPS,
  CommandId,
  GroupId,
  OPS_PROCESS,
  mayIssue,
  rowGroupOf,
  DayMonth,
  GROUP_KIND,
  PersonName,
  Phone,
  RecordId,
  accept,
  addDays,
  addDaysToDate,
  businessDayAt,
  calendarDateAt,
  endOfDateAt,
  buildRegistry,
  cliName,
  declareFeature,
  deciderFor,
  defineCommand,
  defineOneTimeValue,
  defineEvent,
  defineFeature,
  defineProjection,
  defineRecord,
  defineSeam,
  isPersonalSchema,
  maskPhone,
  minutesBetween,
  addSeconds,
  ofKind,
  personal,
  personalPaths,
  realAdapter,
  unavailable,
  rebuild,
  recordIdOf,
  startOfDateAt,
  wallClockAt,
  type AnyFeature,
  type AnyStationEffect,
  type AnyStationReaction,
  type AnyDownload,
  type AnyWebhook,
  type Instant,
  type StoredEvent,
} from '@makan/contracts';
import { hrefOnHost } from '@makan/contracts/client';
import { fixtureStream, memoryRecords, projectionContract, storedEvent } from '@makan/contracts/testing';

/**
 * The kit on a toy feature, `tally`: one command, two event kinds, one
 * record, one projection. The crm tests exercise the same kit on the real
 * feature; these pin the kit's own rules (registry uniqueness, the projection
 * contract's failure modes, envelope emission, the personal marker, time).
 */
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const at = (hhmm: string) => `2026-10-19T${hhmm}:00+08:00`;

const Counted = defineEvent({
  kind: 'counted',
  version: 1,
  intent: 'A tally went up by one.',
  payload: z.object({ tallyId: RecordId }),
  traits: GROUP_KIND,
});
const Reset = defineEvent({
  kind: 'reset',
  version: 1,
  intent: 'A tally went back to zero.',
  payload: z.object({ tallyId: RecordId }),
  traits: GROUP_KIND,
});
const Count = defineCommand({
  kind: 'count',
  intent: 'Count one.',
  actorKinds: ['staff'],
  schema: z.object({ tallyId: RecordId }),
});
const owner = defineRecord({
  name: 'owner',
  intent: 'Who keeps the tally.',
  schema: z.object({ phone: personal(Phone) }),
  identity: ['phone'],
  retention: { kind: 'until erased', keepIdentityKeyOnErasure: false },
});
/** The tallies' declaration, spread by the tests that define a variant of it. */
const talliesSpec = {
  name: 'tallies',
  intent: 'Count per tally.',
  consumes: [Counted, Reset],
  row: z.object({ count: z.number().int().min(0) }),
  keyOf: (event: EventOf<typeof Counted | typeof Reset>) => event.payload.tallyId,
  apply: (row: { count: number } | undefined, event: EventOf<typeof Counted | typeof Reset>) => (event.kind === 'counted' ? { count: (row?.count ?? 0) + 1 } : { count: 0 }),
} as const;
const tallies = defineProjection(talliesSpec);

const tallyCommands = [Count] as const;
const tallyEvents = [Counted, Reset] as const;
const declared = declareFeature(tallyCommands, tallyEvents)({
  name: 'tally',
  pillar: 'none',
  intent: 'Count things.',
  commands: { count: { command: Count, emits: ['counted'], refuses: [] } },
  events: { counted: Counted, reset: Reset },
});
const { on, define } = deciderFor<typeof declared, typeof owner>();
const tally = defineFeature(declared, {
  decider: define({
    count: on('count', {
      load: () => ({}),
      decide: (_state, command) => accept([Counted.emit({ tallyId: command.body.tallyId }, {})]),
    }),
  }),
  records: [owner],
  projections: [tallies],
  processes: [],
  seams: [],
  consumes: [],
});

const t1 = '0192a1b2-0000-7000-8000-00000000a001';
const t2 = '0192a1b2-0000-7000-8000-00000000a002';
const stream = (): readonly StoredEvent[] =>
  fixtureStream(tally, groupId, [
    { kind: 'counted', payload: { tallyId: t1 }, at: at('10:00') },
    { kind: 'counted', payload: { tallyId: t2 }, at: at('10:01') },
    { kind: 'counted', payload: { tallyId: t1 }, at: at('10:02') },
    { kind: 'reset', payload: { tallyId: t2 }, at: at('10:03') },
  ]);

describe('envelope and kinds', () => {
  it('emit carries kind, version and payload, and nothing else on a group-scoped kind', () => {
    const tallyId = RecordId.parse(t1);
    expect(Counted.emit({ tallyId }, {})).toStrictEqual({ kind: 'counted', kindVersion: 1, payload: { tallyId } });
  });

  it('fixtureStream stamps a full envelope with a gapless sequence from 1', () => {
    const events = stream();
    expect(events.map((e) => e.sequence)).toEqual([1, 2, 3, 4]);
    expect(events[0]).toMatchObject({ kind: 'counted', kindVersion: 1, streamId: groupId, groupId, eventTime: at('10:00'), recordedTime: at('10:00') });
    expect(new Set(events.map((e) => e.eventId)).size).toBe(4);
  });

  it('fixtureStream refuses a kind the feature does not own and a payload that does not parse', () => {
    expect(() => fixtureStream(tally, groupId, [{ kind: 'guest admitted', payload: {} }])).toThrow(/tally does not define the event kind 'guest admitted'/);
    expect(() => fixtureStream(tally, groupId, [{ kind: 'counted', payload: { tallyId: 'nope' } }])).toThrow();
  });

  it('ofKind narrows by kind and version', () => {
    const [first] = stream();
    expect(first !== undefined && ofKind(first, Counted)).toBe(true);
    expect(first !== undefined && ofKind(first, Reset)).toBe(false);
  });

  it('recordIdOf names a new record with the command id, so a retried command names the same record', () => {
    const commandId = CommandId.parse(t1);
    expect(recordIdOf(commandId)).toBe(t1);
  });

  it('recordIdOf with an ordinal names each further record of one command apart, the same on a retry, still time-ordered by the command', () => {
    const commandId = CommandId.parse(t1);
    const ids = [1, 2, 3].map((n) => recordIdOf(commandId, n));
    expect(new Set([t1, ...ids]).size).toBe(4);
    expect(ids.map((id) => RecordId.parse(id))).toEqual(ids);
    expect(ids.every((id) => id.slice(0, 14) === t1.slice(0, 14))).toBe(true);
    expect(recordIdOf(commandId, 2)).toBe(ids[1]);
  });
});

describe('personal marker', () => {
  it('marks the schema at runtime and keeps the parsed value', () => {
    const marked = personal(z.string());
    expect(isPersonalSchema(marked)).toBe(true);
    expect(isPersonalSchema(z.string())).toBe(false);
    expect(marked.parse('+60123456789')).toBe('+60123456789');
  });

  it('Phone, DayMonth and PersonName are personal by construction, so the audit finds them bare in a payload', () => {
    expect([Phone, DayMonth, PersonName].map(isPersonalSchema)).toEqual([true, true, true]);
    expect(personalPaths(z.object({ phone: Phone, birthday: DayMonth.optional(), name: PersonName.nullable() }))).toEqual(['phone', 'birthday', 'name']);
  });

  it('masks a phone for human output', () => {
    expect(maskPhone(Phone.parse('+60123456789'))).toBe('+6012****789');
    expect(maskPhone(Phone.parse('+6512345678'))).toBe('+6512***678');
  });
});

describe('instant arithmetic (no clock)', () => {
  const i = (s: string) => s as Instant;

  it('addSeconds shifts an instant and keeps its own offset, across a day and backwards', () => {
    expect(addSeconds(i('2026-11-18T12:00:30+08:00'), 300)).toBe('2026-11-18T12:05:30.000+08:00');
    expect(addSeconds(i('2026-11-18T23:58:00+08:00'), 180)).toBe('2026-11-19T00:01:00.000+08:00');
    expect(addSeconds(i('2026-11-18T12:08:00.000+08:00'), -240)).toBe('2026-11-18T12:04:00.000+08:00');
    expect(addSeconds(i('2026-11-18T04:00:00Z'), 60)).toBe('2026-11-18T04:01:00.000+00:00');
  });

  it('minutesBetween compares instants across offsets', () => {
    expect(minutesBetween(i('2026-10-19T10:00:00+08:00'), i('2026-10-19T10:45:00+08:00'))).toBe(45);
    expect(minutesBetween(i('2026-10-19T10:00:00+08:00'), i('2026-10-19T02:30:00Z'))).toBe(30);
    expect(minutesBetween(i('2026-10-19T10:00:30.500+08:00'), i('2026-10-19T10:00:00+08:00'))).toBeCloseTo(-30.5 / 60);
  });

  it('calendarDateAt reads the calendar date at a UTC offset, whatever offset the instant carries', () => {
    expect(calendarDateAt(i('2026-10-19T15:59:59Z'), 480)).toBe('2026-10-19');
    expect(calendarDateAt(i('2026-10-19T16:00:00Z'), 480)).toBe('2026-10-20');
    expect(calendarDateAt(i('2026-10-20T00:30:00+08:00'), 480)).toBe('2026-10-20');
    expect(calendarDateAt(i('2026-10-20T00:30:00+08:00'), 0)).toBe('2026-10-19');
    expect(calendarDateAt(i('2026-12-31T20:00:00Z'), 480)).toBe('2027-01-01');
  });

  it('addDays keeps the wall time and offset and rolls months and years', () => {
    expect(addDays(i('2026-10-19T10:00:00+08:00'), 30)).toBe('2026-11-18T10:00:00+08:00');
    expect(addDays(i('2026-12-31T23:59:59Z'), 1)).toBe('2027-01-01T23:59:59Z');
    expect(addDays(i('2028-02-28T08:00:00.250+08:00'), 1)).toBe('2028-02-29T08:00:00.250+08:00');
  });

  it('wallClockAt reads the local date, ISO weekday and minutes of the day at a UTC offset', () => {
    expect(wallClockAt(i('2026-10-19T04:30:00Z'), 480)).toEqual({ date: '2026-10-19', weekday: 1, minutes: 750 });
    expect(wallClockAt(i('2026-10-18T16:00:00Z'), 480)).toEqual({ date: '2026-10-19', weekday: 1, minutes: 0 });
    expect(wallClockAt(i('2026-10-25T23:59:00+08:00'), 480)).toEqual({ date: '2026-10-25', weekday: 7, minutes: 1439 });
  });

  it('businessDayAt: before the reporting hour an instant belongs to the business day before', () => {
    const trx = { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 };
    expect(businessDayAt(i('2026-10-20T03:59:00+08:00'), trx)).toEqual({ date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 });
    expect(businessDayAt(i('2026-10-20T04:00:00+08:00'), trx).date).toBe('2026-10-20');
    expect(businessDayAt(i('2026-10-19T23:30:00+08:00'), { ...trx, reportingHour: 0 }).date).toBe('2026-10-19');
  });

  it('a date shifts by calendar days, and starts and ends at a UTC offset', () => {
    expect(addDaysToDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDate('2028-03-01', -1)).toBe('2028-02-29');
    expect(startOfDateAt('2026-10-19', 480)).toBe('2026-10-19T00:00:00.000+08:00');
    expect(endOfDateAt('2026-10-19', 480)).toBe('2026-10-19T23:59:59.999+08:00');
    expect(endOfDateAt('2026-10-19', -90)).toBe('2026-10-19T23:59:59.999-01:30');
  });

  it('refuses a string that is not RFC 3339 with an offset', () => {
    expect(() => minutesBetween(i('2026-10-19 10:00'), i('2026-10-19T10:00:00Z'))).toThrow(/not an instant/);
  });
});

describe('declareFeature and the registry', () => {
  it('declareFeature refuses at runtime a declaration that disagrees with the folder (a cast got past the types)', () => {
    const declare = declareFeature(tallyCommands, tallyEvents) as (d: unknown) => unknown;
    expect(() => declare({ name: 'tally', pillar: 'none', intent: 'x', commands: {}, events: { counted: Counted, reset: Reset } })).toThrow(/tally: command kind 'count' is not declared/);
    expect(() =>
      declare({ name: 'tally', pillar: 'none', intent: 'x', commands: { count: { command: Count, emits: ['counted'], refuses: [] } }, events: { counted: Counted } }),
    ).toThrow(/tally: event kind 'reset' is not declared/);
  });

  it('declareFeature refuses a public limit on a command no customer or member may issue, and a customer command without one', () => {
    const Open = defineCommand({ kind: 'open', intent: 'x', actorKinds: ['customer'], schema: z.object({}) });
    const Peek = defineCommand({ kind: 'peek', intent: 'x', actorKinds: ['member'], schema: z.object({}) });
    const declare = declareFeature([Open, Count] as const, tallyEvents) as (d: unknown) => unknown;
    const events = { counted: Counted, reset: Reset };
    const limit = { max: 1, windowMs: 1_000 };
    expect(() => declare({ name: 'tally', pillar: 'none', intent: 'x', commands: { open: { command: Open, emits: [], refuses: [] }, count: { command: Count, emits: [], refuses: [] } }, events })).toThrow(
      /tally: 'open' declares a publicLimit when a customer may issue it/,
    );
    expect(() =>
      declare({ name: 'tally', pillar: 'none', intent: 'x', commands: { open: { command: Open, emits: [], refuses: [], publicLimit: limit }, count: { command: Count, emits: [], refuses: [], publicLimit: limit } }, events }),
    ).toThrow(/tally: 'count' declares a publicLimit when a customer may issue it/);
    const withPeek = declareFeature([Peek, Count] as const, tallyEvents) as (d: unknown) => unknown;
    for (const peek of [{ command: Peek, emits: [], refuses: [] }, { command: Peek, emits: [], refuses: [], publicLimit: limit }]) {
      expect(() => withPeek({ name: 'tally', pillar: 'none', intent: 'x', commands: { peek, count: { command: Count, emits: [], refuses: [] } }, events })).not.toThrow();
    }
  });

  it('cliName is the CLI and route spelling of a command kind or a seam name', () => {
    expect(cliName('request visit')).toBe('request-visit');
    expect(cliName('record  a  greeting ')).toBe('record-a-greeting');
    expect(cliName('one-time code')).toBe('one-time-code');
  });

  it('indexes commands, events, projections, seams', () => {
    const registry = buildRegistry([tally]);
    expect(registry.feature('tally')).toBe(tally);
    expect(registry.commandKind('count')?.command).toBe(Count);
    expect(registry.eventKind('counted', 1)?.event).toBe(Counted);
    expect(registry.eventKind('counted', 2)).toBeUndefined();
    expect(registry.projection('tally', 'tallies')).toBe(tallies);
    expect(registry.projections()).toEqual([tallies]);
    expect(registry.seams()).toEqual([]);
  });

  it('reads an event of an older version as its kind now reads it, through the upcaster; a version nothing reads is unknown', () => {
    const CountedV2 = defineEvent({
      kind: 'counted',
      version: 2,
      intent: 'x',
      payload: z.object({ by: z.number(), at: z.literal('till') }),
      traits: GROUP_KIND,
      upcast: { 1: (older) => ({ by: (older as { by: number }).by, at: 'till' as const }) },
    });
    const registry = buildRegistry([{ ...tally, events: { counted: CountedV2, reset: Reset } }]);
    expect(registry.eventAsRead('counted', 1, { by: 3 })).toMatchObject({ event: CountedV2, payload: { by: 3, at: 'till' } });
    expect(registry.eventAsRead('counted', 2, { by: 3, at: 'till' })?.payload).toEqual({ by: 3, at: 'till' });
    expect(registry.eventAsRead('counted', 3, {})).toBeUndefined();
    expect(registry.eventAsRead('tallied', 1, {})).toBeUndefined();
  });

  it('a kind is owned by exactly one feature: a duplicate command or event kind fails construction', () => {
    const twin: AnyFeature = { ...tally, name: 'twin' };
    expect(() => buildRegistry([tally, twin])).toThrow(/command kind 'count' is defined by both tally and twin/);
    const eventTwin: AnyFeature = { ...tally, name: 'twin', commands: {}, decider: {} };
    expect(() => buildRegistry([tally, eventTwin])).toThrow(/event kind 'counted' v1 is defined by both tally and twin/);
    expect(() => buildRegistry([tally, tally])).toThrow(/feature 'tally' is registered twice/);
  });

  it("a station reaction issues only its own feature's commands and reads only its own projections, or the registry refuses to build", () => {
    const reaction = { name: 'recount', intent: 'x', reads: tallies, issues: [Count], owed: () => [], actor: { kind: 'system', process: 'recount' } } as unknown as AnyStationReaction;
    const SystemCount = { ...Count, actorKinds: ['system'] };
    const systemTally: AnyFeature = { ...tally, commands: { count: { ...tally.commands['count'], command: SystemCount } } as AnyFeature['commands'] };
    expect(() => buildRegistry([{ ...tally, stationReactions: [reaction] }])).toThrow(/tally: the station reaction 'recount' issues 'count' as a system actor, which it does not allow/);
    expect(() => buildRegistry([{ ...systemTally, stationReactions: [{ ...reaction, actor: undefined } as unknown as AnyStationReaction] }])).toThrow(/tally: the station reaction 'recount' issues 'count' as a device actor, which it does not allow/);
    const owned = buildRegistry([{ ...systemTally, stationReactions: [reaction] }]);
    expect(owned.stationReactions().map((r) => r.name)).toEqual(['recount']);
    const other: AnyFeature = { ...tally, name: 'other', commands: {}, decider: {}, events: {}, projections: [], stationReactions: [reaction] };
    expect(() => buildRegistry([tally, other])).toThrow(/other: the station reaction 'recount' issues 'count', a command it does not own/);
    const borrowed = { ...reaction, issues: [] } as unknown as AnyStationReaction;
    expect(() => buildRegistry([tally, { ...other, stationReactions: [borrowed] }])).toThrow(/other: the station reaction 'recount' reads 'tallies', a projection it does not own/);
  });

  it('a station effect settles with a station command of its own feature (or gives a one-time value; one that does neither is refused), runs on station-raised kinds, calls a seam its feature lists on the kinds it names, reads registered projections, and is named once, or the registry refuses to build', () => {
    const printer = defineSeam<object>()('printer', ['printed']);
    const StationCount = { ...Count, actorKinds: ['device'] as const, authority: 'station', whenClosed: 'runs' };
    const StationCounted = { ...Counted, traits: { scope: 'outlet', stationRaised: true, salePath: false, money: false } };
    const till: AnyFeature = { ...tally, name: 'till', seams: [printer], commands: { count: { ...tally.commands['count'], command: StationCount } } };
    const effect = { name: 'print count', intent: 'x', delivery: 'at least once', on: [StationCounted], seam: printer, kinds: ['unattended'], issues: [StationCount], timeoutMs: 1, giveUpAfterMs: 1, run: () => Promise.resolve({ settled: [] }), fallback: () => [] } as unknown as AnyStationEffect;
    expect(buildRegistry([{ ...till, stationEffects: [effect] }]).stationEffects().map((e) => e.name)).toEqual(['print count']);
    const with_ = (changed: object): AnyFeature => ({ ...till, stationEffects: [{ ...effect, ...changed }] });
    expect(() => buildRegistry([with_({ issues: [] })])).toThrow(/till: the station effect 'print count' issues nothing/);
    const aCode = defineOneTimeValue({ name: 'a code', intent: 'x', value: z.string(), keepMs: 1000 });
    expect(buildRegistry([with_({ issues: [], gives: [aCode] })]).stationEffects()).toHaveLength(1);
    expect(() => buildRegistry([with_({ issues: [], gives: [] })])).toThrow(/till: the station effect 'print count' issues nothing/);
    expect(() => buildRegistry([with_({ issues: [], takes: [aCode] })])).toThrow(/till: the station effect 'print count' issues nothing/);
    expect(() => buildRegistry([with_({ kinds: [] })])).toThrow(/till: the station effect 'print count' names no station kind it runs on/);
    expect(() => buildRegistry([till, { ...till, name: 'other', commands: {}, decider: {}, events: {}, projections: [], stationEffects: [effect] }])).toThrow(/other: the station effect 'print count' issues 'count', a command it does not own/);
    expect(() => buildRegistry([{ ...till, commands: tally.commands, stationEffects: [effect] }])).toThrow(/issues 'count', which no station decides/);
    expect(() => buildRegistry([{ ...till, commands: { count: { ...tally.commands['count'], command: { ...Count, authority: 'station' } } } as AnyFeature['commands'], stationEffects: [effect] }])).toThrow(/issues 'count', which a closed day would refuse/);
    expect(() => buildRegistry([with_({ on: [Counted] })])).toThrow(/runs on 'counted', which no station raises/);
    expect(() => buildRegistry([with_({ seam: defineSeam<object>()('scale', ['stable']) })])).toThrow(/calls the scale, a seam the feature does not list/);
    expect(() => buildRegistry([with_({ reads: [{ ...tallies, name: 'nowhere' }] })])).toThrow(/reads 'nowhere', a projection no feature registers/);
    expect(buildRegistry([with_({ reads: [tallies] })]).stationEffects()).toHaveLength(1);
    expect(() => buildRegistry([{ ...till, stationEffects: [effect, effect] }])).toThrow(/'print count' is named twice/);
    // Settled as the station's device unless it names a system process, and only as an actor its command allows.
    expect(() => buildRegistry([with_({ actor: { kind: 'system', process: 'printing' } })])).toThrow(/till: the station effect 'print count' issues 'count' as a system actor, which it does not allow/);
  });

  it("a webhook hears a seam its feature lists, issues only its own feature's commands as the system actor, and is the one webhook of its name and of its seam, or the registry refuses to build", () => {
    const rail = defineSeam<object>()('rail', ['paid']);
    const SystemCount = { ...Count, actorKinds: ['system'] };
    const heard: AnyFeature = { ...tally, seams: [rail], commands: { count: { ...tally.commands['count'], command: SystemCount } } as AnyFeature['commands'] };
    const webhook = { name: 'rail', intent: 'x', seam: rail, issues: [SystemCount], hear: () => Promise.resolve({ heard: 'refused' }) } as unknown as AnyWebhook;
    expect(buildRegistry([{ ...heard, webhooks: [webhook] }]).webhooks().map((w) => w.name)).toEqual(['rail']);
    expect(buildRegistry([tally]).webhooks()).toEqual([]);
    const with_ = (changed: object): AnyFeature => ({ ...heard, webhooks: [{ ...webhook, ...changed }] });
    expect(() => buildRegistry([with_({ issues: [] })])).toThrow(/tally: the webhook 'rail' issues nothing/);
    expect(() => buildRegistry([with_({ seam: defineSeam<object>()('scale', ['stable']) })])).toThrow(/tally: the webhook 'rail' hears the scale, a seam the feature does not list/);
    expect(() => buildRegistry([{ ...tally, seams: [rail], webhooks: [webhook] }])).toThrow(/tally: the webhook 'rail' issues 'count' as the system actor, which it does not allow/);
    const other: AnyFeature = { ...tally, name: 'other', commands: {}, decider: {}, events: {}, projections: [], seams: [rail] };
    expect(() => buildRegistry([heard, { ...other, webhooks: [webhook] }])).toThrow(/other: the webhook 'rail' issues 'count', a command it does not own/);
    expect(() => buildRegistry([{ ...heard, webhooks: [webhook, { ...webhook, name: 'second' }] }])).toThrow(/tally: the webhook 'second' hears the rail, which another webhook hears/);
    expect(() => buildRegistry([{ ...heard, webhooks: [webhook, webhook] }])).toThrow(/tally: the webhook 'rail' is named twice/);
  });

  it("a download renders one of its own feature's projections through a seam it lists, under a name of its own, or the registry refuses to build", () => {
    const book = defineSeam<object>()('book', ['made']);
    const own = tally.projections[0];
    const download = { name: 'pack', intent: 'x', projection: own, seam: book, refuses: [], render: () => Promise.resolve({ unavailable: 'x' }) } as unknown as AnyDownload;
    const kept: AnyFeature = { ...tally, seams: [book], downloads: [download] };
    expect(buildRegistry([kept]).downloads()).toEqual([{ feature: 'tally', download }]);
    expect(buildRegistry([tally]).downloads()).toEqual([]);
    expect(() => buildRegistry([{ ...kept, downloads: [download, download] }])).toThrow(/tally: the download 'pack' is named twice/);
    expect(() => buildRegistry([{ ...tally, downloads: [download] }])).toThrow(/tally: the download 'pack' uses the book, a seam the feature does not list/);
    const elsewhere = { ...own, name: 'elsewhere' };
    expect(() => buildRegistry([{ ...kept, downloads: [{ ...download, projection: elsewhere }] }])).toThrow(/tally: the download 'pack' renders 'elsewhere', a projection the feature does not register/);
  });

  it('lists a seam once however many features declare it', () => {
    const seam = defineSeam<{ ping(): Promise<void> }>()('pinger', ['up', 'down']);
    expect(seam).toEqual({ name: 'pinger', scenarios: ['up', 'down'] });
    const a: AnyFeature = { ...tally, seams: [seam] };
    const b: AnyFeature = { ...tally, name: 'b', commands: {}, events: {}, decider: {}, projections: [], seams: [seam] };
    expect(buildRegistry([a, b]).seams()).toEqual([seam]);
  });
});

describe('projections: rebuild and the contract (ADR 0005 A.5)', () => {
  it('rebuild folds only consumed kinds into their rows', () => {
    const rows = rebuild(tallies, stream());
    expect(Object.fromEntries(rows)).toEqual({ [t1]: { count: 2 }, [t2]: { count: 0 } });
  });

  it('passes for a pure projection whose fixture touches every consumed kind', () => {
    expect(() => {
      projectionContract(tallies, stream());
    }).not.toThrow();
  });

  it('fails when the fixture lacks a consumed kind', () => {
    const onlyCounts = stream().filter((e) => e.kind === 'counted');
    expect(() => {
      projectionContract(tallies, onlyCounts);
    }).toThrow(/tallies: the fixture has no 'reset' v1 event/);
  });

  it('fails when apply mutates the row it was given', () => {
    const mutating = defineProjection({
      ...talliesSpec,
      apply: (row, event) => {
        if (row === undefined) return { count: event.kind === 'counted' ? 1 : 0 };
        row.count = event.kind === 'counted' ? row.count + 1 : 0;
        return row;
      },
    });
    expect(() => {
      projectionContract(mutating, stream());
    }).toThrow(/tallies: apply changed the row it was given/);
  });

  it('fails when a row does not survive storage as JSON (the store keeps rows as jsonb)', () => {
    const lossy = defineProjection({
      name: 'lossy',
      intent: 'x',
      consumes: [Counted, Reset],
      row: z.object({ count: z.number(), since: z.date() }),
      keyOf: (event) => event.payload.tallyId,
      apply: (row) => ({ count: (row?.count ?? 0) + 1, since: row?.since ?? new Date(0) }),
    });
    expect(() => {
      projectionContract(lossy, stream());
    }).toThrow(/lossy: row '.+' does not survive storage as JSON/);
  });

  it('fails when the incremental fold and the rebuild disagree', () => {
    // Contrived on purpose: a fold that can tell a stored row from an in-memory one.
    const divergent = defineProjection({
      ...talliesSpec,
      apply: (row) => ({ count: row === undefined ? 1 : row.count + (Object.isFrozen(row) ? 2 : 1) }),
    });
    expect(() => {
      projectionContract(divergent, stream());
    }).toThrow(/tallies: row '.+' rebuilt differs from incremental/);
  });

  it('fails when apply produces a row its own schema rejects', () => {
    const negative = defineProjection({ ...talliesSpec, apply: () => ({ count: -1 }) });
    expect(() => {
      projectionContract(negative, stream());
    }).toThrow(/tallies: row '.+' does not match the row schema/);
  });
});

describe('memoryRecords', () => {
  it('reads what the test seeded and nothing else', async () => {
    const records = memoryRecords().with(owner, groupId, t1, { phone: '+60123456789' });
    expect(await records.get(owner, groupId as never, RecordId.parse(t1))).toEqual({ phone: '+60123456789' });
    expect(await records.get(owner, groupId as never, RecordId.parse(t2))).toBeNull();
    expect(await records.get(owner, '0192a1b2-0000-7000-8000-000000000002' as never, RecordId.parse(t1))).toBeNull();
  });

  it('parses seeded data against the record schema', () => {
    expect(() => memoryRecords().with(owner, groupId, t1, { phone: 'not a phone' })).toThrow();
  });
});

describe('storedEvent', () => {
  it('builds one typed stored event for a process test', () => {
    const event = storedEvent(Counted, { tallyId: t1 }, { groupId, eventId: '0192a1b2-0000-7000-8000-00000000e001', at: at('10:00') });
    expect(event).toMatchObject({ kind: 'counted', kindVersion: 1, eventId: '0192a1b2-0000-7000-8000-00000000e001', groupId, payload: { tallyId: t1 } });
  });
});

describe('across groups and our ops', () => {
  it('an across-groups projection takes no reader: nobody may read what names other groups', () => {
    const spec = { name: 'held', intent: 'x', consumes: [], row: z.object({ key: z.literal('k') }), keyOf: () => null, apply: () => ({ key: 'k' as const }) };
    expect(defineProjection({ ...spec, acrossGroups: true }).acrossGroups).toBe(true);
    expect(() => defineProjection({ ...spec, acrossGroups: true, public: true })).toThrow("projection 'held' is across groups");
    expect(rowGroupOf(defineProjection({ ...spec, acrossGroups: true }), GroupId.parse('0192a1b2-0000-7000-8000-000000000001'))).toBe(ACROSS_GROUPS);
  });

  it('a command for our ops is the system actor\'s only, and the ops actor issues nothing else', () => {
    const forOps = defineCommand({ kind: 'set door', intent: 'x', actorKinds: ['system'], ops: true, schema: z.object({}) });
    const process = defineCommand({ kind: 'sweep door', intent: 'x', actorKinds: ['system'], schema: z.object({}) });
    expect(() => defineCommand({ kind: 'open door', intent: 'x', actorKinds: ['staff'], ops: true, schema: z.object({}) })).toThrow("command 'open door' is for our ops");
    const ops = { kind: 'system', process: OPS_PROCESS } as const;
    expect(mayIssue(forOps, ops)).toBe(true);
    expect(mayIssue(process, ops)).toBe(false);
    expect(mayIssue(process, { kind: 'system', process: 'sweeper' })).toBe(true);
  });

  it('a public route\'s path on its group\'s own host drops the group id', () => {
    const route = { path: '/join/:groupId', access: 'public', intent: 'x' } as const;
    expect(hrefOnHost(route, { groupId: '0192a1b2-0000-7000-8000-000000000001' }, { s: 'card' })).toBe('/join?s=card');
    expect(hrefOnHost({ path: '/v/:groupId', access: 'public', intent: 'x' } as const, { groupId: 'g' })).toBe('/v');
  });
});

describe('real adapters', () => {
  const echo = realAdapter({ env: z.object({ NAME: z.string().min(1) }), build: (env, runtime) => ({ name: env.NAME, runtime }) });

  it("hands build the cloud's runtime, so an adapter logs through the cloud's one line", () => {
    const lines: string[] = [];
    const built = echo.fromEnv({ NAME: 'a' }, { warn: (line) => lines.push(line) });
    if (!built.ok) throw new Error(built.problems.join('; '));
    built.adapter.runtime.warn('hello');
    expect(lines).toEqual(['hello']);
  });

  it('a device adapter whose hardware is not here is a problem in its own words, never an adapter', () => {
    const cable = realAdapter({ env: z.object({}), build: () => unavailable('the scale needs the station Android build') });
    expect(cable.fromEnv({})).toEqual({ ok: false, problems: ['the scale needs the station Android build'] });
  });

  it('without a runtime (settings checked before the cloud starts) a warn goes nowhere', () => {
    const built = echo.fromEnv({ NAME: 'a' });
    if (!built.ok) throw new Error(built.problems.join('; '));
    expect(() => {
      built.adapter.runtime.warn('dropped');
    }).not.toThrow();
  });
});
