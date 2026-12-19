import { getRandomValues } from 'expo-crypto';
import { useEffect, useMemo, useState } from 'react';
import { StationId } from '@makan/contracts';
import { App } from './app.tsx';
import { bundleBinding, bundleCloud, bundledStation, type BundleAdapters } from './bundle-binding.ts';
import { CloudStation } from './cloud-station.tsx';
import { DEMO_SHOP } from './demo-shop.ts';
import { answerAsDemoCloud } from './demo-cloud.ts';
import { faultSwitches } from './fault-switches.ts';
import { stationParts } from './features.gen.ts';
import { StationNotStarted } from './closed.tsx';
import { FullDiskScreen } from './full-disk.tsx';
import { holdOn } from './hold.ts';
import { installedApp } from './kit/index.ts';
import { StoreRefused, bootWhenStored, type Station } from './runtime/boot.ts';
import { joinDemoLan, type DemoLan } from './demo-lan.ts';
import { keptStore } from './kept-store.ts';
import { demoLanOf, linkOverWire, relayWire, tabWire } from './demo-link.ts';
import { SyncScreen } from './sync-screen.tsx';
import { useStationSync } from './use-station-sync.ts';
import { heldReplica } from './runtime/executor.ts';
import { sampleData, sampleMedia } from './sample.ts';
import { emulatedDevices } from './emulated-devices.ts';

const chosen: BundleAdapters = { scale: process.env.EXPO_PUBLIC_STATION_SCALE, scanner: process.env.EXPO_PUBLIC_STATION_SCANNER, printer: process.env.EXPO_PUBLIC_STATION_PRINTER };
const bundledCloud = bundleCloud({
  EXPO_PUBLIC_STATION_CLOUD_ORIGIN: process.env.EXPO_PUBLIC_STATION_CLOUD_ORIGIN,
  EXPO_PUBLIC_STATION_GROUP: process.env.EXPO_PUBLIC_STATION_GROUP,
  EXPO_PUBLIC_STATION_OUTLET: process.env.EXPO_PUBLIC_STATION_OUTLET,
  EXPO_PUBLIC_STATION_ID: process.env.EXPO_PUBLIC_STATION_ID,
  EXPO_PUBLIC_STATION_LOGIN: process.env.EXPO_PUBLIC_STATION_LOGIN,
  EXPO_PUBLIC_STATION_CODE: process.env.EXPO_PUBLIC_STATION_CODE,
});
const cloudBinding = bundledCloud === null ? null : bundledStation(bundledCloud, chosen, installedApp);

