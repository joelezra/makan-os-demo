import { afterEach, describe, expect, it, vi } from 'vitest';
import { Actor, CommandId, EventId, FIRST_SERIES, GroupId, Instant, OutletId, Sequence, StationId, stationStream } from '@makan/contracts';
import { registry } from '@makan/domain';
import { buildCloud, type Cloud } from '../src/main.ts';
import { GROUP_CURSOR_START, type SequencedEvent } from '../src/store/store.ts';
import { numberedId as id } from './testing.ts';

/** A fresh PGlite per test (auth.test.ts): 15 s, not 5 s; at load 35 one took 5.7 s (2026-11-23). */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * Station reactions run on the station only (kit/station.ts): the cloud holds
 * a station's `business day closed` after an open draft and issues no `end
 * draft` for it, on ingest or when its dispatcher runs over the group.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-00000000a001');
const outletId = OutletId.parse('0192a1b2-0000-7000-8000-00000000b001');
const stationId = StationId.parse('u2');
const stream = stationStream(stationId, FIRST_SERIES);
const day = { date: '2026-11-12', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };

function stationEvent(sequence: number, kind: string, payload: object, at: string, extra: object = {}): SequencedEvent {
  return {
    ...extra,
    kind,
    kindVersion: 1,
    payload,
    eventId: EventId.parse(id(sequence)),
    streamId: stream,
    sequence: Sequence.parse(sequence),
    commandId: CommandId.parse(id(100 + sequence)),
    groupId,
    outletId,
    businessDay: day,
    stationId,
    actor: Actor.parse({ kind: 'device', stationId }),
    eventTime: Instant.parse(at),
    trading: { mode: 'live' },
  } as unknown as SequencedEvent;
}

let cloud: Cloud | undefined;
afterEach(async () => {
  await cloud?.close();
  cloud = undefined;
});

describe('station reactions never run in the cloud', () => {
  it("ingesting a station's close after an open draft issues no end draft, on ingest or on a dispatcher run", async () => {
    // Every kind read from the registry, so no feature's name is spelled here (F04).
    const [reaction] = registry.stationReactions();
    const keeper = registry.stationDay();
    if (reaction === undefined || keeper === undefined) throw new Error('the domain registry declares a station reaction and the station day');
    const [started, ended] = reaction.reads.consumes.map((kind) => kind.kind);
    const opened = keeper.opens.kind;
    const closedPayload = { businessDay: '2026-11-12', by: 'auto-close', order: null, manager: null, reason: null, orderedAt: null, orderSequence: null, effectiveAt: '2026-11-13T00:00:00.000+08:00' };
    const closed = keeper.projection.consumes.find((kind) => kind !== keeper.opens && kind.payload.safeParse(closedPayload).success)?.kind;
    if (closed === undefined) throw new Error("the station day reads the station's close");
    cloud = await buildCloud({ registry, identityKeySecret: new TextEncoder().encode('reactions-test'), passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    await cloud.store.groups.open(groupId, Instant.parse('2026-11-12T09:00:00+08:00'));
    const draftId = id(50);
    const ack = await cloud.store.ingest({
      groupId,
      streamId: stream,
      senderClock: Instant.parse('2026-11-12T22:00:31+08:00'),
      events: [
        stationEvent(1, opened, { businessDay: '2026-11-12', reportingHour: 0, endsAt: '2026-11-13T00:00:00.000+08:00', hours: null, previous: null }, '2026-11-12T09:00:00+08:00'),
        stationEvent(2, started ?? '', { draftId, subtotal: 0 }, '2026-11-12T21:59:00+08:00', { moneyRulesVersion: 1 }),
        stationEvent(3, closed, closedPayload, '2026-11-12T22:00:30+08:00'),
      ],
    });
    expect(ack.outcome).not.toBe('gap');
    await cloud.dispatcher.runOnce(groupId);
    const { events } = await cloud.store.readGroup(groupId, GROUP_CURSOR_START, 100);
    expect(events.map((event) => event.kind)).toEqual([opened, started, closed]);
    expect(events.map((event) => event.kind)).not.toContain(ended);
  });
});
