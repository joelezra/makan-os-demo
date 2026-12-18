import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIRST_SERIES, Instant, StationId, StorageFull, Series, stationStream } from '@makan/contracts';
import { registry } from '@makan/domain';
import { emulators } from '@makan/emulators';
import { DEMO_SHOP } from '../../demo-shop.ts';
import type { StationBinding } from '../binding.ts';
import { pickAdapter, type StationAdapters } from '../adapters.ts';
import { StoreRefused, adapterCheck, bootStation, bootWhenStored, streamToMark } from '../boot.ts';

/** The station reads its market and zone from the outlet it is bound to: Singapore is configuration, not code. */
const u1 = DEMO_SHOP['u1'];
/** The day's opening and the series marker, by the kinds the features that own them declare. */
const OPENED = registry.stationDay()?.opens.kind;
const STARTED = registry.series()?.started.kind;
if (u1 === undefined) throw new Error('the demo shop has u1');
// 03:00 on 7 Nov in Malaysia and Singapore (both +08:00), before a 04:00 reporting hour.
const at = () => Instant.parse('2026-11-07T03:00:00+08:00');

describe('station boot', () => {
  it("stamps the business day in the bound outlet's market: the demo shop trades in Malaysia", async () => {
    const station = await bootStation({ ...u1, reportingHour: 4 }, { clock: at });
    expect(station.context().businessDay).toEqual({ date: '2026-11-06', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 });
  });

  it('an outlet configured for Singapore gets the business day of Singapore', async () => {
    const orchard: StationBinding = { ...u1, stationId: StationId.parse('sg-1'), outletName: 'Orchard', market: 'SG', reportingHour: 4 };
    const station = await bootStation(orchard, { clock: at });
    expect(station.context().businessDay).toEqual({ date: '2026-11-06', timezone: 'Asia/Singapore', reportingHour: 4 });
  });

  it('a full disk while it rebuilds its rows refuses the boot with StorageFull, and the same store boots once space is back', async () => {
    const devices = emulators();
    devices['station event store'].arm('disk-full');
    const refused = bootStation(u1, { clock: at, devices });
    await expect(refused).rejects.toBeInstanceOf(StorageFull);
    await expect(refused).rejects.toThrow('station event store: disk full');
    devices['station event store'].arm('healthy');
    const station = await bootStation(u1, { clock: at, devices });
    expect(station.devices).toBe(devices);
    expect(devices['station event store'].state().view).toBe('test epoch 1 build unknown');
  });

  it('a full disk does not stop a boot whose kept rows were built for this build: it writes nothing', async () => {
    const devices = emulators();
    await bootStation(u1, { clock: at, devices, build: 'b1' });
    devices['station event store'].arm('disk-full');
    const station = await bootStation(u1, { clock: at, devices, build: 'b1' });
    expect(station.devices).toBe(devices);
  });

  it('any other failure at boot is not taken for a full disk', async () => {
    const devices = emulators();
    await devices['station event store'].open({ stationId: StationId.parse('u2'), series: FIRST_SERIES });
    await expect(bootStation(u1, { clock: at, devices })).rejects.not.toBeInstanceOf(StorageFull);
  });

  it("opens the store as the binding's owner: u1 in its series, and what it writes is stamped u1@1", async () => {
    const devices = emulators();
    const station = await bootStation(u1, { clock: at, devices });
    expect(await station.store.owner()).toEqual({ stationId: 'u1', series: 1 });
    expect(devices['station event store'].observed().map((event) => event.streamId)).toContain('u1@1');
    expect(new Set(devices['station event store'].observed().map((event) => event.streamId))).toEqual(new Set(['u1@1']));
  });

  it('a binding at series 2 over a store at series 1 rolls: u1@1 stays, and what it writes goes to u1@2', async () => {
    const devices = emulators();
    await bootStation(u1, { clock: at, devices });
    const before = JSON.stringify(await devices['station event store'].read(stationStream(u1.stationId, FIRST_SERIES), 0, 100));
    const reset = await bootStation({ ...u1, series: Series.parse(2) }, { clock: at, devices });
    expect(await reset.store.owner()).toEqual({ stationId: 'u1', series: 2 });
    expect(JSON.stringify(await reset.store.read(stationStream(u1.stationId, FIRST_SERIES), 0, 100))).toBe(before);
    expect((await reset.store.ownStreams()).map((own) => own.stream)).toEqual(['u1@1', 'u1@2']);
    expect(devices['station event store'].observed().length).toBeGreaterThan(0);
    expect(new Set(devices['station event store'].observed().map((event) => event.streamId))).toEqual(new Set(['u1@2']));
  });

  it('a roll the same day marks where the closed stream ends before any sale, once: the day u1@1 opened carries over, so u1@2 holds series started {previous: u1@1 through its head} first', async () => {
    const devices = emulators();
    const store = devices['station event store'];
    await bootStation(u1, { clock: at, devices });
    const head = (await store.ownStreams())[0]?.head ?? 0;
    expect(head).toBeGreaterThan(0);
    const series2 = { ...u1, series: Series.parse(2) };
    await bootStation(series2, { clock: at, devices });
    const u1e2 = stationStream(u1.stationId, Series.parse(2));
    const written = await store.read(u1e2, 0, 100);
    expect(written.map((event) => event.kind)).toEqual([STARTED]);
    expect(written[0]?.payload).toEqual({ previous: { series: 1, head: head } });
    await bootStation(series2, { clock: at, devices });
    expect(await store.read(u1e2, 0, 100)).toEqual(written);
  });

  it('a crash between the roll and its first event is repaired at the next boot, which open answers with opened (10.8)', async () => {
    const devices = emulators();
    const store = devices['station event store'];
    await bootStation(u1, { clock: at, devices });
    const head = (await store.ownStreams())[0]?.head ?? 0;
    // The roll is kept and the device stops before the runtime appends anything to u1@2.
    expect(await store.open({ stationId: u1.stationId, series: Series.parse(2) })).toEqual({ status: 'rolled', previous: { series: 1, head: head } });
    expect(await store.open({ stationId: u1.stationId, series: Series.parse(2) })).toEqual({ status: 'opened' });
    await bootStation({ ...u1, series: Series.parse(2) }, { clock: at, devices });
    const started = (await store.read(stationStream(u1.stationId, Series.parse(2)), 0, 100)).filter((event) => event.kind === STARTED);
    expect(started.map((event) => event.payload)).toEqual([{ previous: { series: 1, head: head } }]);
  });

  it('a crash after the new stream opens its day and before the marker is repaired at the next boot: the marker is written once, before the first sale (addendum 12.1)', async () => {
    const devices = emulators();
    const store = devices['station event store'];
    await bootStation(u1, { clock: at, devices });
    const head = (await store.ownStreams())[0]?.head ?? 0;
    const series2 = { ...u1, series: Series.parse(2) };
    const u1e2 = stationStream(u1.stationId, Series.parse(2));
    // Reset the next day: u1@2 opens that day before it writes the marker.
    const nextDay = () => Instant.parse('2026-11-08T03:00:00+08:00');
    // The power goes as the marker is written: `business day opened` is kept, the marker is not.
    const cut = new Proxy(store, {
      get: (target, key, receiver) => {
        if (key !== 'append') return Reflect.get(target, key, receiver) as unknown;
        return (events: Parameters<typeof store.append>[0], write: Parameters<typeof store.append>[1]) => (events.some((event) => event.kind === STARTED) ? Promise.reject(new Error('power cut')) : target.append(events, write));
      },
    });
    await expect(bootStation(series2, { clock: nextDay, devices, store: cut })).rejects.toThrow('power cut');
    const beforeMarker = (await store.read(u1e2, 0, 100)).map((event) => event.kind);
    expect(beforeMarker).toContain(OPENED);
    expect(beforeMarker).not.toContain(STARTED);
    // Boot answers the station, which is what takes a sale, only once the marker is kept.
    await bootStation(series2, { clock: nextDay, devices });
    await bootStation(series2, { clock: nextDay, devices });
    const written = await store.read(u1e2, 0, 100);
    expect(written.map((event) => event.kind)).toEqual([...beforeMarker, STARTED]);
    expect(written.at(-1)?.payload).toEqual({ previous: { series: 1, head: head } });
  });

  it('a roll again before the repair skips the empty closed stream: previous names the latest earlier stream that holds events', async () => {
    const devices = emulators();
    const store = devices['station event store'];
    await bootStation(u1, { clock: at, devices });
    const head = (await store.ownStreams())[0]?.head ?? 0;
    await store.open({ stationId: u1.stationId, series: Series.parse(2) });
    await bootStation({ ...u1, series: Series.parse(3) }, { clock: at, devices });
    expect((await store.ownStreams()).map((own) => own.stream)).toEqual(['u1@1', 'u1@2', 'u1@3']);
    const started = (await store.read(stationStream(u1.stationId, Series.parse(3)), 0, 100)).filter((event) => event.kind === STARTED);
    expect(started.map((event) => event.payload)).toEqual([{ previous: { series: 1, head: head } }]);
  });

  it('when no earlier stream holds events, previous is the latest earlier series through 0', async () => {
    const devices = emulators();
    const store = devices['station event store'];
    await store.open({ stationId: u1.stationId, series: FIRST_SERIES });
    await bootStation({ ...u1, series: Series.parse(2) }, { clock: at, devices });
    const started = (await store.read(stationStream(u1.stationId, Series.parse(2)), 0, 100)).filter((event) => event.kind === STARTED);
    expect(started.map((event) => event.payload)).toEqual([{ previous: { series: 1, head: 0 } }]);
  });

  it('a store that holds no earlier stream (first life, or a wiped kiosk bound again) writes no series started', async () => {
    for (const series of [FIRST_SERIES, Series.parse(2)]) {
      const devices = emulators();
      await bootStation({ ...u1, series }, { clock: at, devices });
      expect(devices['station event store'].observed().map((event) => event.kind)).not.toContain(STARTED);
    }
  });

  it('a store that refuses to open opens no sales: the boot is refused with the reason, and the store is unchanged', async () => {
    for (const [owner, reason] of [[{ stationId: StationId.parse('u2'), series: FIRST_SERIES }, 'another station'], [{ stationId: StationId.parse('u1'), series: Series.parse(3) }, 'older series']] as const) {
      const devices = emulators();
      await devices['station event store'].open(owner);
      const refused = bootStation(u1, { clock: at, devices });
      await expect(refused).rejects.toBeInstanceOf(StoreRefused);
      await expect(refused).rejects.toMatchObject({ reason });
      expect(await devices['station event store'].owner()).toEqual(owner);
      expect(devices['station event store'].observed()).toEqual([]);
    }
  });

  it('while the disk is full it says so and tries again on the same store, and boots once space is back', async () => {
    const devices = emulators();
    const store = devices['station event store'];
    store.arm('disk-full');
    const said: string[] = [];
    let tries = 0;
    const booted = bootWhenStored(u1, {
      clock: at,
      devices,
      retryMs: 3000,
      onFull: () => said.push('full'),
      wait: (ms) => {
        expect(ms).toBe(3000);
        tries += 1;
        // Space comes back after the third try.
        if (tries === 3) store.arm('healthy');
        return Promise.resolve();
      },
    });
    const station = await booted;
    expect(station.devices).toBe(devices);
    expect(tries).toBe(3);
    expect(said).toEqual(['full', 'full', 'full']);
    expect(store.state().view).toBe('test epoch 1 build unknown');
  });

  it('runs on the store its binding chose: the emulator by default, reached as the station store', async () => {
    const devices = emulators();
    const station = await bootStation(u1, { clock: at, devices });
    expect(station.store).toBe(devices['station event store']);
  });

  it("a binding that chooses the SQLite store reaches the station's device adapter, which runs on the kiosk only: the one seam a station does not start without", async () => {
    const onDisk: StationBinding = { ...u1, adapters: { ...u1.adapters, 'station event store': 'sqlite' } };
    await expect(bootStation(onDisk, { clock: at })).rejects.toThrow('the SQLite station event store runs on the kiosk only');
    expect(pickAdapter('station event store', onDisk, emulators())).toMatchObject({ problems: [expect.stringContaining('runs on the kiosk only')] });
  });

  it('keeps its station login where its binding chose: the emulator by default, the keystore on the kiosk', async () => {
    const devices = emulators();
    const station = await bootStation(u1, { clock: at, devices });
    expect(station.login).toBe(devices['station login']);
    const inKeystore: StationBinding = { ...u1, adapters: { ...u1.adapters, 'station login': 'keystore' } };
    await expect(pickAdapter('station login', inKeystore, emulators()).adapter.read()).rejects.toThrow("the station login's keystore is on the kiosk only");
  });

  it('on a test outlet it times each store write for the kiosk latency check; on a live outlet it times nothing', async () => {
    const lines: string[] = [];
    // A first boot rebuilds its rows and writes what it owes the day: timed store writes before any tap.
    await bootStation(u1, { clock: at, timing: (line) => lines.push(line) });
    expect(lines[0]).toMatch(/^station store rebuild took \d+\.\d ms$/);
    for (const line of lines) expect(line).toMatch(/^station store (rebuild|append) took \d+\.\d ms$/);
    const live: string[] = [];
    await bootStation({ ...u1, trading: { mode: 'live' } }, { clock: at, timing: (line) => live.push(line) });
    expect(live).toEqual([]);
  });

  it('a binding that names a store adapter this station does not have is refused at boot', async () => {
    const unknown: StationBinding = { ...u1, adapters: { ...u1.adapters, 'station event store': 'floppy' } };
    await expect(bootStation(unknown, { clock: at })).rejects.toThrow("station event store names the adapter 'floppy', which this station does not have");
  });

  it('on a live outlet the SQLite store counts as live, and its emulator does not', () => {
    const live: StationBinding = { ...u1, trading: { mode: 'live' }, adapters: { ...u1.adapters, 'station event store': 'sqlite', 'station login': 'keystore' } };
    const problems = adapterCheck(live);
    expect(problems.ok).toBe(false);
    if (problems.ok) return;
    expect(problems.problems).not.toContain('station event store runs its emulator on a live outlet');
    expect(problems.problems).toContain('scale runs its emulator on a live outlet');
    const onEmulator = adapterCheck({ ...live, adapters: { ...live.adapters, 'station event store': 'emulator' } });
    expect(onEmulator.ok ? [] : onEmulator.problems).toContain('station event store runs its emulator on a live outlet');
  });

  it('boots on the store it is handed, and every retry after a full disk reuses it', async () => {
    const store = emulators()['station event store'];
    store.arm('disk-full');
    let tries = 0;
    const station = await bootWhenStored(u1, {
      clock: at,
      store,
      onFull: () => undefined,
      wait: () => {
        tries += 1;
        store.arm('healthy');
        return Promise.resolve();
      },
    });
    expect(tries).toBe(1);
    expect(station.store).toBe(store);
  });

  it('the kiosk boot refuses a store its binding names that does not start, as a direct boot does, and tries nothing again', async () => {
    const unknown: StationBinding = { ...u1, adapters: { ...u1.adapters, 'station event store': 'floppy' } };
    let tries = 0;
    await expect(bootWhenStored(unknown, { clock: at, onFull: () => undefined, wait: () => { tries += 1; return Promise.resolve(); } })).rejects.toThrow("the station event store did not start: station event store names the adapter 'floppy', which this station does not have");
    const onDisk: StationBinding = { ...u1, adapters: { ...u1.adapters, 'station event store': 'sqlite' } };
    await expect(bootWhenStored(onDisk, { clock: at, onFull: () => undefined, wait: () => { tries += 1; return Promise.resolve(); } })).rejects.toThrow('the SQLite station event store runs on the kiosk only');
    expect(tries).toBe(0);
  });

  it('a failure that is not a full disk is not retried', async () => {
    const devices = emulators();
    await devices['station event store'].open({ stationId: StationId.parse('u2'), series: FIRST_SERIES });
    let tries = 0;
    await expect(bootWhenStored(u1, { clock: at, devices, onFull: () => undefined, wait: () => { tries += 1; return Promise.resolve(); } })).rejects.toThrow("the station event store refused to open as u1@1: another station");
    expect(tries).toBe(0);
  });
});

