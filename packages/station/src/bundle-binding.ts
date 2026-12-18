import { FIRST_SERIES, FIRST_TEST_EPOCH, GroupId, OutletId, STATION_CODE_PATTERN, StationId } from '@makan/contracts';
import type { StationBinding } from './runtime/binding.ts';

/** The device adapters a bundle was built to use, as EXPO_PUBLIC_STATION_SCALE, EXPO_PUBLIC_STATION_SCANNER and EXPO_PUBLIC_STATION_PRINTER hold them (unset or empty: the emulator). */
export interface BundleAdapters {
  readonly scale: unknown;
  readonly scanner: unknown;
  readonly printer?: unknown;
}

/** The cloud station a bundle was built to be, as the six EXPO_PUBLIC_STATION_* values below hold it. */
export interface BundleCloudEnv {
  readonly EXPO_PUBLIC_STATION_CLOUD_ORIGIN: unknown;
  readonly EXPO_PUBLIC_STATION_GROUP: unknown;
  readonly EXPO_PUBLIC_STATION_OUTLET: unknown;
  readonly EXPO_PUBLIC_STATION_ID: unknown;
  readonly EXPO_PUBLIC_STATION_LOGIN: unknown;
  readonly EXPO_PUBLIC_STATION_CODE: unknown;
}

/** A station bound in a cloud: its ids there, its receipt letters, and the HTTPS cloud link's settings (seams/cloud-link/device: origin, group, station login). */
export interface BundleCloud {
  readonly groupId: GroupId;
  readonly outletId: OutletId;
  readonly stationId: StationId;
  readonly stationCode: string;
  readonly link: Readonly<Record<string, string>>;
}

/** The shortest station login the cloud link takes. */
const LEAST_LOGIN = 32;

/** An https origin, or http on localhost (a laptop's own cloud), as the HTTPS cloud link takes it. */
function sendsOverHttps(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost');
  } catch {
    return false;
  }
}

/**
 * The cloud station a bundle names: null when none of the six values is set,
 * so the installed app shows its set-up screen and the laptop browser runs
 * the demo shop. Some set and some not is a
 * mistaken build, refused at once rather than booted as the demo shop. The
 * station login is handed on, never put in an error or a log line.
 */
export function bundleCloud(env: BundleCloudEnv): BundleCloud | null {
  const given = Object.fromEntries(Object.entries(env).filter(([, value]) => typeof value === 'string' && value !== '')) as Partial<Record<keyof BundleCloudEnv, string>>;
  const missing = Object.keys(env).filter((name) => !(name in given));
  if (missing.length === Object.keys(env).length) return null;
  const { EXPO_PUBLIC_STATION_CLOUD_ORIGIN: origin, EXPO_PUBLIC_STATION_GROUP: group, EXPO_PUBLIC_STATION_OUTLET: outlet, EXPO_PUBLIC_STATION_ID: station, EXPO_PUBLIC_STATION_LOGIN: login, EXPO_PUBLIC_STATION_CODE: code } = given;
  if (origin === undefined || group === undefined || outlet === undefined || station === undefined || login === undefined || code === undefined) throw new Error(`the bundle names a cloud station without ${missing.join(', ')}: set all six or none`);
  // What the HTTPS cloud link would refuse to start with (seams/cloud-link/device), refused here instead, so a bad build never sits on getting ready.
  if (!sendsOverHttps(origin)) throw new Error('the bundle names a cloud station whose EXPO_PUBLIC_STATION_CLOUD_ORIGIN is not an https origin (http only for localhost)');
  if (login.length < LEAST_LOGIN) throw new Error(`the bundle names a cloud station whose EXPO_PUBLIC_STATION_LOGIN is shorter than ${String(LEAST_LOGIN)} characters`);
  if (!STATION_CODE_PATTERN.test(code)) throw new Error('the bundle names a cloud station whose EXPO_PUBLIC_STATION_CODE is not one to three capital letters');
  return { groupId: GroupId.parse(group), outletId: OutletId.parse(outlet), stationId: StationId.parse(station), stationCode: code, link: { STATION_CLOUD_ORIGIN: origin, STATION_GROUP: group, STATION_LOGIN: login } };
}

function chosenDevices(chosen: BundleAdapters): { readonly scale?: string; readonly scanner?: string; readonly printer?: string } {
  return {
    ...(typeof chosen.scale === 'string' && chosen.scale !== '' && { scale: chosen.scale }),
    ...(typeof chosen.scanner === 'string' && chosen.scanner !== '' && { scanner: chosen.scanner }),
    ...(typeof chosen.printer === 'string' && chosen.printer !== '' && { printer: chosen.printer }),
  };
}

/**
 * The binding of the cloud station a bundle names, built from its six values
 * alone, never from the demo shop: its ids and receipt letters, the HTTPS
 * cloud link, and the device adapters the bundle chose (`installed`: the
 * kiosk's own disk and keystore; the laptop browser keeps the emulators).
 * What the six values do not say a bundled station takes as a test outlet's
 * first series, as before: an unattended kiosk of a Malaysian outlet whose
 * day turns at midnight, its card terminal, printer and shop LAN emulated,
 * named by its ids, until a claim hands the station its binding (unit 5).
 */
export function bundledStation(cloud: BundleCloud, chosen: BundleAdapters, installed: boolean): StationBinding {
  return {
    groupId: cloud.groupId,
    outletId: cloud.outletId,
    outletName: cloud.outletId,
    stationId: cloud.stationId,
    stationName: cloud.stationId,
    stationCode: cloud.stationCode,
    series: FIRST_SERIES,
    kind: 'unattended',
    trading: { mode: 'test', epoch: FIRST_TEST_EPOCH },
    market: 'MY',
    reportingHour: 0,
    adapters: {
      scale: 'emulator',
      scanner: 'emulator',
      printer: 'emulator',
      ...chosenDevices(chosen),
      'station event store': installed ? 'sqlite' : 'emulator',
      'station login': installed ? 'keystore' : 'emulator',
      'card terminal': 'emulator',
      'cloud link': 'https',
      'peer transport': 'emulator',
    },
    settings: { 'cloud link': cloud.link },
  };
}

/**
 * The demo shop station a bundle boots on: the station's own adapters with
 * the device adapters chosen at bundle time on top, then `?no-adapter=<seam>`
 * (a test outlet's fault switch, fault-switches.ts) drops that seam, whatever
 * chose it, so the kiosk fails its adapter check (F16).
 */
export function bundleBinding(found: StationBinding, chosen: BundleAdapters, noAdapter: string | null): StationBinding {
  const adapters = { ...found.adapters, ...chosenDevices(chosen) };
  return { ...found, adapters: noAdapter === null ? adapters : Object.fromEntries(Object.entries(adapters).filter(([seam]) => seam !== noAdapter)) };
}
