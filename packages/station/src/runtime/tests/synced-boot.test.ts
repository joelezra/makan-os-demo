import { describe, expect, it } from 'vitest';
import { Instant } from '@makan/contracts';
import { registry } from '@makan/domain';
import { emulators } from '@makan/emulators';
import { DEMO_SHOP } from '../../demo-shop.ts';
import { sampleData } from '../../sample.ts';
import { bootStation } from '../boot.ts';
import { heldReplica } from '../executor.ts';

/**
 * A kiosk bound to a cloud (fnb-pos docs/spec/station-sync.md): it reads the
 * cloud's events from the copy its store holds, which station sync fills, so
 * what the cloud set shows as the sample data would.
 */
const u1 = DEMO_SHOP['u1'];
if (u1 === undefined) throw new Error('the demo shop has u1');
const at = () => Instant.parse('2026-11-07T12:00:00+08:00');
const down = new Set(registry.downKinds().map((sent) => sent.event.kind));
const cloudFed = registry.projections().filter((projection) => projection.consumes.some((kind) => !kind.traits.stationRaised) && projection.consumes.every((kind) => kind.traits.stationRaised || down.has(kind.kind)));
const sizes = async (rows: (projection: (typeof cloudFed)[number]) => Promise<ReadonlyMap<string, unknown>>) => Object.fromEntries(await Promise.all(cloudFed.map(async (projection) => [projection.name, (await rows(projection)).size] as const)));

describe('a kiosk that syncs with its cloud', () => {
  it('is getting ready and shows no cloud row before its first copy, then shows what the cloud set once synced', async () => {
    const devices = emulators();
    const link = devices['cloud link'];
    link.publish(sampleData(u1));
    const station = await bootStation(u1, { clock: at, devices, cloud: { link, warn: () => undefined } });
    expect(Object.values(await sizes((projection) => station.executor.rows(projection))).every((size) => size === 0)).toBe(true);
    let state = await station.sync();
    for (let turn = 0; state.more && turn < 10; turn += 1) state = await station.sync();
    expect(state).toMatchObject({ state: 'ready', more: false });

    const sample = await bootStation(u1, { clock: at, replica: heldReplica(sampleData(u1)).read });
    const expected = await sizes((projection) => sample.executor.rows(projection));
    expect(Object.values(expected).some((size) => size > 0)).toBe(true);
    expect(await sizes((projection) => station.executor.rows(projection))).toEqual(expected);
  });

  it('keeps every photo its copy points at once synced, and tries a missing one again on the next turn', async () => {
    const devices = emulators();
    const link = devices['cloud link'];
    const events = sampleData(u1);
    link.publish(events);
    const pointed = events.map((event) => registry.photoOf(event)?.mediaId).filter((id) => id !== undefined);
    expect(pointed.length).toBeGreaterThan(0);
    const [late, ...ready] = pointed;
    for (const id of ready) link.publishPhoto(id, `file:///photos/${id}`);
    const station = await bootStation(u1, { clock: at, devices, cloud: { link, warn: () => undefined } });
    for (let turn = 0; turn < 10 && (await station.sync()).more; turn += 1);
    expect([...station.photos().keys()].sort()).toEqual([...ready].sort());
    expect(station.photos().get(ready[0] ?? '')).toEqual({ uri: `file:///photos/${ready[0] ?? ''}` });
    if (late === undefined) throw new Error('no photo');
    link.publishPhoto(late, `file:///photos/${late}`);
    await station.sync();
    expect(station.photos().has(late)).toBe(true);
  });

  it('names a new copy only when a turn takes in a down event, not when the cloud only moves past events it does not send down', async () => {
    const devices = emulators();
    const link = devices['cloud link'];
    const events = sampleData(u1);
    link.publish(events);
    const station = await bootStation(u1, { clock: at, devices, cloud: { link, warn: () => undefined } });
    expect(station.copy()).toBe('');
    for (let turn = 0; turn < 10 && (await station.sync()).more; turn += 1);
    const synced = station.copy();
    expect(synced).not.toBe('');
    const last = events.at(-1);
    if (last === undefined) throw new Error('no sample event');
    const again = (sequence: number, kind: string) => ({ ...last, kind, sequence, eventId: `0192a1b2-0000-7000-8000-${String(sequence).padStart(12, '0')}` }) as typeof last;
    link.publish([again(last.sequence + 1, 'an order was placed elsewhere')]);
    await station.sync();
    expect(station.copy()).toBe(synced);
    expect((await devices['station event store'].cloudCopies()).inUse?.through).toBe(last.sequence + 1);
    link.publish([again(last.sequence + 2, last.kind)]);
    await station.sync();
    expect(station.copy()).not.toBe(synced);
  });

  it('runs a cloud command as itself through its link, and has none to run with no link', async () => {
    const devices = emulators();
    const link = devices['cloud link'];
    link.answerCommands((request) => ({ outcome: 'refused', refusal: `refused ${request.kind}` }));
    const station = await bootStation(u1, { clock: at, devices, cloud: { link, warn: () => undefined } });
    expect(await station.command?.({ feature: 'f', kind: 'k', body: {}, commandId: '0192a1b2-0000-7000-8000-00000000c0de' })).toEqual({ outcome: 'refused', refusal: 'refused k' });
    link.arm('offline');
    expect((await station.command?.({ feature: 'f', kind: 'k', body: {}, commandId: '0192a1b2-0000-7000-8000-00000000c0df' }))?.outcome).toBe('failed');
    expect((await bootStation(u1, { clock: at })).command).toBeUndefined();
  });

  it('a kiosk with no cloud link has no sync to run', async () => {
    const station = await bootStation(u1, { clock: at });
    await expect(station.sync()).rejects.toThrow(/no cloud link/);
  });
});
