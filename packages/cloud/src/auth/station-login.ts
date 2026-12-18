import { Series, type GroupId, type Registry, type UploadGrant } from '@makan/contracts';
import type { Store } from '../store/store.ts';

/** What a station login may upload: the current one of its station, or one of a closed series that may still send that series' sales; or neither. */
export type StationLogin = { readonly grant: UploadGrant; readonly loginHash: string } | { readonly refused: 'unknown' };

/**
 * The login a `Station` header names, through the feature that binds stations
 * (D-026 shape addendum 8): one lookup by hash, then the station's row. A
 * login is current while its series and hash are the station's own; upload
 * only while the row lists its series and hash among the closed series that
 * may still send (`uploadRight` checks the time against `until`). Any other
 * login is unknown, as one that never existed: an unbound station's logins
 * and a closed series a later bind dropped past its 7 days.
 */
export async function stationLoginOf(deps: { readonly registry: Registry; readonly store: Pick<Store, 'projections'> }, groupId: GroupId, login: string): Promise<StationLogin> {
  for (const feature of deps.registry.features) {
    const join = feature.stationPass;
    if (join === undefined) continue;
    for (const { key, form } of join.loginKeysOf(login)) {
      const held = await deps.store.projections.get(join.logins, groupId, key);
      if (held === undefined) continue;
      const given = join.loginOf(held);
      if (given.form !== form) continue;
      const station = await deps.store.projections.get(join.projection, groupId, given.stationId);
      if (station === undefined) return { refused: 'unknown' };
      const at = { stationId: join.stationOf(station), outletId: join.outletOf(station), series: Series.parse(given.series) };
      if (join.seriesOf(station) === given.series && join.currentLoginOf(station) === key) return { grant: { ...at, login: 'current' }, loginHash: key };
      const closed = join.uploadOnlyOf(station).find((entry) => entry.series === given.series && entry.loginHash === key);
      if (closed === undefined) return { refused: 'unknown' };
      return { grant: { ...at, login: 'upload only', until: closed.uploadUntil }, loginHash: key };
    }
  }
  return { refused: 'unknown' };
}
