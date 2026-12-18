import { marketOf, type StoredEvent } from '@makan/contracts';
import type { BundledImage } from './kit/index.ts';
import type { StationBinding } from './runtime/binding.ts';
import { stationParts } from './features.gen.ts';

/** The day the sample data is dated (its events' time: 2026-11-06). */
const SAMPLE_DATE = '2026-11-06';

/** The demo shop: a test outlet whose cloud link is the emulator's (the laptop app, `?cloud=emulated` included), never one that syncs with a real cloud. */
function demoShop(binding: StationBinding): boolean {
  const link = binding.adapters['cloud link'];
  return binding.trading.mode === 'test' && (link === undefined || link === 'emulator');
}

/**
 * The sample data a station holds until station sync: every feature's (the
 * sample menu at its sample tariffs) for the demo shop, nothing for any other.
 * It fails closed: a live kiosk, or one in a trading mode added later, prices
 * only from the menu the client set in the cloud.
 */
export function sampleData(binding: StationBinding): readonly StoredEvent[] {
  if (!demoShop(binding)) return [];
  // An outlet setting in the sample is dated the sample's own day, in the outlet's zone and reporting hour.
  const outlet = { outletId: binding.outletId, businessDay: { date: SAMPLE_DATE, timezone: marketOf(binding.market).timezone, reportingHour: binding.reportingHour } };
  return stationParts.reduce<readonly StoredEvent[]>((held, part) => [...held, ...(part.sample?.(binding.groupId, { outlet, from: held.length + 1 }) ?? [])], []);
}

/** The pictures the sample data names, by media id: the demo shop's, none for any other, so a synced or live kiosk shows only what station sync brings. */
export function sampleMedia(binding: StationBinding): Readonly<Record<string, BundledImage>> {
  if (!demoShop(binding)) return {};
  return Object.assign({}, ...stationParts.map((part) => part.sampleMedia ?? {})) as Record<string, BundledImage>;
}
