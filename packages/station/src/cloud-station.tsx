import { getRandomValues } from 'expo-crypto';
import { useEffect, useState } from 'react';
import { App } from './app.tsx';
import { StationNotStarted } from './closed.tsx';
import { emulatedDevices } from './emulated-devices.ts';
import { FullDiskScreen } from './full-disk.tsx';
import type { StationBinding } from './runtime/binding.ts';
import { StoreRefused, bootWhenStored, type Station } from './runtime/boot.ts';
import { SyncScreen } from './sync-screen.tsx';
import { useStationSync } from './use-station-sync.ts';

const CLOUD_SYNC_MS = 15_000;

/**
 * A station bound in a cloud (bundle-binding.ts `bundledStation`): it boots
 * on the HTTPS cloud link its binding names, holds only what its cloud sends
 * (no sample data, no demo setting, no emulated cloud) and syncs every 15 s.
 * The getting-ready, set-up, replaced and update-app screens stand in for it
 * until it may sell; a full disk shows the full-disk screen until staff free
 * space, and the next try boots by itself.
 */
export function CloudStation({ binding }: { readonly binding: StationBinding }) {
  const [station, setStation] = useState<Station>();
  const [diskFull, setDiskFull] = useState(false);
  const [failure, setFailure] = useState<Error>();
  useEffect(() => {
    bootWhenStored(binding, {
      build: typeof process.env.EXPO_PUBLIC_STATION_BUILD === 'string' && process.env.EXPO_PUBLIC_STATION_BUILD !== '' ? process.env.EXPO_PUBLIC_STATION_BUILD : null,
      devices: emulatedDevices(),
      // Expo's native secure random: Android's JS engine (Hermes) has no Web Crypto. Without it the boot refuses (NoSecureRandom).
      random: getRandomValues,
      // Until the station alert channel lands, a skipped station reaction goes to the app's log.
      warn: (line) => {
        console.warn(line);
      },
      timing: (line) => {
        console.info(line);
      },
      onFull: () => {
        setDiskFull(true);
      },
    }).then(setStation, (error: unknown) => {
      const failed = error instanceof Error ? error : new Error('the station did not boot');
      console.error(`the station did not boot: ${failed.message}`);
      setFailure(failed);
    });
  }, [binding]);
  const { synced, photos, copy } = useStationSync(station, CLOUD_SYNC_MS);
  if (failure !== undefined) return <StationNotStarted binding={binding} reason={failure instanceof StoreRefused ? 'store refused' : 'not started'} />;
  if (station !== undefined && synced !== 'ready') return <SyncScreen binding={binding} state={synced} />;
  if (station !== undefined) return <App station={station} photos={photos} synced={copy} />;
  return diskFull ? <FullDiskScreen binding={binding} /> : null;
}
