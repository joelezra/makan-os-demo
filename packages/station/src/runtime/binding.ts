import type { AdapterSettingsBySeam, ChosenAdapters, GroupId, Market, OutletId, Series, StationId, StationKindName, TradingStamp } from '@makan/contracts';

/**
 * What a station is (RATIONALE 3.7): its group, outlet and station, its kind,
 * how its outlet trades, and the adapter each seam runs on. The installed app
 * learns it from its bundle (bundle-binding.ts) until a kiosk claims one
 * (fnb-pos docs/spec/station-sync.md 2); the laptop browser, a demo build and
 * the tests run the demo shop's (demo-shop.ts).
 */
export interface StationBinding {
  readonly groupId: GroupId;
  readonly outletId: OutletId;
  readonly outletName: string;
  readonly stationId: StationId;
  /** The series this binding gave the station: its events go to `<stationId>@<series>`. Never the test epoch (`trading`). Until the claim lands the binding carries it; the demo and test bindings carry 1. */
  readonly series: Series;
  /** The station's receipt letters (organisation `set station`): every station that issues receipts has them. Null for one that prints none (a kitchen display); a kiosk with none refuses to take a payment (`no receipt letters`). */
  readonly stationCode: string | null;
  readonly stationName: string;
  readonly kind: StationKindName;
  readonly trading: TradingStamp;
  /** The market the outlet trades in (organisation: its own, else the group's): its zone dates the business day. */
  readonly market: Market;
  readonly reportingHour: number;
  readonly adapters: ChosenAdapters;
  /** Each chosen device adapter's own settings, by seam name (pickAdapter hands them to it): the cloud link's origin, a cable's address. */
  readonly settings?: AdapterSettingsBySeam;
}

