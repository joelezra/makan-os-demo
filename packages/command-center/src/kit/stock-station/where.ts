import { useEffect, useRef, useState } from 'react';

/**
 * Where the phone is when it records: read for each record and sent with
 * its command as its GPS reading. The cloud keeps only how far that is from
 * the stock location's map point, and flags or refuses a record away from it
 * as the command centre's location check says.
 */
export type Where =
  | { readonly state: 'found'; readonly latitude: number; readonly longitude: number; readonly accuracyMetres: number; readonly at: number }
  | { readonly state: 'refused' }
  | { readonly state: 'unavailable' }
  | { readonly state: 'reading' };

const FRESH_FOR_MS = 30_000;
const MOST_ACCURACY_METRES = 100_000;
const GIVE_UP_AFTER_MS = 10_000;

function found(position: GeolocationPosition): Where {
  return { state: 'found', latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMetres: Math.round(position.coords.accuracy), at: position.timestamp };
}

/**
 * The phone's position while the page is open (`now`), watched so a record
 * waits for none, and `forRecord`, the reading a record keeps: the newest if
 * fresh, else one read now. iOS asks the person once, on the first read;
 * a refusal is kept and said, never asked again by the page.
 */
export function useWhere(): { readonly now: Where; readonly forRecord: () => Promise<Where> } {
  const [now, setNow] = useState<Where>({ state: 'reading' });
  const latest = useRef<Where>({ state: 'reading' });

  useEffect(() => {
    if (!('geolocation' in navigator)) {
      latest.current = { state: 'unavailable' };
      setNow(latest.current);
      return undefined;
    }
    const watch = navigator.geolocation.watchPosition(
      (position) => {
        latest.current = found(position);
        setNow(latest.current);
      },
      (error) => {
        latest.current = error.code === error.PERMISSION_DENIED ? { state: 'refused' } : { state: 'unavailable' };
        setNow(latest.current);
      },
      { enableHighAccuracy: true, maximumAge: FRESH_FOR_MS, timeout: GIVE_UP_AFTER_MS },
    );
    return () => {
      navigator.geolocation.clearWatch(watch);
    };
  }, []);

  const forRecord = (): Promise<Where> => {
    const held = latest.current;
    if (held.state === 'found' && Date.now() - held.at < FRESH_FOR_MS) return Promise.resolve(held);
    if (held.state === 'refused' || !('geolocation' in navigator)) return Promise.resolve(held.state === 'refused' ? held : { state: 'unavailable' });
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          resolve(found(position));
        },
        (error) => {
          resolve(error.code === error.PERMISSION_DENIED ? { state: 'refused' } : { state: 'unavailable' });
        },
        { enableHighAccuracy: true, maximumAge: FRESH_FOR_MS, timeout: GIVE_UP_AFTER_MS },
      );
    });
  };

  return { now, forRecord };
}

/** The GPS reading a record sends: the point, how far off it may be, and when it was read; null when the phone has none. */
export const gpsReadingOf = (where: Where) =>
  where.state === 'found' ? { latitude: where.latitude, longitude: where.longitude, accuracyMetres: Math.min(where.accuracyMetres, MOST_ACCURACY_METRES), readAt: new Date(where.at).toISOString() } : null;