describe('the cloud link a station syncs over', () => {
  const origin = 'https://cloud.example';
  const overHttps: StationBinding = {
    ...u1,
    adapters: { ...u1.adapters, 'cloud link': 'https' },
    settings: { 'cloud link': { STATION_CLOUD_ORIGIN: origin, STATION_GROUP: u1.groupId, STATION_LOGIN: 'x'.repeat(32) } },
  };
  const asked: Parameters<StationAdapters['cloud link']['command']>[0] = { feature: 'toy', kind: 'toy lookup', body: {}, commandId: '0192a1b2-0000-7000-8000-00000000c0cc' };
  const fetched: string[] = [];
  const stubFetch = () => {
    vi.stubGlobal('fetch', (url: string) => {
      fetched.push(url);
      return Promise.resolve(new Response(JSON.stringify({ result: { outcome: 'refused', refusal: 'toy refused' } }), { status: 200 }));
    });
  };
  afterEach(() => {
    vi.unstubAllGlobals();
    fetched.length = 0;
  });

  it('with none handed in, the https link its binding names: its commands go to the cloud origin its settings give', async () => {
    stubFetch();
    const station = await bootStation(overHttps, { clock: at });
    expect(station.command).toBeDefined();
    expect(await station.command?.(asked)).toEqual({ outcome: 'refused', refusal: 'toy refused' });
    expect(fetched).toHaveLength(1);
    expect(fetched[0]?.startsWith(`${origin}/api/g/${u1.groupId}/`)).toBe(true);
  });

  it('one handed in wins over the link its binding names: nothing goes over https', async () => {
    stubFetch();
    const devices = emulators();
    const handed = devices['cloud link'];
    handed.answerCommands(() => ({ outcome: 'refused', refusal: 'handed' }));
    const station = await bootStation(overHttps, { clock: at, devices, cloud: { link: handed, warn: () => undefined } });
    expect(await station.command?.(asked)).toEqual({ outcome: 'refused', refusal: 'handed' });
    expect(fetched).toEqual([]);
  });

  it('with none handed in and the emulator chosen, it has no link: no command, and sync refuses', async () => {
    const station = await bootStation(u1, { clock: at });
    expect(station.command).toBeUndefined();
    await expect(station.sync()).rejects.toThrow('booted with no cloud link');
  });
});

