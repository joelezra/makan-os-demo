import { describe, expect, it } from 'vitest';
import { FIRST_SERIES, type OutletId, type StationId, type StoredEvent } from '@makan/contracts';
import { registry } from '@makan/domain';
import { emulators } from '@makan/emulators';
import { readsOf, syncOnce, syncScope, type SyncDeps } from '../sync.ts';

/**
 * The kiosk's side of station sync (fnb-pos docs/spec/station-sync.md 1.3 to
 * 1.6): each turn pulls from the cursor of the copy it is building or holds,
 * keeps what comes down, switches a new copy in once it is complete, and says
 * what the kiosk may do: sell, wait to get ready, be set up, or stop as
 * replaced. A failed pull never stops a kiosk that holds a complete copy.
 */
const groupId = '0192a1b2-0000-7000-8000-000000000001';
const outletId = '0192a1b2-0000-7000-8000-0000000de301' as OutletId;
const binding = { stationId: 'u1' as StationId, outletId };
const [first] = registry.downKinds();
if (first === undefined) throw new Error('no feature sends anything down');
const kind = first.event;
let made = 0;
const downEvent = (sequence: number): StoredEvent => {
  made += 1;
  return {
    kind: kind.kind,
    kindVersion: kind.kindVersion,
    payload: {},
    eventId: `0192a1b2-0000-7000-8000-${String(made).padStart(12, '0')}`,
    streamId: groupId,
    sequence,
    commandId: '0192a1b2-0000-7000-8000-00000000c001',
    groupId,
    actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' },
    eventTime: '2026-11-17T10:00:00+08:00',
    recordedTime: '2026-11-17T10:00:00+08:00',
    ...(kind.traits.scope === 'outlet' && { outletId }),
  } as unknown as StoredEvent;
};
const setUp = async (most = 500) => {
  const devices = emulators();
  const store = devices['station event store'];
  await store.open({ stationId: binding.stationId, series: FIRST_SERIES });
  const link = devices['cloud link'];
  link.reset();
  const deps: SyncDeps = { link, store, reads: readsOf(registry), binding, scope: syncScope('https://cloud.example', groupId, outletId), warn: () => undefined };
  return { store, link, deps, most };
};
const held = async (store: SyncDeps['store']) => (await store.readCloud({ kinds: [kind.kind], after: 0 })).map((event) => event.sequence);
/** Turns until the link answers nothing more, as the app does while `more`. */
const catchUp = async (deps: SyncDeps) => {
  for (let turn = 0; turn < 20; turn += 1) {
    const done = await syncOnce(deps);
    if (!done.more) return done;
  }
  throw new Error('sync never caught up');
};

