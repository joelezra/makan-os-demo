import { useEffect, useState } from 'react';
import { type SignedIn, type StaffContext } from '@makan/command-center/kit';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { organisation } from './reads.ts';

/**
 * The cashier station this device is, as the redeem page keeps it: the
 * station's id and the token every call at the counter carries. And the
 * staff frame of a crm page: the group's face and the outlet this device
 * works at.
 */
export interface Bound {
  readonly stationId: string;
  readonly token: string;
}

const boundKey = (groupId: string) => `makan.cashier-station.${groupId}`;

export function storedStation(groupId: string): Bound | null {
  try {
    const kept = JSON.parse(localStorage.getItem(boundKey(groupId)) ?? 'null') as Partial<Bound> | null;
    return typeof kept?.stationId === 'string' && typeof kept.token === 'string' ? { stationId: kept.stationId, token: kept.token } : null;
  } catch {
    return null;
  }
}

export function keepStation(groupId: string, bound: Bound | null): void {
  try {
    if (bound === null) localStorage.removeItem(boundKey(groupId));
    else localStorage.setItem(boundKey(groupId), JSON.stringify(bound));
  } catch {
    return;
  }
}

/** The outlet this device works at: its cashier station's, else the group's only outlet; null when there is no telling. */
export function useOutletName(groupId: string): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    const bound = storedStation(groupId);
    void Promise.all([organisation.show(groupId, ORGANISATION.outlets, { limit: 500 }), organisation.show(groupId, ORGANISATION.stations, { limit: 500 })]).then(
      ([outlets, stations]) => {
        const outletRows = outlets.outcome === 'rows' ? outlets.rows : [];
        const stationRows = stations.outcome === 'rows' ? stations.rows : [];
        const at = stationRows.find((row) => row.stationId === bound?.stationId)?.outletId;
        const outlet = outletRows.find((row) => row.outletId === at) ?? (outletRows.length === 1 ? outletRows[0] : undefined);
        setName(outlet?.name ?? null);
      },
      () => {
        setName(null);
      },
    );
  }, [groupId]);
  return name;
}

/** A crm staff page's frame: the group, who is signed in, its outlet, and what a tap on the current menu entry does. */
export function useStaffFrame(groupId: string, who: SignedIn | null, onCurrent?: () => void): StaffContext {
  const outlet = useOutletName(groupId);
  return { groupId, who, outlet, ...(onCurrent !== undefined && { onCurrent }) };
}