describe('the adapter check on a live outlet', () => {
  it('naming an adapter this build does not carry is refused (F16), never taken for the emulator', async () => {
    const live: StationBinding = { ...u1, trading: { mode: 'live' }, adapters: { ...u1.adapters, scale: 'floppy' } };
    const station = await bootStation(live, { clock: at });
    expect(station.adapters.ok).toBe(false);
    expect(station.adapters.ok ? [] : station.adapters.problems).toContain("scale names the adapter 'floppy', which this station does not have");
  });
});

describe('the scale a binding picks', () => {
  it('the emulator by default: the station weighs on the emulated scale', async () => {
    const devices = emulators();
    const station = await bootStation(u1, { clock: at, devices });
    devices.scale.place(460);
    expect(station.scale.reading()).toEqual({ netGrams: 460, stable: true, checksumOk: true });
    expect(station.adapters).toEqual({ ok: true });
  });

  it('the Aclas OS2 where the build has no USB serial module: no sales, and no weight, never the emulator one', async () => {
    const devices = emulators();
    const station = await bootStation({ ...u1, adapters: { ...u1.adapters, scale: 'aclas-os2' } }, { clock: at, devices });
    devices.scale.place(460);
    expect(station.adapters).toEqual({ ok: false, problems: ['scale runs aclas-os2, which needs the station Android build (no USB serial module here)'] });
    expect(station.scale.reading()).toBeUndefined();
    expect(await station.scale.probe()).toBe('disconnected');
  });

  it('an adapter name the station does not have is refused the same way', async () => {
    const station = await bootStation({ ...u1, adapters: { ...u1.adapters, scale: 'aclas-os3' } }, { clock: at });
    expect(station.adapters).toEqual({ ok: false, problems: ["scale names the adapter 'aclas-os3', which this station does not have"] });
    expect(station.scale.reading()).toBeUndefined();
  });

  it('the Aclas OS2 where the USB serial module is present: the station weighs on it', async () => {
    const listeners: { bytes?: (event: { readonly vendorId: number; readonly productId: number; readonly bytes: readonly number[] }) => void } = {};
    const module = {
      open: () => Promise.resolve('open' as const),
      close: () => undefined,
      addListener: (event: string, listener: never) => {
        if (event === 'onBytes') listeners.bytes = listener;
        return { remove: () => undefined };
      },
    };
    const global = globalThis as { expo?: unknown };
    global.expo = { modules: { MakanUsbSerial: module } };
    try {
      const devices = emulators();
      const station = await bootStation({ ...u1, adapters: { ...u1.adapters, scale: 'aclas-os2' } }, { clock: at, devices });
      expect(station.adapters).toEqual({ ok: true });
      listeners.bytes?.({ vendorId: 0x1a86, productId: 0x7523, bytes: [0x01, 0x02, 0x53, 0x20, 0x30, 0x30, 0x2e, 0x34, 0x36, 0x30, 0x6b, 0x67, 0x63, 0x03, 0x04, 0x00] });
      devices.scale.place(999);
      expect(station.scale.reading()).toEqual({ netGrams: 460, stable: true, checksumOk: true });
    } finally {
      delete global.expo;
    }
  });
});