function startDemo() {
  const search = new URLSearchParams((globalThis as { readonly location?: Location }).location?.search ?? '');
  const asked = installedApp ? 'u1' : (search.get('station') ?? 'u1');
  const found = DEMO_SHOP[asked];
  if (found === undefined) throw new Error(`the demo shop has no station ${asked}; stations: ${Object.keys(DEMO_SHOP).join(', ')}`);
  // The fault switches are a test outlet's only (fault-switches.ts): a live kiosk ignores them.
  const faults = faultSwitches(found, search);
  // `?no-adapter=scanner` boots the laptop browser with no adapter chosen for that seam, to see the kiosk fail its adapter check (F16).
  // The device adapters, baked in at bundle time until the station's binding flows down from the cloud and names them:
  // EXPO_PUBLIC_STATION_SCALE=aclas-os2 for the Aclas OS2 cabled in, EXPO_PUBLIC_STATION_SCANNER=key-wedge for the iMin's
  // built-in reader; unset, the emulator. The installed kiosk app keeps its station event store on its disk (SQLite), so a
  // restart or a power cut loses no sale, and its station login in Android's keystore; a browser runs the emulators.
  const onDevice = { ...found, adapters: { ...found.adapters, 'station event store': installedApp ? 'sqlite' : 'emulator', 'station login': installedApp ? 'keystore' : 'emulator' } };
  const binding = bundleBinding(onDevice, chosen, faults.noAdapter);
  // The JS bundle's build, baked in at bundle time (EXPO_PUBLIC_STATION_BUILD: the bundle's commit SHA,
  // set by whatever builds the bundle). An over-the-air update changes the folds without changing the
  // binary version, so the binary version alone would keep stale rows. A bundle without one rebuilds its
  // projection rows at every boot.
  const build: unknown = process.env.EXPO_PUBLIC_STATION_BUILD;

  /** The cloud events this station holds until station sync: each feature's sample data (a test outlet's only), then what the demo panel set. */
  const held = heldReplica(sampleData(binding));
  const devices = emulatedDevices();
  const store = devices['station event store'];
  // `?cloud=emulated` (a test outlet only): the kiosk syncs the sample data from an emulated cloud through
  // its cloud link (station sync), offline for the first `offline-ms`, so the getting-ready screen shows first.
  const emulatedCloud = faults.emulatedCloud;
  const siteOrigin = emulatedCloud === null || faults.siteOrigin === null ? undefined : faults.siteOrigin;
  const cloudLink = devices['cloud link'];
  if (emulatedCloud !== null) {
    cloudLink.publish(sampleData(binding));
    if (emulatedCloud.offlineMs > 0) {
      cloudLink.arm('offline');
      setTimeout(() => {
        cloudLink.arm('answers');
      }, emulatedCloud.offlineMs);
    }
  }
  // `?station-event-store=disk-full` boots the laptop browser on a full disk (the emulator's own scenario),
  // to see the full-disk screen; its Free space button arms the store healthy, and the next try boots.
  if (faults.diskFull) store.arm('disk-full');

  // `?random=broken` boots the laptop browser on a random source that fails, to see the not-started screen (NoSecureRandom, as on a phone with none).
  const random: typeof getRandomValues = faults.brokenRandom ? () => {
    throw new Error('the random source was set broken (?random=broken)');
  } : getRandomValues;

  // The boot starts before React mounts: a refusal for a full disk before Root's effect runs is kept in `full`.
  let full = false;
  let showFull: () => void = () => undefined;
  // A laptop station on the demo relay (`?lan=relay`, a test outlet) keeps its store in this browser (kept-store.ts):
  // a reloaded kitchen display keeps its tickets and carries on from the kiosk's cursor. Every other laptop page starts empty.
  // A side-by-side tab's room (public/side-by-side.html) keeps its pair's stores too, under the room: a reload of that tab keeps its orders.
  const room = search.get('room');
  const keptOnReload = !installedApp && binding.trading.mode === 'test' && (search.get('lan') === 'relay' || (search.get('lan') === 'tab' && room !== null && room !== ''));
  // The kept store is the same emulator, restored and saved around: the devices below take it as the emulator they hold.
  const storeReady = keptOnReload && !faults.anotherStation ? (keptStore(room !== null && room !== '' ? `${room}/${binding.stationId}` : binding.stationId) as Promise<typeof store>) : Promise.resolve(store);
  // `?station-event-store=another-station` opens the emulator's store as another station first, so the boot is refused
  // (StoreRefused) and the store-refused screen shows; never the kept store, so a later load without it boots.
  const booting = storeReady.then(async (ready) => {
    if (faults.anotherStation) await ready.open({ stationId: StationId.parse('u0'), series: binding.series });
    return ready;
  }).then((ready) => bootWhenStored(binding, {
    build: typeof build === 'string' && build !== '' ? build : null,
    devices: { ...devices, 'station event store': ready },
    random,
    // `?day-step=unreadable` makes every day step this station owes unreadable, so the station refuses and holds it: the unavailable screen a held day step shows.
    ...(faults.unreadableDay && {
      registry: (generated) => {
        const join = generated.stationDay();
        return join === undefined ? generated : { ...generated, stationDay: () => ({ ...join, next: (at) => { const step = join.next(at); return step === null ? null : { ...step, body: 'unreadable' }; } }) };
      },
    }),
    ...(siteOrigin !== undefined && { siteOrigin }),
    ...(emulatedCloud === null
      ? { replica: held.read }
      : {
          cloud: {
            link: cloudLink,
            warn: (line: string) => {
              console.warn(line);
            },
          },
        }),
    warn: (line) => {
      console.warn(line);
    },
    // A test outlet's store write times, read with `adb logcat -s ReactNativeJS` for the kiosk latency check; a live outlet logs none.
    timing: (line) => {
      console.info(line);
    },
    onFull: () => {
      full = true;
      showFull();
    },
  }));

  // On `?cloud=emulated` the emulated cloud answers each command the kiosk runs (a member lookup) as the feature that owns it
  // does in its demo (demo-cloud.ts): a test outlet's kiosk only; anything else gets no answer, as with no network.
  if (emulatedCloud !== null) {
    void booting.then((station) => {
      cloudLink.answerCommands((request) => answerAsDemoCloud(binding, station.context(), stationParts, request));
    }, () => undefined);
  }

  /** A test outlet in the laptop browser with every seam emulated (never the installed app). */
  const laptopDemo = binding.trading.mode === 'test' && binding.adapters['station event store'] === 'emulator' && emulatedCloud === null;
  // A demo's kiosk and kitchen display as one shop LAN when they are not in one page (demo-link.ts): `?lan=tab`, tabs of
  // this browser side by side (public/side-by-side.html); `?lan=relay&key=...`, or an installed app whose bundle names a relay
  // (EXPO_PUBLIC_STATION_LAN_RELAY), devices on the laptop's relay (`pnpm station lan-relay`).
  const demoLan = demoLanOf({
    installedApp,
    testOutlet: binding.trading.mode === 'test',
    emulated: laptopDemo,
    asked: search.get('lan'),
    bundled: process.env.EXPO_PUBLIC_STATION_LAN_RELAY,
    key: search.get('key'),
  });
  if (demoLan !== null) void booting.then((station) => linkOverWire(station, demoLan.over === 'tab' ? tabWire(room !== null && room !== '' ? `makan-demo-lan/${room}` : 'makan-demo-lan') : relayWire(demoLan.url, station.binding.stationId)), () => undefined);
  /** A kitchen display alone in the laptop browser, which runs its own demo kiosk u1 in the page. */
  const kitchenDemo = binding.kind === 'kds' && laptopDemo && demoLan === null;

  function Root() {
    const [station, setStation] = useState<Station>();
    const [diskFull, setDiskFull] = useState(full);
    const [failure, setFailure] = useState<Error>();
    useEffect(() => {
      showFull = () => {
        setDiskFull(true);
      };
      if (full) setDiskFull(true);
      booting.then(setStation, (error: unknown) => {
        const failed = error instanceof Error ? error : new Error('the station did not boot');
        console.error(`the station did not boot: ${failed.message}`);
        setFailure(failed);
      });
    }, []);
    // A kitchen display in the laptop browser (a test outlet, every seam emulated) runs the demo shop's kiosk u1 in the
    // same page on the emulated shop LAN, so the demo panel can pay an order there and the KDS takes it the outlet's way.
    const [lan, setLan] = useState<DemoLan>();
    useEffect(() => {
      if (station === undefined || !kitchenDemo) return undefined;
      let joined: DemoLan | undefined;
      let live = true;
      void joinDemoLan(station, ['u1'], { replica: held.read }).then((ready) => {
        joined = ready;
        if (live) setLan(ready);
        else ready.stop();
      }, (error: unknown) => {
        const failed = error instanceof Error ? error : new Error('the demo kiosk did not join');
        console.error(`the demo kiosk did not join: ${failed.message}`);
        if (live) setFailure(failed);
      });
      return () => {
        live = false;
        joined?.stop();
      };
    }, [station]);
    // A kiosk with a cloud link syncs at once and every 2 s here (a demo round); the getting-ready, set-up, replaced and update-app screens stand in for the kiosk until it may sell.
    const { synced, photos, copy } = useStationSync(station, emulatedCloud === null ? null : 2000);
    const hold = useMemo(
      () =>
        station === undefined
          ? undefined
          : holdOn(
              emulatedCloud === null
                ? held
                : {
                    hold: (events) => {
                      cloudLink.publish(events);
                    },
                    last: () => cloudLink.state().head,
                  },
              station,
            ),
      [station],
    );
    if (failure !== undefined) return <StationNotStarted binding={binding} reason={failure instanceof StoreRefused ? 'store refused' : 'not started'} />;
    if (station !== undefined && synced !== 'ready') return <SyncScreen binding={binding} state={synced} />;
    if (station !== undefined) {
      if (kitchenDemo && lan === undefined) return null;
      return <App station={station} {...(hold !== undefined && { hold })} photos={photos} samplePhotos={sampleMedia(binding)} synced={copy} {...(lan !== undefined && { peer: lan.run })} />;
    }
    // On the kiosk the disk is real: staff free space on it, and the next try boots by itself. Only the emulator has a button for it.
    const freeSpace = binding.adapters['station event store'] === 'emulator' ? () => { store.arm('healthy'); } : undefined;
    return diskFull ? <FullDiskScreen binding={binding} {...(freeSpace !== undefined && { onFreeSpace: freeSpace })} /> : null;
  }

  return Root;
}

const DemoRoot = cloudBinding === null ? startDemo() : null;

/**
 * The demo shop's entry (package.json `imports`, `#entry`): the laptop browser
 * (`pnpm station:web`) and a demo kiosk build (EXPO_PUBLIC_STATION_LAN_RELAY,
 * metro.config.cjs), on the demo shop's test outlet with its sample data, demo
 * panel and fault switches; or the cloud station a bundle names. The installed
 * app's normal build runs station-entry.tsx, which never reaches this (R28).
 */
export function Entry() {
  if (cloudBinding !== null) return <CloudStation binding={cloudBinding} />;
  return DemoRoot === null ? null : <DemoRoot />;
}