describe('the kiosk pulls its cloud', () => {
  it('reads every down kind at the newest version the app knows', () => {
    expect(readsOf(registry)[kind.kind]).toBe(kind.kindVersion);
    expect(Object.keys(readsOf(registry))).toHaveLength(new Set(registry.downKinds().map((sent) => sent.event.kind)).size);
  });

  it('is getting ready until its first copy is complete, then sells from it', async () => {
    const { store, link, deps } = await setUp();
    link.publish([downEvent(1), downEvent(2)]);
    expect(await catchUp(deps)).toMatchObject({ state: 'ready', more: false });
    expect(await held(store)).toEqual([1, 2]);
  });

  it('keeps pulling while the cloud says there is more, and sells only once all of it is held', async () => {
    const { store, link, deps } = await setUp();
    link.publish(Array.from({ length: 5 }, (_, index) => downEvent(index + 1)));
    const small = { ...deps, link: { pull: (asked: Parameters<typeof link.pull>[0]) => link.pull(asked).then((result) => (result.outcome === 'answered' && result.answer.events.length > 2 ? { ...result, answer: { ...result.answer, events: result.answer.events.slice(0, 2), through: result.answer.events[1]?.sequence ?? result.answer.through, more: true } } : result)) } };
    expect(await syncOnce(small)).toMatchObject({ state: 'getting ready', more: true });
    expect(await held(store)).toEqual([]);
    expect(await catchUp(small)).toMatchObject({ state: 'ready', more: false });
    expect(await held(store)).toEqual([1, 2, 3, 4, 5]);
  });

  it('names the copy it holds by the cloud\'s own key, which the cloud takes at 200 characters at most', async () => {
    const { link, deps } = await setUp();
    link.publish([downEvent(1)]);
    const asked: string[] = [];
    const watched = { ...deps, link: { pull: (pull: Parameters<typeof link.pull>[0]) => { asked.push(pull.copy); return link.pull(pull); } } };
    await catchUp(watched);
    await syncOnce(watched);
    expect(asked.at(0)).toBe('');
    expect(asked.at(-1)).toBe(link.state().copy);
  });

  it('never sells from or pulls on from a copy it kept for another cloud, group or outlet, and builds its own from the start', async () => {
    const { store, link, deps } = await setUp();
    link.publish([downEvent(1), downEvent(2), downEvent(3)]);
    expect(await catchUp(deps)).toMatchObject({ state: 'ready' });
    const asked: number[] = [];
    for (const scope of [syncScope('https://other.example', groupId, outletId), syncScope('https://cloud.example', '0192a1b2-0000-7000-8000-000000000002', outletId), syncScope('https://cloud.example', groupId, '0192a1b2-0000-7000-8000-0000000de302')]) {
      const elsewhere = { ...deps, scope, link: { pull: (pull: Parameters<typeof link.pull>[0]) => { asked.push(pull.after); return link.pull(pull); } } };
      expect(await syncOnce(elsewhere)).toMatchObject({ state: 'getting ready', more: true });
      expect(asked.at(-1)).toBe(0);
      expect(await catchUp(elsewhere)).toMatchObject({ state: 'ready' });
      expect((await store.cloudCopies()).inUse?.key.endsWith(`/of ${scope}`)).toBe(true);
    }
  });

  it('adds what the cloud records later to the copy it sells from', async () => {
    const { store, link, deps } = await setUp();
    link.publish([downEvent(1)]);
    await catchUp(deps);
    link.publish([downEvent(4)]);
    expect(await catchUp(deps)).toMatchObject({ state: 'ready', more: false });
    expect(await held(store)).toEqual([1, 4]);
  });

  it('keeps selling on its copy when the network is down, and is getting ready when it never had one', async () => {
    const { link, deps } = await setUp();
    link.arm('offline');
    expect(await syncOnce(deps)).toMatchObject({ state: 'getting ready', more: false });
    link.arm('answers');
    link.publish([downEvent(1)]);
    await catchUp(deps);
    link.arm('offline');
    expect(await syncOnce(deps)).toMatchObject({ state: 'ready', more: false });
  });

  it('asks to be set up when the cloud does not know its login, and stops as replaced when it was bound again', async () => {
    const { link, deps } = await setUp();
    link.arm('unknown');
    expect(await syncOnce(deps)).toMatchObject({ state: 'set up', more: false });
    link.arm('replaced');
    expect(await syncOnce(deps)).toMatchObject({ state: 'replaced', more: false });
  });

  it('builds a new copy from the start when the cloud changes its down set, and sells on the old one until it is complete', async () => {
    const { store, link, deps } = await setUp();
    link.publish([downEvent(1), downEvent(2)]);
    await catchUp(deps);
    const before = (await store.cloudCopies()).inUse?.key;
    link.changeCopy('copy-2');
    expect(await syncOnce(deps)).toMatchObject({ state: 'ready', more: true });
    expect(await held(store)).toEqual([1, 2]);
    expect(await catchUp(deps)).toMatchObject({ state: 'ready', more: false });
    const after = await store.cloudCopies();
    expect(after.inUse?.key).not.toBe(before);
    expect(after.building).toBeNull();
    expect(await held(store)).toEqual([1, 2]);
  });

  it('goes back to the copy it sells from when the cloud turns back to its down set while a new copy is being built', async () => {
    const { store, link, deps } = await setUp();
    link.publish([downEvent(1)]);
    await catchUp(deps);
    link.changeCopy('copy-2');
    await syncOnce(deps);
    link.changeCopy('copy-1');
    link.publish([downEvent(3)]);
    expect(await catchUp(deps)).toMatchObject({ state: 'ready', more: false });
    expect(await held(store)).toEqual([1, 3]);
    expect((await store.cloudCopies()).building).toBeNull();
    const pulls = link.observed().length;
    expect(await syncOnce(deps)).toMatchObject({ state: 'ready', more: false });
    expect(link.observed().slice(pulls).map((pull) => pull.after)).toEqual([3]);
  });

  it('holds its copy just before an event it cannot read, keeps selling, and says the app needs an update', async () => {
    const { store, link, deps } = await setUp();
    const lines: string[] = [];
    link.publish([downEvent(1), { ...downEvent(2), kindVersion: kind.kindVersion + 1 }]);
    expect(await catchUp({ ...deps, warn: (line) => lines.push(line) })).toMatchObject({ state: 'update app', more: false });
    expect(await held(store)).toEqual([]);
    expect(lines.join('\n')).toContain(`app update needed: ${kind.kind}@${String(kind.kindVersion + 1)}`);
  });

  it('stops new orders when the cloud names another outlet for it (bound again elsewhere)', async () => {
    const { link, deps } = await setUp();
    link.publish([downEvent(1)]);
    expect(await syncOnce({ ...deps, binding: { ...binding, outletId: '0192a1b2-0000-7000-8000-0000000de302' as OutletId } })).toMatchObject({ state: 'set up', more: false });
  });
});
