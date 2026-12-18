import { z } from 'zod';
import { declareFeature, defineCommand, defineEvent, defineProjection, defineSeam, defineStationEffect, defineStationReaction, GROUP_KIND, StationId, STATION_KIND, type StationEmitsCheck } from '../index.ts';

/** T09 (sketch, docs/design/2026-11-06-pos-architecture): a station command emits only station-raised kinds, a cloud command none. */
const Raised = defineEvent({ kind: 'thing raised', version: 1, intent: 'x', payload: z.object({ n: z.number() }), traits: STATION_KIND });
const Noted = defineEvent({ kind: 'thing noted', version: 1, intent: 'x', payload: z.object({ n: z.number() }), traits: GROUP_KIND });
const AtStation = { ...defineCommand({ kind: 'raise thing', intent: 'x', actorKinds: ['device'], schema: z.object({ n: z.number() }) }), authority: 'station' } as const;
const AtCloud = defineCommand({ kind: 'note thing', intent: 'x', actorKinds: ['staff'], schema: z.object({ n: z.number() }) });

const holds = declareFeature([AtStation, AtCloud] as const, [Raised, Noted] as const)({
  name: 'holds',
  pillar: 'none',
  intent: 'x',
  commands: { 'raise thing': { command: AtStation, emits: ['thing raised'], refuses: [] }, 'note thing': { command: AtCloud, emits: ['thing noted'], refuses: [] } },
  events: { 'thing raised': Raised, 'thing noted': Noted },
});
const crossed = declareFeature([AtStation, AtCloud] as const, [Raised, Noted] as const)({
  name: 'crossed',
  pillar: 'none',
  intent: 'x',
  commands: { 'raise thing': { command: AtStation, emits: ['thing noted'], refuses: [] }, 'note thing': { command: AtCloud, emits: ['thing raised'], refuses: [] } },
  events: { 'thing raised': Raised, 'thing noted': Noted },
});

export const kept: StationEmitsCheck<typeof holds> = true;
// @ts-expect-error T09: the station command emits a group kind and the cloud command a station kind
export const broken: StationEmitsCheck<typeof crossed> = true;

/** A station reaction issues only the command kinds it lists in `issues`, each with that kind's body (kit/station.ts). */
const Held = defineProjection({ name: 'held', intent: 'x', trading: 'all', consumes: [Raised], row: z.object({ stationId: StationId, n: z.number() }), stationField: 'stationId', keyOf: (event) => event.stationId, apply: (_row, event) => ({ stationId: event.stationId, n: event.payload.n }) });
export const issuesListed = defineStationReaction({ name: 'ok', intent: 'x', reads: Held, issues: [AtStation], owed: (row) => (row === undefined ? [] : [{ kind: AtStation.kind, body: { n: row.n }, key: 'k' }]) });
export const issuesUnlisted = defineStationReaction({
  name: 'unlisted',
  intent: 'x',
  reads: Held,
  issues: [AtStation],
  // @ts-expect-error a reaction issues only a kind it lists in `issues`
  owed: () => [{ kind: 'note thing', body: { n: 1 }, key: 'k' }],
});
export const wrongBody = defineStationReaction({
  name: 'wrong body',
  intent: 'x',
  reads: Held,
  issues: [AtStation],
  // @ts-expect-error the body is the issued kind's schema
  owed: () => [{ kind: AtStation.kind, body: { n: 'one' }, key: 'k' }],
});

/** A station effect (kit/station-effect.ts): at least once may ask to retry; at most once must settle and declare `lost`. */
const Terminal = defineSeam<{ charge(n: number): Promise<'ok' | 'no'> }>()('terminal', ['ok']);
const effectBase = { intent: 'x', on: [Raised], seam: Terminal, kinds: ['unattended'], issues: [AtStation], timeoutMs: 1, fallback: () => [] as const, refused: () => [] as const } as const;
export const printing = defineStationEffect({ ...effectBase, name: 'print', delivery: 'at least once', giveUpAfterMs: 1, run: () => Promise.resolve({ retry: 'paper out' }) });
export const charging = defineStationEffect({
  ...effectBase,
  name: 'charge',
  delivery: 'at most once',
  holdAfterNoAnswerMs: 1,
  unlockOn: [],
  lost: (event) => [{ kind: AtStation.kind, body: { n: event.payload.n }, key: event.eventId }],
  run: async (event, terminal) => ({ settled: [{ kind: AtStation.kind, body: { n: (await terminal.charge(event.payload.n)) === 'ok' ? 1 : 0 }, key: event.eventId }] }),
});
// @ts-expect-error an at-most-once effect never retries: a resent charge may charge twice
export const resent = defineStationEffect({
  ...effectBase,
  name: 'resend',
  delivery: 'at most once',
  holdAfterNoAnswerMs: 1,
  unlockOn: [],
  lost: () => [],
  run: () => Promise.resolve({ retry: 'terminal busy' }),
});
// @ts-expect-error an at-most-once effect declares `lost`
export const unlost = defineStationEffect({ ...effectBase, name: 'unlost', delivery: 'at most once', holdAfterNoAnswerMs: 1, unlockOn: [], run: () => Promise.resolve({ settled: [] }) });
// @ts-expect-error an answer settles with one command at most: a stop between two would leave the second unissued
export const twice = defineStationEffect({ ...effectBase, name: 'twice', delivery: 'at most once', holdAfterNoAnswerMs: 1, unlockOn: [], lost: () => [], run: (event) => Promise.resolve({ settled: [{ kind: AtStation.kind, body: { n: 1 }, key: event.eventId }, { kind: AtStation.kind, body: { n: 2 }, key: event.eventId }] }) });
