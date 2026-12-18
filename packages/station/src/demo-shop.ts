import { FIRST_SERIES, FIRST_TEST_EPOCH, GroupId, OutletId, StationId } from '@makan/contracts';
import type { StationBinding } from './runtime/binding.ts';

/**
 * The demo shop as a station holds it (RATIONALE 3.7): what a device bound to
 * the demo shop's test outlet knows from its binding, until binding and
 * settings flow down from the cloud (item station sync). Its screens name it
 * Kampong Mala TRX; the cloud recipe names the same outlet KM Test. The cloud side of the same shop is the
 * organisation recipe "the demo shop" (`pnpm pos organisation verify`).
 * Test data only: nothing here names a live outlet.
 */
const shop = {
  groupId: GroupId.parse('0192a1b2-0000-7000-8000-00000000e001'),
  outletId: OutletId.parse('0192a1b2-0000-7000-8000-0000000de301'),
  // What a station's screens call the outlet (the not-started, unavailable, sync and full-disk screens): the shop's own name, never a test word.
  outletName: 'Kampong Mala TRX',
  series: FIRST_SERIES,
  trading: { mode: 'test', epoch: FIRST_TEST_EPOCH },
  market: 'MY',
  reportingHour: 0,
  adapters: { scale: 'emulator', scanner: 'emulator', 'station event store': 'emulator', 'station login': 'emulator', 'card terminal': 'emulator', printer: 'emulator', 'cloud link': 'emulator', 'peer transport': 'emulator' },
} as const;

export const DEMO_SHOP: { readonly [id: string]: StationBinding } = {
  u1: { ...shop, stationId: StationId.parse('u1'), stationCode: 'A', stationName: 'Station 1', kind: 'unattended' },
  u2: { ...shop, stationId: StationId.parse('u2'), stationCode: 'B', stationName: 'Station 2', kind: 'unattended' },
  'kds-1': { ...shop, stationId: StationId.parse('kds-1'), stationCode: null, stationName: 'Kitchen', kind: 'kds' },
  'kds-2': { ...shop, stationId: StationId.parse('kds-2'), stationCode: null, stationName: 'Soup', kind: 'kds' },
};
