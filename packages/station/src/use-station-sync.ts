import { useEffect, useState } from 'react';
import type { Station } from './runtime/boot.ts';
import { keepSynced } from './runtime/keep-synced.ts';
import type { SyncState } from './runtime/sync.ts';

type Photos = ReturnType<Station['photos']>;

/**
 * Keep a booted kiosk synced (keepSynced, a round every `everyMs`), and hand
 * the app what each round leaves: what the kiosk may do and the photos it
 * keeps and the copy in use, so a photo or a setting the kiosk takes in while it already sells shows at once. With no
 * cloud link (`everyMs` null) the kiosk is ready and keeps no photo.
 */
export function useStationSync(station: Station | undefined, everyMs: number | null): { readonly synced: SyncState; readonly photos: Photos; readonly copy: string } {
  const [synced, setSynced] = useState<SyncState>(everyMs === null ? 'ready' : 'getting ready');
  const [photos, setPhotos] = useState<Photos>(() => new Map());
  const [copy, setCopy] = useState('');
  useEffect(() => {
    if (station === undefined || everyMs === null) return undefined;
    let last: SyncState | undefined;
    return keepSynced({
      sync: () => station.sync(),
      onState: (state) => {
        if (state !== 'ready' && state !== last) console.warn(`station sync: station ${station.binding.stationId} is ${state}`);
        last = state;
        setSynced(state);
        setPhotos(station.photos());
        setCopy(station.copy());
      },
      warn: (line) => {
        console.warn(line);
      },
      everyMs,
    });
  }, [station, everyMs]);
  return { synced, photos, copy };
}
