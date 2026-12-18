import type { IdleTimes, ResetHost } from '@makan/station/kit';
import { stationIdleTimes } from '../domain/index.ts';
import { DEFAULT_STATION_IDLE_TIMES } from '../domain/values.ts';

/** station-order.idle-ends: the outlet's station idle times as `set station idle times` last set them, else DEFAULT_STATION_IDLE_TIMES. */
export async function readStationIdleTimes(rows: ResetHost['rows'], outletId: string): Promise<IdleTimes> {
  const set = ((await rows(stationIdleTimes)) as ReadonlyMap<string, NonNullable<ReturnType<typeof stationIdleTimes.apply>>>).get(outletId);
  return set === undefined ? DEFAULT_STATION_IDLE_TIMES : { askAfterSeconds: set.askAfterSeconds, countdownSeconds: set.countdownSeconds };
}
