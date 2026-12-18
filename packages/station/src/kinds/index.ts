import type { StationKindDecl, StationKindName } from '@makan/contracts';
import { kds } from './kds.ts';
import { stock } from './stock.ts';
import { unattended } from './unattended.ts';

/** Every station kind, by name: STATION_KINDS (contracts/client) is the one list, so a kind without a declaration fails tsc here. */
export const stationKinds: { readonly [K in StationKindName]: StationKindDecl<K> } = { unattended, kds, stock };