describe('what boot marks before any sale (spec 10.8, addendum 12.1)', () => {
  const own = (...heads: readonly number[]) => heads.map((head, i) => ({ stream: stationStream(u1.stationId, Series.parse(i + 1)), head: head as 0 }));

  it('a current stream with no marker, after an earlier stream that holds events, is marked through that stream, empty or holding a day step', () => {
    expect(streamToMark(own(7, 0), false)).toEqual({ series: 1, head: 7 });
    expect(streamToMark(own(7, 1), false)).toEqual({ series: 1, head: 7 });
  });

  it('a current stream that holds the marker is not marked again, however many events it holds', () => {
    expect(streamToMark(own(7, 0), true)).toBeNull();
    expect(streamToMark(own(7, 40), true)).toBeNull();
  });

  it('a store with no earlier own stream marks nothing', () => {
    expect(streamToMark([], false)).toBeNull();
    expect(streamToMark(own(3), false)).toBeNull();
  });

  it('an earlier stream a crash left empty is skipped; when none holds events, the latest earlier series is marked through 0', () => {
    expect(streamToMark(own(7, 0, 0), false)).toEqual({ series: 1, head: 7 });
    expect(streamToMark(own(0, 0, 2), false)).toEqual({ series: 2, head: 0 });
  });
});
