import { DEFAULT_MARKET, FIRST_TEST_EPOCH, GROUP_ROW, type ClaimedBinding, type StationPairingJoin } from '@makan/contracts';
import { TakeSeries } from './commands.ts';
import { SeriesTaken } from './events.ts';
import { market, outlets, pairingHolders, stations, type MarketRow, type OutletRow, type PairingHolderRow, type StationRow } from './projections.ts';

function stationPart(groupId: ClaimedBinding['groupId'], station: StationRow, series: ClaimedBinding['series'], marketRow: MarketRow | undefined) {
  return { groupId, stationId: station.stationId, stationName: station.name, stationCode: station.stationCode ?? null, series, market: marketRow?.market ?? DEFAULT_MARKET };
}

/** Where the claim route finds a scanned device's binding (station-sync.md 2.4): only a kiosk, a KDS or a stock phone is bound by a scan. */
export const stationPairing: StationPairingJoin = {
  holders: pairingHolders,
  holderOf: (row) => row as PairingHolderRow,
  take: TakeSeries,
  taken: SeriesTaken,
  bindingOf: async (groupId, stationId, read, stockLocationName) => {
    const station = (await read(stations, stationId)) as StationRow | undefined;
    if (station?.series == null) return undefined;
    const marketRow = (await read(market, GROUP_ROW)) as MarketRow | undefined;
    if (station.role === 'stock' && station.stockLocationId !== undefined) {
      const name = await stockLocationName(station.stockLocationId);
      return name === undefined ? undefined : { ...stationPart(groupId, station, station.series, marketRow), kind: 'stock', stockLocationId: station.stockLocationId, stockLocationName: name };
    }
    if ((station.role !== 'unattended' && station.role !== 'kds') || station.outletId === undefined) return undefined;
    const outlet = (await read(outlets, station.outletId)) as OutletRow | undefined;
    if (outlet === undefined) return undefined;
    const trading = outlet.trading === undefined ? ({ mode: 'live' } as const) : ({ mode: 'test', epoch: FIRST_TEST_EPOCH } as const);
    return { ...stationPart(groupId, station, station.series, marketRow), market: outlet.market ?? marketRow?.market ?? DEFAULT_MARKET, kind: station.role, outletId: station.outletId, outletName: outlet.name, trading, reportingHour: outlet.reportingHour };
  },
};
