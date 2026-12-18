import type { StationBinding } from './runtime/binding.ts';

/** The faults the laptop browser can boot into, to see each screen a fault shows. */
export interface FaultSwitches {
  /** `?random=broken`: a random source that fails, so the boot refuses (NoSecureRandom) and the not-started screen shows. */
  readonly brokenRandom: boolean;
  /** `?day-step=unreadable`: every day step this station owes is unreadable, so the station holds it and the unavailable screen shows. */
  readonly unreadableDay: boolean;
  /** `?station-event-store=disk-full`: the event store's own full-disk scenario, so the full-disk screen shows. */
  readonly diskFull: boolean;
  /** `?station-event-store=another-station`: the event store is opened as another station before the boot, so it refuses to open as this one and the store-refused screen shows. */
  readonly anotherStation: boolean;
  /** `?no-adapter=scanner`: the seam named boots with no adapter chosen, so the kiosk fails its adapter check (F16). */
  readonly noAdapter: string | null;
  /**
   * `?cloud=emulated`: the kiosk syncs with an emulated cloud through the cloud
   * link (station sync) instead of holding the sample data directly: the link
   * is offline for `?offline-ms=` (default 6000) after boot, so the getting-ready
   * screen shows, then the cloud answers with the sample data and the kiosk opens.
   */
  readonly emulatedCloud: { readonly offlineMs: number } | null;
  /** `?site-origin=http://localhost:4173`: with the emulated cloud, the origin whose member sign-up page the paid screen's cashback QR opens (a laptop's own `pnpm dev`). */
  readonly siteOrigin: string | null;
}

/**
 * The fault switches the address bar asks for, on a test outlet only. It fails
 * closed like the sample data: a live kiosk, or one in a trading mode added
 * later, ignores every switch, so nobody can talk it into a fault.
 */
export function faultSwitches(binding: StationBinding, search: URLSearchParams): FaultSwitches {
  const test = binding.trading.mode === 'test';
  return {
    brokenRandom: test && search.get('random') === 'broken',
    unreadableDay: test && search.get('day-step') === 'unreadable',
    diskFull: test && search.get('station-event-store') === 'disk-full',
    anotherStation: test && search.get('station-event-store') === 'another-station',
    noAdapter: test ? search.get('no-adapter') : null,
    emulatedCloud: test && search.get('cloud') === 'emulated' ? { offlineMs: Math.max(0, Number(search.get('offline-ms') ?? 6000) || 0) } : null,
    siteOrigin: test ? webOrigin(search.get('site-origin')) : null,
  };
}

function webOrigin(given: string | null): string | null {
  if (given === null) return null;
  try {
    const url = new URL(given);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}
