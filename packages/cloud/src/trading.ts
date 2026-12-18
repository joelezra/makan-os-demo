import { FIRST_TEST_EPOCH, seesTrading, type GroupId, type OutletId, type Registry, type Trading, type TradingMode, type TradingStamp } from '@makan/contracts';
import type { ProjectionRows, Store } from './store/store.ts';

/** The trading mode of an outlet, as its group set it; an outlet no group set trades live. */
export type OutletTradingModes = (outletId: OutletId) => TradingMode;

type Envelope = { readonly groupId: GroupId; readonly outletId?: OutletId; readonly trading?: TradingStamp };

/**
 * The trading modes of the outlets of `events` that carry no stamp, read
 * once each from the outlets the registry's upload join names
 * (organisation's). An outlet's mode never changes, so the mode read now is
 * the one its events were made in. A registry with no such join (a fixture)
 * trades live everywhere.
 */
export async function outletTradingModes(registry: Registry, rows: Pick<ProjectionRows, 'get'>, events: readonly object[]): Promise<OutletTradingModes> {
  const join = registry.stationUpload();
  const modes = new Map<OutletId, TradingMode>();
  if (join !== undefined) {
    for (const { groupId, outletId, trading } of events as readonly Envelope[]) {
      if (outletId === undefined || trading !== undefined || modes.has(outletId)) continue;
      const row = await rows.get(join.outlets, groupId, outletId);
      modes.set(outletId, row === undefined ? 'live' : join.tradingOf(row));
    }
  }
  return (outletId) => modes.get(outletId) ?? 'live';
}

/** Hashed into the fingerprint of every projection that folds outlet events: bump it when `cloudSees` changes what it sees, so those projections are rebuilt. */
export const TRADING_FILTER_VERSION = 1;

/** The stamp an event made at an outlet of `mode` carries. No test outlet is wiped yet, so every test event is of the first test epoch. */
export function tradingStampOf(mode: TradingMode): TradingStamp {
  return mode === 'live' ? { mode: 'live' } : { mode: 'test', epoch: FIRST_TEST_EPOCH };
}

/**
 * Whether a cloud consumer that reads `reads` (a projection's or a process's
 * `trading`) sees `event`: the one test/live filter (RATIONALE 3.4,
 * `seesTrading`), so a test outlet's sale never counts as live trading.
 * Every outlet-scoped event carries its outlet's stamp: a station's from its
 * upload, the cloud's from the runtime that appended it. One the cloud
 * stored before it stamped its own takes its outlet's mode from `modeOf`;
 * a group-scoped event has no outlet and is seen by all.
 */
export function cloudSees(reads: Trading | undefined, event: object, modeOf: OutletTradingModes): boolean {
  const { trading, outletId } = event as Envelope;
  const stamp = trading ?? (outletId === undefined ? undefined : tradingStampOf(modeOf(outletId)));
  return stamp === undefined || seesTrading(reads, stamp, FIRST_TEST_EPOCH);
}

/**
 * What a station bound at `outletId` trades as: its outlet's own mode, read
 * from the outlets the feature that keeps uploads aside declares
 * (`stationUpload`). The one answer for both sides of an upload: the stamp a
 * station writes and the stamp the ingest route lets in. Undefined when the
 * cloud holds no such outlet. No test outlet is wiped yet, so a test outlet
 * trades at its first test epoch.
 */
export async function tradingAt(deps: { readonly registry: Registry; readonly store: Pick<Store, 'projections'> }, groupId: GroupId, outletId: OutletId): Promise<TradingStamp | undefined> {
  const join = deps.registry.stationUpload();
  const outlet = join === undefined ? undefined : await deps.store.projections.get(join.outlets, groupId, outletId);
  if (join === undefined || outlet === undefined) return undefined;
  return join.tradingOf(outlet) === 'live' ? { mode: 'live' } : { mode: 'test', epoch: FIRST_TEST_EPOCH };
}
